# -*- coding: utf-8 -*-
"""쪽 채움 어림(렌더러 없이). ChatGPT·Gemini처럼 렌더러(rhwp)가 없는 곳에서 쪽이 넘치거나 아래가 비는지 미리 알려 준다.

    python3 tools/estimate.py out.hwpx            # 쪽마다 본문 높이에 대한 비율(%)
    python3 tools/estimate.py out.hwpx --quiet    # 넘치거나(104% 넘음, 억지 쪽 나눔 앞은 97% 넘음) 많이 비는(85% 못 됨) 쪽이 있을 때만

- 문단마다 개체(표·그림·도형) 높이나 글줄 수 × 줄 높이를 더해 쪽 높이를 어림한다. 두 단은 높이를 반으로 친다.
- 어림이라 ±7% 안팎 틀린다. 넘친다고 나오면 내용을 줄이거나 다음 쪽으로 옮기고, 마지막 확인은 한글에서 한다.
- 렌더러가 있으면 tools/autofit.py가 정확히 재서 채운다(이 도구는 쓰지 않아도 된다).
"""
import sys, os, re, math, zipfile
from lxml import etree
import utf8io      # 윈도 기본 코드 페이지(cp949)에서도 다른 도구와 UTF-8로 주고받게

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'engine'))
HP = '{http://www.hancom.co.kr/hwpml/2011/paragraph}'
HH = '{http://www.hancom.co.kr/hwpml/2011/head}'
HC = '{http://www.hancom.co.kr/hwpml/2011/core}'
U = 283.465          # HWPUNIT / mm
OBJ = ('tbl', 'pic', 'rect', 'container', 'ellipse', 'polygon', 'line', 'arc', 'curve', 'connectLine')


def _tx(t):
    """글 요소(hp:t)의 글. 안에 든 묶음 빈칸·전각 빈칸·탭은 빈칸, 줄 바꿈은 줄 바꿈으로 친다(그 뒤 글까지 센다)."""
    s = t.text or ''
    for ch in t:
        n = etree.QName(ch).localname
        s += ('\n' if n == 'lineBreak' else ' ' if n in ('nbSpace', 'fwSpace', 'tab') else '') + (ch.tail or '')
    return s


def _width_em(t):
    try:
        from hwpx import Doc
        return Doc.est_mm(Doc.__new__(Doc), t, 10.0) / (10.0 * 0.3528)
    except Exception:
        return sum(0.97 if ord(c) > 0x2E7F else 0.55 for c in t)


def estimate(path):
    z = zipfile.ZipFile(path)
    sec = etree.fromstring(z.read('Contents/section0.xml'))
    head = etree.fromstring(z.read('Contents/header.xml'))
    cp = {c.get('id'): int(c.get('height')) / 100 for c in head.iter(HH + 'charPr')}
    pp = {}
    for p in head.iter(HH + 'paraPr'):
        ls = p.find('.//' + HH + 'lineSpacing')
        m = p.find('.//' + HH + 'margin')
        def mv(tag):
            e = m.find(HC + tag) if m is not None else None
            return int(e.get('value')) / U / 2 if e is not None else 0.0      # 문단 위·아래 간격(hwpunit의 절반 단위)
        pp[p.get('id')] = (int(ls.get('value')) if ls is not None else 160, mv('prev'), mv('next'), mv('left') + mv('right'))
    pg = sec.find('.//' + HP + 'pagePr')
    mg = pg.find(HP + 'margin')
    H = (int(pg.get('height')) - sum(int(mg.get(k)) for k in ('top', 'bottom', 'header', 'footer'))) / U
    Wb = (int(pg.get('width')) - int(mg.get('left')) - int(mg.get('right'))) / U
    pages, kinds, cur, cols, colh, kind = [], [], 0.0, 1, 0.0, ''
    big, chars = [0.0], [0]      # 쪽(억지 쪽 나눔 사이)마다 가장 큰 글자(pt)와 글자 수: 큰 제목에 글이 적은 첫 쪽은 표지
    for p in sec.findall(HP + 'p'):
        if p.get('pageBreak') == '1' and (cur > 0 or colh > 0 or kind):
            pages.append(cur + colh / cols)
            kinds.append(kind)
            cur, colh, kind = 0.0, 0.0, ''
            big.append(0.0); chars.append(0)
        for r in p.iter(HP + 'run'):
            n = sum(len(_tx(t).strip()) for t in r.findall(HP + 't'))
            if n:
                chars[-1] += n
                big[-1] = max(big[-1], cp.get(r.get('charPrIDRef'), 10.0))
        if p.find('.//' + HP + 'tab[@leader="3"]') is not None:
            kind = '차례'
        cp_ = p.find('.//' + HP + 'colPr')
        if cp_ is not None:
            n = int(cp_.get('colCount', 1))
            if n != cols:
                cur += colh / cols
                colh, cols = 0.0, n
        lsp, prev, nxt, lr = pp.get(p.get('paraPrIDRef'), (160, 0, 0, 0))
        objs = [o for r in p.findall(HP + 'run') for o in r if etree.QName(o).localname in OBJ]
        float_ = False
        h = 0.0
        if objs:
            for o in objs:
                pos = o.find(HP + 'pos')
                if pos is not None and pos.get('treatAsChar') == '0' and o.get('textWrap') in ('BEHIND_TEXT', 'IN_FRONT_OF_TEXT'):
                    float_ = True
                    if pos.get('vertRelTo') == 'PAPER' and o.find(HP + 'sz') is not None and int(o.find(HP + 'sz').get('height')) / U > 150:
                        kind = '표지'      # 종이 전체에 깐 그림이 있는 쪽
                    continue
                sz = o.find(HP + 'sz')
                if sz is None:
                    continue
                oh = int(sz.get('height')) / U
                om = o.find(HP + 'outMargin')
                if om is not None:
                    oh += (int(om.get('top')) + int(om.get('bottom'))) / U
                h = max(h, oh)
            if float_ and h == 0:
                continue
        else:
            txt = ''.join(_tx(t) for t in p.iter(HP + 't'))
            sizes = [cp.get(r.get('charPrIDRef'), 10.0) for r in p.findall(HP + 'run')] or [10.0]
            size = max(sizes)
            width = Wb / cols - lr
            lines = sum(max(1, math.ceil((_width_em(seg) if seg.strip() else 0) * size * 0.3528 * 1.02 / max(width, 10)))
                        for seg in txt.split('\n'))      # 줄 바꿈(엔진이 어절 단위로 넣은 것 포함)마다 새 줄에서 다시 센다
            h = lines * size * 0.3528 * lsp / 100
        add = h + prev + nxt
        if cols > 1:
            colh += add
        else:
            cur += add
    pages.append(cur + colh / cols)
    kinds.append(kind)
    if len(kinds) > 1 and kinds[1] == '차례' and not kinds[0]:
        kinds[0] = '표지'      # 차례 앞 쪽은 표지(표지는 위아래가 비어 있어도 된다)
    info = {}
    try:      # 엔진이 저장할 때 함께 쓴 표지·차례 정보(만든 폴더에서 돌릴 때)
        import json
        info = json.load(open(path + '.heads.json', encoding='utf8'))
    except Exception:
        pass
    if len(kinds) > 1 and not kinds[0] and (info.get('cover') or (big[0] >= 20 and chars[0] < 400)):
        kinds[0] = '표지'      # 차례 없는 표지: 큰 제목에 글이 적은 첫 쪽
    if info.get('toc'):
        i = 1 if kinds and kinds[0] == '표지' else 0
        if i < len(kinds) and not kinds[i]: kinds[i] = '차례'
    k = 1.09      # 견본 다섯 종을 렌더러로 잰 값에 맞춘 보정(표 행이 글에 따라 늘어나는 몫)
    return H, [v * k for v in pages], kinds


