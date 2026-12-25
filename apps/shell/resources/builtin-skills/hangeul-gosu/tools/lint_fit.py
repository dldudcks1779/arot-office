# -*- coding: utf-8 -*-
"""도형 안 글 넘침 점검: 글이 든 도형(사각형·알약·원·다각형)마다 글이 도형 안에 드는지 넉넉하게 어림한다.
한글은 도형 안 글이 도형보다 길면 도형 밖으로 삐져나오게 그리고(잘리거나 다른 요소를 가린다), 렌더러와 한글은 글자 폭이 조금 다르다.
그래서 글자 폭을 넉넉하게(실제보다 조금 넓게) 잡고 다음을 본다.
  1) 낱말 하나가 도형 안쪽 너비보다 넓다(한글이 낱말 가운데서 글자 단위로 꺾는다)
  2) 줄 수 × 줄 높이가 도형 안쪽 높이보다 크다(글이 도형 위아래로 삐져나온다)
  3) 원 안 글: 글 덩어리의 위아래 끝에서 원의 폭이 줄보다 좁다(글이 원 선을 넘는다)
  4) 작은 원·네모 안의 기호 한 글자('+', '→' 등): 글꼴의 기준선 때문에 가운데서 어긋나 보인다(막대·삼각형 도형으로 그린다)
python3 lint_fit.py file.hwpx [--margin 1.0]"""
import os, sys, re, zipfile, math
from lxml import etree
import utf8io      # 윈도 기본 코드 페이지(cp949)에서도 다른 도구와 UTF-8로 주고받게

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'engine'))
from hwpx import Doc      # noqa: E402

NS = {'hp': 'http://www.hancom.co.kr/hwpml/2011/paragraph', 'hh': 'http://www.hancom.co.kr/hwpml/2011/head',
      'hc': 'http://www.hancom.co.kr/hwpml/2011/core'}
HP = '{%s}' % NS['hp']
U = 283.465
SAFE = 1.0      # 엔진 어림(한글 낱자 0.97em)은 한컴 윤고딕·함초롬의 실제 폭(0.88~0.95em)보다 넓다: 그 차이가 곧 여유다


class _E:      # 엔진의 글자 폭 어림을 그대로 쓴다(글꼴 보정 없이: 보정보다 넓게 잡아야 넘침을 놓치지 않는다)
    _CW = Doc._CW
    est_mm = Doc.est_mm


E = _E()


def header(z):
    h = etree.fromstring(z.read('Contents/header.xml'))
    cp = {}
    for c in h.iter('{%s}charPr' % NS['hh']):
        r = c.find('hh:ratio', NS)
        sp = c.find('hh:spacing', NS)
        cp[c.get('id')] = (int(c.get('height', '1000')) / 100.0, int(r.get('hangul', '100')) if r is not None else 100,
                           int(sp.get('hangul', '0')) if sp is not None else 0, c.find('hh:bold', NS) is not None)
    pp = {}
    for p in h.iter('{%s}paraPr' % NS['hh']):
        case = p.find('hp:switch/hp:case', NS)
        src = case if case is not None else p
        ls = src.find('.//hh:lineSpacing', NS)
        mg = src.find('.//hh:margin', NS)
        g = lambda k: int(mg.find('hc:' + k, NS).get('value', '0')) / U if (mg is not None and mg.find('hc:' + k, NS) is not None) else 0.0
        bs = p.find('hh:breakSetting', NS)
        pp[p.get('id')] = (int(ls.get('value', '160')) if ls is not None and ls.get('type', 'PERCENT') == 'PERCENT' else 160,
                           g('prev'), g('next'), g('left') + g('right'), (bs.get('breakNonLatinWord') if bs is not None else 'KEEP_WORD') == 'BREAK_WORD')
    return cp, pp


def runs(p):
    """문단 안 (글, 글자 모양) 토막. 줄 바꿈은 '\n'."""
    out = []
    for r in p.findall('hp:run', NS):
        cid = r.get('charPrIDRef')
        for t in r.findall('hp:t', NS):
            s = t.text or ''
            for ch in t:
                tag = ch.tag.split('}')[-1]
                s += {'lineBreak': '\n', 'nbSpace': ' ', 'tab': '\t', 'fwSpace': ' '}.get(tag, '')
                s += ch.tail or ''
            out.append((s, cid))
    return out


