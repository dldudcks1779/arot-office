# -*- coding: utf-8 -*-
"""한글 고수: 계획서·보고서 부품.

연구학교 계획서·보고서 47편에서 자주 나오는 형식을 부품으로 만들었다(rules/content.md 2절).
글은 모두 한글의 글이고, 도식은 한글 도형과 표 칸으로 그린다(한글에서 그대로 고칠 수 있다).

    b.outline([('운영 목적', ['학급 문고를 갖춘다', '기록을 수업과 잇는다'])])   # □ ○ - · 개조식
    b.evidence([('41.4', '%', '학급 문고 80권 미만')], title='본교 실태', source='본교 설문(2026. 3.)')
    b.summary([('대출 권수', '3,180권으로 늘었다'), ...])
    b.swot(S=[...], W=[...], O=[...], T=[...], strategy={'SO': '...', ...})
    b.system([('비전', '...'), ('연구 과제', ['과제 1', '과제 2', '과제 3']), ('세부 과제', [[...], [...], [...]])])
    b.acronym([('R', 'Read', '날마다 읽는다'), ...])
    b.cycle([('계획', '...'), ('실행', '...'), ('기록', '...'), ('나눔', '...')], center='함께 읽는 교실')
    b.gantt(['3', '4', ..., '2'], [('학급 문고 정비', ['3', '4'])])
    b.likert([('책 읽기가 즐겁다', [32, 41, 18, 6, 3]), ...])
    b.prepost([('학생', 58, 71), ...])
    b.bar_table(['구분', '인원', '비율'], [['1학년', '62', '58.0'], ...], value_col=2, max_value=100, unit='%')
    b.photo_story([('slot-name', '제목', '설명'), ...])
    b.task(1, '학급 문고를 교육과정에 맞게 정비한다', goal='...')
    b.columns(2) … b.columns(1)
"""
import math, re, sys
from xml.sax.saxutils import escape as _esc
from hwpx import Cell, mm
import shapes as S
from art import tint, shade, mix
from deco import _plain


def _items(x):
    return [x] if isinstance(x, str) else list(x)


def _tint_soft(c):
    from art import tint as _t
    return _t(c, 0.92)


def _need(xs, what):
    if not xs:
        raise ValueError(f'{what}: 항목이 비었습니다')
    return xs


def _num(x):
    """'1,234', '58.0%', 12 → 숫자. '-', '' 같은 것은 None."""
    try:
        return float(str(x).replace(',', '').replace('%', '').strip())
    except ValueError:
        return None


CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳'


def _lum(c):
    c = c.lstrip('#')
    return 0.299 * int(c[0:2], 16) + 0.587 * int(c[2:4], 16) + 0.114 * int(c[4:6], 16)


def _at_lum(c, target):
    """색조는 두고 흑백 밝기(0~255)가 target이 되게 옅게 하거나 짙게 한다(흑백 인쇄에서 단계가 구분되게)."""
    lo, hi = 0.0, 1.0
    f = tint if _lum(c) < target else shade
    for _ in range(24):
        m = (lo + hi) / 2
        y = _lum(f(c, m))
        if (y < target) == (f is tint):
            lo = m
        else:
            hi = m
    return f(c, (lo + hi) / 2)



def _src(t, head='자료'):
    return re.sub(r'^\s*(%s|출처)\s*[:：]\s*' % head, '', str(t))

