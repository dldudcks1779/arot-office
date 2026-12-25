# -*- coding: utf-8 -*-
"""활동지의 쓰는 표·생각 틀·사고 도식(빈칸형).

학생이 손으로 채우는 자리다. 보고서용 도식(show.py)과 달리 칸이 비어 있고, 칸 크기는 쓸 글의 길이로 정하며,
흑백으로 찍어도 칸이 보이게 옅은 바탕과 선으로 나눈다. 모두 한글 표와 도형이라 받은 사람이 고칠 수 있다.
생각 틀의 이름은 하는 일(관찰–해석–질문 등)로 부르고, 칸의 안내 글은 이 스킬이 새로 쓴 것이다.
"""
import math
from hwpx import Cell
import shapes as S
import hwpx as _h
from art import tint as _tint, shade as _shade

EX_BLUE = '#2F55B5'      # 예시 줄 글(파랑)

# 생각 틀: 이름 → (틀 이름, [(칸 머리, 칸 안내), …], 배치)
FRAMES = {
    'observe': ('관찰·해석·질문', [('본 것', '보이는 그대로 적어요. 판단은 아직 하지 않아요.'),
                                ('생각한 것', '본 것을 보고 무엇이라고 생각하나요? 그렇게 생각한 까닭은?'),
                                ('궁금한 것', '더 알고 싶어진 것, 확인하고 싶은 것을 적어요.')], 'cols'),
    'prior': ('아는 것·헷갈리는 것·알아볼 것', [('이미 아는 것', '이 주제에 대해 알고 있다고 생각하는 것'),
                                         ('헷갈리는 것', '잘 모르겠거나 서로 부딪히는 생각'),
                                         ('알아볼 것', '어떻게, 어디에서 알아볼지')], 'cols'),
    'kwl': ('알고 있는 것·알고 싶은 것·알게 된 것', [('알고 있는 것', '배우기 전에 적어요'),
                                            ('알고 싶은 것', '배우기 전에 적어요'),
                                            ('알게 된 것', '배운 뒤에 적어요')], 'cols'),
    'claim': ('주장·근거·질문', [('주장', '글쓴이(또는 내)가 내세우는 생각'),
                             ('근거', '주장을 믿게 하는 사실·자료·경험'),
                             ('질문', '주장이나 근거에 대해 더 따져 볼 점')], 'cols'),
    'pmi': ('좋은 점·아쉬운 점·흥미로운 점', [('좋은 점 (+)', '이 생각의 장점'),
                                        ('아쉬운 점 (−)', '걱정되거나 부족한 점'),
                                        ('흥미로운 점 (?)', '좋고 나쁨을 떠나 눈길이 가는 점')], 'cols'),
    'before_after': ('전에는·이제는', [('전에는 이렇게 생각했다', '배우기 전의 내 생각'),
                                   ('이제는 이렇게 생각한다', '배운 뒤 달라진 내 생각과 그 까닭')], 'cols'),
    'connect': ('이어지기·넓어지기·걸리기', [('이어지는 것', '이미 알던 것과 어떻게 이어지나요?'),
                                     ('넓어진 것', '생각이 어디로 넓어졌나요?'),
                                     ('아직 걸리는 것', '여전히 어렵거나 의문인 점')], 'cols'),
    'bridge': ('3·2·1 생각 다리', [('떠오르는 낱말 3', ''), ('떠오르는 질문 2', ''), ('비유 1', '○○은 □□과 같다. 왜냐하면')], 'bridge'),
}


