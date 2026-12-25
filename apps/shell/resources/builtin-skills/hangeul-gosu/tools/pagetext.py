# -*- coding: utf-8 -*-
"""렌더러가 만든 쪽 그림(svg)에서 쪽별 정보를 읽는다. autofit.py와 toc.py가 함께 쓴다.
머리말·쪽 번호처럼 본문 영역 밖에 있는 글은 빼고 읽는다(머리말의 낱말을 제목으로 잘못 찾지 않게)."""
import os, re, glob, zipfile
import svgtext
PX = 3.7795      # 1mm = 3.7795px(96dpi)
U = 283.465      # 1mm = 283.465 hwpunit
CAPTION_BIAS = 1.5   # 표 캡션 하나마다 렌더러가 한글보다 더 잡는 높이(mm). 한글 2022에서 1.5~1.7mm로 쟀다(refs/calibration.md)
NOTE_EXTRA = 1.0 # 각주가 있는 쪽에서 더 비워 두는 높이(mm). 한글 2022에서 각주 구분선의 자리가 렌더러와 0.5mm쯤 달라 여유를 둔다


def body_area(hwpx):
    """쪽 설정에서 본문 영역의 위·아래·왼쪽(mm)과 각주 구분선 위 간격(mm)을 읽는다."""
    s = zipfile.ZipFile(hwpx).read('Contents/section0.xml').decode('utf8')
    h = int(re.search(r'<hp:pagePr[^>]*height="(\d+)"', s).group(1))
    m = re.search(r'<hp:margin[^>]*/>', s).group(0)
    g = lambda k: int(re.search(k + r'="(\d+)"', m).group(1))
    a = re.search(r'<hp:footNotePr.*?aboveLine="(\d+)"', s, re.S)
    return (g('top') + g('header')) / U, (h - g('bottom') - g('footer')) / U, g('left') / U, (int(a.group(1)) / U if a else 3.0)


def page_infos(hwpx, d):
    """쪽마다 dict를 돌려준다.
    bottom: 내용이 끝나는 높이(mm, 본문 위에서부터)   text: 본문 글(빈칸 없음)   top: 본문 맨 위 50mm 안의 글
    note: 각주가 있으면 (각주 구분선 위 내용 높이, 채울 수 있는 높이), 없으면 None"""
    top, bot, left, above = body_area(hwpx)
    T, B, LEFT = top * PX, bot * PX, left * PX
    res = []
    for f in sorted(glob.glob(os.path.join(d, 'r*.svg'))):
        s = open(f, encoding='utf8').read(); body = s[s.find('</defs>'):]
        sep = None      # 각주 구분선: 왼쪽 여백에서 시작하는 40~61mm 가로선 가운데 가장 아래 것(그 아래에 글이 있어야 한다)
        for m in re.finditer(r'<line[^>]* x1="([0-9.]+)" y1="([0-9.]+)" x2="([0-9.]+)" y2="([0-9.]+)"', body):
            x1, y1, x2, y2 = (float(v) for v in m.groups())
            if abs(y1 - y2) < 0.1 and abs(x1 - LEFT) < 2 and 150 < x2 - x1 < 232 and T + (B - T) * 0.3 < y1 < B:
                sep = max(sep or 0, y1)
        ch = [(y, c) for _x, y, _fs, c in svgtext.chars(s) if T - 1 <= y <= B + 2]
        if sep and not any(y > sep for y, _ in ch): sep = None
        bott = bott_a = 0
        for y, _ in ch:
            if y < B: bott = max(bott, y + 2)
            if sep and y < sep - 1: bott_a = max(bott_a, y + 2)
        ends = []      # 글자 말고 그려진 것들의 아래 끝: 칸 바탕·그림, 표 선(글 아래에 빈 자리가 있는 칸은 선이 글보다 아래에 있다), 도형
        for m in re.finditer(r'<(?:rect|image)[^>]* y="([0-9.]+)"[^>]* height="([0-9.]+)"', body):
            if T <= float(m.group(1)): ends.append(float(m.group(1)) + float(m.group(2)))
        for m in re.finditer(r'<line[^>]* x1="([0-9.]+)" y1="([0-9.]+)" x2="([0-9.]+)" y2="([0-9.]+)"', body):
            if T <= min(float(m.group(2)), float(m.group(4))): ends.append(max(float(m.group(2)), float(m.group(4))))
        for m in re.finditer(r'<path[^>]* d="([^"]+)"', body):
            ys = [float(v) for v in re.findall(r'[ML]\s*[0-9.\-]+[ ,]([0-9.\-]+)', m.group(1))]
            if ys and T <= min(ys): ends.append(max(ys))
        for m in re.finditer(r'<(?:ellipse|circle)[^>]* cy="([0-9.]+)"[^>]* r[y]?="([0-9.]+)"', body):
            if T <= float(m.group(1)): ends.append(float(m.group(1)) + float(m.group(2)))
        for e in ends:
            if e <= B + 1: bott = max(bott, e)
            if sep and e < sep - 1: bott_a = max(bott_a, e)
        res.append({'bottom': round((bott - T) / PX, 1),
                    'text': re.sub(r'\s', '', ''.join(c for _y, c in ch)),
                    'top': re.sub(r'\s', '', ''.join(c for y, c in ch if y <= T + 50 * PX)),
                    'note': (round((bott_a - T) / PX, 1), round((sep - T) / PX - above - NOTE_EXTRA, 1)) if sep else None})
    return res, round(bot - top, 1)


def walk(texts, titles, start):
    """제목을 차례대로 쪽에서 찾는다(한 쪽 안에서도 앞에서 찾은 자리 뒤부터). 돌려주는 값: 제목별 쪽(0부터, 못 찾으면 None), 못 찾은 제목."""
    res, miss, p, pos = [], [], start, 0
    for t in titles:
        q, at = p, pos
        while q < len(texts):
            k = texts[q].find(t, at)
            if k < 0 and q == p and at:      # 같은 쪽 안에서는 글 순서가 그림 순서와 다를 수 있다(도형으로 그린 장 제목 등)
                k = texts[q].find(t)
            if k >= 0:
                p, pos = q, k + len(t); res.append(q); break
            q += 1; at = 0
        else:
            res.append(None); miss.append(t)
    return res, miss


def toc_span(texts, heads):
    """차례가 차지한 쪽 (처음, 끝)(0부터). 차례를 찾지 못하면 None."""
    titles = [re.sub(r'\s', '', h[2]) for h in heads]
    if not titles: return None
    first, _ = walk(texts, titles[:1], 0)
    if first[0] is None: return None
    inside, _ = walk(texts, titles, first[0])
    return first[0], max(x for x in inside if x is not None)
