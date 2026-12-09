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
    python3 scripts/layout-probe.py <PSD 경로> --scrim            # 아래 그라디언트의 세기·모양
    python3 scripts/layout-probe.py <PSD 경로> --effects          # 글자 그림자(드롭 섀도) 값
    python3 scripts/layout-probe.py <PSD 경로> --text x0,y0,x1,y1 --lines "첫 줄" "둘째 줄" \
            --fonts 이름=경로.otf [이름=경로.otf ...]

필요한 것: Pillow, numpy. PSD 는 '호환성 최대화'로 저장돼 있어야 합성본을 읽는다
(레이어 bbox 는 그와 무관하게 읽힌다).

⚠️ 이 도구는 **추정**을 내놓는다. 숫자를 그대로 믿지 말고 brandLayout 에 넣은 뒤
   tests/insta-studio.test.js 처럼 실제로 렌더해서 원본 bbox 와 대조할 것.
"""

import argparse
import struct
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
    try:
        _W, _H, layers, _raw, _psb = read_psd_layers(psd_path)
        print('%-34s %5s %7s %6s' % ('레이어(실제 이름)', '보임', '불투명', '블렌드'))
        for L in layers:
            print('%-34s %5s %6.0f%% %6s' % (L['name'][:34], '예' if L['visible'] else '-', L['opacity'] * 100, L['blend']))
    except Exception as e:                               # 위 표는 이미 나갔다 — 덤이 실패해도 끝내지 않는다
        print('(레이어 기록을 직접 읽지 못했습니다: %s)' % e)


# ── ①-2 레이어를 직접 푼다 (불투명도 · 보임 · 알파) ──────────────────
# Pillow 는 레이어의 bbox 까지만 믿을 만하다. seek() 로 레이어를 꺼내면 합성본이
# 나오거나 알파가 0 으로 나온다(2026-12-08 에 그래서 스크림 세기를 못 쟀다).
# 포맷이 단순해서 필요한 만큼만 직접 읽는다: 레이어 기록 → 채널(RLE) 풀기.
PSB_BIG_KEYS = ('LMsk', 'Lr16', 'Lr32', 'Layr', 'Mt16', 'Mt32', 'Mtrn', 'Alph',
                'FMsk', 'lnk2', 'FEid', 'FXid', 'PxSD')


def read_psd_layers(psd_path):
    """(W, H, layers, raw, psb). layers[i] = name·rect·opacity(0~1)·visible·blend·채널 위치."""
    b = open(psd_path, 'rb').read()
    if b[:4] != b'8BPS':
        raise ValueError('PSD/PSB 가 아닙니다')
    psb = struct.unpack('>H', b[4:6])[0] == 2
    _ch, H, W, _depth, _mode = struct.unpack('>HIIHH', b[12:26])
    o = 26
    for _ in range(2):                                   # 색상 모드 · 이미지 리소스
        o += 4 + struct.unpack('>I', b[o:o + 4])[0]
    ln, fmt = (8, '>Q') if psb else (4, '>I')
    o += ln                                              # 레이어·마스크 구역 길이
    o += ln                                              # 레이어 정보 길이
    count = abs(struct.unpack('>h', b[o:o + 2])[0]); o += 2
    layers = []
    for _ in range(count):
        t, l, bt, r = struct.unpack('>iiii', b[o:o + 16]); o += 16
        nch = struct.unpack('>H', b[o:o + 2])[0]; o += 2
        chans = []
        for _c in range(nch):
            cid = struct.unpack('>h', b[o:o + 2])[0]; o += 2
            clen = struct.unpack(fmt, b[o:o + ln])[0]; o += ln
            chans.append((cid, clen))
        blend = b[o + 4:o + 8].decode('latin1'); opacity = b[o + 8]; flags = b[o + 10]; o += 12
        extra = struct.unpack('>I', b[o:o + 4])[0]; o += 4; end = o + extra
        o += 4 + struct.unpack('>I', b[o:o + 4])[0]      # 레이어 마스크
        o += 4 + struct.unpack('>I', b[o:o + 4])[0]      # 블렌딩 범위
        nlen = b[o]; name = b[o + 1:o + 1 + nlen].decode('latin1'); o += ((nlen + 1 + 3) // 4) * 4
        fx = None
        while o + 12 <= end:                             # 추가 정보 — 유니코드 이름만 쓴다
            key = b[o + 4:o + 8].decode('latin1'); o += 8
            big = psb and key in PSB_BIG_KEYS
            dl = struct.unpack('>Q' if big else '>I', b[o:o + (8 if big else 4)])[0]; o += 8 if big else 4
            if key == 'luni':
                k = struct.unpack('>I', b[o:o + 4])[0]
                name = b[o + 4:o + 4 + 2 * k].decode('utf-16-be', 'replace').rstrip('\x00')
            elif key in ('lfx2', 'lmfx'):                # lmfx = 같은 효과를 여러 번 건 최신 형식
                fx = b[o:o + dl]                         # 레이어 효과(그림자 등) — probe_effects 가 읽는다
            o += dl + (0 if psb else dl & 1)
        o = end
        layers.append({'name': name, 'rect': (l, t, r, bt), 'opacity': opacity / 255.0,
                       'visible': not (flags & 2), 'blend': blend.strip(), 'chans': chans, 'fx': fx})
    for L in layers:                                     # 채널 데이터는 레이어 기록 뒤에 순서대로
        L['choff'] = []
        for cid, clen in L['chans']:
            L['choff'].append((cid, o, clen)); o += clen
    return W, H, layers, b, psb


def layer_channel(L, raw, psb, cid):
    """레이어의 한 채널을 (행, 열) uint8 로. 없으면 None. cid: 0·1·2=RGB, -1=알파"""
    l, t, r, bt = L['rect']
    rows, cols = bt - t, r - l
    for c, off, clen in L['choff']:
        if c != cid or rows <= 0 or cols <= 0 or clen <= 2:
            continue
        comp = struct.unpack('>H', raw[off:off + 2])[0]
        d = raw[off + 2:off + clen]
        if comp == 0:
            return np.frombuffer(d[:rows * cols], np.uint8).reshape(rows, cols)
        if comp != 1:
            return None                                  # ZIP 압축은 다루지 않는다
        cb = 4 if psb else 2
        counts = struct.unpack('>' + ('I' if psb else 'H') * rows, d[:cb * rows])
        pos = cb * rows
        out = np.zeros((rows, cols), np.uint8)
        for y in range(rows):
            row = bytearray(); e = pos + counts[y]
            while pos < e:                               # PackBits
                h = d[pos]; pos += 1
                if h < 128:
                    row += d[pos:pos + h + 1]; pos += h + 1
                elif h > 128:
                    row += bytes([d[pos]]) * (257 - h); pos += 1
            out[y, :min(cols, len(row))] = np.frombuffer(bytes(row[:cols]), np.uint8)
        return out
    return None


# ── ①-3 레이어 효과(그림자) ──────────────────────────────────────────
# 글자 레이어의 '드롭 섀도' 값을 읽는다. 효과는 lfx2 블록에 포토샵 디스크립터로
# 들어 있다. 디스크립터를 통째로 풀지 않고, DrSh(드롭 섀도) 구역에서 필요한 키만
# 찾는다 — 키 뒤에 타입 표지(UntF/bool/doub)와 값이 바로 온다.
def _fx_num(blob, key, start, end):
    i = blob.find(key, start, end)
    if i < 0:
        return None
    i += len(key) - 4                                    # 긴 키(masterFXSwitch)도 타입 표지는 키 바로 뒤다
    t = blob[i + 4:i + 8]
    if t == b'UntF':
        return struct.unpack('>d', blob[i + 12:i + 20])[0]
    if t == b'doub':
        return struct.unpack('>d', blob[i + 8:i + 16])[0]
    if t == b'bool':
        return bool(blob[i + 8])
    if t == b'long':
        return struct.unpack('>i', blob[i + 8:i + 12])[0]
    return None


def probe_effects(psd_path):
    """글자 레이어의 드롭 섀도를 brandLayout 의 shadow 값(폭 대비 %)으로 옮긴다."""
    W, H, layers, _raw, _psb = read_psd_layers(psd_path)
    print('캔버스 %d × %d' % (W, H))
    found = 0
    for L in layers:
        fx = L.get('fx')
        if not fx:
            continue
        kinds = [k.decode() for k in (b'DrSh', b'IrSh', b'OrGl', b'IrGl', b'ebbl', b'SoFi', b'GrFl', b'FrFX', b'ChFX') if fx.find(k) >= 0]
        scale = _fx_num(fx, b'Scl ', 0, len(fx))
        master = _fx_num(fx, b'masterFXSwitch', 0, len(fx))
        i = fx.find(b'DrSh')
        print('레이어 "%s"  보임=%s  효과=%s  배율=%s%%  효과전체=%s' % (
            L['name'][:30], '예' if L['visible'] else '-', ','.join(kinds) or '없음',
            ('%.0f' % scale) if scale is not None else '?', {True: '켬', False: '끔', None: '?'}[master]))
        if i < 0:
            continue
        # 다음 효과가 시작하는 곳까지가 DrSh 구역이다
        nxt = [fx.find(k, i + 4) for k in (b'IrSh', b'OrGl', b'IrGl', b'ebbl', b'SoFi', b'GrFl', b'FrFX', b'ChFX')]
        end = min([n for n in nxt if n > 0] or [len(fx)])
        g = lambda k: _fx_num(fx, k, i, end)
        enab, opct, ang, dist, choke, blur, uglg = g(b'enab'), g(b'Opct'), g(b'lagl'), g(b'Dstn'), g(b'Ckmt'), g(b'blur'), g(b'uglg')
        mode_i = fx.find(b'BlnM', i, end)
        mode = fx[mode_i + 8:mode_i + 12].decode('latin1') if mode_i > 0 else '?'
        rgb = [g(b'Rd  '), g(b'Grn '), g(b'Bl  ')]
        print('  드롭 섀도: 켜짐=%s  블렌드=%s  색=%s  불투명도 %s%%  각도 %s°(전체 조명 %s)  거리 %spx  스프레드 %s%%  크기 %spx' % (
            enab, mode, [None if c is None else round(c) for c in rgb], opct, ang, uglg, dist, choke, blur))
        if master is False:
            # 2026-12-09 에 여기서 틀렸다: 값이 있고 '켜짐=True' 라서 템플릿에 그림자가 있다고
            # 말했는데, 레이어의 효과 전체 스위치가 꺼져 있어 합성본에는 그림자가 없었다.
            print('  ※ 이 레이어는 **효과 전체가 꺼져 있습니다** — 값은 저장돼 있지만 템플릿에는 안 보입니다.')
        if None not in (opct, dist, blur) and enab:
            found += 1
            k = (scale or 100) / 100.0
            print('  → brandLayout shadow:  { opacity: %d, angle: %d, distPct: %.3f, sizePct: %.3f, spread: %d }' % (
                round(opct), round(ang or 0), dist * k / W * 100, blur * k / W * 100, round(choke or 0)))
    if not found:
        print('드롭 섀도가 걸린 레이어를 못 찾았습니다.')


def _smooth(u):
    return u * u * (3 - 2 * u)


def probe_scrim(psd_path, want):
    """아래 그라디언트 레이어의 실제 알파를 꺼내 brandLayout 의 세 숫자로 옮긴다.

    scrimPct(덮는 높이) · scrimAlpha(최대 세기) · scrimKnee(최대치에 닿는 자리).
    곡선은 brandLayout.scrimCurve 와 같은 식으로 맞춘다:
        a(t) = peak · smoothstep( min(1, t/knee) ^ 1.5 )
    """
    W, H, layers, raw, psb = read_psd_layers(psd_path)
    hits = [L for L in layers if want.lower() in L['name'].lower()]
    if not hits:
        print('"%s" 가 들어간 레이어가 없습니다. --layers 로 이름을 확인하세요.' % want)
        return
    for L in hits:
        l, t, r, bt = L['rect']
        A = layer_channel(L, raw, psb, -1)
        print('레이어 "%s"  보임=%s  불투명도 %.0f%%  블렌드 %s  좌표 %d-%d / %d-%d' % (
            L['name'], '예' if L['visible'] else '아니오(자신 기준)', L['opacity'] * 100, L['blend'], l, r, t, bt))
        if A is None:
            print('  픽셀 알파가 없습니다(채우기 레이어이거나 ZIP 압축) — 이 도구로는 못 잽니다.\n')
            continue
        rgb = [layer_channel(L, raw, psb, c) for c in (0, 1, 2)]
        a = A.astype(float) / 255.0
        inside = slice(max(0, -t), min(bt, H) - t)       # 캔버스 밖으로 나간 행은 뺀다
        # 열도 캔버스 안쪽만 본다. PAP 릴스의 '그림자' 는 좌우로 50px 씩 삐져나가 있고
        # 그 바깥이 더 짙어서, 전부 평균 내면 실제로 보이는 것보다 짙게 나온다.
        cols = slice(max(0, -l), min(r, W) - l)
        eff = (a[:, cols].mean(axis=1) * L['opacity'])[inside]
        spread = float(a[:, cols].std(axis=1).max())
        if spread > 0.02:
            print('  ※ 가로로 균일하지 않습니다(행 안 표준편차 최대 %.3f) — 아래 값은 행 평균입니다.' % spread)
        ys = np.arange(t, bt)[inside]
        if (a > 0.05).any() and all(c is not None for c in rgb):
            print('  색 (R,G,B) = %s' % ', '.join('%.0f' % c[a > 0.05].mean() for c in rgb))
        peak = float(eff.max())
        # 띠는 레이어 bbox 의 위 변에서 시작한다 — 포토샵이 완전 투명한 행을 잘라 두기
        # 때문이다. "눈에 보이기 시작하는 행"으로 잡으면 S 곡선의 발치만큼 늦게 잡힌다.
        start = int(ys[0])
        band = H - start
        tt = (ys - start) / max(1, band - 1)
        best = None
        for knee in np.arange(20, 100.5, 0.5):
            u = np.clip(tt / (knee / 100.0), 0, 1) ** 1.5
            err = float(np.abs(peak * _smooth(u) - eff).max())
            if best is None or err < best[0]:
                best = (err, knee)
        print('  시작 y=%d (위에서 %.2f%%)  최대 세기 %.1f%%  식과의 최대 오차 %.4f' % (
            start, start / H * 100, peak * 100, best[0]))
        print('  → brandLayout defaults:  scrimPct: %.1f, scrimAlpha: %d, scrimKnee: %d' % (
            band / H * 100, round(peak * 100), round(best[1])))
        if best[0] > 0.03:
            # 기본 곡선(pow 1.5)으로 안 맞으면 pow 도 같이 푼다 — LAYOUTS 의 scrimPow.
            b2 = None
            for pw in np.arange(0.5, 2.51, 0.02):
                for knee in np.arange(20, 100.5, 0.5):
                    u = np.clip(tt / (knee / 100.0), 0, 1) ** pw
                    err = float(np.abs(peak * _smooth(u) - eff).max())
                    if b2 is None or err < b2[0]:
                        b2 = (err, knee, pw)
            print('  → 기본 곡선으로는 안 맞습니다. scrimKnee: %d, scrimPow: %.2f 이면 최대 오차 %.4f' % (
                round(b2[1]), b2[2], b2[0]))
        print('  실측 알파(테스트에 넣을 값):  ' + ', '.join(
            '[%.0f, %.3f]' % (q, float(eff[np.argmin(np.abs(ys - H * q / 100.0))]))
            for q in (40, 48, 55, 60, 65, 70, 75, 80, 90, 99) if H * q / 100.0 >= start))
        if not L['visible']:
            print('  ※ 이 레이어는 꺼져 있습니다.')
        print()
    print('※ 같은 이름이 여럿이면 폴더(그룹)가 꺼진 쪽은 실제로 안 깔립니다 — --layers 로 보임을 확인하세요.')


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
    ap.add_argument('--scrim', nargs='?', const='Gradient', metavar='레이어이름',
                    help='아래 그라디언트 레이어의 세기·모양을 잰다 (기본 이름: Gradient)')
    ap.add_argument('--effects', action='store_true', help='글자 레이어의 드롭 섀도(그림자) 값을 읽는다')
    ap.add_argument('--text', help='글자 레이어 bbox: x0,y0,x1,y1')
    ap.add_argument('--lines', nargs='+', help='그 레이어에 적힌 문구를 줄 단위로')
    ap.add_argument('--fonts', nargs='+', help='후보 폰트: 이름=경로.otf')
    a = ap.parse_args()

    if a.scrim:
        probe_scrim(a.psd, a.scrim)
        return
    if a.effects:
        probe_effects(a.psd)
        return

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