def flow(path):
    """쪽 나눔과 넘침을 따라 쪽을 나눈 어림(쪽 나눔을 풀 때 쓴다). 쪽마다 {'fill': 본문 높이에 대한 비율, 'top': 쪽 첫 글(억지 쪽 나눔으로
    시작한 쪽만), 'forced': 억지 쪽 나눔으로 시작했나, 'kind': 표지·차례}."""
    z = zipfile.ZipFile(path)
    sec = etree.fromstring(z.read('Contents/section0.xml'))
    H, segs, kinds = estimate(path)
    tops, k = [], 0
    for p in sec.findall(HP + 'p'):      # 억지 쪽 나눔마다 그 쪽 첫 글
        if p.get('pageBreak') == '1' or not tops:
            if p.get('pageBreak') == '1' and len(tops) >= len(segs): break
            tops.append(None)
        if tops[-1] is None:
            t = re.sub(r'\s', '', ''.join(_tx(x) for x in p.iter(HP + 't')))
            if t: tops[-1] = t[:30]
    out = []
    for i, (h, kd) in enumerate(zip(segs, kinds)):
        first = True
        while True:      # 한 쪽에 넘치는 몫은 다음 쪽으로(이어 쓰기)
            part = min(h, H) if h > H * 1.02 else h
            out.append({'fill': part / H, 'top': (tops[i] if i < len(tops) else None) if first else None, 'forced': first and i > 0, 'kind': kd if first else ''})
            h -= part; first = False
            if h <= H * 0.02: break
    return H, out


def main():
    a = sys.argv[1:]
    if not a or a[0] in ('-h', '--help'):
        sys.exit(__doc__)
    H, pages, kinds = estimate(a[0])
    try:      # 활동마다 새 쪽에서 시작하는 학습지(엔진의 step_head·key_title): 쪽 아래가 비는 것은 쓰는 자리라 알리지 않는다
        import json
        loose = bool(json.load(open(a[0] + '.heads.json', encoding='utf8')).get('loose'))
    except Exception:
        loose = False
    out = []
    flag = False
    for i, (v, kd) in enumerate(zip(pages, kinds), 1):
        r = v / H * 100
        if kd:
            out.append(f'{i}쪽 {kd}')
            continue
        note = ''
        if r > 104:
            note, flag = '(넘칠 수 있음)', True
        elif r >= 97 and i < len(pages):
            note, flag = '(넘칠 수 있음: 다음 쪽이 억지 쪽 나눔이라 넘치면 그 쪽이 거의 빈다)', True
        elif loose and r < 97:
            pass
        elif r < 75 and i < len(pages):
            note, flag = '(많이 빔)', True      # 다음 쪽이 억지로 나뉜 쪽: 쪽 나눔을 빼거나 내용을 더한다
        elif r < 85 and i < len(pages):
            note, flag = '(아래가 빔)', True
        out.append(f'{i}쪽 {r:.0f}%{note}')
    if '--quiet' in a and not flag:
        return
    print(f'쪽 어림(렌더러 없이, ±7%): ' + ', '.join(out) + ('  → 넘치는 쪽은 내용을 줄이거나 옮기고, 한글에서 확인하세요' if flag else ''))


if __name__ == '__main__':
    utf8io.stdio()
    main()