class Blocks:
    # ------------------------------------------------------------------ 개조식
    def outline(self, items, marks=None, size=None, bold_top=None, prev=None, color=None, numbers=None, indent=0.0):
        """개조식 위계. items = [글 | (글, [아래 항목…]), …]. 차례로 □ ○ - · (프리셋의 outline_marks)를 단다.
        둘째 줄은 글 첫 글자에 맞춘다(내어쓰기). 맨 위 수준은 굵게(프리셋의 outline_bold_top).
        numbers='①②③…' 또는 '1.'·'가.'처럼 주면 맨 위 수준에 차례 번호를 붙인다(연구 문제, 추진 순서).
        indent: 목록 전체를 들여 쓰는 너비(mm). 절 제목 아래 ㅇ 항목처럼 한 단 안으로 들일 때."""
        d, C, F = self.D, self.C, self.F
        marks = marks or self.T.get('outline_marks', ['□', '○', '-', '·'])
        bold_top = self.T.get('outline_bold_top', True) if bold_top is None else bold_top
        size = size or self.Z['body']
        widths = [round(d.est_mm(marks[min(k, len(marks) - 1)], size + (0.2 if k == 0 else 0)) + (1.6 if k < 2 else 1.2), 1) for k in range(4)]
        mcol = color or self.T.get('outline_color') or C['ink']
        first = [True]
        seq = [0]
        if numbers:
            cnt = max(len(items), 1)
            if numbers in ('1.', '1)'):
                nums = [f'{k}{numbers[1]}' for k in range(1, cnt + 1)]
            elif numbers in ('가.', '가)'):
                nums = [f'{c}{numbers[1]}' for c in '가나다라마바사아자차카타파하'[:cnt]]
            else:
                nums = list(numbers) if len(numbers) >= cnt else list(CIRCLED[:cnt])
            marks = [nums[0]] + list(marks[1:])
            widths[0] = round(max(d.est_mm(x, size) for x in nums[:max(len(items), 1)]) + 1.6, 1)

        def emit(text, lvl):
            mark = marks[min(lvl, len(marks) - 1)]
            if numbers and lvl == 0:
                mark = nums[seq[0] % len(nums)]
                seq[0] += 1
            mw = widths[min(lvl, len(widths) - 1)]
            left = indent + sum(widths[:lvl])
            col = mcol if lvl == 0 else C['muted']
            t, _ = d.phrase_wrap(f'{{c:{col[1:]}:{mark}}}⇥' + text, self.W - left - 0.5, size, 100)
            gap = (prev if prev is not None else (1.2 if lvl == 0 else 0.35))
            if first[0] and self._top():
                gap = 0.0
            first[0] = False
            self.add(d.p(t, pp=d.pp(align='LEFT', line=self.T['line']['bullet'], left=left + mw, indent=-mw, tab=1, prev=gap, keep_word=True),
                         size=size if lvl else size + (0.2 if bold_top else 0), bold=bool(bold_top and lvl == 0), color=C['ink'] if lvl == 0 else C['text'],
                         font=F['head'] if (bold_top and lvl == 0) else F['body']))

        def walk(xs, lvl):
            for x in xs:
                if isinstance(x, str):
                    emit(x, lvl)
                else:
                    emit(x[0], lvl)
                    walk(x[1], lvl + 1)
        walk(items, 0)

    # ------------------------------------------------------------------ 근거 상자
    def evidence(self, items, title='', source='', size=None, note=None):
        """근거 상자: 필요성·실태의 숫자를 출처와 함께 보인다. items = [(값, 단위, 이름), …](2~4개). 값은 확인한 숫자만."""
        d, C, F = self.D, self.C, self.F
        n = len(_need(items, 'evidence'))
        size = size or self.Z['table']
        w = round(self.W / n, 2)
        ws = [w] * (n - 1) + [round(self.W - w * (n - 1), 2)]
        look = self.look
        edge = ('SOLID', 0.35, C['accent']) if look != 'refined' else ('SOLID', 0.2, C['ink'])
        fill = C['tint'] if look != 'refined' else None
        rows, hs = [], []
        if title:
            rows.append([Cell(title, cs=n, bfid=d.bf(fill=C['accent'] if look == 'formal' else None, t=('SOLID', 0.8 if look == 'refined' else 0.35, C['ink'] if look == 'refined' else C['accent']),
                                                     l=edge if look != 'refined' else None, r=edge if look != 'refined' else None, b=self._ln(0.15, C['line'])),
                              align='LEFT', va='CENTER', size=size + 0.6, bold=True, font=F['head'], color='#FFFFFF' if look == 'formal' else C['ink'], line=120,
                              margin=(2.6, 2.0, 0.6, 0.6))])
            hs.append(7.0)
        cells = []
        for i, it in enumerate(items):
            ecol = (shade(C['pop'], 0.12) if (i == 0 and C.get('pop')) else C['accent'])
            if getattr(self, '_ckeys', None):
                ecol = shade(self._kcol(it[2], i, neutral=C['ink']), 0.05)
            ps = [d.p(f'{it[0]}', pp=d.pp(align='CENTER', line=100), size=19, bold=True, color=ecol, font=F['num'],
                      after_runs=(f'<hp:run charPrIDRef="{d.cp(10, C["muted"], False, None, F["body"])}"><hp:t> {_esc(str(it[1]))}</hp:t></hp:run>' if it[1] else '')),
                  d.p(it[2], pp=d.pp(align='CENTER', line=128, prev=0.6, keep_word=True), size=size, color=C['text'], font=F['body'])]
            cells.append(Cell(ps, bfid=d.bf(fill=fill, l=edge if (i == 0 and look != 'refined') else (('DOT', 0.3, C['line']) if i else None),
                                            r=edge if (i == n - 1 and look != 'refined') else None, t=None if title else edge, b=None if source else edge),
                              va='CENTER', margin=(1.5, 1.5, 1.6, 1.4)))
        rows.append(cells)
        hs.append(round(9.0 + max(self._th(it[2], w - 3.0, size, 128) for it in items) + 3.6, 1))
        if source:
            rows.append([Cell(f'자료: {_src(source)}' + (f'   주: {_src(note, "주")}' if note else ''), cs=n,
                              bfid=d.bf(fill=fill, b=edge, l=edge if look != 'refined' else None, r=edge if look != 'refined' else None),
                              align='RIGHT', va='CENTER', size=size - 1.2, color=C['muted'], font=F['body'], line=120, margin=(2.0, 2.4, 0.4, 0.8))])
            hs.append(5.0)
        self._obj(d.table(ws, rows, heights=hs, grid=False), prev=1.0, nxt=1.2)

    # ------------------------------------------------------------------ 요약 상자
    def summary(self, points, label='요약', size=None, title=None):
        """요약 상자: 보고서·계획서 맨 앞에 두는 핵심 메시지 3~5개. points = [(머리말, 글) | 글, …].
        한 항목은 한두 줄. 요약 상자와 장마다의 한 줄 요약만 읽어도 흐름이 잡히게 쓴다."""
        d, C, F = self.D, self.C, self.F
        size = size or self.Z['body']
        lw = 18.0
        tw = self.W - lw
        nums = CIRCLED
        ps, h = [], 3.0
        if title:
            ps.append(d.p(title, pp=d.pp(align='LEFT', line=130, nxt=1.2, keep_word=True), size=size + 1.4, bold=True, color=C['ink'], font=F['head']))
            h += self._lh(size + 1.4, 130) + 1.2
        for i, pt in enumerate(points):
            lead, text = (pt if isinstance(pt, (tuple, list)) else (None, pt))
            body = (f'**{lead}** ' if lead else '') + text
            t, _ = d.phrase_wrap(f'{{b:{C["accent"][1:]}:{nums[i]}}}⇥' + body, tw - 6.5, size, 100)
            ps.append(d.p(t, pp=d.pp(align='LEFT', line=self.T['line']['bullet'], left=5.0, indent=-5.0, tab=1, prev=0.0 if i == 0 else 1.0, keep_word=True),
                          size=size, color=C['text'], font=F['body']))
            h += self._th(body, tw - 10.5, size, self.T['line']['bullet']) + (1.0 if i else 0)
        h = round(h + 3.0, 1)
        look = self.look
        if look == 'formal':
            ln = ('SOLID', 0.4, C['ink'])
            lab = Cell('↵'.join(label.replace(' ', '')), bfid=d.bf(fill=shade(C.get('pop', C['accent']), 0.12), all=ln), align='CENTER', va='CENTER', size=size + 0.6, bold=True, font=F['head'], color='#FFFFFF', line=125)
            body_c = Cell(ps, bfid=d.bf(all=ln, fill=C['tint']), va='CENTER', margin=(3.0, 3.0, 2.2, 2.2))
            return self._obj(d.table([lw, tw], [[lab, body_c]], heights=[h], grid=False), prev=1.0, nxt=1.4)
        if look == 'refined':
            top, bot = ('SOLID', 1.0, C['ink']), ('SOLID', 0.2, C['ink'])
            lab = Cell(label, bfid=d.bf(t=top, b=bot), align='LEFT', va='TOP', size=size + 0.6, bold=True, font=F['head'], color=shade(C.get('pop', C['accent']), 0.1), line=125, margin=(0.4, 0, 2.6, 0))
            body_c = Cell(ps, bfid=d.bf(t=top, b=bot, fill=C['tint']), va='CENTER', margin=(3.0, 3.0, 2.4, 2.4))
            return self._obj(d.table([lw, tw], [[lab, body_c]], heights=[h], grid=False), prev=1.0, nxt=1.4)
        bg = self.A.card(self.W, h, fill=tint(C['accent'], 0.92), r=self.T.get('radius', 3.0), shadow=0, pad=0.0)
        ps.insert(0, d.p(label, pp=d.pp(align='LEFT', line=120, nxt=1.4), size=size, bold=True, color=C['accent'], font=F['head'], spacing=8))
        self._obj(d.table([self.W], [[Cell(ps, bfid=d.bf(img=bg), va='CENTER', margin=(6.0, 6.0, 3.6, 3.0))]], heights=[round(h + self._lh(size, 120) + 1.4, 1)], grid=False),
                  prev=1.0, nxt=1.4)

    # ------------------------------------------------------------------ 개조식 보고서 머리
    def _em(self, title, em):
        """제목에서 em에 든 낱말만 강조색(accent2) 글자로 바꾼다."""
        col = self.C['accent2'][1:]
        for w in _items(em or ()):
            if w and w in title:
                title = title.replace(w, f'{{c:{col}:{w}}}', 1)
        return title

    def rule_title(self, title, em=(), size=21.0):
        """개조식 보고서 첫머리 제목(표지 없이 바로 본문을 쓰는 보고서): 가운데 큰 헤드라인 + 그 아래 가는 겹밑줄.
        em=['무인 반납함']: 제목에서 핵심 낱말만 강조색(파랑) 글자로. 글 안에 {c:RRGGBB:낱말}을 직접 적어도 된다."""
        d, C, F = self.D, self.C, self.F
        self._doc_title = getattr(self, '_doc_title', '') or re.sub(r'\s+', ' ', _plain(str(title))).strip()
        t = d.table([self.W], [[Cell(self._em(title, em), bfid=d.bf(b=('DOUBLE_SLIM', 0.7, C['ink'])), align='CENTER', va='BOTTOM', size=size, font=F['display'],
                                     color=C['ink'], line=110, margin=(0, 0, 0, 1.2), spacing=-4, word=True)]], heights=[13], grid=False)
        self._obj(t, nxt=4.0, align='CENTER', keep_next=True)
        self._head_end = self._n_added

    def band_title(self, title, org='', em=(), size=22.0, bar=3.4):
        """개조식 보고서 첫머리 제목(굵은 띠형): 위아래 두 색 굵은 띠 사이의 큰 제목. 위 띠는 먹색 18% + 강조색(파랑) 82%,
        아래 띠는 빨강(pop) 18% + 먹색 82%. bar: 띠 두께(mm). org를 주면 아래 띠 밑 오른쪽에 부서 이름(byline)을 단다."""
        d, C, F = self.D, self.C, self.F
        self._doc_title = getattr(self, '_doc_title', '') or re.sub(r'\s+', ' ', _plain(str(title))).strip()
        w1 = round(self.W * 0.18, 2)

        def strip(left, right):      # 빈 칸은 글자 크기 1, 여백 0이어야 띠가 정한 두께를 지킨다(빈 문단의 줄 높이가 띠를 늘이지 않게)
            return d.table([w1, round(self.W - w1, 2)], [[Cell('', bfid=d.bf(fill=left), size=1, line=100, margin=(0, 0, 0, 0)),
                                                          Cell('', bfid=d.bf(fill=right), size=1, line=100, margin=(0, 0, 0, 0))]], heights=[bar], grid=False)
        ink = C['ink']
        self._obj(strip(ink, C['accent2']), align='CENTER', keep_next=True)
        t = d.table([self.W], [[Cell(self._em(title, em), align='CENTER', va='CENTER', size=size, font=F['display'], color=ink, line=100, margin=(0, 0, 1.5, 1.5),
                                     spacing=-4, word=True)]], heights=[14], grid=False)
        self.add(d.p_obj(d.render(t), pp=d.pp(align='CENTER', line=100, keep_next=True)))
        self.add(d.p_obj(d.render(strip(C.get('pop', ink), ink)), pp=d.pp(align='CENTER', line=100, nxt=1.0, keep_next=bool(org))))
        self._head_end = self._n_added
        if org:
            self.byline(org)

    def byline(self, org, size=12.0):
        """제목 아래 오른쪽에 맞춘 부서·기관 이름 한 줄(○○중학교 도서관운영부)."""
        d = self.D
        self.add(d.p(org, pp=d.pp(align='RIGHT', line=130, nxt=4.0, keep_word=True), size=size, font=self.F['body'], color=self.C['text']))
        self._head_end = self._n_added

    def lead_box(self, text, size=None):
        """개조식 보고서 제목 아래의 요약 상자: 보고 목적을 한두 문장으로 담은 가는 테두리 상자(본문 글꼴, 160% 줄 간격)."""
        d, C, F = self.D, self.C, self.F
        size = size or self.Z['body']
        t = d.table([round(self.W - 10, 2)], [[Cell(text, bfid=d.bf(all=('SOLID', 0.4, C['ink'])), align='JUSTIFY', size=size, font=F['body'], color=C['text'],
                                                    line=self.T['line']['body'], margin=(3.5, 3.5, 2.5, 2.5), char=True)]], grid=False)
        self._obj(t, nxt=5.0, align='CENTER')
        self._head_end = self._n_added

    # ------------------------------------------------------------------ SWOT
    def swot(self, S=(), W=(), O=(), T=(), strategy=None, size=None, labels=None, style=None):
        """SWOT 분석(2×2) + 전략(SO·ST·WO·WT). 각 칸은 짧은 항목 2~4개. style='petal'이면 꽃잎형, 'circle'이면 원형(engine/show.py)."""
        if (style or self.T.get('swot')) == 'petal':
            return self.swot_petal(S, W, O, T, strategy=strategy, size=size)
        if (style or self.T.get('swot')) == 'circle':      # 넷으로 나눈 원 + 양옆 항목
            return self.swot_circle(S, W, O, T, strategy=strategy, size=size)
        d, C, F = self.D, self.C, self.F
        size = size or self.Z['table']
        labels = labels or {'S': '강점', 'W': '약점', 'O': '기회', 'T': '위협'}
        cols = {'S': C['accent'], 'O': C['accent2'], 'W': self.T.get('swot_warm', '#9A5B13'), 'T': self.T.get('swot_risk', '#8A3B2E')}
        if self.look == 'formal':
            cols = {'S': C['accent'], 'O': C['accent2'], 'W': '#5A6577', 'T': '#5A6577'}
        elif getattr(self, '_ckeys', None):      # 색 열쇠가 있는 문서: 강점·기회는 먹색 계열, 약점·위협은 회갈색(과제 색의 빨강과 겹치지 않게)
            cols = {'S': C['ink'], 'O': mix(C['ink'], '#5E8FB8', 0.55), 'W': '#9A6A3C', 'T': '#7D4F55'}
        elif self._mh() and not getattr(self, '_ckeys', None):      # 과제 색이 있는 프리셋: 원형·꽃잎 SWOT과 같은 짝(S·W·O·T = 첫째~넷째 색). 색 열쇠가 있으면 기본 짝(과제 색과 뜻이 겹치지 않게)
            cols = {'S': self.series(0), 'W': self.series(1), 'O': self.series(2), 'T': self.series(3)}
        half = round(self.W / 2, 2)
        ln = self._ln(0.2, C['line'])

        def cell(k, xs, j):
            col = cols[k]
            ps = [d.p(f'{{b:{shade(col, 0.18)[1:]}:{k}}}  {labels[k]}', pp=d.pp(align='LEFT', line=110, nxt=1.0), size=size + 2.4, bold=True, font=F['head'], color=C['ink'])]
            for x in xs:
                ps.append(d.p('·⇥' + x, pp=d.pp(align='LEFT', line=self.T['line']['table'], left=2.6, indent=-2.6, tab=1, keep_word=True), size=size, color=C['text'], font=F['table']))
            return Cell(ps, bfid=d.bf(fill=tint(col, 0.91), t=('SOLID', 0.8, col), b=ln, l=ln if j else None, r=None), va='TOP', margin=(2.6, 2.0, 1.8, 1.4))      # 칸마다 그 색의 굵은 윗선과 옅은 바탕(회색 일색으로 보이지 않게)

        def hgt(*lists):      # 표 칸은 글이 넘치면 한글이 줄을 늘리므로, 칸 높이는 넉넉한 어림(1.05배) 대신 실제 글 폭에 가깝게 잰다(칸 아래가 비지 않게)
            nl = lambda x: max(1, int(math.ceil(self.D.est_mm(_plain(x), size) * 0.93 / max(half - 7.4, 1.0))))
            return round(max(3.4 + self._lh(size + 2.4, 110) + 1.0 + sum(nl(x) * self._lh(size, self.T['line']['table']) for x in xs) + 1.2 for xs in lists), 1)
        rows = [[cell('S', S, 0), cell('W', W, 1)], [cell('O', O, 0), cell('T', T, 1)]]
        self._obj(d.table([half, round(self.W - half, 2)], rows, heights=[hgt(S, W), hgt(O, T)], grid=False), prev=1.0, nxt=2.0 if strategy else 1.0)      # 격자 아랫선과 전략 표 윗선이 겹줄로 붙지 않게 띄운다
        if strategy and all(k in strategy for k in ('SO', 'ST', 'WO', 'WT')):      # 네 전략이 모두 있으면 2×2로(SO·WO / ST·WT): 세로 길이가 절반
            lw = 17.0
            tw = round(self.W / 2 - lw, 2)
            out, hs = [], []
            for row in (('SO', 'WO'), ('ST', 'WT')):
                cells = []
                for j, k in enumerate(row):
                    sub = {'SO': '강점·기회', 'ST': '강점·위협', 'WO': '약점·기회', 'WT': '약점·위협'}[k]
                    lab_ps = [d.p(f'{k} 전략', pp=d.pp(align='CENTER', line=110), size=size, bold=True, font=F['head'], color=C['ink']),
                              d.p(sub, pp=d.pp(align='CENTER', line=110, prev=0.3), size=size - 1.4, font=F['body'], color=C['muted'])]
                    top = ln if not out else None
                    cells.append(Cell(lab_ps, bfid=d.bf(fill=C['label_fill'] if self.look != 'refined' else _tint_soft(C['accent']), b=ln, t=top, l=ln if j else None),
                                      va='CENTER', margin=(0.4, 0.4, 0.6, 0.6)))
                    cells.append(Cell(strategy[k], bfid=d.bf(b=ln, t=top), va='CENTER', size=size, color=C['text'], line=130, margin=(2.0, 1.6, 0.8, 0.8)))
                out.append(cells)
                hs.append(round(max(max(self._th(strategy[k], tw - 3.6, size, 130) for k in row) + 2.2, 11.0), 1))
            self._obj(d.table([lw, tw, lw, round(self.W - 2 * lw - tw, 2)], out, heights=hs, grid=False), prev=0.0, nxt=1.0)
        elif strategy:
            lw = 24.0
            out, hs = [], []
            for k in ('SO', 'ST', 'WO', 'WT'):
                if k not in strategy:
                    continue
                sub = {'SO': '강점·기회', 'ST': '강점·위협', 'WO': '약점·기회', 'WT': '약점·위협'}[k]
                lab_ps = [d.p(f'{k} 전략', pp=d.pp(align='CENTER', line=110), size=size + 0.2, bold=True, font=F['head'], color=C['ink']),
                          d.p(sub, pp=d.pp(align='CENTER', line=110, prev=0.3), size=size - 1.2, font=F['body'], color=C['muted'])]
                out.append([Cell(lab_ps, bfid=d.bf(fill=C['label_fill'] if self.look != 'refined' else None, b=ln, t=ln if not out else None), va='CENTER', margin=(0.6, 0.6, 0.6, 0.6)),
                            Cell(strategy[k], bfid=d.bf(b=ln, t=ln if len(out) == 0 else None), va='CENTER', size=size, color=C['text'], line=135, margin=(2.4, 1.6, 0.8, 0.8))])
                hs.append(round(max(self._th(strategy[k], self.W - lw - 4.0, size, 135) + 2.0, 9.6), 1))
            self._obj(d.table([lw, self.W - lw], out, heights=hs, grid=False), prev=0.0, nxt=1.0)

    # ------------------------------------------------------------------ 연구 체계도
    def system(self, rows, label_w=22.0, size=None, arrows=True):
        """연구 체계도: 위에서 아래로 비전 → 주제 → 과제 → 세부 과제 → 기대 효과.
        rows = [(이름, 글) | (이름, [칸 글…]) | (이름, [[항목…], [항목…], …])]. 칸 수는 과제 수에 맞춘다."""
        d, C, F = self.D, self.C, self.F
        size = size or self.Z['table']
        n = max(len(c) for _, c in rows if not isinstance(c, str)) if any(not isinstance(c, str) for _, c in rows) else 1
        cw = round((self.W - label_w) / n, 2)
        cols = [label_w] + [cw] * (n - 1) + [round(self.W - label_w - cw * (n - 1), 2)]
        out, hs = [], []
        look = self.look
        lab_fill = C['ink'] if look == 'formal' else (None if look == 'refined' else C['accent'])
        first_list = True
        for ri, (name, content) in enumerate(rows):
            if ri and arrows:
                out.append([Cell('', margin=(0, 0, 0, 0))] + [Cell(f'{{c:{tint(C["accent"], 0.35)[1:]}:▼}}', cs=n, align='CENTER', va='CENTER', size=8, line=100, margin=(0, 0, 0, 0))])
                hs.append(3.6)
            lab = Cell(name, bfid=d.bf(fill=lab_fill), align='CENTER', va='CENTER', size=size + 0.4, bold=True,
                       font=F['head'], color='#FFFFFF' if lab_fill else C['accent'], line=118, word=True, margin=(1.0, 1.0, 0.6, 0.6))
            if isinstance(content, str):
                big = ri < 2
                top_ = ri == 0      # 비전 줄: 체계도에서 가장 크고 짙게
                cz = size + (2.8 if top_ else (1.6 if big else 0.4))
                c = Cell(content, cs=n, bfid=d.bf(fill=(tint(C['accent'], 0.82) if top_ else (C['tint'] if big else None)),
                                                  all=('SOLID', 0.6 if top_ else 0.3, C['accent'] if big else C['line'])), align='CENTER', va='CENTER',
                         size=cz, bold=big, font=F['head'] if big else F['table'], color=shade(C['accent'], 0.35) if top_ else C['ink'], line=128, margin=(3.0, 3.0, 1.0, 1.0),
                         word=True)
                out.append([lab, c])
                hs.append(round(max(self._th(content, self.W - label_w - 8.0, cz, 128) + 3.0, 9.6 if top_ else (8.0 if big else 7.0)), 1))
                continue
            cells, hmax = [], 0.0
            for j, x in enumerate(content):
                if isinstance(x, str) and first_list:
                    col = self.hue(j) if self._mh() else C['accent']
                    cells.append(Cell(x, bfid=d.bf(fill=col, l=('SOLID', 0.8, '#FFFFFF') if j else None), align='CENTER', va='CENTER', size=size + 0.4, bold=True, font=F['head'],
                                      color='#FFFFFF', line=125, margin=(1.6, 1.6, 0.8, 0.8), word=True))
                    hmax = max(hmax, self._th(x, cw - 3.6, size + 0.4, 125) + 2.0)
                elif isinstance(x, str):      # 과제 열 아래 칸은 그 과제 색을 아주 옅게 깔아 열이 이어져 보이게
                    tcol = (self.hue(j) if self._mh() else C['accent']) if not first_list else None
                    cells.append(Cell(x, bfid=d.bf(all=('SOLID', 0.2, C['line']), fill=tint(tcol, 0.94) if tcol else None), align='CENTER', va='CENTER', size=size,
                                      color=C['text'], line=130, margin=(1.6, 1.6, 0.8, 0.8), word=True))
                    hmax = max(hmax, self._th(x, cw - 3.6, size, 130) + 2.0)
                else:
                    ps = [d.p('·⇥' + y, pp=d.pp(align='LEFT', line=self.T['line']['table'], left=2.4, indent=-2.4, tab=1, keep_word=True), size=size - 0.2, color=C['text'], font=F['table'])
                          for y in x]
                    tcol = (self.hue(j) if self._mh() else C['accent']) if not first_list else None
                    cells.append(Cell(ps, bfid=d.bf(all=('SOLID', 0.2, C['line']), fill=tint(tcol, 0.94) if tcol else None), va='TOP', margin=(1.8, 1.4, 1.2, 1.0)))
                    hmax = max(hmax, sum(self._th(y, cw - 6.0, size - 0.2, self.T['line']['table']) for y in x) + 2.6)
            if any(isinstance(x, str) for x in content):
                first_list = False
            if len(cells) < n:      # 칸 수가 과제 수보다 적으면 마지막 칸을 넓힌다(빈 칸을 남기지 않는다)
                cells[-1].cs = n - len(cells) + 1
            out.append([lab] + cells)
            hs.append(round(max(hmax, 7.0), 1))
        self._obj(d.table(cols, out, heights=hs, grid=False, margin=(1.2, 1.2, 0.6, 0.6)), prev=1.0, nxt=1.2)

    # ------------------------------------------------------------------ 머리글자 모형
    def acronym(self, items, size=None, node=11.0, color=None):
        """머리글자 모형: items = [(글자, 낱말, 설명), …](3~6개). 글자는 원 안의 글(고칠 수 있다), 원은 이음선으로 잇는다."""
        d, C, F = self.D, self.C, self.F
        size = size or self.Z['table']
        n = len(_need(items, 'acronym'))
        w = round(self.W / n, 2)
        ws = [w] * (n - 1) + [round(self.W - w * (n - 1), 2)]
        r0, r1, r2, bh = [], [], [], 0.0
        for i, (L, word, desc) in enumerate(items):
            col = color or (self.hue(i) if self._mh() else C['accent'])      # color: 모형이 한 과제에 딸리면 그 과제 색 하나
            img = self.A.node(ws[i], node, color=col, left=i > 0, right=i < n - 1, line=mix(C['line'], C['muted'], 0.3), r=node * 0.46)
            r0.append(Cell(L, bfid=d.bf(img=img), align='CENTER', va='CENTER', size=16, bold=True, color='#FFFFFF', line=100, margin=(0, 0, 0, 0), font=F['display']))
            r1.append(Cell(word, align='CENTER', va='CENTER', size=size + 1.0, bold=True, color=col, line=120, margin=(1.0, 1.0, 1.0, 0.2), font=F['head'], word=True))
            r2.append(Cell(desc, align='CENTER', va='TOP', size=size, color=C['text'], line=135, margin=(1.6, 1.6, 0.4, 0.6), font=F['table'], word=True))
            bh = max(bh, self._th(desc, ws[i] - 3.2, size, 135))
        self._obj(d.table(ws, [r0, r1, r2], heights=[node, self._lh(size + 1.0, 120) + 1.6, round(bh + 1.4, 1)], grid=False), prev=1.0, nxt=1.0)

    # ------------------------------------------------------------------ 순환 도식
    def cycle(self, steps, center='', size=62.0, text_size=None, side=True, color=None):
        """순환 도식: 원 둘레에 단계(3~6개)를 놓고 화살표로 잇는다. 모두 한글 도형(묶음)이라 글과 색을 고칠 수 있다.
        steps = [(이름, 설명), …]. side=True면 오른쪽에 단계별 설명을 붙인다."""
        d, C, F = self.D, self.C, self.F
        G = self.G
        n = len(_need(steps, 'cycle'))
        size = min(size, self.W * (0.36 if side else 0.9))      # 좁은 단에서도 넘치지 않게
        if side and self.W - size - 6.0 < 40.0:
            side = False
        ts = text_size or self.Z['table']
        dn = size * (0.30 if n <= 4 else 0.26)
        R = (size - dn) / 2.0
        cx = cy = size / 2.0
        kids = []
        dc = size * 0.36
        if center:
            tp = d.p(center, pp=d.pp(align='CENTER', line=118), size=ts + 0.6, bold=True, color=C['ink'], font=F['head'])
            kids.append(G.el('ellipse', dc, dc, text=tp, fill=C['tint'], line=('SOLID', 0.3, C['accent']), margin=(1.0, 1.0, 0.5, 0.5), at=(cx - dc / 2, cy - dc / 2), level=1))
        ang = [(-90 + 360.0 * i / n) for i in range(n)]
        pos = [(cx + R * math.cos(math.radians(a)), cy + R * math.sin(math.radians(a))) for a in ang]
        # 화살표: 이웃한 두 원 사이의 원호를 짧은 직선 두 개로(원 밖을 돌아가게)
        half = math.degrees(math.asin(min(0.95, (dn / 2 + 1.6) / (2 * R)))) * 2
        for i in range(n):
            a0, a1 = ang[i] + half, ang[i] + 360.0 / n - half
            am = (a0 + a1) / 2
            rr = R * 1.0
            pts = [(cx + rr * math.cos(math.radians(a)), cy + rr * math.sin(math.radians(a))) for a in (a0, am, a1)]
            for k in range(2):
                (x1, y1), (x2, y2) = pts[k], pts[k + 1]
                x0, y0 = min(x1, x2), min(y1, y2)
                kids.append(G.el('line', max(abs(x2 - x1), 0.2), max(abs(y2 - y1), 0.2), line=('SOLID', 0.45, mix(C['accent'], C['line'], 0.35)),
                                 p1=(x1 - x0, y1 - y0), p2=(x2 - x0, y2 - y0), at=(x0, y0), level=1, tail='ARROW' if k == 1 else 'NORMAL', hsz='MEDIUM_MEDIUM'))
        # 원 안 이름: 모든 단계가 같은 크기로 한 줄에 드는 가장 큰 크기(ts+0.4에서 ts-0.6까지)를 찾고,
        # 그래도 길면 그 이름만 어절 자리에서 두 줄로 나눈다. 원 가운데 줄의 폭(지름의 0.86)에서 글 여백을 뺀 자리에 맞춘다.
        nw = dn * 0.86 - 1.2
        fit1 = lambda t, s_: self.D.est_mm(t, s_) * 1.03 <= nw
        ns_ = ts + 0.4
        while ns_ > ts - 0.6 + 1e-9 and not all(fit1(nm_, ns_) for nm_, _ in steps):
            ns_ = round(ns_ - 0.2, 2)
        for i, ((name, _), (x, y)) in enumerate(zip(steps, pos)):
            col = color or (self.hue(i) if self._mh() else C['accent'])
            tp = d.p(f'{i + 1}', pp=d.pp(align='CENTER', line=100), size=ts - 0.6, bold=True, color='#FFFFFF', font=F['num'])
            nm, nsz = (name, ns_) if fit1(name, ns_) else self._fitname(name, nw * 0.96, ns_, min_size=8.0, maxl=3)
            tp += d.p(nm, pp=d.pp(align='CENTER', line=108, keep_word=True), size=nsz, bold=True, color='#FFFFFF', font=F['head'])
            kids.append(G.el('ellipse', dn, dn, text=tp, fill=col, line=('SOLID', 0.6, '#FFFFFF'), margin=(0.6, 0.6, 0.3, 0.3), at=(x - dn / 2, y - dn / 2), level=1))
        grp = G.group(size, size, kids)
        if not side:
            return self.add(d.p_obj(grp, pp=d.pp(align='CENTER', line=100, prev=1.0, nxt=1.0)))
        tw = self.W - size - 6.0
        ps = []
        for i, (name, desc) in enumerate(steps):
            col = color or (self.hue(i) if self._mh() else C['accent'])
            ps.append(d.p(f'{{b:{col[1:]}:{i + 1}. {name}}}', pp=d.pp(align='LEFT', line=125, prev=0.0 if i == 0 else 1.6, keep_word=True), size=ts + 0.6, bold=True,
                          color=C['ink'], font=F['head']))
            ps.append(d.p(desc, pp=d.pp(align='LEFT', line=138, prev=0.3, keep_word=True), size=ts, color=C['text'], font=F['body']))
        t = d.table([size + 6.0, tw], [[Cell([d.p_obj(grp, pp=d.pp(align='LEFT', line=100))], va='CENTER', margin=(0, 0, 0, 0)),
                                        Cell(ps, bfid=d.bf(l=self._ln(0.2, C['line'])), va='CENTER', margin=(4.0, 0.6, 0.6, 0.6))]], heights=[size + 1.0], grid=False)
        self._obj(t, prev=1.0, nxt=1.0)

    # ------------------------------------------------------------------ 추진 일정 막대표
    def gantt(self, months, rows, task_w=58.0, cat_w=0.0, size=None, terms=None, row_h=None, note_w=0.0, caption=None):
        """월별 추진 일정. months = ['3', '4', …](달 이름), rows = [(추진 내용, [하는 달…]) | (분류, 추진 내용, [하는 달…]) | (…, 비고)].
        하는 달 칸은 색으로 채워 막대처럼 보인다. terms=[('1학기', 5), ('2학기', 7)]를 주면 머리를 두 줄로 나눈다."""
        d, C, F = self.D, self.C, self.F
        import sys as _sys
        _need(months, 'gantt 달'); _need(rows, 'gantt 행')
        if terms and sum(k for _, k in terms) != len(months):
            raise ValueError(f'gantt: 학기 머리(terms)의 달 수 합 {sum(k for _, k in terms)}이 달 수 {len(months)}와 다릅니다')
        known = {str(m) for m in months}
        for r in rows:
            act = r[2] if cat_w > 0 else r[1]
            miss = [a for a in act if str(a) not in known]
            if miss:
                print(f'△ gantt: 달 이름 {miss}이 머리({list(months)[:3]}…)에 없습니다(예: "3월"과 "3")', file=_sys.stderr)
        k = min(1.0, self.W / 180.0)      # 단이 좁으면 고정 너비를 줄인다
        task_w, cat_w, note_w = task_w * k, cat_w * k, note_w * k
        size = size or self.Z['table'] - 0.4
        rh = row_h or max(self._lh(size, 125) + 1.6, 5.4)
        has_cat = cat_w > 0
        mw = round((self.W - task_w - cat_w - note_w) / len(months), 2)
        cols = ([cat_w] if has_cat else []) + [task_w] + [mw] * len(months) + ([note_w] if note_w else [])
        cols[-1] = round(self.W - sum(cols[:-1]), 2)
        hl = self._ln(0.12, C['line'])
        on = tint(C['accent'], 0.45)      # 흑백으로 찍어도 검은 덩어리가 되지 않게 옅게
        head = []
        hfill = C['head_fill'] if self.look != 'refined' else None
        hb = ('SOLID', 0.5, C['ink'])
        def hcell(t, cs=1, rs=1):
            return Cell(t, cs=cs, rs=rs, bfid=d.bf(fill=hfill, t=hb, b=self._ln(0.2, C['ink']), l=hl), align='CENTER', va='CENTER', size=size, bold=True, font=F['head'],
                        color=C['ink'], line=110, margin=(0.3, 0.3, 0.4, 0.4))
        if terms:
            r0 = ([hcell('구분', rs=2)] if has_cat else []) + [hcell('추진 내용', rs=2)] + [hcell(t, cs=k) for t, k in terms] + ([hcell('비고', rs=2)] if note_w else [])
            r1 = [hcell(m) for m in months]
            head = [r0, r1]
        else:
            head = [([hcell('구분')] if has_cat else []) + [hcell('추진 내용')] + [hcell(m) for m in months] + ([hcell('비고')] if note_w else [])]
        body = []
        prev_cat = None
        cat_runs = []
        for i, r in enumerate(rows):
            if has_cat:
                cat, task, act = r[0], r[1], r[2]
                note = r[3] if len(r) > 3 else ''
            else:
                cat, task, act = None, r[0], r[1]
                note = r[2] if len(r) > 2 else ''
            act = [str(a) for a in act]
            row = []
            if has_cat:
                if cat != prev_cat:
                    cat_runs.append([len(body), 1, cat])
                    prev_cat = cat
                else:
                    cat_runs[-1][1] += 1
            row.append(Cell(task, bfid=d.bf(b=hl, l=hl), align='LEFT', va='CENTER', size=size, color=C['text'], line=120, margin=(1.4, 1.0, 0.4, 0.4), word=True))
            for j, m in enumerate(months):
                active = str(m) in act
                nb = active and j + 1 < len(months) and str(months[j + 1]) in act
                pb = active and j > 0 and str(months[j - 1]) in act
                fill_on = on
                if has_cat and C.get('pop'):
                    k_ = len(cat_runs) - 1
                    fill_on = (tint(self._kcol(cat_runs[-1][2], k_), 0.35) if self._mh() else (tint(C['accent'], 0.45), tint(C['pop'], 0.45))[k_ % 2])      # 구분마다 과제 색(목표 1·2·3이 체계도와 같은 색)
                row.append(Cell('', bfid=d.bf(fill=fill_on if active else None, b=hl, l=None if pb else hl), margin=(0, 0, 0, 0)))
            if note_w:
                row.append(Cell(note, bfid=d.bf(b=hl, l=hl), align='CENTER', va='CENTER', size=size - 0.4, color=C['muted'], line=115, margin=(0.6, 0.6, 0.3, 0.3), word=True))
            body.append(row)
        if has_cat:
            for start, cnt, cat in cat_runs:
                body[start].insert(0, Cell(cat, rs=cnt, bfid=d.bf(fill=C['label_fill'] if self.look != 'refined' else None, b=hl), align='CENTER', va='CENTER', size=size,
                                          bold=True, font=F['head'], color=C['ink'], line=118, word=True, margin=(0.8, 0.8, 0.4, 0.4)))
        hs = [6.0] * len(head) + [round(max(rh, self._th(r[1 if has_cat else 0], task_w - 2.4, size, 120) + 0.8), 1) for r in rows]
        cap = d.p(caption, pp=d.pp(align='CENTER', line=130), size=self.Z['table'], bold=True, font=F['head'], color=C['ink']) if caption else None
        self._obj(d.table(cols, head + body, heights=hs, grid=False, margin=(0.8, 0.8, 0.3, 0.3), caption=cap), prev=1.0, nxt=1.0)

    # ------------------------------------------------------------------ 리커트 막대
    def likert(self, items, labels=('매우 그렇다', '그렇다', '보통이다', '그렇지 않다', '전혀 그렇지 않다'), label_w=52.0, size=None, bar_h=5.0, positive=True):
        """5단계 응답 비율을 100% 누적 막대로. items = [(문항, [매우 그렇다 %, 그렇다 %, 보통 %, 그렇지 않다 %, 전혀 %]), …].
        막대 조각은 한글 도형이고, 6% 이상인 조각에만 숫자를 적는다. positive=True면 오른쪽에 긍정 응답(앞 두 단계) 합을 단다."""
        d, C, F = self.D, self.C, self.F
        G = self.G
        size = size or self.Z['table'] - 0.2
        _need(items, 'likert')
        label_w = min(label_w, self.W * 0.3)
        k = len(labels)
        base = C['accent']
        neg = C.get('pop', '#8A3B2E')      # 부정 쪽은 강조색 계열(주색과 갈리고, 밝기로 흑백에서도 갈린다)
        # 흑백으로 찍어도 다섯 단계가 갈리게 밝기를 띄운다(50, 115, 225, 180, 145: 서로 30 이상)
        palette = ([_at_lum(base, 50), _at_lum(base, 115), '#E1E3E6', _at_lum(neg, 180), _at_lum(neg, 145)] if k == 5
                   else [_at_lum(base, 50 + (180 * i / max(k - 1, 1))) for i in range(k)])
        pw = min(16.0, self.W * 0.1) if positive else 0.0
        bw = self.W - label_w - pw - 3.0
        leg = '   '.join(f'{{c:{palette[i][1:]}:■}} {labels[i]}' for i in range(k)) + (f'   {{b:{C["accent"][1:]}:%}} 긍정({labels[0]}+{labels[1]})' if positive else '')
        self.add(d.p(leg, pp=d.pp(align='RIGHT', line=128, prev=0.0 if self._top() else 0.8), size=size - 0.6, color=C['text'], font=F['body']))
        rows = []
        hl = self._ln(0.12, C['line'])
        n = len(items)
        for i, (q, vals) in enumerate(items):
            tot = float(sum(vals)) or 1.0
            kids, x = [], 0.0
            for j, v in enumerate(vals):
                w = bw * float(v) / tot
                if w <= 0.05:
                    continue
                txt = None
                if v >= 6:
                    light = _lum(palette[j]) < 130
                    txt = d.p(f'{v:g}', pp=d.pp(align='CENTER', line=100), size=max(size - 0.8, 8.0), bold=True, color='#FFFFFF' if light else C['ink'], font=F['num'])
                kids.append(G.el('rect', w, bar_h, text=txt, fill=palette[j], line=S.NOLINE, margin=(0, 0, 0, 0), at=(x, 0), level=1))
                x += w
            grp = G.group(bw, bar_h, kids)
            t = (f'{{b:{C["accent"][1:]}:{sum(vals[:2]):g}%}}') if positive else ''
            top = self._ln(0.3, C['ink']) if i == 0 else hl
            bot = self._ln(0.3, C['ink']) if i == n - 1 else hl
            row = [Cell(q, bfid=d.bf(t=top, b=bot), align='LEFT', va='CENTER', size=size, color=C['text'], line=125, margin=(0.6, 1.6, 0.6, 0.6), word=True, font=F['body']),
                   Cell([d.p_obj(grp, pp=d.pp(align='LEFT', line=100))], bfid=d.bf(t=top, b=bot), va='CENTER', margin=(0.6, 0.6, 0.6, 0.6))]
            if positive:
                row.append(Cell(t, bfid=d.bf(t=top, b=bot), align='CENTER', va='CENTER', size=size + 0.6, line=100, margin=(0.4, 0.4, 0.4, 0.4), font=F['num']))
            rows.append(row)
        hs = [round(max(bar_h + 1.8, self._th(q, label_w - 2.6, size, 125) + 1.6), 1) for q, _ in items]
        cols = [label_w, bw + 1.2] + ([round(self.W - label_w - bw - 1.2, 2)] if positive else [])
        if not positive:
            cols[-1] = round(self.W - label_w, 2)
        self._obj(d.table(cols, rows, heights=hs, grid=False), prev=0.4, nxt=1.0)

    # ------------------------------------------------------------------ 사전·사후 비교
    def prepost(self, items, labels=('사전', '사후'), unit='%', label_w=30.0, size=None, bar_h=3.6, fmt='{:g}', max_value=None):
        """사전·사후 비교 막대 + 차이. items = [(이름, 사전 값, 사후 값), …]. 값은 받은 자료의 숫자만."""
        d, C, F = self.D, self.C, self.F
        size = size or self.Z['table']
        _need(items, 'prepost')
        top = max_value or (100.0 if unit == '%' else max(max(a, b) for _, a, b in items)) or 1.0
        cols_ = ['#C3CAD4', C['accent']]      # 사전은 중립 회색, 사후는 주색
        label_w = min(label_w, self.W * 0.18)
        dw = min(22.0, self.W * 0.13)
        bw = self.W - label_w - dw - 2.4 - min(15.0, self.W * 0.1)
        leg = '   '.join(f'{{c:{cols_[i][1:]}:■}} {s}' for i, s in enumerate(labels))
        self.add(d.p(leg, pp=d.pp(align='RIGHT', line=128, prev=0.0 if self._top() else 0.8), size=size - 0.6, color=C['text'], font=F['body']))
        out = []
        n = len(items)
        hl = self._ln(0.12, C['line'])
        for i, (k, a, b) in enumerate(items):
            ps = []
            for j, v in enumerate((a, b)):
                w = max(0.4, min(float(v), top) / top * bw)
                bar = self.G.el('rect', w, bar_h, fill=cols_[j], line=S.NOLINE)
                val = f'<hp:run charPrIDRef="{d.cp(size - 0.6, C["ink"] if j else C["muted"], bool(j), None, F["num"])}"><hp:t> {_esc(fmt.format(v) + unit)}</hp:t></hp:run>'
                ps.append(d.p_obj(bar, pp=d.pp(align='LEFT', line=(bar_h + 0.9) * 2.835, line_type='FIXED'), after=val))
            diff = float(b) - float(a)
            sign = '▲' if diff > 0 else ('▼' if diff < 0 else '')
            dtext = f'{sign} {abs(diff):g}{"%p" if unit == "%" else unit}'
            t_ = self._ln(0.3, C['ink']) if i == 0 else hl
            b_ = self._ln(0.3, C['ink']) if i == n - 1 else hl
            out.append([Cell(k, bfid=d.bf(t=t_, b=b_, r=self._ln(0.3, C['ink'])), align='RIGHT', va='CENTER', size=size, bold=True, font=F['head'], color=C['ink'], line=118,
                             margin=(1.0, 2.0, 0.8, 0.8), word=True),
                        Cell(ps, bfid=d.bf(t=t_, b=b_), va='CENTER', margin=(1.2, 1.2, 0.9, 0.7)),
                        Cell(dtext, bfid=d.bf(t=t_, b=b_, fill=C['tint']), align='CENTER', va='CENTER', size=size + 0.4, bold=True, color=shade(C.get('pop', C['accent']), 0.12) if diff >= 0 else C['muted'],
                             line=100, font=F['num'])])
        self._obj(d.table([label_w, self.W - label_w - dw, dw], out, heights=[(bar_h + 0.9) * 2 + 1.6] * n, grid=False), prev=0.4, nxt=1.0)

    # ------------------------------------------------------------------ 막대가 든 표
    def bar_table(self, header, rows, value_col, cols=None, max_value=None, unit='', size=None, bar_w=46.0, aligns=None, caption=None, source=None):
        """표 오른쪽 칸에 값 막대를 붙인다(표와 그래프를 한 번에). value_col: 막대로 그릴 값이 든 칸 번호.
        막대는 한글 도형이라 표와 같은 줄에 맞는다. 값은 받은 자료의 숫자만."""
        d, C, F = self.D, self.C, self.F
        size = size or self.Z['table']
        n = len(header)
        cols = cols or [round((self.W - bar_w) / n, 2)] * n
        cols = list(cols) + [round(self.W - sum(cols), 2)]
        vals = [_num(r[value_col]) for r in _need(rows, 'bar_table')]
        top = max_value or (100.0 if unit == '%' else max([v for v in vals if v is not None] or [0])) or 1.0
        aligns = aligns or (['CENTER'] * n)
        style = self.T['table']
        out = [[self._hcell(h, j, n + 1) for j, h in enumerate(list(header) + [''])]]
        hl = self._ln(0.12, C['line'])
        bwid = cols[-1] - 3.0
        for i, r in enumerate(rows):
            last = i == len(rows) - 1
            bb = ('SOLID', 0.5, C['accent']) if (last and style != 'open') else (('SOLID', 0.6, C['ink']) if last else hl)
            row = [Cell(str(x), bfid=d.bf(b=bb, l=hl if j else None, fill=C['label_fill'] if (j == 0 and style == 'grid') else None), align=aligns[j], va='CENTER', size=size,
                        bold=j == 0, color=C['ink'] if j == 0 else C['text'], line=120, font=F['head'] if j == 0 else F['body']) for j, x in enumerate(r)]
            if vals[i] is None:      # 값이 '-'처럼 숫자가 아니면 막대를 그리지 않는다
                row.append(Cell('', bfid=d.bf(b=bb, l=hl), va='CENTER', margin=(1.4, 1.4, 0.4, 0.4)))
            else:
                w = max(0.4, min(vals[i], top) / top * bwid)
                bar = self.G.el('rect', w, 3.0, fill=C['accent'] if self.look != 'formal' else C['accent2'], line=S.NOLINE)
                row.append(Cell([d.p_obj(bar, pp=d.pp(align='LEFT', line=100))], bfid=d.bf(b=bb, l=hl), va='CENTER', margin=(1.4, 1.4, 0.4, 0.4)))
            out.append(row)
        cap = d.p(caption, pp=d.pp(align='CENTER', line=130), size=size, bold=True, font=F['head'], color=C['ink']) if caption else None
        self._obj(d.table(cols, out, heights=[6.2] + [max(self._lh(size, 120) + 2.0, 6.0)] * len(rows), margin=(1.4, 1.4, 0.6, 0.6), grid=False, caption=cap), prev=0.8, nxt=0.4 if source else 1.0)
        if source:
            self.add(d.p(f'자료: {_src(source)}', pp=d.pp(align='LEFT', line=125, nxt=1.0), size=size - 1.0, color=C['muted'], font=F['body']))

    # ------------------------------------------------------------------ 사진과 설명
    def photo_story(self, items, cols=3, img_ratio=0.66, gap=4.0, size=None, kind='art'):
        """사진(또는 그림 자리)과 제목·설명을 짝으로. items = [(파일 경로 | 그림 자리 이름, 제목, 설명[, 대신할 그림]), …].
        운영 실적의 사례, 소식지의 짧은 기사에 쓴다. kind='photo'면 실제 사진 자리(보고서의 실적 사진: 생성 그림으로 채우지 않는다)."""
        d, C, F = self.D, self.C, self.F
        size = size or self.Z['table']
        n = len(items)
        cw = round((self.W - gap * (cols - 1)) / cols, 2)
        ih = round(cw * img_ratio, 1)
        for r0 in range(0, n, cols):
            row_items = items[r0:r0 + cols]
            widths, c0, c1, c2 = [], [], [], []
            th, bh = 0.0, 0.0
            for i in range(cols):
                if i:
                    widths.append(gap)
                    for c in (c0, c1, c2):
                        c.append(Cell('', margin=(0, 0, 0, 0)))
                widths.append(cw)
                if i >= len(row_items):
                    for c in (c0, c1, c2):
                        c.append(Cell('', margin=(0, 0, 0, 0)))
                    continue
                it = row_items[i]
                src, title, desc = it[0], it[1], it[2]
                fb = it[3] if len(it) > 3 else ('scene', 'books')
                import os, sys as _sys
                if not os.path.exists(str(src)) and (os.sep in str(src) or '.' in os.path.basename(str(src))):
                    print(f'△ photo_story: 사진 파일이 없습니다: {src} (그림 자리로 둡니다)', file=_sys.stderr)
                p = self.A.photo(src, cw, ih, r=self.T.get('radius', 3.0)) if os.path.exists(str(src)) else self.slot(str(src), cw, ih, brief=f'{title}: {desc}', fallback=fb, kind=kind)
                c0.append(Cell([self._picp(p, cw, ih, alt=title)], margin=(0, 0, 0, 0)))
                c1.append(Cell(title, align='LEFT', va='TOP', size=size + 1.0, bold=True, color=C['ink'], line=125, margin=(0.4, 0.4, 1.6, 0.4), font=F['head'], word=True))
                c2.append(Cell(desc, align='JUSTIFY' if cw > 60 else 'LEFT', va='TOP', size=size, color=C['text'], line=140, margin=(0.4, 0.4, 0.4, 0.6), font=F['body'], word=True))
                th = max(th, self._th(title, cw - 1.0, size + 1.0, 125))
                bh = max(bh, self._th(desc, cw - 1.0, size, 140))
            widths[-1] = round(self.W - sum(widths[:-1]), 2)
            self._obj(d.table(widths, [c0, c1, c2], heights=[ih, round(th + 2.2, 1), round(bh + 1.2, 1)], grid=False), prev=1.0, nxt=1.0)

    # ------------------------------------------------------------------ 과제 머리
    def task(self, num, title, goal=None, size=None, label='연구과제', toc=True, hue=True):
        """연구 과제 머리: 꼬리표(연구과제 n) + 과제 이름 + 목표 한 줄. 과제 이름은 체계도·검증 계획과 같은 낱말로.
        toc=True면 차례에 절과 같은 수준으로 오른다(장 안의 다른 절 번호는 과제 다음 번호부터 쓴다).
        hue=False면 과제마다 색을 바꾸지 않고 주색 하나로 쓴다(문서에서 과제 색이 다른 뜻, 예: 주의할 수치에 쓰일 때)."""
        d, C, F = self.D, self.C, self.F
        if toc:
            self.heads.append([2, str(num), title])
        size = size or self.Z['section'] + 0.6
        col = self.hue(int(num) - 1) if (hue and self._mh() and str(num).isdigit()) else C['accent']
        tw = 30.0
        top = self._top()
        if self.look == 'formal':
            t = d.table([tw, self.W - tw], [[Cell(f'{label} {num}', bfid=d.bf(fill=col), align='CENTER', va='CENTER', size=size - 1.2, bold=True, color='#FFFFFF', line=100,
                                                  font=F['head']),
                                             Cell(title, bfid=d.bf(b=('SOLID', 0.7, col), t=('SOLID', 0.2, col)), align='LEFT', va='CENTER', size=size, bold=True, color=C['ink'], line=118,
                                                  margin=(2.6, 1.0, 0.6, 0.6), font=F['head'], word=True)]], heights=[round(max(8.0, self._th(title, self.W - tw - 4, size, 118) + 2.0), 1)],
                        grid=False)
        elif self.look == 'refined':
            t = d.table([tw, self.W - tw], [[Cell(f'{label} {num}', bfid=d.bf(t=('SOLID', 1.0, col)), align='LEFT', va='CENTER', size=size - 1.6, bold=True, color=col, line=100,
                                                  margin=(0.4, 0, 0.8, 0.6), font=F['head'], spacing=4),
                                             Cell(title, bfid=d.bf(t=('SOLID', 1.0, C['ink'])), align='LEFT', va='CENTER', size=size, bold=True, color=C['ink'], line=118,
                                                  margin=(0.6, 0.6, 0.8, 0.6), font=F['head'], word=True)]], heights=[round(max(8.0, self._th(title, self.W - tw - 2, size, 118) + 2.0), 1)],
                        grid=False)
        else:
            w = round(d.est_mm(f'{label} {num}', size - 1.4, 100) + 7.0, 1)
            tp = d.p(f'{label} {num}', pp=d.pp(align='CENTER', line=100), size=size - 1.4, bold=True, color='#FFFFFF', font=F['head'])
            pill = self.G.el('rect', w, 6.6, text=tp, fill=col, line=S.NOLINE, round_=50, margin=(0.4, 0.4, 0, 0))
            t = d.table([w + 3.0, self.W - w - 3.0], [[Cell([d.p_obj(pill, pp=d.pp(align='LEFT', line=100))], bfid=d.bf(b=('SOLID', 0.5, col)), va='CENTER', margin=(0, 0, 0.6, 0.6)),
                                                       Cell(title, bfid=d.bf(b=('SOLID', 0.5, col)), align='LEFT', va='CENTER', size=size, bold=True, color=C['ink'], line=118,
                                                            margin=(0.6, 0.6, 0.6, 0.6), font=F['head'], word=True)]],
                        heights=[round(max(8.0, self._th(title, self.W - w - 5, size, 118) + 2.0), 1)], grid=False)
        self._obj(t, prev=0 if top else 3.0 + self._fx(1.0), nxt=0.8 if goal else 1.4, keep_next=True)
        if goal:
            self.add(d.p(f'{{b:{col[1:]}:목표}}  ' + goal, pp=d.pp(align='LEFT', line=140, left=0.6, nxt=1.2, keep_word=True), size=self.Z['body'], color=C['text'], font=F['body']))

    # ------------------------------------------------------------------ 다단
    def columns(self, n=2, gap=6.0, line=True, balance=False):
        """여기서부터 n단으로 쓴다(소식지). b.columns(1)로 한 단으로 돌아간다. 단 안에서는 부품 너비가 단 너비가 된다.
        왼쪽 단을 채운 뒤 오른쪽 단으로 넘어간다. 오른쪽 단을 시작할 자리에 b.column_break()를 두면 한글과 렌더러에서 모양이 같다.
        balance=True면 한글이 두 단 길이를 맞춘다(배분 다단: 렌더러는 이것을 그리지 못해 쪽 채움 도구가 맞지 않는다)."""
        d, C = self.D, self.C
        if n > 1:
            self._W_full = getattr(self, '_W_full', None) or self.W
            self.W = round((self._W_full - gap * (n - 1)) / n, 2)
        elif getattr(self, '_W_full', None):
            self.W, self._W_full = self._W_full, None
        run = d.colpr(n, gap, ('SOLID', 0.12, C['line']) if (line and n > 1) else None, balance=balance)
        # 단 설정은 빈 문단을 따로 두지 않고 다음 내용의 첫 문단에 넣는다(빈 문단이 표 뒤에 오면 렌더러가 표 높이만큼 띄우고,
        # 쪽 끝에 걸리면 한글이 빈 쪽을 만든다)
        if n > 1 and self.D.body and '</hp:tbl>' in self.D.body[-1][-160:]:
            # 표 바로 뒤에서 다단을 시작하면 렌더러가 그 표 높이만큼 한 번 더 띄운다: 아주 작은 빈 문단을 사이에 둔다
            self.add(d.p('', pp=d.pp(align='LEFT', line=100), size=1))
        self._colpr_pending = run
        self._col_top = n > 1

    # ------------------------------------------------------------------ 하이퍼링크
    def link_line(self, url, label='', text=None, size=None):
        """누리집 주소 한 줄(누르면 열리는 하이퍼링크). label: 앞에 붙는 이름(예: '누리집')."""
        d, C, F = self.D, self.C, self.F
        size = size or self.Z['table']
        before = f'<hp:run charPrIDRef="{d.cp(size, C["muted"], True, None, F["head"])}"><hp:t>{_esc(label)}  </hp:t></hp:run>' if label else ''
        self.add(d.p('', pp=d.pp(align='LEFT', line=130, prev=0.4), size=size, extra_runs=before + d.link_runs(text or url, url, size=size, color=C['accent'])))
