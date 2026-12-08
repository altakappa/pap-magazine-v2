#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
layout-probe — 포토샵 레이아웃(PSD/PSB)에서 조판 규격을 읽어 낸다 (2026-12-08 신설)

도메니코 2026-12-08: "레이아웃을 보고 학습할수는없어?"

손으로 재던 일을 자동화한다. 레이아웃 폴더에는 PAP 템플릿만 20여 개, 페퍼릿이
4개 있고, 하나씩 포토샵으로 열어 재는 건 현실적이지 않다. 이 도구는 PSD 에서

  ① 캔버스 크기와 **레이어 bbox**(위치·크기를 % 로)
  ② 글자 레이어의 **글꼴·크기·행간·자간**을 후보 폰트와 대조해 추정
  ③ api/_lib/brandLayout.js 에 그대로 붙일 수 있는 규격 블록

을 뽑는다.

── 글꼴을 어떻게 가려내나 ────────────────────────────────────────
폭만 맞추면 안 된다. 어떤 폰트든 크기를 키우면 폭은 맞출 수 있기 때문이다.
실제로 2026-12-08 에 그 함정에 빠졌다 — 페퍼릿 글자를 Pretendard 로 보고
폭만 맞춰 두었는데, 도메니코가 "페퍼릿은 글자가 다르지 않아?" 라고 짚었고
확인해 보니 페퍼릿 폰트 폴더에는 Pretendard 가 아예 없었다.

그래서 **획 밀도**(ink 픽셀 ÷ bbox 넓이)로 가른다. 후보 폰트를 원본 글자와
같은 ink 높이로 맞춘 뒤 밀도를 비교하면, 굵기가 다른 폰트는 바로 드러난다.
정렬 오차에 둔감해서 IoU 보다 훨씬 잘 가른다. 실측:

      PAP    Pretendard-SemiBold  0.0063   NotoSansKR-Bold 0.046  Black 0.107
      페퍼릿 Paperlogy-7Bold      0.0061   NotoSansKR-Black 0.039  Pretendard-SemiBold 0.138

⚠️ **후보에 없는 글꼴은 맞힐 수 없다.** 페퍼릿은 처음에 NotoSansKR-Black(0.039)이
   1등으로 나왔다 — 진짜 글꼴(Paperlogy)이 후보에 없었기 때문이다. 1등의 밀도차가
   0.01 을 넘으면 "가장 가까운 것"일 뿐 "그 글꼴"이 아닐 수 있다. 그때는 디자이너에게
   글꼴 이름을 묻는 게 빠르다(도메니코가 "페이퍼로지" 라고 알려 줘서 풀렸다).

크기는 **글자 보내기 폭(advance)** 으로 역산한다. 서로 다른 두 줄이 같은 값을
가리키면 믿을 만하다(페퍼릿: 88.55 · 88.56 → 89px, 높이로 풀어도 89.3 · 89.2).

── 쓰는 법 ──────────────────────────────────────────────────
    python3 scripts/layout-probe.py <PSD 경로> [--layers]
    python3 scripts/layout-probe.py <PSD 경로> --text x0,y0,x1,y1 --lines "첫 줄" "둘째 줄" \
            --fonts 이름=경로.otf [이름=경로.otf ...]

필요한 것: Pillow, numpy. PSD 는 '호환성 최대화'로 저장돼 있어야 합성본을 읽는다
(레이어 bbox 는 그와 무관하게 읽힌다).

⚠️ 이 도구는 **추정**을 내놓는다. 숫자를 그대로 믿지 말고 brandLayout 에 넣은 뒤
   tests/insta-studio.test.js 처럼 실제로 렌더해서 원본 bbox 와 대조할 것.
