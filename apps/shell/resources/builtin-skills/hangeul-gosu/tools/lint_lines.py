# -*- coding: utf-8 -*-
"""표 안에서 가까이 어긋난 세로선 찾기. 한 표의 서로 다른 줄에 있는 세로선이 0.3~MAX mm 떨어져 있으면 보고한다.
python3 lint_lines.py file.hwpx [MAX=4.0]"""
import sys, zipfile, re
from lxml import etree
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게
HP = '{http://www.hancom.co.kr/hwpml/2011/paragraph}'
f = sys.argv[1]; MAX = float(sys.argv[2]) if len(sys.argv) > 2 else 4.0
root = etree.fromstring(zipfile.ZipFile(f).read('Contents/section0.xml'))
U = 7200 / 25.4      # hwpunit per mm
def text_of(el, n=24):
    t = ''.join(''.join(x.itertext()) for x in el.iter(HP + 't'))
    return re.sub(r'\s+', ' ', t)[:n]
n_bad = 0
for ti, tbl in enumerate(root.iter(HP + 'tbl')):
    cells = []
    for tr in tbl.findall(HP + 'tr'):
        for tc in tr.findall(HP + 'tc'):
            a = tc.find(HP + 'cellAddr'); s = tc.find(HP + 'cellSpan'); z = tc.find(HP + 'cellSz')
            cells.append((int(a.get('rowAddr')), int(a.get('colAddr')), int(s.get('rowSpan')), int(s.get('colSpan')), int(z.get('width')), tc))
    ncol = int(tbl.get('colCnt'))
    x = {0: 0}
    for _ in range(ncol + 2):
        for r, c, rs, cs, w, tc in cells:
            if c in x and (c + cs) not in x: x[c + cs] = x[c] + w
            if (c + cs) in x and c not in x: x[c] = x[c + cs] - w
    rows = {}
    for r, c, rs, cs, w, tc in cells:
        if c not in x or (c + cs) not in x: continue
        for rr in range(r, r + rs):
            rows.setdefault(rr, set()).update([x[c], x[c + cs]])
    seen = set()
    for r1 in sorted(rows):
        for r2 in sorted(rows):
            if r2 <= r1: continue
            for a in rows[r1]:
                for b in rows[r2]:
                    d = abs(a - b) / U
                    if 0.3 < d <= MAX and a not in rows[r2] and b not in rows[r1]:
                        key = (min(a, b), max(a, b))
                        if key in seen: continue
                        seen.add(key)
                        print(f'표{ti} [{text_of(tbl)}] 줄{r1}:{a / U:.1f}mm ↔ 줄{r2}:{b / U:.1f}mm (차 {d:.1f})')
                        n_bad += 1
print('near-miss', n_bad)

# ---- 이웃한 표 사이: 바로 앞뒤 표의 세로선이 0.3~MAX2 mm 어긋난 곳(같은 쪽에서 위아래로 놓인 표의 선이 이어져 보이는지)
MAX2 = float(sys.argv[3]) if len(sys.argv) > 3 else 0
if MAX2:
    info = []
    for ti, tbl in enumerate(root.iter(HP + 'tbl')):
        cells = []
        for tr in tbl.findall(HP + 'tr'):
            for tc in tr.findall(HP + 'tc'):
                a = tc.find(HP + 'cellAddr'); s = tc.find(HP + 'cellSpan'); z = tc.find(HP + 'cellSz')
                cells.append((int(a.get('colAddr')), int(s.get('colSpan')), int(z.get('width'))))
        x = {0: 0}
        for _ in range(int(tbl.get('colCnt')) + 2):
            for c, cs, w in cells:
                if c in x and (c + cs) not in x: x[c + cs] = x[c] + w
                if (c + cs) in x and c not in x: x[c] = x[c + cs] - w
        tot = max(x.values()) / U
        info.append((ti, text_of(tbl, 18), sorted(round(v / U, 1) for v in x.values()), tot))
    full = [t for t in info if t[3] > 170]      # 본문 너비 표만
    for a, b in zip(full, full[1:]):
        for p in a[2][1:-1]:
            for q in b[2][1:-1]:
                if 0.3 < abs(p - q) <= MAX2:
                    print(f'표{a[0]}[{a[1]}] {p} ↔ 표{b[0]}[{b[1]}] {q}')
