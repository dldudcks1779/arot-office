# -*- coding: utf-8 -*-
"""hwpx 구조 점검: 한글에서 어긋나는 것으로 확인된 구조가 남아 있는지 본다.
1) 표 안의 표  2) 폭 6mm 미만 칸의 글자  3) 칸 안쪽 너비보다 넓은 그림  4) 색 꼬리표 바로 뒤의 탭
5) 시작하는 칸이 없는 표 줄(한글이 '파일을 읽거나 저장하는데 오류'로 파일을 열지 못한다)
6) 좌우 여백이 칸 너비보다 넓은 칸(한글이 칸을 넓혀 표가 오른쪽 끝선을 넘는다)
7) 묶음 도형 안에서 글이 든 도형끼리 겹치거나 묶음 밖으로 나간 것(글이 서로 가린다)
8) 도형(사각형·알약·원·말풍선) 안 글이 도형보다 커서 밖으로 삐져나올 것(lint_fit.py, 글자 폭을 넉넉하게 어림)
python3 lint_hwpx.py file.hwpx"""
import sys, zipfile, re
from lxml import etree
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게

def _tx(t):
    """글 요소(hp:t)의 글. 안에 든 묶음 빈칸·탭은 빈칸, 줄 바꿈은 줄 바꿈으로(그 뒤 글까지)."""
    s = t.text or ''
    for ch in t:
        n = ch.tag.split('}')[-1] if isinstance(ch.tag, str) else ''
        s += ('\n' if n == 'lineBreak' else ' ' if n in ('nbSpace', 'fwSpace', 'tab') else '') + (ch.tail or '')
    return s

z = zipfile.ZipFile(sys.argv[1])
x = etree.fromstring(z.read('Contents/section0.xml'))
ns = {'hp': 'http://www.hancom.co.kr/hwpml/2011/paragraph'}
hdr = z.read('Contents/header.xml').decode('utf-8')
shade = {m.group(1) for m in re.finditer(r'<hh:charPr id="(\d+)"[^>]*shadeColor="(?!none)[^"]*"', hdr)}
U = 283.465
bad = 0
tbls = x.findall('.//hp:tbl', ns)
nested = [t for t in tbls if any(a.tag.endswith('}tc') for a in t.iterancestors())]
print('표', len(tbls), '표 안의 표', len(nested)); bad += len(nested)
narrow = wide = 0
for tc in x.findall('.//hp:tc', ns):
    w = int(tc.find('hp:cellSz', ns).get('width')) / U
    m = tc.find('hp:cellMargin', ns)
    inner = w - (int(m.get('left')) + int(m.get('right'))) / U
    txt = ''.join(_tx(t) for t in tc.findall('.//hp:t', ns)).strip()
    if w < 6.0 and txt:
        narrow += 1; print('  좁은 칸 글자:', round(w, 1), repr(txt[:12]))
    for pic in tc.findall('.//hp:pic', ns):
        pw = int(pic.find('hp:sz', ns).get('width')) / U
        if pw > inner + 0.05:
            wide += 1; print('  칸보다 넓은 그림:', round(pw, 2), '>', round(inner, 2))
print('좁은 칸 글자', narrow, '칸보다 넓은 그림', wide); bad += narrow + wide
tabs = 0
for p in x.findall('.//hp:p', ns):
    runs = p.findall('hp:run', ns)
    for a, b in zip(runs, runs[1:]):
        if a.get('charPrIDRef') in shade and b.find('hp:t/hp:tab', ns) is not None:
            tabs += 1
print('색 꼬리표 뒤 탭', tabs); bad += tabs
emptyr = 0
for t in tbls:
    for tr in t.findall('hp:tr', ns):
        if tr.find('hp:tc', ns) is None:
            emptyr += 1
    if int(t.get('rowCnt', '0')) != len(t.findall('hp:tr', ns)):
        emptyr += 1; print('  표 줄 수가 rowCnt와 다름:', t.get('rowCnt'), len(t.findall('hp:tr', ns)))
print('칸 없는 표 줄', emptyr); bad += emptyr
tightm = 0
for tc in x.findall('.//hp:tc', ns):
    w = int(tc.find('hp:cellSz', ns).get('width')) / U
    m = tc.find('hp:cellMargin', ns)
    if (int(m.get('left')) + int(m.get('right'))) / U > w - 0.5:
        tightm += 1
