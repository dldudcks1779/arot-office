# -*- coding: utf-8 -*-
"""맞춤용 문서를 한글에서 연 화면 그림으로 부품별 높이를 재고, 렌더러 쪽 값과 견준다(refs/calibration.md).

    python3 tools/calib_hangul.py out/calib.hwpx 화면1.png 화면2.png 화면3.png [--width 180]

준비
- 한글에서 맞춤용 문서를 열고(두 쪽 나란히 보기면 두 쪽까지), 위에서 아래로 내려가며 화면을 찍는다. 이웃한 그림끼리 띠가 몇 개씩 겹치게 찍는다.
- 그림은 찍은 차례대로 준다. 띠(검은 가로줄)의 너비가 본문 너비(--width, mm)이므로 그것으로 화소와 mm를 바꾼다.
- 먼저 python3 tools/calib_measure.py out/calib.hwpx를 돌려 렌더러 쪽 값(out/calib.hwpx.rhwp.json)을 만들어 둔다.
화소 하나가 0.2~0.3mm라 그만큼의 오차가 있다. 0.6mm 넘게 다른 부품만 따로 본다. numpy와 pillow가 있어야 한다."""
import sys, json
import numpy as np
from PIL import Image
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게
args = [a for a in sys.argv[1:] if not a.startswith('--')]
W_MM = float(sys.argv[sys.argv.index('--width') + 1]) if '--width' in sys.argv else 180.0
if '--width' in sys.argv: args.remove(sys.argv[sys.argv.index('--width') + 1])
src, shots = args[0], args[1:]
parts = json.load(open(src + '.parts.json', encoding='utf8'))
rh = json.load(open(src + '.rhwp.json', encoding='utf8'))


def find_bars(path):
    """그림에서 검은 띠를 찾는다. 돌려주는 값: {쪽의 왼쪽 x: [(위, 아래), ...]}, 띠 너비(화소)."""
    a = np.asarray(Image.open(path).convert('L')) < 70
    cols, widths = {}, []
    for y in range(a.shape[0]):
        row = a[y]; x = 0
        while x < len(row):
            if row[x]:
                x1 = x
                while x1 < len(row) and row[x1]: x1 += 1
                if x1 - x >= 300:      # 길게 이어진 검은 줄만 띠로 본다(표 선은 가늘어 아래에서 걸러진다)
                    key = next((k for k in cols if abs(k - x) <= 6), x)
                    cols.setdefault(key, []).append(y); widths.append(x1 - x)
                x = x1
            else:
                x += 1
    out = {}
    for k, ys in cols.items():
        runs = []
        for y in ys:
            if runs and y - runs[-1][1] <= 1: runs[-1][1] = y
            else: runs.append([y, y])
        out[k] = [(t, b) for t, b in runs if 3 <= b - t + 1 <= 12]
    return out, (float(np.median(widths)) if widths else 0)


def stitch(seqs):
    """내려가며 찍은 그림들의 띠를 한 좌표로 잇는다(겹치는 띠의 간격으로 맞춘다)."""
    cur = list(seqs[0])
    for nxt in seqs[1:]:
        if not nxt: continue
        best = None
        for i in range(len(cur)):
            off = cur[i][0] - nxt[0][0]
            ok = sum(1 for t, _ in nxt if any(abs(t + off - ct) <= 1 for ct, _ in cur))
            if best is None or ok > best[0]: best = (ok, off)
        for t, b in nxt:
            if not any(abs(t + best[1] - ct) <= 2 for ct, _ in cur): cur.append((t + best[1], b + best[1]))
        cur.sort()
    return cur


found = [find_bars(s) for s in shots]
scale = np.median([w for _, w in found if w]) / W_MM
keys = sorted({k for f, _ in found for k in f})
pages = []
for k in keys:      # 왼쪽부터 한 쪽씩
    seqs = [next((v for kk, v in f.items() if abs(kk - k) <= 6), []) for f, _ in found]
    seqs = [s for s in seqs if s]
    if seqs: pages.append(stitch(seqs))
bars = [b for pg in pages for b in pg]
print(f'화소/mm {scale:.3f} · 쪽 {len(pages)} · 띠 {len(bars)}개(부품 {len(parts)}개면 {len(parts) * 2}개여야 한다)')
i, tot = 0, 0.0
for pg in pages:
    for k in range(0, len(pg) - 1, 2):
        if i >= len(parts): break
        (t1, b1), (t2, b2) = pg[k], pg[k + 1]
        h = (t2 - (b1 + 1)) / scale
        r = rh.get(parts[i])
        if r is None:
            print(f'  {parts[i]:<22} 한글 {h:6.2f}  렌더러 값 없음')
        else:
            tot += h - r
            print(f'  {parts[i]:<22} 한글 {h:6.2f}  렌더러 {r:6.2f}  차이 {h - r:+5.2f}' + ('  <<<' if abs(h - r) > 0.6 else ''))
        i += 1
print(f'차이의 합 {tot:+.2f}mm')