class Thinking:
    # ------------------------------------------------------------------ 공통
    def _wk(self):
        """쓰는 표의 색: 머리 바탕·머리 윗선·이름 칸 바탕·안쪽 선. 프리셋 color의 work_* 값이 있으면 그것을 쓴다."""
        K = self._sc()
        C = self.C
        return {'head': C.get('work_head') or K['cell'], 'top': C.get('work_top') or K['acc'], 'label': C.get('work_label') or K['tint'],
                'line': C.get('work_line') or '#8C8C8C', 'edge': C.get('work_edge') or K['ink'], 'ink': K['ink'], 'text': K['text'],
                'muted': K['muted'], 'acc': K['acc']}

    def _wcell(self, text='', *, head=False, label=False, j=0, n=1, first=False, last=False, example=False, size=None, align=None,
               cs=1, rs=1, box=False, va=None, prompt=''):
        """쓰는 표 칸 하나. 바깥 좌우 선은 두지 않고(box=True면 둔다), 안쪽 세로선·가로선은 가는 회색, 머리 위는 색 선, 맨 아래는 짙은 선."""
        d, F, W = self.D, self.F, self._wk()
        size = size or 10.0
        thin = ('SOLID', 0.12, W['line'])
        top = ('SOLID', 0.5, W['top']) if (head and first) else (('SOLID', 0.5, W['top']) if first else thin)
        bot = ('SOLID', 0.4, W['edge']) if last else (('SOLID', 0.25, W['edge']) if head else thin)
        l_ = thin if (j > 0 or box) else None
        r_ = thin if (j + cs < n or box) else None
        fill = W['head'] if head else (W['label'] if label else None)
        bf = d.bf(fill=fill, t=top, b=bot, l=l_, r=r_)
        if head:
            ps = [d.p(text, pp=d.pp(align='CENTER', line=122, keep_word=True), size=size, bold=True, color=W['ink'], font=F['head'])]
            if prompt:
                ps.append(d.p(prompt, pp=d.pp(align='CENTER', line=125, prev=0.4, keep_word=True), size=size - 1.6, color=W['muted'], font=F['body']))
            return Cell(ps, cs=cs, rs=rs, bfid=bf, align='CENTER', va=va or 'CENTER', margin=(1.6, 1.6, 1.0, 1.0))
        if label:
            return Cell(text, cs=cs, rs=rs, bfid=bf, align=align or 'CENTER', va=va or 'CENTER', size=size, bold=True, color=W['ink'], font=F['head'],
                        line=130, margin=(1.6, 1.6, 0.8, 0.8))
        col = EX_BLUE if example else W['text']
        return Cell(text, cs=cs, rs=rs, bfid=bf, align=align or 'LEFT', va=va or ('CENTER' if text else 'TOP'), size=size, color=col, line=140,
                    margin=(2.2, 2.0, 1.4, 1.4))

    def _wtable(self, cols, rows, heights, prev=1.0, nxt=1.6):
        t = self.D.table(cols, rows, heights=heights, margin=(0, 0, 0, 0), grid=False)
        self._obj(t, prev=prev, nxt=nxt)
        self._keep('table')

    def _fit_cols(self, cols, n):
        W = self.W
        if cols is None:
            cols = [W / n] * n
        k = W / sum(cols)
        cols = [round(c * k, 2) for c in cols]
        cols[-1] = round(W - sum(cols[:-1]), 2)
        return cols

    # ------------------------------------------------------------------ 쓰는 표
    def work_table(self, header, rows=None, n=None, cols=None, number=False, example=None, row_h=None, label_col=True, size=None):
        """쓰는 표: 머리 줄 옅은 바탕 + 위 색 선, 안쪽 가는 세로·가로선, 바깥 좌우 선 없음.
        rows: [[칸, …], …]('' 칸은 쓰는 자리). rows 없이 n이면 빈 줄 n개. label_col: 첫 칸에 글이 있으면 옅은 바탕 이름 칸.
        number=True: 왼쪽에 번호 칸(1, 2, …). example: 첫 줄에 넣을 예시 칸 목록(파란 글, 첫 칸 앞에 '(예)').
        row_h: 줄 높이(mm, 기본 12. 한 줄 답 12, 두세 문장 18~22)."""
        size = size or 10.0
        ncol = len(header)
        body = [list(r) for r in (rows or [])] or [[''] * ncol for _ in range(n or 3)]
        if example:
            ex = list(example) + [''] * (ncol - len(example))
            ex[0] = '(예) ' + str(ex[0]) if ex[0] else ex[0]
            body = [('__ex__', ex)] + body
        hd = list(header)
        if number:
            hd = [''] + hd
            ncol += 1
            cols = ([9.0] + list(cols)) if cols else None
        cols = self._fit_cols(cols if cols else ([9.0] + [1.0] * (ncol - 1) if number else None), ncol) if (cols or not number) else None
        if cols is None:
            rest = (self.W - 9.0) / (ncol - 1)
            cols = self._fit_cols([9.0] + [rest] * (ncol - 1), ncol)
        out = [[self._wcell(h, head=True, j=j, n=ncol, first=True, size=size) for j, h in enumerate(hd)]]
        k = 0
        for i, r in enumerate(body):
            last = i == len(body) - 1
            is_ex = isinstance(r, tuple)
            cells = r[1] if is_ex else r
            if number:
                cells = ['예' if is_ex else str(k + 1)] + list(cells)
                if not is_ex:
                    k += 1
            row = []
            for j, c in enumerate(cells):
                lab = (number and j == 0) or (label_col and j == (1 if number else 0) and str(c).strip() and not is_ex)
                row.append(self._wcell(str(c), label=bool(lab), j=j, n=ncol, last=last, example=is_ex and not (number and j == 0), size=size,
                                       align='CENTER' if (number and j == 0) else None))
            out.append(row)
        rh = row_h or 12.0
        self._wtable(cols, out, [8.0] + [rh] * len(body))

    def ask_table(self, items, ask_head='질문', answer_head='나의 생각', h=None, ask_w=None, number=True):
        """물음–답 표: 왼쪽 물음(번호를 붙인다), 오른쪽 빈 답 칸. h: 줄 높이(mm, 기본 14)."""
        W = self.W
        aw = ask_w or round(W * 0.48, 2)
        rows = [[(f'{i + 1}. ' if number else '') + str(q), ''] for i, q in enumerate(items)]
        cols = [aw, round(W - aw, 2)]
        out = [[self._wcell(ask_head, head=True, j=0, n=2, first=True), self._wcell(answer_head, head=True, j=1, n=2, first=True)]]
        for i, (q, a) in enumerate(rows):
            last = i == len(rows) - 1
            out.append([self._wcell(q, j=0, n=2, last=last, va='CENTER'), self._wcell('', j=1, n=2, last=last)])
        self._wtable(cols, out, [8.0] + [h or 14.0] * len(rows))

    def label_rows(self, items, h=None, label_w=34.0, head=None):
        """줄 머리 표: 왼쪽 옅은 바탕 이름 칸 + 오른쪽 쓰는 칸. items = [이름, …] 또는 [(이름, 예시 글), …]. h: 줄 높이(기본 14).
        head = ('이름 칸 머리', '쓰는 칸 머리')이면 머리 줄을 단다."""
        W = self.W
        cols = [label_w, round(W - label_w, 2)]
        out = []
        if head:
            out.append([self._wcell(head[0], head=True, j=0, n=2, first=True), self._wcell(head[1], head=True, j=1, n=2, first=True)])
        hs = [8.0] if head else []
        for i, it in enumerate(items):
            name, ex = (it if isinstance(it, (list, tuple)) else (it, ''))
            last = i == len(items) - 1
            out.append([self._wcell(str(name), label=True, j=0, n=2, first=(i == 0 and not head), last=last),
                        self._wcell(('(예) ' + ex) if ex else '', j=1, n=2, first=(i == 0 and not head), last=last, example=bool(ex))])
            hs.append(h or 14.0)
        self._wtable(cols, out, hs)

    # ------------------------------------------------------------------ 생각 틀
    def thinking_frame(self, kind=None, heads=None, prompts=None, h=None, example=None, title=True, rows=1):
        """생각 틀: 질문이 붙은 칸 묶음. kind: observe(관찰–해석–질문) | prior(아는 것–헷갈리는 것–알아볼 것) | kwl | claim(주장–근거–질문)
        | pmi(좋은 점–아쉬운 점–흥미로운 점) | before_after(전에는–이제는) | connect(이어지기–넓어지기–걸리기) | bridge(3–2–1).
        heads·prompts로 칸 머리와 안내를 직접 줄 수도 있다. h: 쓰는 칸 높이(mm, 기본 칸 수에 따라 40~55). example: 첫 칸들의 예시 글.
        title=True면 틀 이름을 작은 제목으로 단다(문자열이면 그 글)."""
        name, cells, lay = FRAMES.get(kind, (None, None, 'cols')) if kind else (None, None, 'cols')
        if heads:
            cells = list(zip(heads, prompts or [''] * len(heads)))
        if not cells:
            raise ValueError(f'thinking_frame: kind는 {", ".join(FRAMES)} 가운데 하나이거나 heads를 주세요')
        if title:
            self.mini_head(title if isinstance(title, str) else (name or '생각 틀'))
        if lay == 'bridge':
            return self._bridge(cells, h)
        n = len(cells)
        cols = self._fit_cols(None, n)
        out = [[self._wcell(hd, head=True, j=j, n=n, first=True, prompt=pr, box=True, va='CENTER') for j, (hd, pr) in enumerate(cells)]]
        H = h or {1: 40.0, 2: 52.0, 3: 55.0}.get(n, 48.0)
        hs = [13.0 if any(p for _, p in cells) else 8.0]
        for r in range(max(1, rows)):
            row = []
            for j in range(n):
                ex = (example[j] if (example and r == 0 and j < len(example)) else '')
                row.append(self._wcell(('(예) ' + ex) if ex else '', j=j, n=n, last=r == rows - 1, example=bool(ex), box=True, va='TOP'))
            out.append(row)
            hs.append(H)
        self._wtable(cols, out, hs)

    def _bridge(self, cells, h):
        """3–2–1: 줄마다 칸 수가 3·2·1. 왼쪽 이름 칸 + 오른쪽 칸(6등분 격자를 합쳐 만든다)."""
        W = self.W
        lw = 34.0
        unit = (W - lw) / 6
        cols = [lw] + [round(unit, 2)] * 6
        cols[-1] = round(W - sum(cols[:-1]), 2)
        out, hs = [], []
        counts = [3, 2, 1]
        for i, ((hd, pr), k) in enumerate(zip(cells, counts)):
            last = i == len(cells) - 1
            lab = self._wcell(hd, label=True, j=0, n=7, first=i == 0, last=last, box=True)
            row = [lab]
            span = 6 // k
            for m in range(k):
                txt = pr if (k == 1 and pr) else ''
                c = self._wcell(txt, j=1 + m * span, n=7, cs=span, first=i == 0, last=last, box=True, va='TOP')
                if txt:
                    c.color = self._wk()['muted']
                row.append(c)
            out.append(row)
            hs.append(h or (16.0 if k > 1 else 18.0))
        self._wtable(cols, out, hs)

    # ------------------------------------------------------------------ 사고 도식(표로 그리는 것)
    def compare_grid(self, items, criteria, h=None, common=True, head='비교 기준'):
        """기준별 비교 표: 왼쪽 비교 기준, 위 대상들, 칸은 비워 둔다. common=True면 맨 아래 '공통점' 줄(대상 칸을 합침)."""
        n = 1 + len(items)
        lw = 36.0
        cols = [lw] + [round((self.W - lw) / len(items), 2)] * len(items)
        cols[-1] = round(self.W - sum(cols[:-1]), 2)
        out = [[self._wcell(hd, head=True, j=j, n=n, first=True) for j, hd in enumerate([head] + list(items))]]
        rows = list(criteria) + (['공통점'] if common else [])
        hs = [8.0]
        for i, c in enumerate(rows):
            last = i == len(rows) - 1
            if common and last:
                out.append([self._wcell(c, label=True, j=0, n=n, last=True), self._wcell('', j=1, n=n, cs=len(items), last=True)])
            else:
                out.append([self._wcell(c, label=True, j=0, n=n, last=last)] + [self._wcell('', j=j, n=n, last=last) for j in range(1, n)])
            hs.append(h or 14.0)
        self._wtable(cols, out, hs)

    def flow_blank(self, n=4, labels=None, h=None, arrow='▶'):
        """흐름 칸: 화살표로 이은 빈 칸 n개(3~6). labels: 칸 머리(기본 '1단계'…). h: 쓰는 칸 높이(기본 30)."""
        labels = list(labels or [f'{i + 1}단계' for i in range(n)])
        n = len(labels)
        aw = 6.0
        bw = (self.W - aw * (n - 1)) / n
        cols = []
        for i in range(n):
            cols.append(round(bw, 2))
            if i < n - 1:
                cols.append(aw)
        cols[-1] = round(self.W - sum(cols[:-1]), 2)
        W = self._wk()
        d = self.D
        top, bot = [], []
        for i, lb in enumerate(labels):
            top.append(self._wcell(lb, head=True, j=0, n=1, first=True, box=True))
            bot.append(self._wcell('', j=0, n=1, last=True, box=True, va='TOP'))
            if i < n - 1:
                top.append(Cell(arrow, rs=2, bfid=d.bf(), align='CENTER', va='CENTER', size=12, color=W['acc'], font=self.F['head']))
        self._wtable(cols, [top, bot], [8.0, h or 30.0])

    def cause_effect(self, event='', causes=2, effects=2, heads=('원인', '일어난 일', '결과'), h=None):
        """원인→일어난 일→결과: 왼쪽 원인 칸들, 가운데 일(event, 비우면 쓰는 칸), 오른쪽 결과 칸들을 화살표로 잇는다."""
        rows = max(causes, effects)
        aw = 7.0
        side = round((self.W - 2 * aw) * 0.34, 2)
        mid = round(self.W - 2 * aw - 2 * side, 2)
        cols = [side, aw, mid, aw, side]
        d, W = self.D, self._wk()
        out = [[self._wcell(heads[0], head=True, j=0, n=1, first=True, box=True), Cell('', bfid=d.bf()),
                self._wcell(heads[1], head=True, j=0, n=1, first=True, box=True), Cell('', bfid=d.bf()),
                self._wcell(heads[2], head=True, j=0, n=1, first=True, box=True)]]
        H = h or 18.0

        def col_cells(k):
            """k칸을 rows 줄에 나눠 담는다(줄 수가 다르면 마지막 칸을 늘인다)."""
            spans = [1] * k
            spans[-1] += rows - k
            return spans

        cs, es = col_cells(causes), col_cells(effects)
        ci = ei = 0
        crow = erow = 0
        for r in range(rows):
            row = []
            if r == crow and ci < len(cs):
                row.append(self._wcell('', j=0, n=1, rs=cs[ci], box=True, last=True, first=True, va='TOP'))
                crow += cs[ci]
                ci += 1
            if r == 0:
                row.append(Cell('▶', rs=rows, bfid=d.bf(), align='CENTER', va='CENTER', size=12, color=W['acc'], font=self.F['head']))
                ev = self._wcell(event, rs=rows, j=0, n=1, box=True, first=True, last=True, va='CENTER', align='CENTER')
                ev.bfid = d.bf(fill=W['label'], all=('SOLID', 0.4, W['edge']))
                row.append(ev)
                row.append(Cell('▶', rs=rows, bfid=d.bf(), align='CENTER', va='CENTER', size=12, color=W['acc'], font=self.F['head']))
            if r == erow and ei < len(es):
                row.append(self._wcell('', j=0, n=1, rs=es[ei], box=True, last=True, first=True, va='TOP'))
                erow += es[ei]
                ei += 1
            out.append(row)
        self._wtable(cols, out, [8.0] + [H] * rows)

    def concept_frame(self, term, heads=('뜻', '특징', '예', '예가 아닌 것'), h=None):
        """개념 네 칸: 가운데 낱말(term)을 두고 뜻·특징·예·예가 아닌 것을 쓴다."""
        half = round(self.W / 2, 2)
        cols = [half, round(self.W - half, 2)]
        d, W = self.D, self._wk()
        H = h or 30.0
        out = [[self._wcell(heads[0], head=True, j=0, n=2, first=True, box=True), self._wcell(heads[1], head=True, j=1, n=2, first=True, box=True)],
               [self._wcell('', j=0, n=2, box=True, va='TOP'), self._wcell('', j=1, n=2, box=True, va='TOP')]]
        mid = Cell(term, cs=2, bfid=d.bf(fill=W['label'], all=('SOLID', 0.4, W['edge'])), align='CENTER', va='CENTER', size=13, bold=True,
                   color=W['ink'], font=self.F['head'])
        out.append([mid])
        out += [[self._wcell(heads[2], head=True, j=0, n=2, first=True, box=True), self._wcell(heads[3], head=True, j=1, n=2, first=True, box=True)],
                [self._wcell('', j=0, n=2, box=True, last=True, va='TOP'), self._wcell('', j=1, n=2, box=True, last=True, va='TOP')]]
        self._wtable(cols, out, [8.0, H, 11.0, 8.0, H])

    def claim_frame(self, claim='', reasons=2, counter=True, h=None):
        """주장–근거 틀: 맨 위 주장, 아래 근거 칸 reasons개(각각 '뒷받침 자료' 줄), counter=True면 반론–재반론 줄."""
        k = max(1, reasons)
        grid = k * 2 if counter else k      # 근거 k칸과 반론·재반론 두 칸을 한 격자로
        if counter and k % 2:
            grid = k * 2
        unit = self.W / grid
        cols = [round(unit, 2)] * grid
        cols[-1] = round(self.W - sum(cols[:-1]), 2)
        span = grid // k
        H = h or 22.0
        out = [[self._wcell('주장', head=True, j=0, n=1, first=True, box=True, cs=grid)],
               [self._wcell(claim, j=0, n=1, cs=grid, box=True, va='CENTER' if claim else 'TOP', example=False)]]
        hs = [8.0, 16.0]
        out.append([self._wcell(f'근거 {i + 1}', head=True, j=0, n=1, first=True, box=True, cs=span) for i in range(k)])
        out.append([self._wcell('', j=0, n=1, box=True, cs=span, va='TOP') for _ in range(k)])
        out.append([self._wcell('뒷받침 자료(사실·예·경험)', label=True, j=0, n=1, box=True, cs=span, size=9.0) for _ in range(k)])
        out.append([self._wcell('', j=0, n=1, box=True, cs=span, va='TOP', last=not counter) for _ in range(k)])
        hs += [8.0, H, 7.0, H * 0.8]
        if counter:
            half = grid // 2
            out.append([self._wcell('예상되는 반론', head=True, j=0, n=1, first=True, box=True, cs=half),
                        self._wcell('반론에 대한 답', head=True, j=0, n=1, first=True, box=True, cs=grid - half)])
            out.append([self._wcell('', j=0, n=1, box=True, cs=half, last=True, va='TOP'), self._wcell('', j=0, n=1, box=True, cs=grid - half, last=True, va='TOP')])
            hs += [8.0, H]
        self._wtable(cols, out, hs)

    def tug_frame(self, question, left='찬성', right='반대', n=3, h=None):
        """줄다리기 틀: 가운데 쟁점(question), 왼쪽·오른쪽에 양쪽으로 당기는 까닭 n개씩."""
        d, W = self.D, self._wk()
        mid = round(self.W * 0.26, 2)
        side = round((self.W - mid) / 2, 2)
        cols = [side, mid, round(self.W - side - mid, 2)]
        out = [[self._wcell(f'◀ {left} 쪽으로 당기는 까닭', head=True, j=0, n=1, first=True, box=True),
                self._wcell('쟁점', head=True, j=0, n=1, first=True, box=True),
                self._wcell(f'{right} 쪽으로 당기는 까닭 ▶', head=True, j=0, n=1, first=True, box=True)]]
        H = h or 16.0
        for i in range(n):
            row = [self._wcell(f'{i + 1}.', j=0, n=1, box=True, last=i == n - 1, va='TOP')]
            if i == 0:
                q = Cell(question, rs=n, bfid=d.bf(fill=W['label'], all=('SOLID', 0.4, W['edge'])), align='CENTER', va='CENTER', size=11, bold=True,
                         color=W['ink'], font=self.F['head'], line=140, margin=(2.0, 2.0, 1.0, 1.0))
                row.append(q)
            row.append(self._wcell(f'{i + 1}.', j=0, n=1, box=True, last=i == n - 1, va='TOP'))
            out.append(row)
        self._wtable(cols, out, [9.0] + [H] * n)

    # ------------------------------------------------------------------ 사고 도식(도형으로 그리는 것)
    def _gbox(self, w, h, x, y, head='', fill=None, line=None, head_size=10.0, round_=12):
        """둥근 네모 칸(위에 머리 글, 아래는 쓰는 자리)."""
        d, G, W = self.D, self.G, self._wk()
        tp = (d.p(head, pp=d.pp(align='CENTER', line=120), size=head_size, bold=True, color=W['ink'], font=self.F['head']) if head else d.p('')) + d.p('')
        return G.el('rect', w, h, text=tp, fill=fill or '#FFFFFF', line=line or ('SOLID', 0.4, W['edge']), round_=round_, margin=(1.0, 1.0, 1.4, 1.0),
                    at=(x, y), level=1, valign='TOP')

    def venn_blank(self, labels=('가', '나'), overlap='공통점', dia=None, notes=None):
        """빈 벤다이어그램(원 2개): 원 위에 이름, 겹친 곳 위에 overlap. 원 안은 비워 두어 학생이 쓴다.
        notes = ('왼쪽만의 특징', '오른쪽만의 특징')이면 원 아래에 작은 안내를 단다."""
        d, G, W = self.D, self.G, self._wk()
        D = dia or min(self.W * 0.42, 70.0)
        dx = D * 0.62
        pad = 1.0
        lh = 9.0
        Wg = D + dx + 2 * pad
        Hg = D + lh + 2 * pad + (6.0 if notes else 0)
        x0 = pad
        y0 = lh + pad
        kids = []
        f1, f2 = _tint(W['acc'], 0.94), _tint(W['acc'], 0.94)
        kids.append(G.el('ellipse', D, D, fill=f1, line=S.NOLINE, at=(x0, y0), level=1))
        kids.append(G.el('ellipse', D, D, fill=f2, line=S.NOLINE, at=(x0 + dx, y0), level=1))
        pts = self._lens([(x0 + D / 2, y0 + D / 2), (x0 + dx + D / 2, y0 + D / 2)], D / 2)
        if len(pts) >= 3:
            kids.append(G.poly(pts, fill=_tint(W['acc'], 0.84), line=S.NOLINE, at=(0, 0), level=1))
        for xx in (x0, x0 + dx):
            kids.append(G.el('ellipse', D, D, fill=None, line=('SOLID', 0.5, W['edge']), at=(xx, y0), level=1))
        cx = [x0 + (dx / 2), x0 + dx + D - dx / 2, x0 + dx / 2 + D / 2]
        for txt, xc in ((labels[0], x0 + dx * 0.5), (labels[1], x0 + D + dx * 0.5)):
            tp = d.p(txt, pp=d.pp(align='CENTER', line=115), size=11.5, bold=True, color=W['ink'], font=self.F['head'])
            bw_ = min(46.0, dx + 4.0)
            kids.append(G.el('rect', bw_, lh - 1.0, text=tp, fill=None, line=S.NOLINE, margin=(0, 0, 0, 0),
                             at=(min(max(xc - bw_ / 2, 0.0), Wg - bw_), 0.5), level=1))
        if overlap:
            ox = x0 + dx + (D - dx) / 2
            tp = d.p(overlap, pp=d.pp(align='CENTER', line=115), size=10, bold=True, color=W['acc'], font=self.F['head'])
            kids.append(G.el('rect', 30.0, 7.0, text=tp, fill=None, line=S.NOLINE, margin=(0, 0, 0, 0), at=(ox - 15.0, y0 + D / 2 - 3.5), level=1))
        if notes:
            for txt, xc in ((notes[0], x0 + dx * 0.5), (notes[1], x0 + D + dx * 0.5)):
                tp = d.p(txt, pp=d.pp(align='CENTER', line=115), size=8.8, color=W['muted'], font=self.F['body'])
                bw_ = min(50.0, dx + 4.0)      # 글 상자는 묶음 안에(벗어나면 한컴이 그림을 늘린다)
                kids.append(G.el('rect', bw_, 5.0, text=tp, fill=None, line=S.NOLINE, margin=(0, 0, 0, 0),
                                 at=(min(max(xc - bw_ / 2, 0.0), Wg - bw_), y0 + D + 1.0), level=1))
        grp = G.group(Wg, Hg, kids)
        self.add(d.p_obj(grp, pp=d.pp(align='CENTER', line=100, prev=1.2, nxt=1.6)))
        self._keep('table')

    def idea_web(self, center, n=6, labels=None, box=None, h=None):
        """생각 그물: 가운데 원(center) 둘레에 쓰는 칸 n개(4~8)를 선으로 잇는다. labels: 칸 머리(관점, 갈래 등).
        box = (너비, 높이)mm. h: 그림 전체 높이(기본 칸 수에 맞춤)."""
        d, G, W = self.D, self.G, self._wk()
        labels = list(labels or [''] * n)
        n = len(labels)
        bw, bh = box or (50.0, 26.0)
        Wg = self.W - 2.0
        Hg = h or (bh * 3 + 18.0 if n > 4 else bh * 2 + 30.0)
        cx, cy = Wg / 2, Hg / 2
        rx, ry = Wg / 2 - bw / 2 - 1.0, Hg / 2 - bh / 2 - 1.0
        cw, ch = 40.0, 20.0
        ang = [-math.pi / 2 + 2 * math.pi * i / n for i in range(n)]
        # 둘레 칸들이 묶음 가장자리에 닿게 반지름을 늘린다: 한컴은 자식들이 차지한 범위를 묶음 크기로 늘려 그리므로,
        # 가장자리가 비면 한컴에서만 그림이 커져 여백 밖으로 밀린다(rhwp는 그대로 그린다).
        kx = max(abs(math.cos(a)) for a in ang) or 1.0
        ky = max(abs(math.sin(a)) for a in ang) or 1.0
        rx, ry = rx / kx, ry / ky
        pos = [(cx + rx * math.cos(a), cy + ry * math.sin(a)) for a in ang]
        kids = []
        for (px, py) in pos:      # 선이 먼저(칸과 원이 위에 덮는다)
            x1, y1, x2, y2 = cx, cy, px, py
            x0_, y0_ = min(x1, x2), min(y1, y2)
            kids.append(G.el('line', max(abs(x2 - x1), 0.2), max(abs(y2 - y1), 0.2), line=('SOLID', 0.35, W['line']), p1=(x1 - x0_, y1 - y0_),
                             p2=(x2 - x0_, y2 - y0_), at=(x0_, y0_), level=1))
        for (px, py), lb in zip(pos, labels):
            kids.append(self._gbox(bw, bh, px - bw / 2, py - bh / 2, head=lb))
        tp = d.p(center, pp=d.pp(align='CENTER', line=115, keep_word=True), size=12, bold=True, color=W['ink'], font=self.F['head'])
        kids.append(G.el('ellipse', cw, ch, text=tp, fill=W['label'], line=('SOLID', 0.6, W['edge']), margin=(1.0, 1.0, 0.5, 0.5),
                         at=(cx - cw / 2, cy - ch / 2), level=1, valign='CENTER'))
        grp = G.group(Wg, Hg, kids)
        # 본문 너비에 가까운 묶음은 왼쪽에 둔다: 가운데 정렬이면 한컴이 묶음을 오른쪽으로 밀어 여백 밖으로 나간다(2026-12 한컴 2024 확인)
        self.add(d.p_obj(grp, pp=d.pp(align='LEFT', line=100, prev=1.2, nxt=1.6)))
        self._keep('table')

    def viewpoints(self, topic, who, box=None):
        """여러 관점: 가운데 쟁점(topic), 둘레에 누구의 자리(who = ['학생', '가게 주인', …])마다 '이 사람은 어떻게 볼까?' 칸."""
        self.idea_web(topic, labels=list(who), box=box)

    # ------------------------------------------------------------------ 머리·지시문
    def sheet_card(self, title, badge='', unit='', page_tag='', fields='학년      반      번호      이름:'):
        """카드형 활동지 머리: 위 가운데 기법·활동 이름 알약(badge), 큰 제목, 아래 옅은 띠(왼쪽 단원 unit, 오른쪽 흰 이름 칸),
        오른쪽 위 꼬리표(page_tag, 예: '교과서 12~24쪽'). sheet_head의 다른 꼴이다(한 문서에 하나만 쓴다)."""
        d, F, G, W, K = self.D, self.F, self.G, self._wk(), self._sc()
        self._doc_title = getattr(self, '_doc_title', '') or str(title)
        Wd = self.W
        if page_tag:
            self.add(d.p(page_tag, pp=d.pp(align='RIGHT', line=110, nxt=0.6), size=8.6, bold=True, color=K['ink'], font=F['head']))
        edge = ('SOLID', 0.5, K['acc'])
        rows, hs = [], []
        top = []
        if badge:      # 이름표 글자 바탕(«…», '학습 목표'와 같은 방식): 도형 알약은 칸 안에서 한컴이 글을 그리지 않는다
            _h.BADGE[f' {badge} '] = K['tag']
            top.append(d.p(f'« {badge} »', pp=d.pp(align='CENTER', line=120), size=9.6, color='#FFFFFF', font=F['head']))
        top.append(d.p(title, pp=d.pp(align='CENTER', line=115, prev=1.8 if badge else 0, keep_word=True), size=19, color='#1A1A1A', font='한컴 윤고딕 740', spacing=-2))
        rows.append([Cell(top, cs=2, bfid=d.bf(t=edge, l=edge, r=edge), align='CENTER', va='CENTER', margin=(2.0, 2.0, 2.4, 2.4))])
        hs.append(23.0 if badge else 17.0)
        band = _tint(K['acc'], 0.78)
        nw = round(Wd * 0.36, 2)
        rows.append([Cell(unit, bfid=d.bf(fill=band, l=edge, b=edge), va='CENTER', size=10, bold=True, color=K['ink'], font=F['head'], margin=(3.0, 1.0, 0, 0)),
                     Cell(fields, bfid=d.bf(fill=band, r=edge, b=edge), align='RIGHT', va='CENTER', size=9, color=K['text'], margin=(1.0, 4.0, 0, 0))])
        hs.append(8.4)
        self._obj(d.table([round(Wd - nw, 2), nw], rows, heights=hs, margin=(0, 0, 0, 0), grid=False), nxt=3.0)
        self._keep('head')

    def instruction(self, num, text, note=""):
        """큰 번호 지시문: 굵은 색 숫자 + 굵은 지시문(참고: '1  다음 질문에 답해 봅시다.'). note는 아래 작은 안내."""
        d, F, K = self.D, self.F, self._sc()
        cells = [Cell(str(num), bfid=d.bf(), align='LEFT', va='TOP', size=17, color=K['acc'], font='한컴 윤고딕 740', margin=(0, 0, 0, 0), nowrap=True),
                 Cell([d.p(text, pp=d.pp(align='LEFT', line=140, keep_word=True), size=11, color='#1A1A1A', font='한컴 윤고딕 720')] +
                      ([d.p(note, pp=d.pp(align='LEFT', line=140, prev=0.6, keep_word=True), size=9.4, color=K['muted'])] if note else []),
                      bfid=d.bf(), va='CENTER', margin=(1.0, 0, 0.6, 0))]
        prev = 0.0 if self._top() else 4.0 + self._after_block() * 0.3
        self._obj(d.table([7.0, round(self.W - 7.0, 2)], [cells], heights=[8.0], margin=(0, 0, 0, 0), grid=False), prev=prev, nxt=1.2, keep_next=True)
        self._keep('mini')

