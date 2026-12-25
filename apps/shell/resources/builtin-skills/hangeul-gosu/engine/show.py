# -*- coding: utf-8 -*-
"""과제·영역 색으로 나눈 도식들(Book이 물려받는다). 모두 한글 도형과 표라 받은 사람이 글자와 색을 고칠 수 있다.

학습한 계획서·보고서 47편에서 사람이 자주 쓰고 읽기 좋았던 꼴을 골랐다.
- pillars: 주제 띠 → 과제 기둥(큰 번호 원, 색 테 카드, 색 화살표, 결과 칸) → 성과 띠
- swot(style='petal'): 가운데로 모이는 꽃잎 네 장(큰 글자 S·W·O·T) + 색 머리 전략 칸
- chevrons: 화살 띠(옅은 색에서 짙은 색으로, 아이콘) + 띠 아래 항목
- venn: 겹친 원 두세 개(반투명) + 가운데 이름
- radial: 가운데 원을 둘러싼 영역 원(3~8개). 설명이 있으면 가운데 원 + 양옆 카드
- voices: 아이콘 얼굴 + 말풍선(설문·면담에서 들은 말)
- logo: 낱자마다 과제 색을 입힌 프로그램 이름(줄 안 표기)
- keyline: ★ 핵심 문장 띠
"""
import math
import re
from xml.sax.saxutils import escape as _xesc
from hwpx import Cell
import shapes as S
from art import tint, shade, mix, ink_on


def _need(x, what, lo=1):
    if not x or len(x) < lo:
        raise ValueError(f'{what}: 항목이 {lo}개 이상 있어야 합니다')
    return x