"""

import argparse
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

SUPERSAMPLE = 4          # 글자를 4배로 그려서 재면 계단현상에 덜 휘둘린다
INK_THRESHOLD = 190      # 흰 글자 마스크 기준 밝기
MIN_LINE_H = 15          # 이보다 얇은 ink 띠는 줄로 보지 않는다 (그림자 잔상 등)


# ── 공통 ────────────────────────────────────────────────────────
def tight(mask):
    """ink 가 있는 부분만 잘라낸다."""
    ys, xs = np.where(mask)
    if not len(xs):
        return None
    return mask[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def ink_mask(img):
    return np.array(img.convert('L')) > INK_THRESHOLD


def coverage(mask):
    """획 밀도 — ink 픽셀 비율. 굵기를 재는 값이다."""
    return float(mask.mean())


# ── ① 레이어 bbox ───────────────────────────────────────────────
def dump_layers(psd_path):
    im = Image.open(psd_path)
    W, H = im.size
    print('캔버스 %d × %d  (비율 %.4f)' % (W, H, W / H))
    print()
    print('%-34s %-20s %7s %7s %7s %7s %7s %7s' %
          ('레이어', '좌표', '폭%', '높이%', '왼쪽%', '위%', '아래%', '가로중심%'))
    for layer in getattr(im, 'layers', []):
        name, _mode, (x0, y0, x1, y1) = layer[0], layer[1], layer[2]
        w, h = x1 - x0, y1 - y0
        if w <= 0 or h <= 0:
            print('%-34s (빈 레이어)' % name[:34])
            continue
        print('%-34s %-20s %7.2f %7.2f %7.2f %7.2f %7.2f %7.2f' % (
            name[:34], '%d-%d / %d-%d' % (x0, x1, y0, y1),
            w / W * 100, h / H * 100, x0 / W * 100, y0 / H * 100,
            (H - y1) / H * 100, (x0 + x1) / 2 / W * 100))
    print()
    print('※ 레이어 이름이 깨져 보이면 PSD 가 EUC-KR 로 적힌 것이다 — 좌표는 정상이다.')


# ── ② 글자 레이어 분석 ──────────────────────────────────────────
def render_line(font_path, text, px, track_px=0.0):
    """한 줄을 그려 ink 만 잘라 돌려준다. 글자 단위로 보내기 — 재는 법과 같아야 한다."""
    f = ImageFont.truetype(font_path, int(round(px * SUPERSAMPLE)))
    pad = 300
    canvas = Image.new('L', (int(px * SUPERSAMPLE * len(text) * 1.8) + pad * 2,
                             int(px * SUPERSAMPLE * 3)), 0)
    d = ImageDraw.Draw(canvas)
    x = float(pad)
    for ch in text:
        d.text((x, int(px * SUPERSAMPLE)), ch, font=f, fill=255)
        x += f.getlength(ch) + track_px * SUPERSAMPLE
    return tight(np.array(canvas) > 128)


def advance_width(font_path, text, px):
    """보내기 폭 합. 크기 역산은 ink 가 아니라 이 값으로 한다."""
    f = ImageFont.truetype(font_path, 1000)
    return sum(f.getlength(c) for c in text) * px / 1000.0


def solve_px_by_advance(font_path, text, target_w):
    lo, hi = 4.0, 600.0
    for _ in range(60):
        mid = (lo + hi) / 2
        if advance_width(font_path, text, mid) < target_w:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def solve_px_by_ink_height(font_path, text, target_h):
    lo, hi = 4.0, 600.0
    for _ in range(40):
        mid = (lo + hi) / 2
        m = render_line(font_path, text, mid)
        h = 0 if m is None else m.shape[0] / SUPERSAMPLE
        if h < target_h:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def split_lines(mask):
    """ink 가 끊기는 구간으로 줄을 나눈다."""
    rows = mask.any(axis=1)
    segs, start = [], None
    for i, v in enumerate(rows):
        if v and start is None:
            start = i
        if not v and start is not None:
            segs.append((start, i)); start = None
    if start is not None:
        segs.append((start, len(rows)))
    return [tight(mask[a:b]) for a, b in segs if b - a > MIN_LINE_H]


def probe_text(psd_path, box, lines, fonts):
    im = Image.open(psd_path).convert('L')
    W, H = Image.open(psd_path).size
    x0, y0, x1, y1 = box
    pad = 8
    crop = im.crop((x0 - pad, y0 - pad, x1 + pad, y1 + pad))
    refs = split_lines(np.array(crop) > INK_THRESHOLD)

    if len(refs) != len(lines):
        print('⚠️ 찾은 줄 %d개, 준 문구 %d개 — 문구를 줄 수에 맞춰 주세요.' % (len(refs), len(lines)))
        if not refs:
            return
    print('원본 글자 — %d줄' % len(refs))
    for i, r in enumerate(refs):
        print('  %d줄  ink %d × %d   획밀도 %.4f' % (i + 1, r.shape[1], r.shape[0], coverage(r)))
    print()

    # ── 글꼴 가리기: 같은 ink 높이로 맞춘 뒤 획 밀도를 견준다 ──
    print('글꼴 후보 (획 밀도 차이가 작을수록 그 글꼴이다)')
    scored = []
    n = min(len(refs), len(lines))
    for name, fp in fonts.items():
        diffs = []
        for r, line in zip(refs[:n], lines[:n]):
            px = solve_px_by_ink_height(fp, line, r.shape[0])
            nat = render_line(fp, line, px)
            track = (r.shape[1] - nat.shape[1] / SUPERSAMPLE) / max(1, len(line) - 1)
            m = render_line(fp, line, px, track)
            small = np.array(Image.fromarray((m * 255).astype('uint8'))
                             .resize((r.shape[1], r.shape[0]), Image.LANCZOS)) > 128
            diffs.append(abs(coverage(small) - coverage(r)))
        scored.append((sum(diffs) / len(diffs), name, fp))
    scored.sort()
    for d, name, _ in scored:
        print('   %-24s %.4f%s' % (name, d, '   ← 가장 가까움' if d == scored[0][0] else ''))
    if scored[0][0] > 0.01:
        print('   ⚠️ 1등의 밀도차가 0.01 을 넘는다 — 진짜 글꼴이 후보에 없을 수 있다.')
        print('      (실측: 맞는 글꼴은 0.006 안팎, 틀린 1등은 0.039 였다)')
    print()

    # ── 크기·행간·기준선 ──
    best_name, best_fp = scored[0][1], scored[0][2]
    print('추정 규격 — %s' % best_name)
    sizes = []
    for r, line in zip(refs[:n], lines[:n]):
        px = solve_px_by_advance(best_fp, line, r.shape[1])
        sizes.append(px)
        print('   %s  →  %.2f px  (목표 폭 %d)' % (line[:18], px, r.shape[1]))
    px = round(sum(sizes) / len(sizes))
    spread = max(sizes) - min(sizes)
    print('   줄별 역산이 %.2f px 안에서 일치 → 크기 %d px 로 본다%s'
          % (spread, px, '' if spread < 2 else '  ⚠️ 흩어짐이 크다, 자간을 의심할 것'))

    if len(refs) >= 2:
        total_h = refs[-1].shape[0] + 0  # 아래에서 다시 재야 정확하다
        full = tight(np.array(crop) > INK_THRESHOLD)
        a = render_line(best_fp, lines[0], px)
        b = render_line(best_fp, lines[-1], px)
        one = (a.shape[0] + b.shape[0]) / SUPERSAMPLE / 2
        lead = full.shape[0] - (a.shape[0] / SUPERSAMPLE / 2 + b.shape[0] / SUPERSAMPLE / 2)
        lead = full.shape[0] - one
        print('   행간 %.1f px  (전체 ink 높이 %d − 한 줄 %0.1f)' % (lead, full.shape[0], one))
        print('   ※ 행간은 그림자·외곽선이 있으면 부풀어 보인다. 렌더 대조로 확인할 것.')
    else:
        lead = px * 1.2

    print()
    print('brandLayout 에 넣을 값 (캔버스 %d × %d 기준)' % (W, H))
    print('   xPct          %.3f      // %d/%d' % (x0 / W * 100, x0, W))
    print('   pxPct         %.3f      // %d px' % (px / W * 100, px))
    print('   leadPct       %.3f      // %.1f px' % (lead / W * 100, lead))
    print('   fromBottomPct %.3f      // 기준선을 아래에서 재어 폭 비율로' % ((H - y0 - (refs[0].shape[0] if refs else 0)) / W * 100))
    print('   ※ fromBottomPct 는 ink 기준의 거친 값이다. 실제 기준선은 렌더해서')
    print('      원본 bbox 의 위쪽(y=%d)과 맞춰 보정할 것.' % y0)


def main():
    ap = argparse.ArgumentParser(description='PSD 레이아웃에서 조판 규격을 읽어 낸다')
    ap.add_argument('psd')
    ap.add_argument('--layers', action='store_true', help='레이어 bbox 만 출력')
    ap.add_argument('--text', help='글자 레이어 bbox: x0,y0,x1,y1')
    ap.add_argument('--lines', nargs='+', help='그 레이어에 적힌 문구를 줄 단위로')
    ap.add_argument('--fonts', nargs='+', help='후보 폰트: 이름=경로.otf')
    a = ap.parse_args()

    if a.layers or not a.text:
        dump_layers(a.psd)
        if not a.text:
            return

    if not a.lines or not a.fonts:
        print('--text 를 쓰려면 --lines 와 --fonts 도 필요합니다.', file=sys.stderr)
        sys.exit(2)

    box = tuple(int(v) for v in a.text.split(','))
    fonts = {}
    for item in a.fonts:
        if '=' not in item:
            print('--fonts 는 이름=경로 꼴이어야 합니다: ' + item, file=sys.stderr)
            sys.exit(2)
        k, v = item.split('=', 1)
        fonts[k] = v
    probe_text(a.psd, box, a.lines, fonts)


if __name__ == '__main__':
    main()