print('여백보다 좁은 칸', tightm); bad += tightm
clash = 0
TXT = ('rect', 'ellipse', 'polygon')
for g in x.iter('{http://www.hancom.co.kr/hwpml/2011/paragraph}container'):
    if g.get('groupLevel', '0') != '0':
        continue
    gw = int(g.find('hp:curSz', ns).get('width')) / U
    gh = int(g.find('hp:curSz', ns).get('height')) / U
    boxes = []
    for ch in g:
        tag = ch.tag.split('}')[-1]
        if tag not in TXT:
            continue
        txt = ''.join(_tx(t) for t in ch.findall('.//hp:t', ns)).strip()
        if not txt:
            continue
        o, sz = ch.find('hp:offset', ns), ch.find('hp:curSz', ns)
        bx, by = int(o.get('x')) / U, int(o.get('y')) / U
        bw, bh = int(sz.get('width')) / U, int(sz.get('height')) / U
        tm = ch.find('.//hp:textMargin', ns)      # 글이 놓이는 자리는 도형에서 글 여백을 뺀 곳
        if tm is not None:
            ml, mr, mt, mb = (int(tm.get(k, '0')) / U for k in ('left', 'right', 'top', 'bottom'))
            bx, by, bw, bh = bx + ml, by + mt, max(bw - ml - mr, 0.1), max(bh - mt - mb, 0.1)
        boxes.append((bx, by, bw, bh, txt[:10]))
        if bx < -0.6 or by < -0.6 or bx + bw > gw + 0.6 or by + bh > gh + 0.6:
            clash += 1; print('  묶음 밖으로 나간 글:', repr(txt[:12]), round(bx, 1), round(by, 1), round(bw, 1), round(bh, 1), '/', round(gw, 1), round(gh, 1))
    for i in range(len(boxes)):
        for j in range(i + 1, len(boxes)):
            a, b_ = boxes[i], boxes[j]
            ix = min(a[0] + a[2], b_[0] + b_[2]) - max(a[0], b_[0])
            iy = min(a[1] + a[3], b_[1] + b_[3]) - max(a[1], b_[1])
            if ix > 0.8 and iy > 0.8:
                small = min(a[2] * a[3], b_[2] * b_[3])
                inner = (a[0] <= b_[0] and a[1] <= b_[1] and a[0] + a[2] >= b_[0] + b_[2] and a[1] + a[3] >= b_[1] + b_[3]) or \
                        (b_[0] <= a[0] and b_[1] <= a[1] and b_[0] + b_[2] >= a[0] + a[2] and b_[1] + b_[3] >= a[1] + a[3])
                if ix * iy > 0.08 * small and not inner:
                    clash += 1; print('  서로 겹친 글 도형:', repr(a[4]), repr(b_[4]), round(ix, 1), 'x', round(iy, 1), 'mm')
print('겹친 글 도형', clash); bad += clash
# 도형 안 글의 세로 자리: 글이 든 도형(원·다각형·사각형)은 가운데 맞춤이어야 한다. 위쪽에 붙으면 원 안 이름이 원 위로 쏠린다.
# 표지의 날짜·기관 이름처럼 일부러 아래에 붙인 것(BOTTOM)은 그대로 둔다.
top = 0
for shp in x.iter():      # 원·다각형 안 글, 사각형 안 한 문단 글(이름표)만 본다. 여러 줄 목록을 담은 카드는 위에서 시작해도 된다
    tag = shp.tag.split('}')[-1]
    if tag not in ('rect', 'ellipse', 'polygon'):
        continue
    dt = shp.find('hp:drawText', ns)
    if dt is None:
        continue
    sl = dt.find('hp:subList', ns)
    txt = ''.join(_tx(t) for t in dt.findall('.//hp:t', ns)).strip()
    nps = len(dt.findall('.//hp:p', ns))
    if txt and sl is not None and sl.get('vertAlign', 'TOP') == 'TOP' and (tag != 'rect' or nps <= 1):
        top += 1; print('  위쪽에 붙은 도형 글:', repr(txt[:14]))
print('위쪽에 붙은 도형 글', top); bad += top
import os as _os
sys.path.insert(0, _os.path.dirname(_os.path.abspath(__file__)))
import lint_fit      # noqa: E402
bad += lint_fit.main(sys.argv[1])
print('OK' if not bad else 'FAIL')