class Show:
    # ------------------------------------------------------------------ 색
    def series(self, i):
        """i번째 과제·영역 색. 팔레트(4색)를 넘으면 두 칸 건너 색끼리 섞은 색을 이어 써서 이웃한 조각이 같은 색이 되지 않게 한다."""
        if not self._mh():
            return self.C['accent']
        P = self.P
        m = len(P)
        if i < m or m < 3:
            return P[i % m]
        from art import deepen
        j = i - m
        return deepen(mix(P[j % m], P[(j + 2) % m], 0.5))

    def color_keys(self, keys):
        """낱말마다 과제 색을 문서 전체에 고정한다: b.color_keys({'실습': 0, '고용': 1, '정착': 2, '멘토': 3}).
        이름에 그 낱말이 든 단계·카드·일정 줄·예산 막대·결합 모형 칸·깔때기 막대는 쪽이 바뀌어도 같은 색이고, 맞는 낱말이 없는 칸은
        차분한 회청색이 된다. 로고(b.logo)의 낱자 색도 같은 차례라, 로고가 문서의 색 범례가 된다(색의 뜻이 쪽마다 흔들리지 않게)."""
        self._ckeys = [(str(k), int(v)) for k, v in keys.items()]

    def _kcol(self, name, i, neutral=None):
        """색 열쇠가 있으면 이름에 든 낱말의 색(맞는 낱말이 없으면 neutral 또는 회청색), 열쇠가 없으면 i번째 과제 색."""
        keys = getattr(self, '_ckeys', None)
        if not keys:
            return self.series(i)
        txt = str(name)
        for k, v in sorted(keys, key=lambda kv: -len(kv[0])):      # 긴 낱말을 먼저 본다
            if k in txt:
                return self.series(v)
        return neutral or self._slate()

    def _slate(self, k=0.0):
        """뜻이 없는 칸의 회청색(먹색을 옅게). k가 클수록 옅다."""
        return tint(mix(self.C['ink'], '#7F8B99', 0.55), k)

    def _logo_tiles(self, word, words=None, ts=9.0, x0=0.0, y0=0.0, size=None, on_dark=False, float_=False, rel='PAPER'):
        """영문 로고의 낱자마다 과제 색 네모(흰 굵은 글자)를 나란히 세운다. words가 있으면 네모 아래에 낱자의 뜻을 단다(로고가 곧 색 범례).
        한글 도형이라 글자·색을 고칠 수 있다. float_=True면 종이 기준으로 띄운다(표지). (도형 XML 목록, 너비, 높이)를 돌려준다."""
        d, F, G = self.D, self.F, self.G
        size = size or self.Z['table']
        tg = ts * 0.12
        wl = (self._lh(size - 0.4, 110) + 0.4) if words else 0.0
        out = []
        letters = [ch for ch in word if ch.isalpha()]
        for k_, ch in enumerate(letters):
            col_ = self.series(k_)
            x, y = x0 + k_ * (ts + tg), y0
            pos = ({'float_': {'x': x, 'y': y, 'rel': rel, 'wrap': 'IN_FRONT_OF_TEXT'}} if float_ else {'at': (x, y), 'level': 1})
            lp = d.p(ch.upper(), pp=d.pp(align='CENTER', line=100), size=ts * 2.05, bold=True, color='#FFFFFF', font=F['display'])
            out.append(G.el('rect', ts, ts, text=lp, fill=col_, line=('SOLID', 0.5, tint(col_, 0.35)), round_=14, margin=(0, 0, 0, 0), valign='CENTER', **pos))
            if words and k_ < len(words):
                wc = tint(col_, 0.45) if on_dark else shade(col_, 0.1)
                wp = d.p(words[k_], pp=d.pp(align='CENTER', line=110), size=size - 0.4, bold=True, color=wc, font=F['head'])
                p2 = ({'float_': {'x': x - tg / 2, 'y': y + ts + 0.8, 'rel': rel, 'wrap': 'IN_FRONT_OF_TEXT'}} if float_ else {'at': (x - tg / 2, y + ts + 0.8), 'level': 1})
                out.append(G.el('rect', ts + tg, wl, text=wp, fill=None, line=S.NOLINE, margin=(0, 0, 0, 0), valign='CENTER', **p2))
        n = len(letters)
        return out, n * ts + (n - 1) * tg, ts + ((0.8 + wl) if words else 0.0)

    def _icon_el(self, name, d_, col, x, y, glyph=None, bg=True):
        """도식 안 아이콘(한글 도형을 아이콘 그림으로 채운 것): bg=True면 색 원 위 흰 선 아이콘, False면 색 선 아이콘만."""
        img = self.A.icon(name, color=glyph or ('#FFFFFF' if bg else col), size=d_, bg=col if bg else None, shape='circle', stroke=2.0)
        return self.G.el('rect', d_, d_, fill=None, img=img, line=S.NOLINE, at=(x, y), level=1)

    def _hub_text(self, center, dia, size, grow=6.0, color='#FFFFFF', font=None):
        """여러 요소가 모이는 가운데 원의 이름: 원 안에 드는 한 가장 크게, 가장 굵은 제목 글꼴로(둘레 요소보다 먼저 읽히게)."""
        d, F = self.D, self.F
        s_ = size + grow
        while s_ > size + 1.0:
            t = center if '↵' in center else self._balance(center, dia * 0.64, s_)
            lines = t.split('↵')
            if all(d.est_mm(x, s_) * 1.04 <= dia * 0.66 for x in lines) and len(lines) * self._lh(s_, 112) <= dia * 0.6:
                break
            s_ -= 0.5
        else:
            t = center if '↵' in center else self._balance(center, dia * 0.64, s_)
        return d.p(t, pp=d.pp(align='CENTER', line=112, keep_word=True), size=s_, bold=True, color=color, font=font or F['display'])

    def logo(self, text, parts=None, bold=True, color=None):
        """프로그램 이름을 낱자(또는 parts로 나눈 조각)마다 과제 색으로. 줄 안 표기를 돌려준다: b.para(b.logo('READ') + ' 모형은 …')"""
        segs = parts or list(text)
        out, k = [], 0
        for s in segs:
            if not s.strip() or not s.isalnum():
                out.append(s)
                continue
            col = color or shade(self.series(k), 0.05)      # color를 주면 한 색(프로그램이 한 과제에 딸릴 때 그 과제 색)
            out.append(f'{{{"g" if bold else "c"}:{col[1:]}:{s}}}')
            k += 1
        return ''.join(out)

    def _balance(self, text, w, size, maxl=3):
        """좁은 자리(원·말풍선·띠 막대 이름)의 글을 어절 자리에서 고르게 나눈다(↵). 가장 긴 줄이 가장 짧아지는 자리를 고르고,
        한두 글자만 남는 줄과 '한 학기'처럼 붙어야 할 말이 갈리는 일을 줄인다. 띄어 쓰지 않은 '자문·일반화' 같은 말은 가운뎃점 뒤에서 나눈다."""
        import re as _re, itertools
        if '↵' in text or (' ' not in text and '·' not in text):
            return text
        est = lambda t: self.D.est_mm(t, size) * 1.04
        if est(text) <= w * 0.92:
            return text
        units, joins = [], []      # 나눌 수 있는 조각과, 나누지 않을 때 뒤에 붙일 것(띄어쓰기 또는 없음)
        for word in text.split(' '):
            pcs = _re.findall(r'[^·]+·?|·', word) or [word]
            for j, pc in enumerate(pcs):
                units.append(pc)
                joins.append('' if j < len(pcs) - 1 else ' ')
        if len(units) < 2:
            return text

        def join(a, b):
            return ''.join(units[i] + (joins[i] if i < b - 1 else '') for i in range(a, b))
        best = None
        for k in range(2, maxl + 1):
            for cut in itertools.combinations(range(1, len(units)), k - 1):
                parts = [join(a, b) for a, b in zip((0,) + cut, cut + (len(units),))]
                widths = [est(x) for x in parts]
                if max(widths) > w * 0.95:
                    continue
                short = min(len(x.replace(' ', '').replace('·', '')) for x in parts)
                score = (k, max(widths) - min(widths) + (8.0 if short <= 2 else 0.0)
                         + sum(30.0 for x in parts[:-1] if x.split(' ')[-1] in ('한', '두', '세', '네', '첫', '각', '및', '그', '이', '저', '새', '옛')))
                if best is None or score < best[0]:
                    best = (score, parts)
            if best:
                break
        return '↵'.join(best[1]) if best else text

    def _alpha(self, xml, a):
        """도형 채우기 투명도(0~255, 클수록 투명). 한글의 '채우기 투명도'와 같다."""
        return xml.replace('alpha="0"/></hc:fillBrush>', f'alpha="{int(a)}"/></hc:fillBrush>', 1)

    def _bul_ps(self, items, size, color=None, mark='·', line=None):
        d = self.D
        line = line or self.T['line']['table']
        return [d.p(f'{mark}⇥{x}', pp=d.pp(align='LEFT', line=line, left=2.6, indent=-2.6, tab=1, keep_word=True), size=size, color=color or self.C['text'],
                    font=self.F['table']) for x in items]

    def _bul_h(self, items, w, size, line=None):
        line = line or self.T['line']['table']
        return sum(self._th(x, w - 2.8, size, line) for x in items)

    # ------------------------------------------------------------------ ★ 핵심 문장 띠
    def keyline(self, text, mark='★', color=None, size=None, style=None):
        """핵심 문장 한 줄을 띠로 세운다. 한 문서에 한두 번만. style: star(격식형: 별 칸 + 옅은 바탕) | rule(정제형: 위아래 선 사이 굵은 글) |
        marker(캐주얼형: 형광 띠). 정하지 않으면 프리셋을 따른다."""
        d, C, F, G = self.D, self.C, self.F, self.G
        col = color or (C['ink'] if getattr(self, '_ckeys', None) else C['pop'])      # 색 열쇠가 있는 문서: 강조색(과제 색 하나)이 아니라 먹색
        size = size or self.Z['body'] + 0.4
        style = style or {'formal': 'star', 'refined': 'rule', 'casual': 'marker'}.get(self.look, 'star')
        if style == 'rule':      # 옅은 띠 + 왼쪽 굵은 막대 + 크고 굵은 글: 문서의 결론이 쪽에서 가장 먼저 읽힌다
            h = round(max(self._th(text, self.W - 12.0, size + 1.2, 135) + 5.0, 11.0), 1)
            t = d.table([2.2, self.W - 2.2], [[Cell('', bfid=d.bf(fill=col), margin=(0, 0, 0, 0)),
                                               Cell(text, bfid=d.bf(fill=tint(col, 0.9)), align='LEFT', va='CENTER', size=size + 1.2, bold=True,
                                                    color=shade(col, 0.2), line=135, margin=(4.0, 3.0, 1.8, 1.8), font=F['head'], word=True)]], heights=[h], grid=False)
            return self._obj(t, prev=1.8, nxt=1.6)
        if style == 'marker':
            return self.para(f'{{m:{tint(col, 0.72)[1:]}:{text}}}', prev=1.2)
        w0 = 9.0
        h = round(max(self._th(text, self.W - w0 - 5.0, size, 135) + 3.0, 9.0), 1)
        if mark == '★':      # 글자(그림 문자) 대신 한글 도형으로 그린 별
            sp = [(2.5 + (2.5 if k % 2 == 0 else 1.05) * math.cos(math.radians(-90 + 36 * k)), 2.4 + (2.5 if k % 2 == 0 else 1.05) * math.sin(math.radians(-90 + 36 * k))) for k in range(10)]
            mk = Cell([d.p_obj(G.poly(sp, fill='#FFFFFF', line=S.NOLINE), pp=d.pp(align='CENTER', line=100))], bfid=d.bf(fill=col), va='CENTER', margin=(0, 0, 0, 0))
        else:
            mk = Cell(mark, bfid=d.bf(fill=col), align='CENTER', va='CENTER', size=size + 1.0, bold=True, color='#FFFFFF', margin=(0, 0, 0, 0))
        t = d.table([w0, self.W - w0], [[mk,
                                         Cell(text, bfid=d.bf(fill=tint(col, 0.9)), va='CENTER', size=size, bold=True, color=shade(col, 0.55), line=135,
                                              margin=(3.0, 2.0, 1.0, 1.0), font=F['head'], word=True)]], heights=[h], grid=False)
        self._obj(t, prev=1.2, nxt=1.2)

    # ------------------------------------------------------------------ 과제 기둥형 모형
    def pillars(self, items, top=None, bottom=None, size=None, gap=3.0, arrow=True, mono=False):
        """주제 띠 → 과제 기둥 → 성과 띠. items = [(제목, 부제, [항목…], 결과), …](2~4개).
        부제는 영문 이름이나 한 줄 풀이(없으면 ''). 결과는 기둥 아래 색 칸의 글. top·bottom은 위아래 띠의 글.
        mono=True면 기둥을 주색 하나로 칠한다(과제가 색으로 갈릴 까닭이 없는 결재 문서 등)."""
        d, C, F, G = self.D, self.C, self.F, self.G
        n = len(_need(items, 'pillars', 2))
        size = size or self.Z['table']
        if top:
            self._band(top, C['accent'], '#FFFFFF', size + 1.6, nxt=0.4)
        w = round((self.W - gap * (n - 1)) / n, 2)
        ws = []
        for i in range(n):
            ws += [w] + ([gap] if i < n - 1 else [])
        ws[-1] = round(self.W - sum(ws[:-1]), 2)
        dn = 11.0
        r0, r1, r2, r3, r4 = [], [], [], [], []
        hh = hb = hr = 0.0
        for i, it in enumerate(items):
            title, sub, bl, res = (list(it) + ['', [], ''])[:4]
            col = C['accent'] if mono else self.series(i)
            ln = ('SOLID', 0.5, col)
            tp = d.p(f'{i + 1}', pp=d.pp(align='CENTER', line=100), size=15, bold=True, color='#FFFFFF', font=F['num'])
            circ = G.el('ellipse', dn, dn, text=tp, fill=col, line=('SOLID', 0.9, '#FFFFFF'), margin=(0, 0, 0, 0))
            r0.append(Cell([d.p_obj(circ, pp=d.pp(align='CENTER', line=100))], va='BOTTOM', margin=(0, 0, 0, 0)))
            ps = [d.p(title, pp=d.pp(align='CENTER', line=118, keep_word=True), size=size + 1.8, bold=True, color=shade(col, 0.1), font=F['head'])]
            if sub:
                ps.append(d.p(sub, pp=d.pp(align='CENTER', line=115, prev=0.4, keep_word=True), size=size, color=mix(col, C['muted'], 0.4), font=F['table']))
            r1.append(Cell(ps, bfid=d.bf(fill=tint(col, 0.9), t=ln, l=ln, r=ln, b=('SOLID', 0.2, tint(col, 0.5))), va='CENTER', margin=(1.6, 1.6, 1.4, 1.2)))
            hh = max(hh, self._th(title, w - 3.2, size + 1.8, 118) + (self._th(sub, w - 3.2, size, 115) + 0.4 if sub else 0) + 2.8)
            r2.append(Cell(self._bul_ps(bl, size + 0.4), bfid=d.bf(l=ln, r=ln, b=ln), va='TOP', margin=(2.2, 1.8, 1.4, 1.2)))
            hb = max(hb, self._bul_h(bl, w - 4.0, size + 0.4) + 2.8)
            if arrow:
                r3.append(Cell([d.p_obj(G.poly([(0, 0), (8.0, 0), (4.0, 4.4)], fill=tint(col, 0.25), line=S.NOLINE), pp=d.pp(align='CENTER', line=100))],
                               va='CENTER', margin=(0, 0, 0, 0)))
            r4.append(Cell(res, bfid=d.bf(fill=col), align='CENTER', va='CENTER', size=size + 0.2, bold=True, color='#FFFFFF', line=125, margin=(1.6, 1.6, 1.0, 1.0),
                           font=F['head'], word=True))
            hr = max(hr, self._th(res, w - 3.2, size + 0.2, 125) + 2.4)
            if i < n - 1:
                for r in (r0, r1, r2, r3, r4):
                    r.append(Cell(''))
        rows = [r0, r1, r2] + ([r3] if arrow else []) + [r4]
        hs = [dn + 0.6, round(hh, 1), round(hb, 1)] + ([6.4] if arrow else []) + [round(max(hr, 8.0), 1)]
        self._obj(d.table(ws, rows, heights=hs, grid=False), prev=0.6 if top else 1.0, nxt=0.4 if bottom else 1.0)
        if bottom:
            self._band(bottom, tint(C['accent'], 0.88), shade(C['accent'], 0.35), size + 0.8, line=('SOLID', 0.4, C['accent']), prev=0.6)

    def _band(self, text, fill, color, size, line=None, prev=0.6, nxt=0.6, h=None):
        """가로 띠(둥근 판) 한 줄: 주제·비전·성과."""
        d, F, G = self.D, self.F, self.G
        h = h or round(max(self._th(text, self.W - 12.0, size, 120) + 3.2, 8.6), 1)
        tp = d.p(text, pp=d.pp(align='CENTER', line=120, keep_word=True), size=size, bold=True, color=color, font=F['head'])
        shp = G.el('rect', self.W, h, text=tp, fill=fill, line=line or S.NOLINE, round_=50, margin=(5.0, 5.0, 0.6, 0.6))
        self.add(d.p_obj(shp, pp=d.pp(align='CENTER', line=100, prev=prev, nxt=nxt, keep_next=True)))

    # ------------------------------------------------------------------ 꽃잎형 SWOT
    def swot_petal(self, S_=(), W_=(), O_=(), T_=(), strategy=None, size=None, labels=None):
        """가운데로 모이는 꽃잎 네 장(S·W·O·T 큰 글자) + 양옆 항목 + 색 머리 전략 칸."""
        d, C, F, G = self.D, self.C, self.F, self.G
        size = size or self.Z['table']
        labels = labels or {'S': ('강점', 'Strength'), 'W': ('약점', 'Weakness'), 'O': ('기회', 'Opportunity'), 'T': ('위협', 'Threat')}
        cols = {'S': self.series(0), 'W': self.series(1), 'O': self.series(2), 'T': self.series(3)}
        if getattr(self, '_ckeys', None):      # 색 열쇠가 있는 문서: 과제 색과 뜻이 겹치지 않는 짝(강점·기회 먹색 계열, 약점·위협 갈색 계열)
            cols = {'S': C['ink'], 'O': mix(C['ink'], '#5E8FB8', 0.55), 'W': '#9A6A3C', 'T': '#7D4F55'}
        P, g = 22.0, 1.2
        tw = round((self.W - 2 * P - g) / 2, 2)
        R, r = 9.0, 1.6
        rad = {'S': (R, R, r, R), 'W': (R, R, R, r), 'O': (R, r, R, R), 'T': (r, R, R, R)}

        def petal(k):
            tp = d.p(k, pp=d.pp(align='CENTER', line=100), size=30, bold=True, color='#FFFFFF', font=F['num'])
            shp = G.poly(S.g_round(P, P, rad[k], n=8), text=tp, fill=cols[k], line=S.NOLINE, margin=(0, 0, 0, 0))
            return Cell([d.p_obj(shp, pp=d.pp(align='CENTER', line=100))], va='CENTER' if False else ('BOTTOM' if k in 'SW' else 'TOP'), margin=(0, 0, 0, 0))

        def txt(k, xs, right):
            col = cols[k]
            ko, en = labels[k]
            ps = [d.p(f'{{b:{shade(col, 0.1)[1:]}:{ko}}} {{s:{mix(col, C["muted"], 0.5)[1:]}:{en}}}', pp=d.pp(align='LEFT', line=115, nxt=0.8),
                      size=size + 1.4, bold=True, font=F['head'], color=C['ink'])]
            ps += self._bul_ps(xs, size + 0.4)
            ln = ('SOLID', 0.4, col)
            return Cell(ps, bfid=d.bf(fill=tint(col, 0.93), t=ln, b=ln, l=None if right else ln, r=ln if right else None), va='CENTER',
                        margin=(2.4, 2.4, 1.2, 1.2) if not right else (2.4, 2.4, 1.2, 1.2))

        def hgt(a, b):
            return round(max(P, max(self._lh(size + 1.4, 115) + 0.8 + self._bul_h(x, tw - 4.8, size + 0.4) + 2.6 for x in (a, b))), 1)
        sp = Cell('')
        rows = [[txt('S', S_, False), petal('S'), sp, petal('W'), txt('W', W_, True)],
                [Cell(''), Cell(''), Cell(''), Cell(''), Cell('')],
                [txt('O', O_, False), petal('O'), sp, petal('T'), txt('T', T_, True)]]
        # 꽃잎은 오른쪽 위·왼쪽 위·오른쪽 아래·왼쪽 아래 칸 끝에 붙어 가운데에서 만난다
        self._obj(d.table([tw, P, g, P, round(self.W - tw - 2 * P - g, 2)], rows, heights=[hgt(S_, W_), g, hgt(O_, T_)], grid=False), prev=1.0,
                  nxt=2.4 if strategy else 1.0)
        if strategy:
            self._swot_strategy(strategy, cols, size)

    def _swot_strategy(self, strategy, cols, size):
        """SO·WO·ST·WT 전략 칸(색 머리 + 옅은 바탕). cols = {'S': 색, …}."""
        d, C, F = self.D, self.C, self.F
        keys = [k for k in ('SO', 'WO', 'ST', 'WT') if k in strategy]
        half = round((self.W - 3.0) / 2, 2)
        sub = {'SO': '강점으로 기회를 살림', 'WO': '기회로 약점을 메움', 'ST': '강점으로 위협을 막음', 'WT': '약점과 위협을 줄임'}
        for a in range(0, len(keys), 2):
            pair = keys[a:a + 2]
            hdr, body, hb = [], [], 0.0
            for j, k in enumerate(pair):
                col = {'SO': cols['S'], 'WO': cols['W'], 'ST': cols['O'], 'WT': cols['T']}[k]
                hdr.append(Cell(f'{k} 전략  {{s:FFFFFF:{sub[k]}}}', bfid=d.bf(fill=col), va='CENTER', size=size + 0.6, bold=True, color='#FFFFFF', margin=(2.4, 1.0, 0.6, 0.6),
                                font=F['head']))
                body.append(Cell(strategy[k], bfid=d.bf(fill=tint(col, 0.94), b=('SOLID', 0.3, col)), va='TOP', size=size, color=C['text'], line=135,
                                 margin=(2.4, 2.0, 1.2, 1.2)))
                hb = max(hb, self._th(strategy[k], half - 4.6, size, 135) + 2.6)
                if j == 0 and len(pair) == 2:
                    hdr.append(Cell(''))
                    body.append(Cell(''))
            ws = [half, 3.0, round(self.W - half - 3.0, 2)] if len(pair) == 2 else [self.W]
            self._obj(d.table(ws, [hdr, body], heights=[7.0, round(hb, 1)], grid=False), prev=0.0 if a == 0 else 1.6, nxt=1.0 if a + 2 >= len(keys) else 0.0)


    @staticmethod
    def _sector(cx, cy, R, r0, a0, a1, step=3.0):
        """고리 조각(바깥 반지름 R, 안 반지름 r0, 각도 a0→a1, 도)의 둘레 점."""
        k = max(2, int(abs(a1 - a0) / step) + 1)
        outer = [(cx + R * math.cos(math.radians(a0 + (a1 - a0) * i / k)), cy + R * math.sin(math.radians(a0 + (a1 - a0) * i / k))) for i in range(k + 1)]
        if r0 <= 0:
            return [(cx, cy)] + outer
        inner = [(cx + r0 * math.cos(math.radians(a1 - (a1 - a0) * i / k)), cy + r0 * math.sin(math.radians(a1 - (a1 - a0) * i / k))) for i in range(k + 1)]
        return outer + inner

    # ------------------------------------------------------------------ 고리 모형
    def ring(self, items, center='', side=None, size=None, dia=None, inner=0.5, sub=''):
        """조각 고리 모형: 가운데 원(이름) 둘레를 영역 조각이 감싼다. items = [(이름, 짧은 글), …](3~8개).
        조각 안에 이름(흰 글자)을 조각 가운데에 맞춰 넣는다. side=[(머리, 글), …]이면 오른쪽에 번호 매긴 설명.
        학습한 계획서에서 교수·학습 모형, 운영 체계를 보일 때 가장 많이 쓴 꼴이다."""
        d, C, F, G = self.D, self.C, self.F, self.G
        n = len(_need(items, 'ring', 3))
        size = size or self.Z['table']
        D = dia or (min(self.W * 0.47, 82.0) if side else min(self.W * 0.6, 100.0))
        pad = 2.6
        R = D / 2
        r0 = R * inner
        cx = cy = R + pad
        Wg = Hg = D + 2 * pad
        kids = [G.el('ellipse', D + 4.0, D + 4.0, fill=None, line=('DOT', 0.3, tint(C['accent'], 0.4)), at=(cx - R - 2.0, cy - R - 2.0), level=1)]
        span = 360.0 / n
        gap = 1.4
        base = -90 - span / 2
        labels = []
        for i, it in enumerate(items):
            col = self.series(i)
            a0, a1 = base + i * span + gap / 2, base + (i + 1) * span - gap / 2
            kids.append(G.poly(self._sector(cx, cy, R, r0, a0, a1), fill=col, line=S.NOLINE, at=(0, 0), level=1))
            am = math.radians((a0 + a1) / 2)
            rm = (R + r0) / 2
            mx, my = cx + rm * math.cos(am), cy + rm * math.sin(am)
            chord = 2 * rm * math.sin(math.radians(span / 2)) * 0.86
            band = (R - r0) * 0.92 / max(abs(math.cos(am)), 0.35)      # 가로 글 상자가 고리 띠 안에 들게(가운데 원·바깥 둘레를 넘지 않게)
            bw = max(min(chord, band), 12.0)
            name = it[0]
            short = it[1] if len(it) > 1 else ''
            ns = size + (1.2 if n <= 5 else 0.6)
            nm = self._balance(name, bw, ns)
            tp = d.p(nm, pp=d.pp(align='CENTER', line=112), size=ns, bold=True, color=ink_on(col), font=F['head'])
            bh = self._th(nm, bw, ns, 112)
            if short and n <= 6:
                sh = self._balance(short, bw, size - 0.6)
                tp += d.p(sh, pp=d.pp(align='CENTER', line=112, prev=0.3), size=size - 0.6, color=ink_on(col), font=F['table'])
                bh += self._th(sh, bw, size - 0.6, 112) + 0.3
            labels.append(self._tbox(tp, bw, bh + 0.8, mx - bw / 2, my - (bh + 0.8) / 2))
        kids += labels
        cd = 2 * r0 - 3.0
        tp = self._hub_text(center, cd * (0.86 if sub else 1.0), size, grow=4.5, color=C['ink'])      # 조각들이 둘러싼 이름: 조각 이름보다 크게
        if sub:
            tp += d.p(sub, pp=d.pp(align='CENTER', line=112, prev=0.4), size=size - 0.4, color=C['muted'], font=F['table'])
        kids.append(G.el('ellipse', cd, cd, text=tp, fill='#FFFFFF', line=('SOLID', 0.8, tint(C['accent'], 0.25)), margin=(1.0, 1.0, 0.4, 0.4),
                         at=(cx - cd / 2, cy - cd / 2), level=1, valign='CENTER'))
        grp = G.group(Wg, Hg, kids)
        if not side:
            return self.add(d.p_obj(grp, pp=d.pp(align='CENTER', line=100, prev=1.2, nxt=1.2)))
        self._with_side(grp, Wg, Hg, side, size, numbered=True)

    def _with_side(self, grp, Wg, Hg, side, size, numbered=False, cols=None):
        """왼쪽 도식 + 오른쪽 설명(색 점 또는 색 번호 + 머리 + 글). 설명은 도식 높이 가운데에 맞춘다."""
        d, C, F = self.D, self.C, self.F
        tw = self.W - Wg - 5.0
        ps = []
        for i, (hd, body) in enumerate(side):
            col = cols[i] if cols else self._kcol(hd, i)
            mark = f'{{g:{col[1:]}:{i + 1:02d}}}' if numbered else f'{{c:{col[1:]}:●}}'
            ps.append(d.p(f'{mark} {{b:{shade(col, 0.1)[1:]}:{hd}}}', pp=d.pp(align='LEFT', line=120, prev=0 if i == 0 else 2.0, keep_word=True),
                          size=size + 0.8, bold=True, color=C['ink'], font=F['head']))
            ps.append(d.p(body, pp=d.pp(align='LEFT', line=145, prev=0.5, left=5.4 if numbered else 4.2, keep_word=True), size=size + 0.4, color=C['text'],
                          font=F['body']))
        t = d.table([Wg + 5.0, tw], [[Cell([d.p_obj(grp, pp=d.pp(align='LEFT', line=100))], va='CENTER', margin=(0, 0, 0, 0)),
                                       Cell(ps, va='CENTER', margin=(2.0, 0.6, 0.6, 0.6))]], heights=[Hg + 1.0], grid=False)
        self._obj(t, prev=1.0, nxt=1.0)

    # ------------------------------------------------------------------ 벌집 모형
    def hexagons(self, items, center=None, size=None, hx=None, side=None, icons=None, tags=None):
        """벌집 모형: 가운데 육각형(center = (이름, 짧은 글)) 둘레에 영역 육각형 2~6개. items = [(이름, 짧은 글), …].
        육각형마다 이름과 짧은 글을 가운데에 맞춘다. 가운데는 짙은 주색, 둘레는 과제 색."""
        d, C, F, G = self.D, self.C, self.F, self.G
        n = len(_need(items, 'hexagons', 2))
        size = size or self.Z['table']
        Rh = hx or (17.0 if side else 19.0)
        gap = 1.2
        dist = math.sqrt(3) * Rh + gap
        if isinstance(center, str):      # 가운데 이름만 준 경우: (이름, '')로 받는다(글자를 하나씩 나눠 쓰지 않게)
            center = (center, '')
        cells = [((0.0, 0.0), center, C['ink'])] if center else []
        angs = [-90 + 60 * k for k in range(6)]      # 위부터 시계 방향(둘레 자리)
        for i, it in enumerate(items[:6]):
            a = math.radians(angs[i] + 30)      # 뾰족 위 육각형의 이웃 방향(0°+60°k): 변끼리 마주 본다
            key_ = tags[i] if tags and i < len(tags) and tags[i] else it[0]      # tags=['실습', …]: 칸마다 뜻 낱말(옆 목록의 단계 꼬리표와 같은 색)
            cells.append(((dist * math.cos(a), dist * math.sin(a)), it, self._kcol(key_, i, neutral=self._slate(0.12 * (i % 2)))))
        xs = [c[0][0] for c in cells]
        ys = [c[0][1] for c in cells]
        pad = 1.2
        hw = Rh * math.sqrt(3) / 2      # 뾰족 위 육각형: 가로 반폭 √3/2·R, 세로 반높이 R
        ox, oy = -min(xs) + hw + pad, -min(ys) + Rh + pad
        Wg = max(xs) - min(xs) + 2 * hw + 2 * pad
        Hg = max(ys) - min(ys) + 2 * Rh + 2 * pad
        kids, texts = [], []
        for (x, y), it, col in cells:
            px, py = x + ox, y + oy
            pts = [(px + (Rh - gap / 2) * math.cos(math.radians(30 + 60 * k)), py + (Rh - gap / 2) * math.sin(math.radians(30 + 60 * k))) for k in range(6)]
            is_c = center is not None and it is center
            fill = col if is_c else tint(col, 0.86)
            kids.append(G.poly(pts, fill=fill, line=('SOLID', 0.6, col) if not is_c else ('SOLID', 0.8, '#FFFFFF'), at=(0, 0), level=1))
            name, short = it[0], (it[1] if len(it) > 1 else '')
            bw = Rh * 1.38
            tc = '#FFFFFF' if is_c else shade(col, 0.35)
            ns = size + (3.6 if is_c else 1.2)      # 가운데 육각형 이름은 둘레보다 한 단계 크게
            nm = self._balance(name, bw, ns)
            tp = d.p(nm, pp=d.pp(align='CENTER', line=112), size=ns, bold=True, color=tc, font=F['display'] if is_c else F['head'])
            bh = self._th(nm, bw, ns, 112)
            if short:
                sh = self._balance(short, bw, size - 0.4)
                tp += d.p(sh, pp=d.pp(align='CENTER', line=115, prev=0.4), size=size - 0.4, color=tc if is_c else shade(col, 0.55), font=F['table'])
                bh += self._th(sh, bw, size - 0.4, 115) + 0.4
            k_ = items.index(it) if (not is_c and it in items) else -1
            ic = icons[k_] if (icons and 0 <= k_ < len(icons)) else None
            if ic:      # 둘레 육각형: 이름 위에 색 선 아이콘
                tot = 6.0 + 0.6 + bh + 0.8
                top = py - tot / 2
                texts.append(self._icon_el(ic, 6.0, shade(col, 0.2), px - 3.0, top, bg=False))
                texts.append(self._tbox(tp, bw, bh + 0.8, px - bw / 2, top + 6.6))
            else:
                texts.append(self._tbox(tp, bw, bh + 0.8, px - bw / 2, py - (bh + 0.8) / 2))
        grp = G.group(Wg, Hg, kids + texts)
        if not side:
            return self.add(d.p_obj(grp, pp=d.pp(align='CENTER', line=100, prev=1.2, nxt=1.2)))
        hcols = None
        if tags:      # 옆 목록의 점·머리 색도 칸의 뜻 낱말 색으로(벌집 칸과 목록이 같은 색)
            hcols = [self._kcol(tags[k] if k < len(tags) and tags[k] else hd, k) for k, (hd, _) in enumerate(side)]
        self._with_side(grp, Wg, Hg, side, size, cols=hcols)

    # ------------------------------------------------------------------ 원형 SWOT
    def swot_circle(self, S_=(), W_=(), O_=(), T_=(), strategy=None, size=None, labels=None, center='SWOT'):
        """원을 넷으로 나눈 SWOT(조각마다 큰 글자) + 양옆 항목 칸 + 전략 칸. 항목은 원 쪽으로 붙어 읽는 차례가 원과 같다."""
        d, C, F, G = self.D, self.C, self.F, self.G
        size = size or self.Z['table']
        labels = labels or {'S': ('강점', 'Strength'), 'W': ('약점', 'Weakness'), 'O': ('기회', 'Opportunity'), 'T': ('위협', 'Threat')}
        cols = {'S': self.series(0), 'W': self.series(1), 'O': self.series(2), 'T': self.series(3)}
        D = 50.0
        pad = 1.0
        R = D / 2
        cx = cy = R + pad
        kids = []
        quad = {'W': (-90, 0), 'T': (0, 90), 'O': (90, 180), 'S': (180, 270)}
        for k, (a0, a1) in quad.items():
            kids.append(G.poly(self._sector(cx, cy, R, R * 0.36, a0 + 1.2, a1 - 1.2), fill=cols[k], line=S.NOLINE, at=(0, 0), level=1))
            am = math.radians((a0 + a1) / 2)
            mx, my = cx + R * 0.68 * math.cos(am), cy + R * 0.68 * math.sin(am)
            tp = d.p(k, pp=d.pp(align='CENTER', line=100), size=24, bold=True, color=ink_on(cols[k]), font=F['num'])
            kids.append(self._tbox(tp, 12.0, 11.0, mx - 6.0, my - 5.5))
        cd = R * 0.72 - 2.0
        tp = d.p(center, pp=d.pp(align='CENTER', line=100), size=size + 0.6, bold=True, color=C['ink'], font=F['head'])
        kids.append(G.el('ellipse', cd, cd, text=tp, fill='#FFFFFF', line=('SOLID', 0.6, tint(C['accent'], 0.3)), margin=(0, 0, 0, 0),
                         at=(cx - cd / 2, cy - cd / 2), level=1, valign='CENTER'))
        Wg = Hg = D + 2 * pad
        grp = G.group(Wg, Hg, kids)
        tw = round((self.W - Wg - 6.0) / 2, 2)

        def txt(k, xs, right):
            col = cols[k]
            ko, en = labels[k]
            ps = [d.p(f'{{b:{shade(col, 0.1)[1:]}:{ko}}} {{s:{mix(col, C["muted"], 0.5)[1:]}:{en}}}', pp=d.pp(align='LEFT', line=115, nxt=0.8),
                      size=size + 1.4, bold=True, font=F['head'], color=C['ink'])]
            ps += self._bul_ps(xs, size + 0.2)
            ln = ('SOLID', 0.5, col)
            return Cell(ps, bfid=d.bf(fill=tint(col, 0.94), t=ln, b=None, l=None, r=None), va='CENTER', margin=(2.0, 2.0, 1.2, 1.2))

        hh = max(Hg / 2 - 0.5, max(self._lh(size + 1.4, 115) + 0.8 + self._bul_h(x, tw - 4.0, size + 0.2) + 2.6 for x in (S_, W_, O_, T_)))
        rows = [[txt('S', S_, False), Cell([d.p_obj(grp, pp=d.pp(align='CENTER', line=100))], rs=2, va='CENTER', margin=(0, 0, 0, 0)), txt('W', W_, True)],
                [txt('O', O_, False), txt('T', T_, True)]]
        self._obj(d.table([tw, round(self.W - 2 * tw, 2), tw], rows, heights=[round(hh, 1), round(hh, 1)], grid=False), prev=1.0, nxt=2.4 if strategy else 1.0)
        if strategy:
            self._swot_strategy(strategy, cols, size)

    # ------------------------------------------------------------------ 100% 띠 막대
    def stack(self, items, total=None, unit='', h=9.0, size=None, label='', fmt='{:,.0f}'):
        """구성비 띠 막대(가로 100%): items = [(이름, 값), …](2~6개). 칸 너비가 값에 비례하는 한 줄 표라 한글에서 숫자와 색을 고친다.
        아래 줄에 이름·값·비율을 같은 너비로 단다. 값은 받은 자료의 숫자만."""
        d, C, F = self.D, self.C, self.F
        n = len(_need(items, 'stack', 2))
        size = size or self.Z['table']
        tot = total or sum(v for _, v in items)
        lw = 0.0
        if label:
            lw = 24.0
        avail = self.W - lw
        # 칸 너비는 값에 그대로 비례한다(작은 조각을 넓히면 1.9%가 13.5%만큼 넓어 보여 자료가 틀어진다).
        ws = [max(avail * v / tot, 2.4) for _, v in items]
        k = avail / sum(ws)
        ws = [round(w * k, 2) for w in ws]
        ws[-1] = round(avail - sum(ws[:-1]), 2)
        r0, legend = [], []
        if label:
            r0.append(Cell(label, align='CENTER', va='CENTER', size=size, bold=True, color=C['ink'], font=F['head'], word=True))
        pcts = [v / tot * 100 for _n, v in items]
        dec = any(abs(p_ - round(p_)) >= 0.05 for p_ in pcts)      # 한 조각이라도 소수가 있으면 모두 소수 첫째 자리로(52.6%와 11%가 섞이지 않게)
        for i, ((name, v), w) in enumerate(zip(items, ws)):
            col = self._kcol(name, i)
            pct = pcts[i]
            ptxt = f'{pct:.1f}%' if dec else f'{pct:.0f}%'
            inside = w >= self.D.est_mm(ptxt, size + 0.6) * 1.1 + 1.6      # 칸 안에 비율이 넉넉히 들 때만
            r0.append(Cell(ptxt if inside else '', bfid=d.bf(fill=col, r=('SOLID', 0.6, '#FFFFFF')), align='CENTER', va='CENTER',
                           size=size + 0.6, bold=True, color=ink_on(col), margin=(0.2, 0.2, 0, 0), font=F['num']))
            nb = chr(160)
            ent = f'{{c:{col[1:]}:■}}{nb}{{b:{shade(col, 0.15)[1:]}:{name.replace(" ", nb)}}}{nb}{fmt.format(v)}{unit.replace(" ", nb)}'
            if not inside:
                ent += f'{nb}({ptxt})'
            legend.append(ent)
        # 아래 줄: 칸 아래에 억지로 끼우지 않고, 색 네모 + 이름 + 값을 한 줄 범례로(좁은 칸 이름이 세 줄로 꺾이지 않게)
        lt = '    '.join(legend)
        h1 = self._th(re.sub(r'\{[a-z]:[0-9A-Fa-f]{6}:([^{}]*)\}', r'\1', lt), avail - 2.0, size, 130) + 2.2
        r1 = ([Cell('', margin=(0, 0, 0, 0))] if label else []) + [Cell(lt, cs=n, align='CENTER', va='CENTER', size=size, color=C['text'], line=130,
                                                                           margin=(1.0, 1.0, 1.2, 0.4))]
        self._obj(d.table(([lw] if label else []) + ws, [r0, r1], heights=[h, round(h1, 1)], grid=False), prev=2.2, nxt=1.0)      # 바로 위 표의 아랫선과 붙지 않게

    # ------------------------------------------------------------------ 화살 띠
    def chevrons(self, items, icons=None, size=None, h=13.0, shades=None):
        """화살 띠: items = [(이름, [항목…] 또는 글), …](3~5개). 띠는 옅은 색에서 짙은 색으로 간다. icons=['book-open', …]이면 띠 안에 아이콘."""
        d, C, F, G = self.D, self.C, self.F, self.G
        n = len(_need(items, 'chevrons', 2))
        size = size or self.Z['table']
        w = round(self.W / n, 2)
        ws = [w] * (n - 1) + [round(self.W - w * (n - 1), 2)]
        base = C['accent']
        shades = shades or [mix(tint(base, 0.6), base, i / max(n - 1, 1)) for i in range(n)]      # 옅은 칸은 짙은 글자, 짙은 칸은 흰 글자(ink_on)
        tip = min(5.0, h * 0.4)
        r0, r1, hb = [], [], 0.0
        for i, it in enumerate(items):
            name, body = it[0], it[1]
            col = shades[i]
            cw = ws[i] - 0.8
            pts = S.g_chevron(cw, h, tip) if i else S.g_home(cw, h, tip)
            txt = ''
            if icons and i < len(icons) and icons[i]:
                ip = self.A.icon(icons[i], color=ink_on(col), size=6.0, stroke=2.2)
                txt += d.p_obj(self._pic(ip, 5.6, 5.6, alt='아이콘입니다.'), pp=d.pp(align='CENTER', line=100))
            txt += d.p(f'{i + 1}. {name}', pp=d.pp(align='CENTER', line=112, prev=0.4 if icons else 0, keep_word=True), size=size + 0.6, bold=True, color=ink_on(col),
                       font=F['head'])
            shp = G.poly(pts, text=txt, fill=col, line=S.NOLINE, margin=(tip + 0.6 if i else 1.0, tip + 0.6, 0.4, 0.4))
            r0.append(Cell([d.p_obj(shp, pp=d.pp(align='LEFT', line=100))], va='CENTER', margin=(0, 0, 0, 0)))
            if isinstance(body, (list, tuple)):
                r1.append(Cell(self._bul_ps(body, size), bfid=d.bf(t=('SOLID', 0.4, col)), va='TOP', margin=(1.6, 1.6, 1.6, 0.6)))
                hb = max(hb, self._bul_h(body, ws[i] - 3.2, size) + 2.4)
            else:      # 짧은 설명은 화살 띠 안 이름과 같은 가운데 줄에 맞춘다(첫 칸은 오른쪽 끝이 뾰족해 이름이 조금 왼쪽에 선다)
                ml, mr = (1.0, 1.4 + tip) if i == 0 else (1.2, 2.0)
                r1.append(Cell(body, bfid=d.bf(t=('SOLID', 0.4, col)), align='CENTER', va='TOP', size=size, color=C['text'], line=132, margin=(ml, mr, 1.6, 0.6), word=True))
                hb = max(hb, self._th(body, ws[i] - ml - mr, size, 132) + 2.4)
        self._obj(d.table(ws, [r0, r1], heights=[h + 0.4, round(hb, 1)], grid=False), prev=1.0, nxt=1.0)

    # ------------------------------------------------------------------ 겹친 원
    @staticmethod
    def _mul(a, b):
        """두 색을 겹쳐 칠한 색(곱하기 섞기): 반투명 색을 겹친 것처럼 보인다."""
        ra, rb = [int(a[i:i + 2], 16) for i in (1, 3, 5)], [int(b[i:i + 2], 16) for i in (1, 3, 5)]
        return '#%02X%02X%02X' % tuple(round(x * y / 255) for x, y in zip(ra, rb))

    @staticmethod
    def _blend(cols, light):
        """겹친 곳 색: 색상은 두(세) 색의 색상환 가운데, 맑기는 조금 낮추고, 밝기는 light. 곱하기 섞기처럼 회갈색으로 탁해지지 않는다."""
        import colorsys
        hs, ss = [], []
        for c in cols:
            r_, g_, b_ = (int(c[i:i + 2], 16) / 255 for i in (1, 3, 5))
            h_, l_, s_ = colorsys.rgb_to_hls(r_, g_, b_)
            hs.append(h_); ss.append(s_)
        x = sum(math.cos(2 * math.pi * h_) for h_ in hs); y = sum(math.sin(2 * math.pi * h_) for h_ in hs)
        hm = (math.atan2(y, x) / (2 * math.pi)) % 1.0
        sm = min(0.5, sum(ss) / len(ss) * 0.66)
        r_, g_, b_ = colorsys.hls_to_rgb(hm, light, sm)
        return '#%02X%02X%02X' % (round(r_ * 255), round(g_ * 255), round(b_ * 255))

    def _tbox(self, tp, w, h, x, y):
        """글 상자(테두리·바탕 없음). 글은 상자 가운데에 가로·세로로 맞춘다."""
        return self.G.el('rect', w, h, text=tp, fill=None, line=S.NOLINE, margin=(0, 0, 0, 0), at=(x, y), level=1, valign='CENTER')

    def venn(self, items, center='', side=None, size=None, dia=None, overlaps=None):
        """겹친 원(2~3개): items = [(이름, 짧은 글), …]. center는 가운데 겹친 곳의 이름.
        overlaps = [두 원이 겹친 곳의 말, …](차례: 1·2, 1·3, 2·3). side=[(머리, 글), …]이면 오른쪽에 설명.
        원 안에는 이름과 짧은 글을 함께 둔다(비어 보이지 않게). 겹친 곳은 두 색을 곱해 반투명 색을 겹친 것처럼 칠한다."""
        d, C, F, G = self.D, self.C, self.F, self.G
        n = len(_need(items, 'venn', 2))
        size = size or self.Z['table']
        wbox = self.W * (0.58 if side else 0.8)
        D = dia or min(wbox * (0.6 if n == 3 else 0.6), 56.0)
        pad = 1.2      # 테두리 선이 묶음 끝에서 잘리지 않게 둘레를 띄운다
        if n == 3:
            pos = [(D * 0.5, D * 0.5), (D * 1.16, D * 0.5), (D * 0.83, D * 1.07)]
            Wg, Hg = D * 1.66, D * 1.57
        else:
            pos = [(D * 0.5, D * 0.5), (D * 1.22, D * 0.5)]
            Wg, Hg = D * 1.72, D
        pos = [(x + pad, y + pad) for x, y in pos]
        Wg, Hg = Wg + 2 * pad, Hg + 2 * pad
        kids = []
        r = D / 2
        fills = [tint(self.series(i), 0.8) for i in range(n)]
        for i, (cx, cy) in enumerate(pos):      # 바탕 원(불투명)
            kids.append(G.el('ellipse', D, D, fill=fills[i], line=S.NOLINE, at=(cx - r, cy - r), level=1))
        pairs = [(i, j) for i in range(n) for j in range(i + 1, n)]
        groups = pairs + ([(0, 1, 2)] if n == 3 else [])
        cents = {}
        for g_ in groups:
            pts = self._lens([pos[k] for k in g_], r)
            if len(pts) >= 3:
                f = self._blend([self.series(k) for k in g_], 0.82 if len(g_) == 2 else 0.75)      # 겹친 곳: 색상환의 가운데 색(탁하지 않게)
                kids.append(G.poly(pts, fill=f, line=S.NOLINE, at=(0, 0), level=1))
                cents[g_] = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts), f)
        for i, (cx, cy) in enumerate(pos):      # 테두리는 맨 위에
            kids.append(G.el('ellipse', D, D, fill=None, line=('SOLID', 0.7, self.series(i)), at=(cx - r, cy - r), level=1))
        gx, gy = sum(p[0] for p in pos) / n, sum(p[1] for p in pos) / n
        for i, (it, (cx, cy)) in enumerate(zip(items, pos)):
            name, desc = it[0], (it[1] if len(it) > 1 else '')
            col = self.series(i)
            bw = D * 0.56
            vx, vy = cx - gx, cy - gy
            L = math.hypot(vx, vy) or 1.0
            k = 0.2 if n == 3 else 0.2
            tx, ty = cx + vx / L * D * k, cy + vy / L * D * k
            ns = size + 1.8
            nm = self._balance(name, bw, ns)
            tp = d.p(nm, pp=d.pp(align='CENTER', line=115), size=ns, bold=True, color=shade(col, 0.32), font=F['head'])
            bh = self._th(nm, bw, ns, 115)
            if desc:
                ds = self._balance(desc, bw, size)
                tp += d.p(ds, pp=d.pp(align='CENTER', line=122, prev=0.6), size=size, color=shade(col, 0.55), font=F['table'])
                bh += self._th(ds, bw, size, 122) + 0.6
            bh += 1.0
            # 글 상자는 글 너비만큼만(넉넉히 6%): 상자가 넓으면 가운데 이름표와 상자끼리 겹쳐 한글에서 글이 서로 가릴 수 있다
            tw_ = min(bw, max(self.D.est_mm(z, ns) for z in nm.split('↵')) * 1.06 + 2.0)
            if desc:
                tw_ = min(bw, max(tw_, max(self.D.est_mm(z, size) for z in ds.split('↵')) * 1.06 + 2.0))
            kids.append(self._tbox(tp, tw_, bh, tx - tw_ / 2, ty - bh / 2))
        for k, g_ in enumerate(pairs):      # 두 원이 겹친 곳의 말
            if overlaps and k < len(overlaps) and overlaps[k] and g_ in cents:
                ox, oy, f = cents[g_]
                if n == 2 and center:      # 두 원: 가운데 이름표와 겹치지 않게 겹친 곳의 위쪽에
                    oy -= D * 0.2
                if n == 3:      # 셋째 원 밖에 있는, 두 원만 겹친 곳의 가운데(격자 점들의 평균)
                    t = [k for k in range(3) if k not in g_][0]
                    sx = sy = cnt = 0
                    for gi in range(60):
                        for gj in range(60):
                            x = gi / 59 * Wg
                            y = gj / 59 * Hg
                            if all((x - pos[k][0]) ** 2 + (y - pos[k][1]) ** 2 <= r * r for k in g_) and (x - pos[t][0]) ** 2 + (y - pos[t][1]) ** 2 > (r + 1.0) ** 2:
                                sx, sy, cnt = sx + x, sy + y, cnt + 1
                    if cnt:
                        ox, oy = sx / cnt, sy / cnt
                ow = D * (0.26 if n == 3 else 0.32)      # 겹친 곳은 좁다: 두 줄로 나눠 테두리 선을 넘지 않게
                tp = d.p(self._balance(overlaps[k], ow, size - 0.4), pp=d.pp(align='CENTER', line=112), size=size - 0.4, bold=True, color=shade(f, 0.74), font=F['head'])
                oh = self._th(self._balance(overlaps[k], ow, size - 0.4), ow, size - 0.4, 112) + 0.8
                kids.append(self._tbox(tp, ow, oh, ox - ow / 2, oy - oh / 2))
        if center:
            cx, cy = (cents[(0, 1, 2)][:2] if (n == 3 and (0, 1, 2) in cents) else (gx, gy))
            cs = size + 1.4      # 가운데 이름은 중심 개념: 원 이름(size + 1.8)에 가깝게, 굵은 흰 글자
            # 가운데 이름표(알약): 글이 한 줄에 넉넉히 들도록 너비를 글에 맞춘다(너비를 원 크기로 자르면 한글에서 두 줄로 꺾여 알약 밖으로 삐져나온다).
            # 원 지름의 절반을 넘을 만큼 길면 어절 자리에서 두 줄로 나누고, 이름표 높이를 줄 수에 맞춘다.
            # 이름표가 원 이름 자리를 덮지 않게 글 너비는 지름의 0.4까지: 넘으면 글자를 조금 줄이고, 그래도 길면 두 줄로 나눈다.
            center, cs = self._fitname(center, D * 0.40, cs, min_size=cs - 1.4, maxl=2)
            nl = center.count('↵') + 1
            cw = max(14.0, max(self.D.est_mm(x, cs) for x in center.split('↵')) * 1.08 + 5.0)
            ch_ = max(7.4, nl * self._lh(cs, 110) + 3.0)
            tp = d.p(center, pp=d.pp(align='CENTER', line=110, keep_word=True), size=cs, bold=True, color='#FFFFFF', font=F['head'])
            kids.append(G.el('rect', cw, ch_, text=tp, fill=C['ink'], line=('SOLID', 0.8, '#FFFFFF'), round_=40 if nl > 1 else 50, margin=(0.4, 0.4, 0, 0),
                             at=(cx - cw / 2, cy - ch_ / 2), level=1, valign='CENTER'))
        grp = G.group(Wg, Hg, kids)
        if not side:
            return self.add(d.p_obj(grp, pp=d.pp(align='CENTER', line=100, prev=1.2, nxt=1.2)))
        tw = self.W - Wg - 5.0
        ps = []
        for i, (hd, body) in enumerate(side):
            col = self.series(i)
            ps.append(d.p(f'{{c:{col[1:]}:●}} {{b:{shade(col, 0.1)[1:]}:{hd}}}', pp=d.pp(align='LEFT', line=120, prev=0 if i == 0 else 2.0, keep_word=True),
                          size=size + 0.8, bold=True, color=C['ink'], font=F['head']))
            ps.append(d.p(body, pp=d.pp(align='LEFT', line=145, prev=0.5, left=4.2, keep_word=True), size=size + 0.4, color=C['text'], font=F['body']))
        t = d.table([Wg + 5.0, tw], [[Cell([d.p_obj(grp, pp=d.pp(align='LEFT', line=100))], va='CENTER', margin=(0, 0, 0, 0)),
                                       Cell(ps, va='CENTER', margin=(2.0, 0.6, 0.6, 0.6))]], heights=[Hg + 1.0], grid=False)
        self._obj(t, prev=1.0, nxt=1.0)

    @staticmethod
    def _lens(cs, r, m=160):
        """원들(같은 반지름 r)이 모두 겹친 곳의 둘레 점(볼록 다각형)."""
        pts = []
        for (cx, cy) in cs:
            for k in range(m):
                a = 2 * math.pi * k / m
                x, y = cx + r * math.cos(a), cy + r * math.sin(a)
                if all((x - ox) ** 2 + (y - oy) ** 2 <= r * r + 1e-6 for (ox, oy) in cs if (ox, oy) != (cx, cy)):
                    pts.append((x, y))
        if len(pts) < 3:
            return []
        mx, my = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
        return sorted(pts, key=lambda p: math.atan2(p[1] - my, p[0] - mx))

    # ------------------------------------------------------------------ 방사형 모형
    def radial(self, center, items, side=None, size=None, box=None, icons=None):
        """가운데 원을 둘러싼 영역 원: center = 이름(↵로 줄 나눔), items = [(이름, 짧은 글), …](3~8개).
        side=True면 오른쪽에 영역별 설명(items의 셋째 값)을 붙인다."""
        d, C, F, G = self.D, self.C, self.F, self.G
        n = len(_need(items, 'radial', 3))
        size = size or self.Z['table']
        if side:      # 설명이 있으면 가운데 원 + 양옆 카드(한쪽이 비지 않게 높이를 맞춘다)
            return self._spokes(center, items, size, icons)
        Sz = box or min(self.W * 0.66, 96.0)
        d0 = Sz * 0.3
        dn = Sz * (0.27 if n <= 5 else 0.23)
        R = (Sz - dn) / 2.0
        cx = cy = Sz / 2.0
        kids = []
        ang = [(-90 + 360.0 * i / n) for i in range(n)]
        for i, a in enumerate(ang):
            col = self._kcol(items[i][0], i)
            x1, y1 = cx + d0 / 2 * math.cos(math.radians(a)), cy + d0 / 2 * math.sin(math.radians(a))
            x2, y2 = cx + (R - dn / 2) * math.cos(math.radians(a)), cy + (R - dn / 2) * math.sin(math.radians(a))
            x0, y0 = min(x1, x2), min(y1, y2)
            kids.append(G.el('line', max(abs(x2 - x1), 0.2), max(abs(y2 - y1), 0.2), line=('SOLID', 0.6, tint(col, 0.3)), p1=(x1 - x0, y1 - y0), p2=(x2 - x0, y2 - y0),
                             at=(x0, y0), level=1))
        ring = G.el('ellipse', d0 + 4.0, d0 + 4.0, fill=None, line=('DOT', 0.3, C['line']), at=(cx - d0 / 2 - 2.0, cy - d0 / 2 - 2.0), level=1)
        kids.append(ring)
        tp = self._hub_text(center, d0, size, grow=4.0)
        kids.append(G.el('ellipse', d0, d0, text=tp, fill=C['ink'], line=('SOLID', 1.0, '#FFFFFF'), margin=(1.0, 1.0, 0.4, 0.4), at=(cx - d0 / 2, cy - d0 / 2), level=1))
        for i, (it, a) in enumerate(zip(items, ang)):
            name, desc = it[0], it[1]
            col = self._kcol(name, i)
            x, y = cx + R * math.cos(math.radians(a)), cy + R * math.sin(math.radians(a))
            tp = d.p(self._balance(name, dn * 0.78, size + 0.6), pp=d.pp(align='CENTER', line=110), size=size + 0.6, bold=True, color=shade(col, 0.2), font=F['head'])
            if desc:
                tp += d.p(self._balance(desc, dn * 0.8, size - 1.4), pp=d.pp(align='CENTER', line=115, prev=0.3), size=size - 1.4, color=shade(col, 0.5), font=F['table'])
            kids.append(G.el('ellipse', dn, dn, text=tp, fill=tint(col, 0.86), line=('SOLID', 0.7, col), margin=(0.8, 0.8, 0.3, 0.3), at=(x - dn / 2, y - dn / 2), level=1))
        grp = G.group(Sz, Sz, kids)
        return self.add(d.p_obj(grp, pp=d.pp(align='CENTER', line=100, prev=1.2, nxt=1.2)))

    def _spokes(self, center, items, size, icons=None):
        """가운데 원 + 양옆 카드(설명이 있는 방사형). 카드마다 가운데 원 둘레로 곧게 뻗는 연결선(카드 쪽 점, 원 쪽 화살촉)을 긋는다.
        모두 한 묶음 도형이라 한글에서 글자·색·자리를 고칠 수 있다. 양쪽 카드 수가 달라도 양쪽 높이가 같다."""
        d, C, F, G = self.D, self.C, self.F, self.G
        n = len(items)
        L = (n + 1) // 2
        left, right = items[:L], items[L:]
        R = len(right)
        W = self.W
        hub = 36.0
        cw = round((W - hub - 2 * 15.0) / 2, 2)      # 카드 너비(연결선 자리 15mm씩)
        gap = 3.0

        def card_h(it):
            name, short = it[0], (it[1] if len(it) > 1 else '')
            desc = it[2] if len(it) > 2 else ''
            h = self._lh(size + 0.8, 118)
            if desc:
                h += self._th(desc, cw - (13.4 if icons else 3.5) - 3.5 - 0.4, size, 135) + 0.8      # 카드 안쪽 너비 그대로(글 여백을 뺀 자리)
            return h + 3.2 + 1.2

        # 한쪽 카드는 높이를 같게 맞추므로, 그쪽에서 가장 긴 카드가 들어가는 높이로 모두 세운다(긴 카드의 글이 아래로 삐져나오지 않게)
        hl = max(card_h(x) for x in left) * L + gap * (L - 1)
        hr = (max(card_h(x) for x in right) * R + gap * (R - 1)) if R else 0.0
        H = max(hl, hr, hub + 14.0)
        hx, hy = W / 2, H / 2
        kids = []
        halo = hub + 7.0
        kids.append(G.el('ellipse', halo, halo, fill=tint(C['accent'], 0.88), line=('SOLID', 0.3, tint(C['accent'], 0.6)), at=(hx - halo / 2, hy - halo / 2), level=1))
        conns, cards = [], []

        def side_cards(its, x0, k0, right_side):
            m = len(its)
            if not m:
                return
            ch = (H - gap * (m - 1)) / m      # 한쪽 카드는 높이를 같게(한쪽이 비지 않게)
            for j, it in enumerate(its):
                i = k0 + j
                col = self._kcol(it[0], i)
                name, short = it[0], (it[1] if len(it) > 1 else '')
                desc = it[2] if len(it) > 2 else ''
                y0 = j * (ch + gap)
                tp = d.p(f'{{b:{shade(col, 0.12)[1:]}:{name}}}' + (f'  {{s:{mix(col, C["muted"], 0.45)[1:]}:{short}}}' if short else ''),
                         pp=d.pp(align='LEFT', line=118, keep_word=True), size=size + 0.8, bold=True, color=C['ink'], font=F['head'])
                if desc:
                    tp += d.p(desc, pp=d.pp(align='LEFT', line=135, prev=0.8, keep_word=True), size=size, color=C['text'], font=F['table'])
                ic = icons[i] if icons and i < len(icons) else None
                cards.append(G.el('rect', cw, ch, text=tp, fill=tint(col, 0.94), line=('SOLID', 0.5, col), round_=8, margin=(13.4 if ic else 3.5, 3.5, 1.6, 1.6),
                                  at=(x0, y0), level=1, valign='CENTER'))
                if ic:      # 카드 왼쪽 색 선 아이콘(원 바탕 없이: 결합 모형·로드맵의 원 아이콘과 모양을 달리한다)
                    cards.append(self._icon_el(ic, 8.0, shade(col, 0.1), x0 + 3.2, y0 + (ch - 8.0) / 2, bg=False))
                ex = x0 + cw if not right_side else x0
                ey = y0 + ch / 2
                vx, vy = hx - ex, hy - ey
                Lv = math.hypot(vx, vy) or 1.0
                qx, qy = hx - vx / Lv * (halo / 2 + 0.6), hy - vy / Lv * (halo / 2 + 0.6)      # 바깥 둘레 바로 앞에서 멈춘다
                conns.append((ex, ey, qx, qy, col))

        side_cards(left, 0.0, 0, False)
        side_cards(right, W - cw, L, True)
        for ex, ey, qx, qy, col in conns:
            x0, y0 = min(ex, qx), min(ey, qy)
            w_, h_ = max(abs(qx - ex), 0.3), max(abs(qy - ey), 0.3)
            kids.append(G.el('line', w_, h_, line=('SOLID', 0.7, col), p1=(ex - x0, ey - y0), p2=(qx - x0, qy - y0), at=(x0, y0), level=1,
                             head='NORMAL', tail='ARROW', hsz='MEDIUM_MEDIUM'))
        kids += cards
        for ex, ey, qx, qy, col in conns:      # 카드 쪽 점은 카드 테두리 위에
            kids.append(G.el('ellipse', 2.8, 2.8, fill=col, line=('SOLID', 0.5, '#FFFFFF'), at=(ex - 1.4, ey - 1.4), level=1))
        tp = self._hub_text(center, hub, size)      # 다섯 화살이 모이는 이름: 카드 제목보다 크게
        kids.append(G.el('ellipse', hub, hub, text=tp, fill=C['ink'], line=('SOLID', 1.2, '#FFFFFF'), margin=(1.0, 1.0, 0.4, 0.4),
                         at=(hx - hub / 2, hy - hub / 2), level=1, valign='CENTER'))
        grp = G.group(W, H, kids)
        self.add(d.p_obj(grp, pp=d.pp(align='CENTER', line=100, prev=1.2, nxt=1.2)))

    # ------------------------------------------------------------------ 말풍선 목소리
    def voices(self, items, cols=2, size=None, icon_bg=None):
        """설문·면담에서 들은 말: items = [(아이콘 이름, 누구, 말), …]. 얼굴 자리는 아이콘 원, 말은 말풍선 도형(고칠 수 있다)."""
        d, C, F, G = self.D, self.C, self.F, self.G
        _need(items, 'voices')
        size = size or self.Z['table']
        g = 4.0
        cw = (self.W - g * (cols - 1)) / cols
        aw = 18.0      # 얼굴 아래 이름('참여 기업 대표')이 낱말 가운데서 갈리지 않게
        bw = cw - aw - 1.0
        rows, hs = [], []
        for a in range(0, len(items), cols):
            row, hmax = [], 0.0
            for j in range(cols):
                if a + j >= len(items):
                    row += [Cell(''), Cell('')] + ([Cell('')] if j < cols - 1 else [])
                    continue
                ico, who, say = items[a + j]
                col = self._kcol(who, a + j, neutral=(C['ink'] if (a + j) % 2 else self._slate())) if getattr(self, '_ckeys', None) else self.series(a + j)
                ip = self.A.icon(ico, color='#FFFFFF', size=10.0, bg=col, shape='circle', stroke=1.8)
                av = [d.p_obj(self._pic(ip, 9.6, 9.6, alt='아이콘입니다.'), pp=d.pp(align='CENTER', line=100)),
                      d.p(who, pp=d.pp(align='CENTER', line=110, prev=0.6, keep_word=True), size=size - 1.2, bold=True, color=shade(col, 0.15), font=F['head'])]
                th = self._th(say, bw - 3.2 - 5.6 - 2.6 - 0.4, size, 135) + 4.2      # 말풍선 몸통 너비에서 글 여백(왼쪽 5.6, 오른쪽 2.6)을 뺀 자리
                tp = d.p(say, pp=d.pp(align='LEFT', line=135, keep_word=True), size=size, color=C['ink'], font=F['body'])
                body = [(x + 3.2, y) for x, y in S.g_round(bw - 3.2, th, (2.0, 2.0, 2.0, 2.0), n=5)]
                # 왼쪽 변(아래에서 위로 닫히는 변)에 꼬리를 끼운다
                poly = body + [(3.2, 6.8), (0.0, 5.2), (3.2, 3.6)]
                bub = G.poly(poly, text=tp, fill=tint(col, 0.9), line=('SOLID', 0.3, tint(col, 0.45)), margin=(5.6, 2.6, 1.6, 1.6), valign='CENTER')
                row += [Cell(av, va='TOP', margin=(0, 0, 0.4, 0)), Cell([d.p_obj(bub, pp=d.pp(align='LEFT', line=100))], va='TOP', margin=(0.6, 0, 0, 0))]
                if j < cols - 1:
                    row.append(Cell(''))
                hmax = max(hmax, th, 9.6 + self._lh(size - 1.2, 110) + 0.8)
            rows.append(row)
            hs.append(round(hmax + 1.6, 1))
        ws = []
        for j in range(cols):
            ws += [aw, round(cw - aw, 2)] + ([g] if j < cols - 1 else [])
        ws[-1] = round(self.W - sum(ws[:-1]), 2)
        self._obj(d.table(ws, rows, heights=hs, grid=False), prev=1.0, nxt=1.0)

    # ------------------------------------------------------------------ 피라미드(위계·비전 체계)
    def pyramid(self, items, size=None, pw=None, band=None, caption=None, mono=True):
        """피라미드: 위(좁은 꼭대기)에서 아래(넓은 바닥)로 층을 쌓는다. items = [(이름, 짧은 글, 설명), …](3~5층, 위층부터).
        층마다 이름·짧은 글은 층 가운데에, 설명은 오른쪽에 층 높이에 맞춰 두고 점선으로 잇는다. 맨 위층은 짙은 주색, 나머지는 과제 색.
        비전 → 목표 → 전략 → 기반처럼 위로 갈수록 좁아지는 위계에 쓴다."""
        d, C, F, G = self.D, self.C, self.F, self.G
        n = len(_need(items, 'pyramid', 2))
        size = size or self.Z['table']
        W = self.W
        Pw = pw or round(W * 0.5, 1)
        gap, lead = 1.4, 8.0
        dw = W - Pw - lead - 1.0      # 설명 너비
        dh = []
        for i, it in enumerate(items):
            desc = it[2] if len(it) > 2 else ''
            ds = size + 1.2 if i == 0 else size      # 꼭대기(비전)의 설명은 문서의 핵심 문장: 아래층 설명보다 크게·굵게
            dh.append(self._th(it[0], dw, size + 0.8, 120) + (self._th(desc, dw, ds, 140) + 0.6 if desc else 0.0))
        bh = band or max(13.0, max(dh) + 2.4)
        H = n * bh
        kids, texts = [], []
        cx = Pw / 2
        # 한 색(먹색)의 짙기로 층을 나눈다: 꼭대기(비전)가 가장 짙어 눈이 먼저 간다. 과제 색을 쓰면 아래층의 원색이 꼭대기보다 눈에 띈다.
        cols = ([mix(C['ink'], tint(C['ink'], 0.72), i / max(n - 1, 1)) for i in range(n)] if mono else
                [C['ink']] + [self.series(i) for i in range(n - 1)])
        for i, it in enumerate(items):
            y0, y1 = i * bh, (i + 1) * bh - gap
            w0, w1 = Pw * (y0 / H), Pw * ((y1) / H)
            w0 = max(w0, 0.0)
            col = cols[i]
            pts = [(cx, y0)] if i == 0 else [(cx - w0 / 2, y0), (cx + w0 / 2, y0)]
            pts += [(cx + w1 / 2, y1), (cx - w1 / 2, y1)]
            kids.append(G.poly(pts, fill=col, line=S.NOLINE, at=(0, 0), level=1))
            name, short = it[0], (it[1] if len(it) > 1 else '')
            tc = ink_on(col)
            ym = y0 + (y1 - y0) * (0.62 if i == 0 else 0.5)
            bw = max(w1 * (0.5 if i == 0 else 0.78), 14.0)
            tp = d.p(self._balance(name, bw, size + 1.0), pp=d.pp(align='CENTER', line=110), size=size + 1.0, bold=True, color=tc, font=F['head'])
            th = self._th(self._balance(name, bw, size + 1.0), bw, size + 1.0, 110)
            if short and i > 0:
                tp += d.p(self._balance(short, bw, size - 0.4), pp=d.pp(align='CENTER', line=110, prev=0.3), size=size - 0.4, color=tc, font=F['table'])
                th += self._th(short, bw, size - 0.4, 110) + 0.3
            texts.append(self._tbox(tp, bw, th + 0.6, cx - bw / 2, ym - (th + 0.6) / 2))
            # 오른쪽 설명: 층 오른쪽 변의 가운데에서 점선으로 잇는다
            yc = (y0 + y1) / 2
            xe = cx + (Pw * (yc / H)) / 2 + 1.0
            x2 = Pw + lead - 1.0
            dot = mix(col, C['ink'], 0.25)
            kids.append(G.el('line', max(x2 - xe, 0.3), 0.3, line=('DOT', 0.3, mix(dot, '#FFFFFF', 0.3) if i else C['ink']), p1=(0, 0), p2=(x2 - xe, 0), at=(xe, yc),
                             level=1))
            kids.append(G.el('ellipse', 1.8, 1.8, fill=dot, line=S.NOLINE, at=(x2 - 0.9, yc - 0.9), level=1))
            desc = it[2] if len(it) > 2 else ''
            dp = d.p(name, pp=d.pp(align='LEFT', line=120, keep_word=True), size=size + 0.8, bold=True,
                     color=(C['ink'] if (i == 0 or mono) else shade(col, 0.1)), font=F['head'])
            if desc:
                dp += d.p(desc, pp=d.pp(align='LEFT', line=140, prev=0.6, keep_word=True), size=size + 1.2 if i == 0 else size, bold=(i == 0),
                          color=C['ink'] if i == 0 else C['text'], font=F['head'] if i == 0 else F['body'])
            texts.append(self._tbox(dp, dw, dh[i] + 0.6, Pw + lead + 1.0, yc - (dh[i] + 0.6) / 2))
        grp = G.group(W, H, kids + texts)
        self.add(d.p_obj(grp, pp=d.pp(align='CENTER', line=100, prev=1.2, nxt=1.2)))
        if caption:
            self.caption(caption)

    # ------------------------------------------------------------------ 깔때기(단계별 인원)
    def funnel(self, items, unit='', size=None, fw=None, band=9.6, fmt='{:,.0f}', note=None, kind='funnel'):
        """깔때기: 단계를 거치며 줄어드는 수(모집 → 선발 → 수료 → 고용 → 정착). items = [(단계, 값, 짧은 글), …](3~6단계).
        띠 안에 단계와 값을, 오른쪽에 앞 단계 대비 비율과 짧은 글을 띠 높이에 맞춰 둔다. 한 색의 짙기로 단계를 나눈다. 값은 받은 자료의 숫자만."""
        d, C, F, G = self.D, self.C, self.F, self.G
        n = len(_need(items, 'funnel', 2))
        size = size or self.Z['table']
        if kind == 'bars':
            return self._stage_bars(items, unit, size, band, fmt, note)
        W = self.W
        Fw = fw or round(W * 0.52, 1)
        gap = 1.2
        base = C['accent']
        cols = [mix(shade(base, 0.15), tint(base, 0.42), i / max(n - 1, 1)) for i in range(n)]
        dw = W - Fw - 9.0
        kids, texts = [], []
        H = n * band
        for i, it in enumerate(items):
            name, v = it[0], it[1]
            short = it[2] if len(it) > 2 else ''
            y0, y1 = i * band, (i + 1) * band - gap
            wt = Fw * (1.0 - 0.56 * i / n)
            wb = Fw * (1.0 - 0.56 * (i + 1) / n) + (Fw * 0.56 / n) * (gap / band)
            cx = Fw / 2
            kids.append(G.poly([(cx - wt / 2, y0), (cx + wt / 2, y0), (cx + wb / 2, y1), (cx - wb / 2, y1)], fill=cols[i], line=S.NOLINE, at=(0, 0), level=1))
            tc = ink_on(cols[i])
            lab = f'{name}  {{b:{tc[1:]}:{fmt.format(v)}{unit}}}'
            bw = wb * 0.9
            ls_ = size + (1.4 if i == n - 1 else 0.6)      # 마지막 단계는 최종 성과: 한 단계 크게
            tp = d.p(lab, pp=d.pp(align='CENTER', line=110), size=ls_, bold=True, color=tc, font=F['head'])
            th = self._lh(ls_, 110) + 0.6
            texts.append(self._tbox(tp, bw, th, cx - bw / 2, (y0 + y1) / 2 - th / 2))
            yc = (y0 + y1) / 2
            rate = f'{v / items[i - 1][1] * 100:.0f}%' if i and items[i - 1][1] else ''
            x1 = cx + wt / 2 - (wt - wb) / 4 + 1.0
            kids.append(G.el('line', max(Fw + 5.0 - x1, 0.3), 0.3, line=('DOT', 0.3, C['muted']), p1=(0, 0), p2=(Fw + 5.0 - x1, 0), at=(x1, yc), level=1))
            # 비율과 짧은 글을 두 칸으로: 짧은 글의 둘째 줄이 글의 시작선에 맞는다
            rwid = self.D.est_mm('앞 단계의 100%', size) * 1.08 + 2.4
            rp = d.p(f'{{b:{shade(base, 0.1)[1:]}:{"앞 단계의 " + rate if rate else "출발"}}}', pp=d.pp(align='LEFT', line=125), size=size, color=C['text'],
                     font=F['body'])
            rh = self._lh(size, 125) + 0.4
            texts.append(self._tbox(rp, rwid, rh, Fw + 6.5, yc - rh / 2))
            if short:
                dp = d.p(short, pp=d.pp(align='LEFT', line=125, keep_word=True), size=size, color=C['text'], font=F['body'])
                dh = self._th(short, dw - rwid, size, 125) + 0.4
                texts.append(self._tbox(dp, dw - rwid, dh, Fw + 6.5 + rwid, yc - dh / 2))
        grp = G.group(W, H, kids + texts)
        self.add(d.p_obj(grp, pp=d.pp(align='CENTER', line=100, prev=1.2, nxt=1.0)))
        if note:
            self.add(d.p(note, pp=d.pp(align='LEFT', line=125, prev=0.6, keep_word=True), size=size - 0.6, color=C['muted'], font=F['body']))

    def _stage_bars(self, items, unit, size, band, fmt, note):
        """단계별 인원 막대(funnel(kind='bars')): 막대 길이가 값에 비례한다(깔때기 모양보다 수치가 정직하게 보인다).
        왼쪽에 단계 이름(오른쪽 맞춤), 가운데 막대와 값, 오른쪽에 앞 단계 대비 비율과 짧은 글. 색 열쇠(color_keys)가 있으면 단계 이름의 색."""
        d, C, F, G = self.D, self.C, self.F, self.G
        n = len(items)
        W = self.W
        lw = max(18.0, max(self.D.est_mm(it[0], size + 0.8) for it in items) * 1.06 + 3.0)
        rw = round(W * 0.42, 1)
        bmax = W - lw - rw - 6.0
        vmax = max(float(it[1]) for it in items) or 1.0
        bh = band - 2.4
        H = n * band
        kids, texts = [], []
        grad = [mix(C['ink'], tint(C['ink'], 0.6), i / max(n - 1, 1)) for i in range(n)]
        for i, it in enumerate(items):
            name, v = it[0], float(it[1])
            short = it[2] if len(it) > 2 else ''
            col = self._kcol(name, i, neutral=grad[i]) if getattr(self, '_ckeys', None) else grad[i]
            y0 = i * band + 1.2
            yc = y0 + bh / 2
            bw = max(bmax * v / vmax, 1.0)
            kids.append(G.el('rect', bw, bh, fill=col, line=S.NOLINE, at=(lw, y0), level=1))
            last = i == n - 1
            ls_ = size + (1.4 if last else 0.6)      # 마지막 단계는 최종 성과: 한 단계 크게
            np_ = d.p(name, pp=d.pp(align='RIGHT', line=110), size=ls_, bold=True, color=C['ink'] if not last else shade(col, 0.15), font=F['head'])
            th = self._lh(ls_, 110) + 0.6
            texts.append(self._tbox(np_, lw - 2.6, th, 0.0, yc - th / 2))
            vt = f'{fmt.format(v)}{unit}'
            vw = self.D.est_mm(vt, ls_) * 1.1 + 3.0
            inside = bw >= vw + 1.0
            vp = d.p(vt, pp=d.pp(align='RIGHT' if inside else 'LEFT', line=110), size=ls_, bold=True, color=ink_on(col) if inside else shade(col, 0.2), font=F['num'])
            texts.append(self._tbox(vp, vw, th, (lw + bw - vw - 0.4) if inside else (lw + bw + 1.2), yc - th / 2))
            rate = f'{v / float(items[i - 1][1]) * 100:.0f}%' if i and items[i - 1][1] else ''
            # 비율과 짧은 글을 두 칸으로 나눈다: 짧은 글이 두 줄이 되어도 둘째 줄이 글의 시작선에 맞는다
            rcol = shade(C['accent'], 0.1)
            rwid = self.D.est_mm('앞 단계의 100%', size) * 1.08 + 2.4
            rp = d.p(f'{{b:{rcol[1:]}:{"앞 단계의 " + rate if rate else "출발"}}}', pp=d.pp(align='LEFT', line=125), size=size, color=C['text'], font=F['body'])
            rh = self._lh(size, 125) + 0.4
            texts.append(self._tbox(rp, rwid, rh, W - rw, yc - rh / 2))
            if short:
                dp = d.p(short, pp=d.pp(align='LEFT', line=125, keep_word=True), size=size, color=C['text'], font=F['body'])
                dh = self._th(short, rw - rwid, size, 125) + 0.4
                texts.append(self._tbox(dp, rw - rwid, dh, W - rw + rwid, yc - dh / 2))
        kids.append(G.el('line', 0.3, H, line=('SOLID', 0.5, C['ink']), p1=(0, 0), p2=(0, H), at=(lw, 0), level=1))      # 막대가 시작하는 기준선
        grp = G.group(W, H, kids + texts)
        self.add(d.p_obj(grp, pp=d.pp(align='CENTER', line=100, prev=1.2, nxt=1.0)))
        if note:
            self.add(d.p(note, pp=d.pp(align='LEFT', line=125, prev=0.6, keep_word=True), size=size - 0.6, color=C['muted'], font=F['body']))

    # ------------------------------------------------------------------ 단계 로드맵(시간 축 + 이정표 + 단계 카드)
    def roadmap(self, phases, size=None, card_h=None, icons=None):
        """단계 로드맵: 가로 시간 축 위에 기간과 이정표, 아래에 단계 카드(이름 + 할 일). phases = [(기간, 단계 이름, [할 일…], 이정표), …](3~5단계).
        축은 끝에 화살촉이 있는 굵은 선, 단계가 시작하는 자리에 과제 색 표지. 계단식 로드맵 대신 같은 높이로 나란히 둔다."""
        d, C, F, G = self.D, self.C, self.F, self.G
        n = len(_need(phases, 'roadmap', 2))
        size = size or self.Z['table']
        W = self.W
        pw = W / n
        cw = pw - 3.0
        top_h = max(self._th(p[0], cw, size + 0.4, 115) + (self._th('◆ ' + p[3], cw, size - 0.2, 115) + 0.4 if len(p) > 3 and p[3] else 0) for p in phases) + 1.0
        ya = top_h + (5.0 if icons else 2.6)      # 축의 가운데(아이콘 표지는 크므로 더 띄운다)
        body = []
        for p in phases:
            tasks = p[2] if len(p) > 2 else []
            hh = self._lh(size + 0.8, 115) + 1.2 + sum(self._th('· ' + t, cw - 5.0, size, 130) for t in tasks) + 3.2
            body.append(hh)
        ch = card_h or max(body)
        yc0 = ya + (6.6 if icons else 5.2)
        H = yc0 + ch + 0.4
        kids, texts = [], []
        kids.append(G.el('rect', W - 7.2, 1.6, fill=tint(C['ink'], 0.25), line=S.NOLINE, at=(3.2, ya - 0.8), level=1))
        kids.append(G.poly([(W - 4.6, ya - 3.0), (W, ya), (W - 4.6, ya + 3.0)], fill=tint(C['ink'], 0.25), line=S.NOLINE, at=(0, 0), level=1))
        for i, p in enumerate(phases):
            col = self._kcol(p[1], i)
            x0 = i * pw
            mx = x0 + 3.2
            if icons and i < len(icons) and icons[i]:      # 단계 표지: 색 원 아이콘
                mx = x0 + 4.4
                kids.append(G.el('ellipse', 9.4, 9.4, fill='#FFFFFF', line=S.NOLINE, at=(mx - 4.7, ya - 4.7), level=1))
                kids.append(self._icon_el(icons[i], 8.4, col, mx - 4.2, ya - 4.2))
            else:
                kids.append(G.el('ellipse', 5.0, 5.0, fill=col, line=('SOLID', 0.8, '#FFFFFF'), at=(mx - 2.5, ya - 2.5), level=1))
            tp = d.p(p[0], pp=d.pp(align='LEFT', line=115, keep_word=True), size=size + 0.4, bold=True, color=shade(col, 0.1), font=F['head'])
            if len(p) > 3 and p[3]:
                tp += d.p(f'{{c:{col[1:]}:◆}} {p[3]}', pp=d.pp(align='LEFT', line=115, prev=0.4, keep_word=True), size=size - 0.2, color=C['text'], font=F['table'])
            texts.append(self._tbox(tp, cw, top_h, x0 + 0.6, 0.0))
            # 단계 카드: 위에 색 막대, 옅은 바탕
            kids.append(G.el('rect', cw, ch, fill=tint(col, 0.93), line=S.NOLINE, round_=6, at=(x0, yc0), level=1))
            kids.append(G.el('rect', cw, 1.4, fill=col, line=S.NOLINE, at=(x0, yc0), level=1))
            cp = d.p(f'{i + 1:02d}  {p[1]}', pp=d.pp(align='LEFT', line=115, keep_word=True), size=size + 0.8, bold=True, color=shade(col, 0.12), font=F['head'])
            for t in (p[2] if len(p) > 2 else []):
                cp += d.p(f'·⇥{t}', pp=d.pp(align='LEFT', line=130, left=2.4, indent=-2.4, tab=1, prev=0.6 if t == p[2][0] else 0.2, keep_word=True), size=size,
                          color=C['text'], font=F['table'])
            texts.append(G.el('rect', cw, ch - 1.6, text=cp, fill=None, line=S.NOLINE, margin=(2.6, 2.4, 1.6, 1.0), at=(x0, yc0 + 1.6), level=1, valign='TOP'))
        grp = G.group(W, H, kids + texts)
        self.add(d.p_obj(grp, pp=d.pp(align='CENTER', line=100, prev=1.2, nxt=1.2)))

    # ------------------------------------------------------------------ 2×2 매트릭스(우선순위·위치 짓기)
    def matrix(self, items, x_label=('낮음', '높음'), y_label=('낮음', '높음'), x_title='', y_title='', quads=None, side=None, size=None, mw=None, mh=None,
               side_pos='right'):
        """2×2 매트릭스: 두 기준으로 항목의 자리를 보인다(효과–실행 난이도, 중요도–시급성). items = [(이름, x, y), …](x·y는 0~1).
        quads = (왼쪽 위, 오른쪽 위, 왼쪽 아래, 오른쪽 아래) 칸 이름. 오른쪽 위 칸을 가장 짙게 칠해 먼저 할 일을 드러낸다.
        side=[(머리, 글), …]이면 설명을 붙인다: side_pos='right'(오른쪽) | 'below'(아래에 칸 이름 색의 단으로 나란히. 매트릭스를 본문 너비로 크게).
        점·칸 이름·설명 머리는 칸마다 같은 색이다(설명 머리가 칸 이름과 같으면 그 칸 색). 점 이름은 가운데 선을 넘지 않는 쪽에 붙인다."""
        d, C, F, G = self.D, self.C, self.F, self.G
        _need(items, 'matrix', 1)
        size = size or self.Z['table']
        below = bool(side) and side_pos == 'below'
        Mw = mw or (round(self.W - 9.0, 1) if below else (round(self.W * 0.56, 1) if side else round(self.W * 0.8, 1)))
        Mh = mh or round(Mw * (0.4 if below else 0.66), 1)
        ax = 9.0      # 세로축 이름 자리
        ay = 7.5      # 가로축 이름 자리
        W, H = Mw + ax, Mh + ay
        kids, texts = [], []
        acc, pop = C['accent'], C.get('pop', C['accent'])
        fills = [tint(acc, 0.9), tint(pop, 0.8), tint(acc, 0.95), tint(acc, 0.9)]
        qcols = [shade(acc, 0.25), shade(pop, 0.2), self._slate(), self._slate()]      # 칸 색: 오른쪽 위(먼저 할 일)는 강조색, 아래 두 칸은 회청색
        if getattr(self, '_ckeys', None):      # 색 열쇠가 있는 문서: 칸은 먹색·회청색으로만(과제 색과 뜻이 겹치지 않게). 먼저 할 칸이 가장 짙다
            qcols = [mix(C['ink'], self._slate(), 0.5), C['ink'], self._slate(0.1), self._slate(0.1)]
            fills = [tint(qcols[0], 0.9), tint(C['ink'], 0.82), tint(self._slate(), 0.92), tint(self._slate(), 0.9)]
        hw, hh = Mw / 2, Mh / 2
        for k, (qx, qy) in enumerate([(0, 0), (1, 0), (0, 1), (1, 1)]):
            kids.append(G.el('rect', hw - 0.6, hh - 0.6, fill=fills[k], line=S.NOLINE, at=(ax + qx * hw + 0.3, qy * hh + 0.3), level=1))
            if quads and k < len(quads) and quads[k]:
                qc = qcols[k]
                tp = d.p(quads[k], pp=d.pp(align='RIGHT' if qx else 'LEFT', line=110), size=size - 0.2, bold=True, color=qc, font=F['head'])
                texts.append(self._tbox(tp, hw - 6.0, self._lh(size - 0.2, 110) + 0.6, ax + qx * hw + (4.0 if qx == 0 else 2.0), qy * hh + (1.6 if qy == 0 else hh - 6.0)))
        # 축: 왼쪽 아래에서 오른쪽·위로 화살표
        kids.append(G.el('line', Mw, 0.3, line=('SOLID', 0.6, C['ink']), p1=(0, 0), p2=(Mw, 0), at=(ax, Mh), level=1, tail='ARROW', hsz='MEDIUM_MEDIUM'))
        kids.append(G.el('line', 0.3, Mh, line=('SOLID', 0.6, C['ink']), p1=(0, Mh), p2=(0, 0), at=(ax, 0), level=1, tail='ARROW', hsz='MEDIUM_MEDIUM'))
        ls = size - 0.6
        lh = self._lh(ls, 110) + 0.4
        lw_, tw_ = Mw * 0.22, Mw * 0.5      # 가로축 이름: 왼쪽 끝 | 가운데 제목 | 오른쪽 끝(서로 겹치지 않는 자리)
        for txt, x, wbox, al in ((x_label[0], ax + 1.0, lw_, 'LEFT'), (x_title, ax + Mw * 0.25, tw_, 'CENTER'), (x_label[1], ax + Mw - 1.0 - lw_, lw_, 'RIGHT')):
            if txt:
                texts.append(self._tbox(d.p(txt, pp=d.pp(align=al, line=110), size=ls, bold=(txt == x_title), color=C['muted'] if txt != x_title else C['ink'],
                                            font=F['head'] if txt == x_title else F['table']), wbox, lh, x, Mh + 1.6))
        yl = (y_label[1] + '↵↑' if False else y_label[1])
        for txt, y in ((y_label[1], 0.6), (y_title, Mh / 2 - lh * 1.5), (y_label[0], Mh - lh - 0.6)):
            if txt:
                t2 = '↵'.join(txt.split(' ')) if txt == y_title else txt
                nl = t2.count('↵') + 1
                texts.append(self._tbox(d.p(t2, pp=d.pp(align='CENTER', line=110), size=ls, bold=(txt == y_title), color=C['ink'] if txt == y_title else C['muted'],
                                            font=F['head'] if txt == y_title else F['table']), ax - 1.0, lh * nl, 0.0, y))
        for i, it in enumerate(items):
            name, x, y = it[0], float(it[1]), float(it[2])
            px, py = ax + 2.0 + x * (Mw - 4.0), (1.0 - y) * (Mh - 4.0) + 2.0
            k = (0 if y >= 0.5 else 2) + (1 if x >= 0.5 else 0)      # 점이 놓인 칸
            col = qcols[k]
            kids.append(G.el('ellipse', 3.6, 3.6, fill=col, line=('SOLID', 0.6, '#FFFFFF'), at=(px - 1.8, py - 1.8), level=1))
            nw = self.D.est_mm(name, size) * 1.08 + 2.0
            mid = ax + hw
            # 이름은 점 오른쪽이 기본. 가운데 세로선이나 오른쪽 끝을 넘으면 왼쪽에 붙인다(칸 경계를 넘지 않게)
            over_r = (px + 2.6 + nw > mid - 0.8) if px < mid else (px + 2.6 + nw > ax + Mw - 1.0)
            left = over_r and ((px - 2.6 - nw > ax + 0.8) if px < mid else (px - 2.6 - nw > mid + 0.8))
            tp = d.p(name, pp=d.pp(align='RIGHT' if left else 'LEFT', line=110), size=size, bold=True, color=shade(col, 0.1), font=F['head'])
            texts.append(self._tbox(tp, nw, self._lh(size, 110) + 0.6, (px - 2.6 - nw) if left else (px + 2.6), py - (self._lh(size, 110) + 0.6) / 2))
        grp = G.group(W, H, kids + texts)
        if not side:
            return self.add(d.p_obj(grp, pp=d.pp(align='CENTER', line=100, prev=1.2, nxt=1.2)))
        qmap = {q: qcols[k] for k, q in enumerate(quads or []) if q}
        scols = [qmap.get(hd, self._kcol(hd, i)) for i, (hd, _) in enumerate(side)]
        if not below:
            return self._with_side(grp, W, H, side, size, numbered=True, cols=scols)
        self.add(d.p_obj(grp, pp=d.pp(align='CENTER', line=100, prev=1.2, nxt=1.6)))
        m = len(side)
        g_ = 4.0
        cw = round((self.W - g_ * (m - 1)) / m, 2)
        cells, ws, hmax = [], [], 0.0
        for i, (hd, body) in enumerate(side):
            col = scols[i]
            ps = [d.p(f'{{g:{col[1:]}:{i + 1:02d}}}  {{b:{col[1:]}:{hd}}}', pp=d.pp(align='LEFT', line=115, keep_word=True), size=size + 0.8, bold=True,
                      color=C['ink'], font=F['head']),
                  d.p(body, pp=d.pp(align='LEFT', line=140, prev=0.8, keep_word=True), size=size, color=C['text'], font=F['body'])]
            hmax = max(hmax, self._lh(size + 0.8, 115) + 0.8 + self._th(body, cw - 1.0, size, 140))
            if i:
                cells.append(Cell('', margin=(0, 0, 0, 0), size=1, line=100))
                ws.append(g_)
            cells.append(Cell(ps, bfid=d.bf(t=('SOLID', 0.8, col)), va='TOP', margin=(0.2, 0.2, 1.6, 0.6)))
            ws.append(cw)
        ws[-1] = round(self.W - sum(ws[:-1]), 2)
        self._obj(d.table(ws, [cells], heights=[round(hmax + 2.6, 1)], grid=False), prev=0.0, nxt=1.0)

    # ------------------------------------------------------------------ 결합 모형(A + B + C → 결과)
    def combine(self, parts, result, size=None, lw=None, logo=False, logo_words=None, icons=None):
        """결합 모형: 왼쪽 요소들을 더해(+) 오른쪽 결과를 만든다. parts = [(이름, 짧은 글), …](2~4개), result = (이름, 짧은 글[, [항목…]]).
        학습한 계획서에서 '교육과정 + 수업 틀 + 지원 체제 → 모형'처럼 구성 요소를 보일 때 쓴 꼴이다.
        결과의 항목을 (값, 이름) 짝으로 주면 결과 칸 아래에 큰 숫자 줄로 둔다(예: ('90%', '실습 수료')). 값은 받은 자료의 숫자만.
        icons=['graduation-cap', …]이면 왼쪽 칸마다 색 원 아이콘을 둔다(색 막대 대신).
        logo=True면 결과 이름의 영문 낱자마다 과제 색을 옅게 입힌다(로고와 같은 색 차례). logo_words=['실습', '고용', …]이면 그 아래에
        낱자와 뜻을 한 줄로 풀어 적는다(J 실습 · U 고용 …: 로고가 곧 색 범례)."""
        d, C, F, G = self.D, self.C, self.F, self.G
        n = len(_need(parts, 'combine', 2))
        size = size or self.Z['table']
        W = self.W
        Lw = lw or round(W * 0.46, 1)
        aw = 15.0
        Rw = W - Lw - aw - 4.0
        tw_ = Lw - (16.0 if icons else 8.0)
        hs = [max(self._lh(size + 1.0, 115) + (self._th(p[1], tw_, size, 130) + 0.6 if len(p) > 1 and p[1] else 0) + 4.4, 13.0) for p in parts]
        pg = 6.4      # + 자리
        H = sum(hs) + pg * (n - 1)
        kids, texts = [], []
        y = 0.0
        for i, p in enumerate(parts):
            col = self._kcol(p[0], i)
            kids.append(G.el('rect', Lw, hs[i], fill=tint(col, 0.92), line=('SOLID', 0.6, col), round_=10, at=(0, y), level=1))
            ic = icons[i] if icons and i < len(icons) else None
            if ic:
                kids.append(self._icon_el(ic, 9.0, col, 3.0, y + (hs[i] - 9.0) / 2))
            else:
                kids.append(G.el('rect', 2.4, hs[i] - 3.0, fill=col, line=S.NOLINE, round_=50, at=(2.4, y + 1.5), level=1))
            tx_ = 14.6 if ic else 6.6
            tp = d.p(p[0], pp=d.pp(align='LEFT', line=115, keep_word=True), size=size + 1.0, bold=True, color=shade(col, 0.12), font=F['head'])
            if len(p) > 1 and p[1]:
                tp += d.p(p[1], pp=d.pp(align='LEFT', line=130, prev=0.6, keep_word=True), size=size, color=C['text'], font=F['table'])
            texts.append(G.el('rect', Lw - tx_ - 1.4, hs[i], text=tp, fill=None, line=S.NOLINE, margin=(0, 1.0, 0.6, 0.6), at=(tx_, y), level=1, valign='CENTER'))
            y += hs[i]
            if i < n - 1:
                # '+' 글자는 글꼴마다 기준선과 폭이 달라 원 가운데서 어긋난다: 글자 대신 가로·세로 막대 둘로 그려 정확히 가운데에 둔다
                cx_, cy_ = Lw / 2, y + pg / 2
                cd_ = min(5.0, pg - 1.2)      # 원은 위아래 카드 테두리에 닿지 않게(간격보다 1.2mm 작게)
                kids.append(G.el('ellipse', cd_, cd_, fill='#FFFFFF', line=('SOLID', 0.5, C['muted']), at=(cx_ - cd_ / 2, cy_ - cd_ / 2), level=1))
                kids.append(G.el('rect', cd_ * 0.52, 0.66, fill=C['ink'], line=S.NOLINE, at=(cx_ - cd_ * 0.26, cy_ - 0.33), level=1))
                kids.append(G.el('rect', 0.66, cd_ * 0.52, fill=C['ink'], line=S.NOLINE, at=(cx_ - 0.33, cy_ - cd_ * 0.26), level=1))
                y += pg
        # 가운데 큰 화살(덩어리 화살표)
        ah = min(H * 0.42, 26.0)
        x0 = Lw + 2.0
        ym = H / 2
        kids.append(G.poly([(x0, ym - ah * 0.28), (x0 + aw * 0.52, ym - ah * 0.28), (x0 + aw * 0.52, ym - ah / 2), (x0 + aw, ym), (x0 + aw * 0.52, ym + ah / 2),
                            (x0 + aw * 0.52, ym + ah * 0.28), (x0, ym + ah * 0.28)], fill=tint(C['ink'], 0.62), line=S.NOLINE, at=(0, 0), level=1))      # 옅게: 판과 카드보다 무겁지 않게
        # 결과
        rx = Lw + aw + 4.0
        name, short = result[0], (result[1] if len(result) > 1 else '')
        its = result[2] if len(result) > 2 else []
        figs = [t for t in its if isinstance(t, (tuple, list))]
        its = [t for t in its if not isinstance(t, (tuple, list))]
        popc = C.get('pop', C['accent'])
        # 결과 판의 위계: 모형 이름이 판에서 가장 크고 굵다(숫자 줄보다 크게).
        # logo=True이고 이름이 영문 낱자로 시작하면 낱자마다 과제 색 네모(흰 굵은 글자)로 로고를 세우고, 네모 아래에 낱자의 뜻(logo_words)을 단다.
        m_ = re.match(r'([A-Za-z]+)(.*)$', name) if logo else None
        kids.append(G.el('rect', Rw, H, fill=C['ink'], line=S.NOLINE, round_=8, at=(rx, 0), level=1))
        fv, fl = size + 5.0, size - 0.2      # 숫자 줄은 모형 이름보다 작게
        fh = self._lh(fv, 100) + self._lh(fl, 110) + 1.6
        fy = H - fh - 3.0
        top_h = (fy - 2.0) if figs else H
        if figs and m_:      # 로고·한 줄 글·숫자 줄을 한 덩어리로 판 가운데에 둔다(가운데가 비지 않게)
            ts0 = min(11.0, (Rw - 10.0) / 4.5)
            blk0 = ts0 + 0.8 + (self._lh(size - 0.4, 110) + 0.4 if logo_words else 0) + ((self._th(short, Rw - 8.0, size + 1.2, 125) + 2.4) if short else 0)
            gap0 = 7.0
            y_top = max((H - (blk0 + gap0 + fh)) / 2, 3.0)
            fy = y_top + blk0 + gap0
            top_h = 2 * y_top + blk0      # 아래에서 위 덩어리의 시작 = (top_h - 덩어리 높이) / 2 = y_top
        if m_:
            word, rest = m_.group(1), m_.group(2).strip()
            nL = len(word)
            # 로고 네모와 뒤 글('모형')을 한 덩어리로 판 가운데에 둔다. 덩어리 너비는 글이 '실제로 보이는' 너비로 잡고(글 상자 너비로 잡으면
            # 상자 오른쪽 빈자리만큼 덩어리가 왼쪽으로 쏠린다), 글 상자는 넉넉히 넓게 두되 보이는 글의 가운데에 맞춘다.
            vis_k = 0.91 if '윤고딕' in str(F['display']) else 0.97
            rest_vis = self.D.est_mm(rest, size + 6.0) * vis_k if rest else 0.0
            ts = min(11.0, (Rw - 10.0 - (rest_vis + 3.0 if rest else 0)) / (nL + 0.12 * (nL - 1)))      # 네모 한 변
            tg = ts * 0.12
            rest_w = (self.D.est_mm(rest, size + 6.0) * 1.15 + 3.0) if rest else 0.0      # 글 상자(줄이 꺾이지 않게 넉넉히)
            row_w = nL * ts + (nL - 1) * tg + (2.6 + rest_vis if rest else 0.0)
            wl = self._lh(size - 0.4, 110) + 0.4 if logo_words else 0.0
            sl = (self._th(short, Rw - 8.0, size + 1.2, 125) + 2.4) if short else 0.0
            blk = ts + (0.8 + wl if logo_words else 0.0) + sl + self._lh(size, 125) * len(its)
            y_ = max((top_h - blk) / 2, 2.0)
            x_ = rx + (Rw - row_w) / 2
            shp, _, _ = self._logo_tiles(word, logo_words, ts, x_, y_, size, on_dark=True)
            kids.extend(shp)
            if rest:
                rp = d.p(rest, pp=d.pp(align='CENTER', line=100), size=size + 6.0, bold=True, color='#FFFFFF', font=F['display'])
                cxr = x_ + nL * ts + (nL - 1) * tg + 2.6 + rest_vis / 2      # 보이는 글의 가운데
                texts.append(self._tbox(rp, rest_w, ts, cxr - rest_w / 2, y_))
            yy = y_ + ts + (0.8 + wl if logo_words else 0.0)
            if short or its:
                sp_ = d.p(short or '', pp=d.pp(align='CENTER', line=125, keep_word=True), size=size + 1.2, bold=True, color=tint(C['ink'], 0.88), font=F['head'])
                for t in its:
                    sp_ += d.p(f'{{c:{tint(popc, 0.35)[1:]}:●}} {t}', pp=d.pp(align='CENTER', line=125, prev=0.3, keep_word=True), size=size, color='#FFFFFF',
                               font=F['table'])
                hh_ = sl + self._lh(size, 125) * len(its)
                texts.append(self._tbox(sp_, Rw - 8.0, max(hh_ - 1.0, 4.0), rx + 4.0, yy + 1.6))
        else:
            ns = size + 5.0
            tp = d.p(name, pp=d.pp(align='CENTER', line=110, keep_word=True), size=ns, bold=True, color='#FFFFFF', font=F['display'])
            th = self._th(name, Rw - 6.0, ns, 110)
            if short:
                tp += d.p(short, pp=d.pp(align='CENTER', line=125, prev=1.6, keep_word=True), size=size + 1.2, bold=True, color=tint(C['ink'], 0.86), font=F['head'])
                th += self._th(short, Rw - 6.0, size + 1.2, 125) + 1.6
            for t in its:
                tp += d.p(f'{{c:{tint(popc, 0.35)[1:]}:●}} {t}', pp=d.pp(align='CENTER', line=125, prev=0.8 if t == its[0] else 0.3, keep_word=True),
                          size=size, color='#FFFFFF', font=F['table'])
                th += self._lh(size, 125) + 0.5
            texts.append(G.el('rect', Rw - 6.0, max(th + 1.0, 6.0), text=tp, fill=None, line=S.NOLINE, margin=(0, 0, 0, 0),
                              at=(rx + 3.0, max((top_h - th - 1.0) / 2, 1.0)), level=1, valign='CENTER'))
        if figs:      # 결과 판 아래: 숫자 줄(값은 이름의 뜻 색, 이름은 옅은 흰 글)
            kids.append(G.el('line', Rw - 10.0, 0.3, line=('SOLID', 0.3, tint(C['ink'], 0.45)), p1=(0, 0), p2=(Rw - 10.0, 0), at=(rx + 5.0, fy - 1.4), level=1))
            fw_ = (Rw - 4.0) / len(figs)
            for j, f in enumerate(figs):
                fc = tint(self._kcol(f[1], j, neutral=popc), 0.45) if getattr(self, '_ckeys', None) else tint(popc, 0.3)      # 짙은 판 위에서 또렷하게(파랑은 남색 판과 대비가 약하다)      # 색 열쇠가 있으면 이름의 뜻대로
                fp = d.p(str(f[0]), pp=d.pp(align='CENTER', line=100), size=fv, bold=True, color=fc, font=F['num'])
                fp += d.p(str(f[1]), pp=d.pp(align='CENTER', line=110, prev=0.8), size=fl, color=tint(C['ink'], 0.85), font=F['table'])
                texts.append(self._tbox(fp, fw_, fh, rx + 2.0 + j * fw_, fy))
        grp = G.group(W, H, kids + texts)
        self.add(d.p_obj(grp, pp=d.pp(align='CENTER', line=100, prev=1.2, nxt=1.2)))

    # ------------------------------------------------------------------ 세로 막대·꺾은선 그래프(한글 도형)
    def colchart(self, labels, series, names=None, unit='', suffix='', h=36.0, w=None, fmt='{:g}', colors=None, ymin=None, ymax=None, size=None,
                 kind='bar', note=None, align='CENTER', key_colors=None, point_labels='all'):
        """세로 막대 그래프(계열이 둘 이상이면 묶은 막대) 또는 꺾은선(kind='line')을 한글 도형으로 그린다.
        막대·점·값·이름이 모두 한글 도형과 글이라 받은 사람이 한글에서 값과 색을 고칠 수 있다(그림으로 붙인 그래프와 다르다).
        labels: 가로 이름, series: [[값…], …], names: 계열 이름(둘 이상이면 오른쪽 위에 범례). suffix: 값 뒤에 붙는 말('%', '명').
        unit: 왼쪽 위의 단위 표기. 두 계열(시범·목표, 지난해·올해)이면 앞 계열은 회색으로 물러나고 뒤 계열이 주색이 된다.
        막대는 0에서 시작한다(ymin은 꺾은선에만 쓴다). 값은 받은 자료의 숫자만 쓴다."""
        d, C, F, G = self.D, self.C, self.F, self.G
        n = len(_need(labels, 'colchart', 2))
        series = [[float(v) for v in sv] for sv in series]
        m = len(series)
        size = size or self.Z['table']
        Wc = w or self.W
        if colors is None:
            colors = [tint(C['ink'], 0.6), C['accent']] if m == 2 else ([C['accent']] if m == 1 else [self.series(k) for k in range(m)])
        ls = size - 0.4
        lg_h = (self._lh(ls, 110) + 2.4) if ((names and m > 1) or unit) else 0.0
        vh = self._lh(size, 105) + 0.8
        gw = Wc / n
        lab_h = max(self._th(x, gw - 2.0, size, 115) for x in labels) + 1.8
        top = lg_h + vh + 0.6
        vmax = ymax or max(max(sv) for sv in series) or 1.0
        lo = (ymin if (kind == 'line' and ymin is not None) else 0.0)
        H = top + h + lab_h
        y0 = top + h      # 바닥선
        kids, texts = [], []
        ax = 0.0
        if kind == 'line' and lo:      # 0에서 시작하지 않는 꺾은선: 왼쪽에 눈금 값과 옅은 눈금선을 둔다(어디서 시작하는지 보이게)
            span = vmax - lo
            step = next(st for st in (0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000) if span / st <= 4)
            vmax = math.ceil(vmax / step) * step
            ax = max(self.D.est_mm(fmt.format(vmax), ls) * 1.1 + 2.0, 7.0)
            t = lo
            while t <= vmax + 1e-9:
                yy = y0 - h * (t - lo) / (vmax - lo)
                if t > lo:
                    kids.append(G.el('line', Wc - ax, 0.3, line=('DOT', 0.2, C['line']), p1=(0, 0), p2=(Wc - ax, 0), at=(ax, yy), level=1))
                lh_ = self._lh(ls, 105) + 0.4
                texts.append(self._tbox(d.p(fmt.format(t) if t % 1 else f'{t:g}', pp=d.pp(align='RIGHT', line=105), size=ls - 0.4, color=C['muted'], font=F['num']),
                                        ax - 1.6, lh_, 0.0, yy - lh_ / 2))
                t += step
        Y = lambda v: y0 - h * (v - lo) / max(vmax - lo, 1e-9)
        gw = (Wc - ax) / n
        kids.append(G.el('line', Wc - ax, 0.3, line=('SOLID', 0.5, C['ink']), p1=(0, 0), p2=(Wc - ax, 0), at=(ax, y0), level=1))
        vs_ = size - 0.2
        if kind == 'line':
            for k, sv in enumerate(series):
                col = colors[k % len(colors)]
                pts = [(ax + i * gw + gw / 2, Y(v)) for i, v in enumerate(sv)]
                for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
                    x0_, y0_ = min(x1, x2), min(y1, y2)
                    kids.append(G.el('line', max(abs(x2 - x1), 0.3), max(abs(y2 - y1), 0.3), line=('SOLID', 0.9, col), p1=(x1 - x0_, y1 - y0_), p2=(x2 - x0_, y2 - y0_),
                                     at=(x0_, y0_), level=1))
                pl = point_labels[k] if isinstance(point_labels, (list, tuple)) else point_labels      # 계열마다 값 표시: all | end(처음과 끝) | none
                for i, ((x, y), v) in enumerate(zip(pts, sv)):
                    last = i == n - 1
                    if pl == 'none' or (pl == 'end' and not (last or i == 0)):
                        kids.append(G.el('ellipse', 2.0, 2.0, fill=col, line=S.NOLINE, at=(x - 1.0, y - 1.0), level=1))
                        continue
                    dd = 3.4 if last else 2.6
                    kids.append(G.el('ellipse', dd, dd, fill=col if last else '#FFFFFF', line=('SOLID', 0.7, col), at=(x - dd / 2, y - dd / 2), level=1))
                    vt = fmt.format(v) + suffix
                    tp = d.p(vt, pp=d.pp(align='CENTER', line=105), size=vs_ + (0.8 if last else 0), bold=True, color=shade(col, 0.15) if last else C['text'],
                             font=F['num'])
                    tw = self.D.est_mm(vt, vs_ + 1.0) * 1.15 + 2.0
                    below = len(series) > 1 and v < max(s_[i] for s_ in series) and y + 1.6 + vh < y0 - 0.4      # 여러 선: 아래 선의 값은 점 아래에 둔다(위 선 값과 겹치지 않게)
                    texts.append(self._tbox(tp, tw, vh, x - tw / 2, (y + 1.6) if below else (y - vh - 1.6)))
        else:
            bw = min(gw * 0.7 / m, 18.0)      # 묶음 사이가 막대보다 넓게 비지 않게
            gp = min(1.2, bw * 0.12)
            kc = key_colors if key_colors is not None else bool(getattr(self, '_ckeys', None))      # 색 열쇠가 있으면 가로 이름의 뜻 색(앞 계열은 같은 색을 옅게)
            tot = bw * m + gp * (m - 1)
            for i in range(n):
                gx = ax + i * gw + (gw - tot) / 2
                for k in range(m):
                    v = series[k][i]
                    bh = max(h * v / vmax, 0.4)
                    x = gx + k * (bw + gp)
                    col = colors[k % len(colors)]
                    if kc:
                        base_ = self._kcol(labels[i], i, neutral=C['accent'])
                        col = base_ if k == m - 1 else tint(base_, 0.55 - 0.15 * k)
                    kids.append(G.el('rect', bw, bh, fill=col, line=S.NOLINE, at=(x, y0 - bh), level=1))
                    lead = k == m - 1
                    vt = fmt.format(v) + suffix
                    tp = d.p(vt, pp=d.pp(align='CENTER', line=105), size=vs_ + (0.6 if lead else 0), bold=lead, color=shade(col, 0.2) if lead else C['muted'],
                             font=F['num'])
                    tw = max(bw + gp * 2, self.D.est_mm(vt, vs_ + 0.6) * 1.15 + 1.0)
                    texts.append(self._tbox(tp, tw, vh, x + bw / 2 - tw / 2, y0 - bh - vh - 0.2))
        for i, lab in enumerate(labels):
            tp = d.p(lab, pp=d.pp(align='CENTER', line=115, keep_word=True), size=size, bold=True, color=C['ink'], font=F['head'])
            texts.append(self._tbox(tp, gw - 2.0, lab_h - 1.0, ax + i * gw + 1.0, y0 + 1.0))
        if unit:
            texts.append(self._tbox(d.p(f'(단위: {unit})', pp=d.pp(align='LEFT', line=110), size=ls, color=C['muted'], font=F['body']),
                                    self.D.est_mm(f'(단위: {unit})', ls) * 1.1 + 2.0, lg_h - 1.6, 0.0, 0.0))
        lg_names = list(names) if names else None
        if (kc if kind != 'line' else False) and names and m > 1:
            # 뜻 색 막대는 막대마다 색이 다르다: 범례 네모는 막대 색 하나(첫 가로 이름의 색)를 옅게·짙게 그리고, 이름에 '옅은 막대'·'짙은 막대'를 붙여
            # 범례 색과 막대 색이 어긋나 보이지 않게 한다
            base0 = self._kcol(labels[0], 0, neutral=C['accent'])
            colors = [tint(base0, 0.55 - 0.15 * k) for k in range(m - 1)] + [base0]
            lg_names = [(f'옅은 막대 {x}' if k < m - 1 else f'짙은 막대 {x}') for k, x in enumerate(names)]
        if lg_names and m > 1:      # 범례: 오른쪽 위, 네모 + 이름
            x = Wc
            for k in reversed(range(m)):
                nm = lg_names[k]
                tw = self.D.est_mm(nm, ls) * 1.1 + 1.0
                x -= tw
                texts.append(self._tbox(d.p(nm, pp=d.pp(align='LEFT', line=110), size=ls, bold=k == m - 1, color=C['ink'], font=F['head']), tw, lg_h - 1.6, x, 0.0))
                x -= 3.6
                kids.append(G.el('rect', 2.6, 2.6, fill=colors[k % len(colors)], line=S.NOLINE, at=(x, (lg_h - 1.6) / 2 - 1.3), level=1))
                x -= 4.0
        grp = G.group(Wc, H, kids + texts)
        self.add(d.p_obj(grp, pp=d.pp(align=align, line=100, prev=1.2, nxt=1.0)))
        if note:
            self.add(d.p(note, pp=d.pp(align='LEFT', line=125, prev=0.6, keep_word=True), size=size - 0.6, color=C['muted'], font=F['body']))