def para_lines(p, inner_w, cp, pp):
    """문단의 줄 수와 높이(mm). 낱말이 칸보다 넓으면 그 낱말도 돌려준다."""
    pid = p.get('paraPrIDRef')
    lsp, prev, nxt, lr, word_unit = pp.get(pid, (160, 0, 0, 0, False))
    w_cap = max(inner_w - lr, 0.5)
    toks = []      # (폭, 크기, 띄어쓰기 앞인가, 글)
    for s, cid in runs(p):
        size, ratio, spc, bold = cp.get(cid, (10.0, 100, 0, False))
        k = SAFE * (1.02 if bold else 1.0) * (1 + spc / 100.0 * 0.5)
        for part in re.split(r'(\n| )', s):
            if part == '':
                continue
            if part == '\n':
                toks.append((0.0, size, 'br', part))
            elif part == ' ':
                toks.append((E.est_mm(' ', size, ratio) * k, size, 'sp', part))
            else:      # 탭(내어쓰기 기호 뒤)은 다음 탭 자리까지: 3mm 안팎
                toks.append((E.est_mm(part.replace('\t', ''), size, ratio) * k + part.count('\t') * 3.0, size, 'w', part))
    if not toks:
        return 1, 0.0, None, 0.0
    # 띄어쓰기 없이 붙은 토막(글자 모양만 다른 토막)은 한 낱말로 묶는다
    words, cur = [], None
    for w, size, kind, t in toks:
        if kind == 'w':
            if cur is None:
                cur = [w, size, t]
            else:
                cur[0] += w; cur[1] = max(cur[1], size); cur[2] += t
        else:
            if cur is not None:
                words.append(tuple(cur)); cur = None
            words.append((w, size, kind))
    if cur is not None:
        words.append(tuple(cur))
    lines, lw, lmax, sizes, too_wide, widest = 1, 0.0, 0.0, [], None, 0.0
    line_size = 0.0
    hs = []
    for it in words:
        if it[2] == 'br':
            hs.append(line_size or it[1]); lines += 1; lw = 0.0; line_size = 0.0
            continue
        if it[2] == 'sp':
            lw += it[0]
            continue
        w, size, t = it
        widest = max(widest, w)
        if w > w_cap + 0.05 and too_wide is None:
            too_wide = (t, round(w, 1), round(w_cap, 1))
        if lw > 0 and lw + w > w_cap + 0.05:
            hs.append(line_size); lines += 1; lw = 0.0; line_size = 0.0
            lw_ = w
            if w > w_cap and not word_unit:
                pass
            lw = lw_
        else:
            lw += w
        line_size = max(line_size, size)
        if w > w_cap + 0.05:      # 칸보다 넓은 낱말: 한글이 글자 단위로 꺾는다(그만큼 줄이 늘어난다)
            extra = int(w // max(w_cap, 0.5))
            hs.extend([size] * extra); lines += extra; lw = w - extra * w_cap
    hs.append(line_size or (words[-1][1] if words else 10.0))
    # 마지막 줄의 줄 간격 몫(글자 아래 빈 띠)은 글자가 차지하지 않는다: 눈에 보이는 글 높이에서 뺀다
    height = sum(s * 0.3528 * lsp / 100.0 for s in hs) - hs[-1] * 0.3528 * max(lsp - 100, 0) / 100.0 + prev + nxt
    return lines, height, too_wide, widest


def main(path, slack=0.6):
    z = zipfile.ZipFile(path)
    cp, pp = header(z)
    bad, warn = [], []
    secs = sorted(n for n in z.namelist() if re.match(r'Contents/section\d+\.xml$', n))
    for sn in secs:
        x = etree.fromstring(z.read(sn))
        for shp in x.iter():
            tag = shp.tag.split('}')[-1]
            if tag not in ('rect', 'ellipse', 'polygon'):
                continue
            dt = shp.find('hp:drawText', NS)
            if dt is None:
                continue
            sl = dt.find('hp:subList', NS)
            ps = sl.findall('hp:p', NS) if sl is not None else []
            txt = ''.join(''.join(s for s, _ in runs(p)) for p in ps).strip()
            if not txt:
                continue
            sz = shp.find('hp:curSz', NS)
            if sz is None or int(sz.get('width', '0')) == 0:
                sz = shp.find('hp:sz', NS)
            W, H = int(sz.get('width')) / U, int(sz.get('height')) / U
            tm = dt.find('hp:textMargin', NS)
            ml, mr, mt, mb = ((int(tm.get(k, '0')) / U for k in ('left', 'right', 'top', 'bottom')) if tm is not None else (0, 0, 0, 0))
            iw, ih = max(W - ml - mr, 0.1), max(H - mt - mb, 0.1)
            tot_h, maxw, tw, strict_extra = 0.0, 0.0, None, 0.0
            for p in ps:
                n, h, too, widest = para_lines(p, iw, cp, pp)
                tot_h += h
                if p is ps[-1]:      # 둥근 도형: 마지막 줄의 줄 간격 몫
                    pid = p.get('paraPrIDRef'); lsp = pp.get(pid, (160,))[0]
                    sz_ = max((cp.get(c, (10.0,))[0] for _, c in runs(p)), default=10.0)
                    strict_extra = sz_ * 0.3528 * max(lsp - 100, 0) / 100.0
                maxw = max(maxw, widest)
                tw = tw or too
            name = repr(txt.replace('\n', ' ')[:16])
            if len(txt.strip()) == 1 and txt.strip() in '+×−-→←↑↓▶◀▲▼' and W < 12.0:
                # 작은 원·네모 안의 기호 한 글자는 글꼴의 기준선·폭 때문에 가운데서 어긋난다: 도형(막대·삼각형)으로 그린다
                bad.append(f'  기호 글자를 도형 가운데에 둠(어긋나 보임): {name} 도형 {W:.1f}×{H:.1f}mm, 글자 대신 도형으로 그린다')
                continue
            if tw:
                bad.append(f'  낱말이 도형보다 넓음: {name} 낱말 {tw[0]!r} {tw[1]}mm > 안쪽 {tw[2]}mm')
            elif tot_h + (strict_extra if (rounded := (tag == 'ellipse' or int(shp.get('ratio', '0') or 0) >= 30)) else 0.0) > ih + (0.2 if rounded else slack):
                # 알약·원은 모서리가 둥글어 글이 안쪽 높이에 꽉 차면 둥근 끝을 넘는다: 마지막 줄 간격 몫까지 넣어 넉넉히 본다
                bad.append(f'  도형 밖으로 넘칠 글: {name} 글 높이 {tot_h:.1f}mm > 안쪽 {ih:.1f}mm (도형 {W:.1f}×{H:.1f})')
            elif tag == 'ellipse' and tot_h > 0:      # 원: 글 덩어리 위아래 끝에서 원의 폭
                half = min(tot_h / 2, ih / 2)
                avail = iw * math.sqrt(max(1 - (half / (ih / 2 + 1e-9)) ** 2, 0)) if ih > 0 else iw
                if maxw > avail + 1.0 and len(ps) * 1 and tot_h > ih * 0.55:
                    warn.append(f'  원 선에 닿을 글: {name} 줄 {maxw:.1f}mm, 글 끝 자리의 원 폭 {avail:.1f}mm')
    for s in bad:
        print(s)
    for s in warn:
        print(s)
    print('넘칠 수 있는 도형 글', len(bad), '· 원 선에 닿을 글', len(warn))
    return len(bad)


if __name__ == '__main__':
    utf8io.stdio()
    a = [x for x in sys.argv[1:] if not x.startswith('--')]
    sl = 0.6
    if '--margin' in sys.argv:
        sl = float(sys.argv[sys.argv.index('--margin') + 1])
    n = main(a[0], sl)
    print('OK' if not n else 'FAIL')
    sys.exit(0)
