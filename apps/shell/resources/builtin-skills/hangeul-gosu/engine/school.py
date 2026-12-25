# -*- coding: utf-8 -*-
"""학교 학습 자료 부품: 활동지(학습지)·형성평가지.

머리(과목 갈래 + 제목 + 학년·반·번호·이름 칸), 학습 목표 띠, 큰 활동 머리와 단계 띠, ▣ 소제목, 시, 가로선 표, 이름표 상자,
쓰는 자리(위아래 굵은 선 사이의 빈 곳), 자기 점검 표, 물음(선택지는 한 줄에 하나), 정답·해설.
프리셋 'school'과 함께 쓰면 남색·파랑 한 벌의 학습지 꼴이 되고, 다른 프리셋에서는 그 프리셋의 색을 쓴다.
"""
import math
import re
from hwpx import Cell
import hwpx as _h
from art import shade as _shade, tint as _tint

CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩'


class School:
    # ------------------------------------------------------------------ 색·글꼴
    def _sc(self):
        """학습지 부품의 색. 프리셋에 없으면 주색에서 끌어낸다."""
        C = self.C
        acc = C['accent']
        return {'deep': C.get('deep') or _shade(acc, 0.35), 'acc': acc, 'ink': C['ink'], 'sub': C.get('accent2', acc),
                'tag': C.get('tag') or acc, 'tint': C.get('tint') or _tint(acc, 0.93), 'cell': C.get('head_fill') or _tint(acc, 0.88),
                'line': C.get('line') or _tint(acc, 0.55), 'text': C['text'], 'rule': C.get('answer_rule', '#222222'),
                'faint': C.get('answer_faint', '#9A9A9A'), 'muted': C.get('muted', '#6B6B6B')}

    def _keep(self, kind):
        self._school_last = kind

    def _after_block(self):
        """바로 앞이 표·쓰는 자리였으면 더 띄울 간격(mm). 소제목이 앞 덩어리에 붙지 않게."""
        return {'table': 6.5, 'area': 3.0}.get(getattr(self, '_school_last', None), 0.0)

    # ------------------------------------------------------------------ 머리
    def sheet_head(self, kind, title, subtitle='', fields=('학년', '반', '번호', '이름'), kind_w=44.0):
        """학습지 머리: 왼쪽 짙은 칸(과목 갈래, 예: '국어 활동지'·'국어 형성평가') + 파란 칸(제목, 아래 한 줄 부제) + 학년·반·번호·이름 칸.
        fields: 이름 칸 줄의 이름들(None이나 빈 목록이면 이름 칸 줄을 빼다). 값 칸은 옅은 바탕으로 비워 둔다."""
        d, F, K = self.D, self.F, self._sc()
        W = self.W
        self._doc_title = getattr(self, '_doc_title', '') or str(title)
        white = '#FFFFFF'
        left = Cell(kind, rs=2 if subtitle else 1, bfid=d.bf(fill=K['deep']), align='CENTER', va='CENTER', size=14, color=white, font=F['head'], line=110, word=True, nowrap=True)
        top = Cell(title, bfid=d.bf(fill=K['acc']), va='CENTER', size=13.5, color=white, font=F['head'], line=110, margin=(4.0, 1.0, 0, 0), nowrap=True)
        rows = [[left, top]]
        heights = [11.5]
        if subtitle:
            rows.append([Cell(subtitle, bfid=d.bf(fill=K['acc']), va='CENTER', size=9, color=white, font=F['head'], line=110, margin=(4.0, 0.5, 0, 0), nowrap=True)])
            heights = [7.0, 5.0]
        t = d.table([kind_w, round(W - kind_w, 2)], rows, heights=heights, margin=(0, 0, 0, 0), grid=False)
        self._obj(t, nxt=1.5)
        if fields:
            n = len(fields)
            lab = 15.0
            wts = [1.0] * (n - 1) + [1.5]
            rest = W - lab * n
            cols = []
            for k in range(n):
                cols += [lab, round(rest * wts[k] / sum(wts), 2)]
            cols[-1] = round(W - sum(cols[:-1]), 2)
            ln = ('SOLID', 0.12, '#000000')
            row = []
            for f in fields:
                row.append(Cell(f, bfid=d.bf(all=ln), align='CENTER', va='CENTER', size=10, color='#222222', font=F['head'], word=True, nowrap=True))
                row.append(Cell('', bfid=d.bf(all=ln, fill=K['cell'])))
            self._obj(d.table(cols, [row], heights=[8.0], margin=(0, 0, 0, 0), grid=False), nxt=1.5)
        self._keep('head')

    def tag_box(self, label, text, size=None):
        """옅은 바탕 상자: 파란 이름표(예: '학습 목표', '예시', '단어 상자', '쓰기 전에 생각해 보기', '교사용') + 글.
        text를 목록으로 주면 첫 항목은 이름표 뒤에, 나머지는 한 줄에 하나씩 '· '를 붙여 쓴다."""
        d, K = self.D, self._sc()
        size = size or 9.4
        if isinstance(text, (list, tuple)):
            text = '↵'.join('· ' + str(x) for x in text)
        _h.BADGE[label] = K['tag']
        inner = self.W - 3.0 - 2.4
        n = 0
        for k, part in enumerate(str(text).split('↵')):
            w = d.est_mm(part, size) + (d.est_mm(label, size) + 4.0 if k == 0 else 0)
            n += max(1, math.ceil(w / inner))
        p = d.p(f'«{label}» {text}', pp=d.pp(align='LEFT', line=145, keep_word=True), size=size, color=K['text'], font=self.F['body'])
        t = d.table([self.W], [[Cell([p], bfid=d.bf(fill=K['tint']), va='CENTER', margin=(3.0, 2.4, 1.6, 1.6))]], heights=[round(9.0 + (n - 1) * 4.8, 2)], grid=False)
        self._obj(t, prev=1.0, nxt=1.0)
        self._keep('box')

    def goal(self, text, label='학습 목표'):
        """학습 목표 띠: 옅은 바탕에 파란 이름표 + 한 문장(…할 수 있다)."""
        self.tag_box(label, text)

    # ------------------------------------------------------------------ 활동 머리
    def step_head(self, num, title, subtitle='', page_break=None, style=None):
        """큰 활동 머리: 위 굵은 남색 선, 큰 번호 칸(파랑) + 옅은 칸(큰 제목, 아래 파란 부제).
        page_break: 정하지 않으면 두 번째 큰 활동부터 새 쪽에서 시작한다(첫 활동은 머리 아래에 잇는다)."""
        d, F, K = self.D, self.F, self._sc()
        n_ = getattr(self, '_step_n', 0)
        self._step_n = n_ + 1
        light = (style or self.C.get('step_style') or 'solid') == 'light'
        # 옅은 꼴은 활동을 이어 쓴다(머리는 다음 덩어리와 붙는다). 진한 꼴은 둘째 활동부터 새 쪽(예전 견본)
        pb = (n_ > 0 and not light) if page_break is None else bool(page_break)
        if pb:
            self._loose_pages = True      # 활동마다 새 쪽: 앞 쪽 아래가 비어도 쓰는 자리다(쪽 어림이 '많이 빔'으로 치지 않는다)
        self.heads.append([1, str(num), title])
        t_, b_ = ('SOLID', 1.0, K['ink']), ('SOLID', 0.2, K['ink'])
        paras = [d.p(title, pp=d.pp(align='LEFT', line=110, keep_word=True), size=18, color=K['ink'], font=F['head'], spacing=-3)]
        if subtitle:
            paras.append(d.p(subtitle, pp=d.pp(align='LEFT', line=135, prev=1.2, keep_word=True), size=11, color=K['sub'], font=F['head']))
        style = style or self.C.get('step_style') or 'solid'
        if style == 'light':      # 옅은 꼴: 짙은 칸 없이 옅은 바탕에 색 번호, 위 가는 색 선(쪽이 무겁지 않게)
            t_ = ('SOLID', 0.6, K['acc'])
            rows = [[Cell(str(num), bfid=d.bf(fill=_tint(K['acc'], 0.86), t=t_, b=b_), align='CENTER', va='CENTER', size=24, color=K['acc'], font=F['head'],
                          margin=(0.3, 0.3, 1.2, 1.0), nowrap=True),
                     Cell(paras, bfid=d.bf(fill=K['tint'], t=t_, b=b_), va='CENTER', margin=(3.6, 1.0, 1.4, 1.2))]]
            t = d.table([16.0, round(self.W - 16.0, 2)], rows, heights=[16.0], grid=False)
        else:
            rows = [[Cell(str(num), bfid=d.bf(fill=K['acc'], t=t_, b=b_), align='CENTER', va='CENTER', size=27, color='#FFFFFF', font=F['head'], margin=(0.3, 0.3, 1.6, 1.2), nowrap=True),
                     Cell(paras, bfid=d.bf(fill=K['tint'], t=t_, b=b_), va='CENTER', margin=(3.6, 1.0, 1.8, 1.4))]]
            t = d.table([21.0, round(self.W - 21.0, 2)], rows, heights=[20.4], grid=False)
        self._obj(t, prev=5.0, nxt=2.6, page_break=pb, keep_next=True)
        self._keep('step')

    def step_band(self, label, title='', style=None):
        """작은 단계 띠: 본문 너비의 파란 띠에 흰 글(예: step_band('1단계', '함께 읽기') → '1단계   함께 읽기')."""
        d, K = self.D, self._sc()
        text = f'{label}   {title}' if title else str(label)
        style = style or self.C.get('step_style') or 'solid'
        if style == 'light':      # 옅은 띠: 옅은 바탕 + 왼쪽 색 글
            cell = Cell(text, bfid=d.bf(fill=_tint(K['acc'], 0.88), b=('SOLID', 0.3, K['acc'])), va='CENTER', size=11.5, color=K['acc'], font=self.F['head'],
                        margin=(3.0, 1.0, 0, 0), nowrap=True)
        else:
            cell = Cell(text, bfid=d.bf(fill=K['acc']), va='CENTER', size=12.8, color='#FFFFFF', font=self.F['head'], margin=(3.0, 1.0, 0, 0), nowrap=True)
        t = d.table([self.W], [[cell]], heights=[8.0], grid=False)
        self._obj(t, prev=2.0, nxt=1.5, keep_next=True)
        self._keep('band')

    def mini_head(self, text, mark='▣', prev=None):
        """작은 제목(▣ 낱말 뜻 확인하기). mark=''이면 기호 없이(정답 쪽의 '5지선다' 같은 갈래 이름, 시 제목 줄)."""
        d, K = self.D, self._sc()
        if prev is None:
            prev = 2.4 + self._after_block()
        if self._top():
            prev = 0.0
        self.add(d.p((f'{mark} ' if mark else '') + text, pp=d.pp(align='LEFT', line=140, prev=prev, nxt=0.5, keep_next=True, keep_word=True),
                     size=10.8, color=K['ink'], font=self.F['head']))
        self._keep('mini')

    # ------------------------------------------------------------------ 글감
    def poem(self, stanzas, title='', note='', size=11.5):
        """시 전문: 가운데 정렬, 연 사이는 빈 줄. stanzas: [[행, 행, …], [행, …]] 또는 행은 줄 바꿈, 연은 빈 줄로 나눈 글.
        title: 위의 출처 줄(예: '「진달래꽃」 김소월'), note: 아래 ※ 줄(실은 까닭·저작권 등)."""
        d, K = self.D, self._sc()
        if isinstance(stanzas, str):
            stanzas = [[x for x in s.split('\n') if x.strip()] for s in stanzas.strip().split('\n\n')]
        if title:
            self.mini_head(title, mark='')
        for k, st in enumerate(stanzas):
            if k:
                self.gap(3.0)
            for ln in st:
                self.add(d.p(ln, pp=d.pp(align='CENTER', line=150, keep_word=True), size=size, color=K['text']))
                self._quote(ln)
        if note:
            self.note(note)
        self._keep('text')

    def _quote(self, text):
        """옮겨 실은 글(시·지문)의 한 줄을 적어 둔다. 문장 점검(lint_style)은 이 줄을 빼고 본다: 원문의 말줄임표·느낌표·긴 문장은 고칠 대상이 아니다."""
        t = re.sub(r'\{[a-z]:[0-9A-Fa-f]{6}:(.+?)\}', r'\1', str(text or '')).replace('↵', '').strip()
        if len(t) >= 2:
            self._quoted = getattr(self, '_quoted', [])
            self._quoted.append(t)

    def rule_table(self, header, rows, cols=None, aligns=None, size=None, row_h=7.0):
        """가로선만 있는 표(낱말 뜻 등): 머리 위 굵은 선과 아래 선, 줄 사이 옅은 선, 맨 아래 굵은 선. 세로선과 바탕이 없다.
        cols: 칸 너비(mm). 정하지 않으면 글 길이로 나눈다. 첫 칸은 가운데 정렬 짙은 색 글."""
        d, F, K = self.D, self.F, self._sc()
        size = size or 9.2
        if cols is None:
            cols = self._auto_cols(header, rows, size) if len(header) != 2 else [round(self.W * 40 / 186, 2), round(self.W - self.W * 40 / 186, 2)]
        aligns = aligns or (['CENTER'] + ['LEFT'] * (len(cols) - 1))
        hd = [Cell(h, bfid=d.bf(t=('SOLID', 0.6, K['ink']), b=('SOLID', 0.3, K['ink'])), align=aligns[j], va='CENTER', size=size, color=K['ink'], font=F['head'], line=122)
              for j, h in enumerate(header)]
        out = [hd]
        for i, r in enumerate(rows):
            last = i == len(rows) - 1
            bf = d.bf(b=('SOLID', 0.6, K['ink']) if last else ('SOLID', 0.12, K['line']))
            out.append([Cell(c, bfid=bf, align=aligns[j], va='CENTER', size=size, color=K['ink'] if j == 0 else K['text'], font=F['head'] if j == 0 else None, line=140)
                        for j, c in enumerate(r)])
        t = d.table(cols, out, heights=[6.2] + [row_h] * len(rows), margin=(1.6, 1.6, 0.8, 0.8), grid=False)
        self._obj(t, prev=0.6, nxt=0.6)
        self._keep('table')

    # ------------------------------------------------------------------ 물음과 쓰는 자리
    def write_area(self, lines=1, h=None, ruled=False, nxt=6.5, label='답'):
        """쓰는 자리: 위아래 굵은 선 사이의 빈 곳. 높이는 답의 길이에 맞춘다: lines=1(한 줄) 14mm, 2~3(두세 문장) 18~22mm, 5~7줄이면 줄당 10mm.
        h: 높이(mm)를 직접 정할 때. ruled=True: 줄마다 12mm 칸 사이에 옅은 선(평가지의 단답형·서술형 답 칸)."""
        d, K = self.D, self._sc()
        thick, thin = ('SOLID', 0.5, K['rule']), ('SOLID', 0.12, K['faint'])
        n = max(1, int(lines or 1))
        if (self.C.get('step_style') or 'solid') == 'light' and ruled:      # 옅은 답 칸: 가는 테두리 + 왼쪽 '답' 칸 + 점선 줄
            return self._answer_box(n, h, label)
        if ruled:
            rh = h or 12.0
            rows = [[Cell('', bfid=d.bf(t=thick if i == 0 else thin, b=thick if i == n - 1 else thin), va='TOP', margin=(2.0, 2.0, 1.5, 1.5))] for i in range(n)]
            hs = [rh] * n
        else:
            H = h or {1: 14.0, 2: 18.0, 3: 22.0}.get(n, 10.0 * n + 5.0)
            rows = [[Cell('', bfid=d.bf(t=thick, b=thick), va='TOP', margin=(2.0, 2.0, 1.5, 1.5))]]
            hs = [H]
        self._obj(d.table([self.W], rows, heights=hs, grid=False), prev=1.2, nxt=nxt)
        self._keep('area')

    def question(self, num, text, kind=None, choices=None, lines=None, h=None, ruled=None, size=None, layout='auto', points=None, bogi=None, conditions=None):
        """물음 하나: 'N. [유형] 물음'(유형은 선택형·단답형·서술형 등, 없으면 번호와 물음만).
        choices: 선택지 목록. ①②③…을 붙여 한 줄에 하나씩 쓰고 아래를 한 줄 띄운다.
        lines·h: 물음 아래 쓰는 자리(write_area). 단답형은 1줄, 서술형은 2줄 칸을 따로 정하지 않아도 단다(ruled 칸).
        num이 숫자가 아니면(예: '▣') 그 기호를 짙은 색으로 앞에 붙인다. None이면 번호 없이."""
        d, K = self.D, self._sc()
        size = size or self.Z['body']
        head = ''
        if num is not None and str(num) != '':
            head = f'{{b:{K["ink"][1:]}:{num}.}} ' if str(num).isdigit() else f'{{b:{K["ink"][1:]}:{num}}} '
        if kind:
            head += f'{{c:{K["muted"][1:]}:[{kind}]}} '
        if points:      # 배점은 발문 끝에(요청이 있을 때만)
            text = f'{text} [{points}점]'
        prev = 0.0 if self._top() else 1.0
        narrow = self.W < 100
        self.add(d.p(head + text, pp=d.pp(align='LEFT' if narrow else 'JUSTIFY', line=162, prev=prev, keep_next=True, keep_word=True if narrow else None),
                     size=size, color=K['text']))
        self._keep('question')
        if bogi:      # 발문 → <보기> → 선택지
            self.bogi(bogi, keep_next=bool(choices))
        if conditions:      # 서술형의 <조건>(◦ 항목)
            self.bogi(conditions, label='조 건', marks=None, keep_next=True)
        if choices:
            self._choices(choices, size - 0.5, layout)
            self.gap(6.5)
            self._keep('choices')
        auto = kind in ('단답형', '서술형')
        if lines is not None or h is not None or (auto and not choices):
            if ruled is None:
                ruled = auto
            n = lines if lines is not None else (2 if kind == '서술형' else 1)
            if n:
                self.write_area(n, h=h, ruled=ruled)

    def _choices(self, choices, size, layout='auto'):
        """선택지 배치: 짧으면 한 줄에 다섯, 중간이면 한 줄에 셋·둘, 길면 한 줄에 하나(둘째 줄은 번호 뒤 첫 글자에 맞춘다).
        layout: auto | row(한 줄) | 3 | 2 | line(한 줄에 하나)."""
        d, K = self.D, self._sc()
        marks = [CIRCLED[i] if i < len(CIRCLED) else f'({i + 1})' for i in range(len(choices))]
        texts = [f'{m} {c}' for m, c in zip(marks, choices)]
        Wc = self.W
        need = max(d.est_mm(t, size) for t in texts) + 4.0
        n = len(choices)
        ws = [d.est_mm(t, size) for t in texts]
        if layout == 'auto':
            if sum(ws) + 3.0 * n <= Wc:      # 한 줄에 모두: 칸 너비를 글 길이에 맞추고 남는 자리를 고르게 나눈다
                extra = (Wc - sum(ws)) / n
                cols = [round(w + extra, 2) for w in ws]
                cols[-1] = round(Wc - sum(cols[:-1]), 2)
                row = [Cell(t, bfid=d.bf(), va='CENTER', size=size, color=K['text'], line=140, margin=(0, 0.6, 0.6, 0.6), nowrap=True) for t in texts]
                self._obj(d.table(cols, [row], heights=[6.6], margin=(0, 0, 0, 0), grid=False), prev=0.8, nxt=0.0)
                return
            per = 3 if need * 3 <= Wc and n > 3 else (2 if need * 2 <= Wc else 1)
        else:
            per = {'row': n, 'line': 1}.get(layout, int(layout) if str(layout).isdigit() else 1)
        if per <= 1:
            hang = d.est_mm(marks[0] + ' ', size)
            for i, t in enumerate(texts):
                self.add(d.p(t, pp=d.pp(align='LEFT', line=155, prev=0.8, left=hang, indent=-hang, keep_word=True, keep_next=i < n - 1),
                             size=size, color=K['text']))
            return
        cw = round(Wc / per, 2)
        rows = []
        for r in range(0, n, per):
            chunk = texts[r:r + per]
            rows.append([Cell(t, bfid=d.bf(), va='CENTER', size=size, color=K['text'], line=140, margin=(0, 1.0, 0.6, 0.6)) for t in chunk] +
                        [Cell('', bfid=d.bf()) for _ in range(per - len(chunk))])
        cols = [cw] * per
        cols[-1] = round(Wc - sum(cols[:-1]), 2)
        self._obj(d.table(cols, rows, heights=[6.6] * len(rows), margin=(0, 0, 0, 0), grid=False), prev=0.8, nxt=0.0)

    def bogi(self, items, label='보 기', marks='ㄱㄴㄷㄹㅁㅂ', keep_next=False):
        # marks=None: 고르게 하지 않는 항목은 ◦ 불릿(교육청 문항 제작 지침)
        """<보기> 상자: 위 테두리 가운데에 '<보 기>' 이름, 안에 ㄱ. ㄴ. ㄷ. 항목(한 줄에 하나). items가 글 하나면 그대로 싣는다."""
        d, F, K = self.D, self.F, self._sc()
        size = self.Z['body'] - 0.5
        ln = ('SOLID', 0.3, '#333333')
        if isinstance(items, (list, tuple)):
            mk = (lambda i: '◦') if not marks else (lambda i: f'{marks[i] if i < len(marks) else i + 1}.')
            body = [d.p(f'{mk(i)} {t}', pp=d.pp(align='LEFT', line=150, prev=0.4 if i else 0,
                        left=d.est_mm('ㄱ. ', size), indent=-d.est_mm('ㄱ. ', size), keep_word=True), size=size, color=K['text']) for i, t in enumerate(items)]
            hang = d.est_mm('ㄱ. ', size)
            nl_ = sum(max(1, math.ceil(d.est_mm(f'ㄱ. {t}', size) / (self.W - 6.4 - hang * 0.2))) for t in items)
        else:
            body = [d.p(str(items), pp=d.pp(align='JUSTIFY', line=150), size=size, color=K['text'])]
            nl_ = max(1, math.ceil(d.est_mm(str(items), size) / (self.W - 8)))
        lab = d.p(f'<{label}>', pp=d.pp(align='CENTER', line=110), size=size - 0.5, color=K['text'], font=F['head'])
        side = round((self.W - 22.0) / 2, 2)
        # 이름 칸 아래는 선이 없어 상자 위 테두리가 이름에서 끊긴다(시중 문제지의 '<보 기>' 꼴)
        rows = [[Cell('', bfid=d.bf(b=ln)), Cell([lab], bfid=d.bf(), align='CENTER', va='BOTTOM', margin=(0, 0, 0, 0)), Cell('', bfid=d.bf(b=ln))],
                [Cell(body, cs=3, bfid=d.bf(l=ln, r=ln, b=ln), va='TOP', margin=(3.0, 3.0, 1.6, 1.8))]]
        # keep_next: <보기>는 선택지와, <조건>은 답 칸과 같은 쪽·단에 둔다(물음만 앞 단에 남고 답 칸이 다음 쪽으로 가지 않게)
        self._obj(d.table([side, round(self.W - 2 * side, 2), side], rows, heights=[3.2, round(3.6 + nl_ * 5.0, 2)], margin=(0, 0, 0, 0), grid=False),
                  prev=1.2, nxt=1.0, keep_next=keep_next)
        self._keep('box')

    def _answer_box(self, n, h=None, label='답'):
        """옅은 답 칸: 가는 회색 테두리, 왼쪽 옅은 바탕 '답' 칸, 줄 사이 점선(한 줄 9.5mm). 한 줄이면 단답 칸."""
        d, F, K = self.D, self.F, self._sc()
        W = self._wk()
        edge = ('SOLID', 0.25, W['line'])
        dot = ('DOT', 0.12, '#A6A6A6')
        rh = h or (10.0 if n == 1 else 9.5)
        lw = 9.0
        rows = []
        for i in range(n):
            row = []
            if i == 0:
                row.append(Cell(label, rs=n, bfid=d.bf(fill=W['label'], all=edge), align='CENTER', va='CENTER', size=9.4, color=K['ink'], font=F['head']))
            row.append(Cell('', bfid=d.bf(t=edge if i == 0 else dot, b=edge if i == n - 1 else dot, r=edge, l=edge), va='TOP'))
            rows.append(row)
        self._obj(d.table([lw, round(self.W - lw, 2)], rows, heights=[rh] * n, margin=(0, 0, 0, 0), grid=False), prev=1.2, nxt=6.5)
        self._keep('area')

    def passage(self, text, title='', source='', sections=None, verse=False):
        """지문 상자: 가는 테두리 안에 글(문단은 ↵ 또는 목록). title은 위 가운데, source는 아래 오른쪽 출처."""
        d, F, K = self.D, self.F, self._sc()
        size = self.Z['body'] - 0.3
        paras = text if isinstance(text, (list, tuple)) else (str(text).split('↵') if text else [])
        ps = []
        secs = [(None, paras)] if paras else []
        for lab_, body_ in (sections or []):      # (가)·(나) 묶음: [('(가)', [문단, …]), …]
            secs.append((lab_, body_ if isinstance(body_, (list, tuple)) else str(body_).split('↵')))
        if title:      # 안내는 상자 밖 위에(예: '[6~7] 다음 글을 읽고 물음에 답하시오.')
            prev = 0.0 if self._top() else 2.0
            self.add(d.p(title, pp=d.pp(align='LEFT', line=150, prev=prev, keep_next=True, keep_word=True), size=self.Z['body'], color=K['ink'], font=F['head']))
        n = 0
        for si, (lab_, body_) in enumerate(secs):
            if lab_:
                ps.append(d.p(lab_, pp=d.pp(align='LEFT', line=140, prev=2.4 if si else 0, nxt=0.6), size=size, color=K['text'], font=F['head']))
                n += 1
            for k, t in enumerate(body_):
                if verse or source:      # 출처가 있는 지문과 시는 옮겨 실은 원문이다(출처 없는 지문은 새로 쓴 글이라 점검한다)
                    self._quote(t)
                if verse:      # 시: 들여쓰지 않고 왼쪽, 빈 줄은 연 사이
                    ps.append(d.p(t or ' ', pp=d.pp(align='LEFT', line=165, left=6.0), size=size, color=K['text']))
                else:
                    ps.append(d.p(t, pp=d.pp(align='JUSTIFY', line=160, indent=d.est_mm('가', size)), size=size, color=K['text']))
                n += max(1, math.ceil(d.est_mm(t, size) / (self.W - 8)))
        if source:      # 출처: 끝에 줄을 달리해 오른쪽, '- … -'
            src = source if source.startswith('-') else f'- {source} -'
            ps.append(d.p(src, pp=d.pp(align='RIGHT', line=130, prev=1.4), size=size - 0.6, color=K['text']))
            n += 1
        # 지문은 첫 물음과 같은 단에(지문만 남고 물음이 다음 쪽으로 가지 않게)
        self._obj(d.table([self.W], [[Cell(ps, bfid=d.bf(all=('SOLID', 0.3, '#333333')), va='TOP', margin=(3.2, 3.2, 2.4, 2.4))]],
                          heights=[round(5.0 + n * 5.6, 2)], margin=(0, 0, 0, 0), grid=False), prev=1.0, nxt=2.0, keep_next=True)
        self._keep('box')

    def answer_grid(self, answers, per_row=10):
        """빠른 정답 표: answers = {번호: 정답} 또는 [(번호, 정답), …]. 한 줄에 per_row 문항."""
        items = list(answers.items()) if isinstance(answers, dict) else [tuple(a) for a in answers]
        per = min(per_row, len(items)) or 1
        cw = round(self.W / per, 2)
        cols = [cw] * per
        cols[-1] = round(self.W - sum(cols[:-1]), 2)
        out, hs = [], []
        for r in range(0, len(items), per):
            chunk = items[r:r + per] + [('', '')] * (per - len(items[r:r + per]))
            first = r == 0
            last = r + per >= len(items)
            out.append([self._wcell(str(k), head=True, j=j, n=per, first=True, size=9.4) for j, (k, _) in enumerate(chunk)])
            out.append([self._wcell(str(v), j=j, n=per, last=last, align='CENTER', va='CENTER') for j, (_, v) in enumerate(chunk)])
            hs += [6.6, 7.6]
        self._wtable(cols, out, hs)

    def self_check(self, items, scale=('잘함', '보통', '노력'), head='점검 항목'):
        """자기 점검 표: 점검 항목 + 잘함·보통·노력 칸(옅은 바탕, 학생이 표시한다)."""
        d, F, K = self.D, self.F, self._sc()
        if scale == 'stars':      # 별점: '점검하기' 한 칸에 ☆☆☆(학생이 칠한다)
            return self._star_check(items, head)
        if (self.C.get('step_style') or 'solid') == 'light':      # 옅은 꼴: 쓰는 표와 같은 선·바탕
            sw = 22.0
            n = 1 + len(scale)
            cols = [round(self.W - sw * len(scale), 2)] + [sw] * len(scale)
            out = [[self._wcell(x, head=True, j=j, n=n, first=True) for j, x in enumerate((head,) + tuple(scale))]]
            for i, it in enumerate(items):
                last = i == len(items) - 1
                out.append([self._wcell(it, j=0, n=n, last=last, va='CENTER')] + [self._wcell('', j=j, n=n, last=last) for j in range(1, n)])
            return self._wtable(cols, out, [8.0] + [8.6] * len(items))
        ln = ('SOLID', 0.12, '#000000')
        first = round(self.W * 104 / 186, 2)
        rest = self.W - first
        cols = [first] + [round(rest / len(scale), 2)] * len(scale)
        cols[-1] = round(self.W - sum(cols[:-1]), 2)
        out = [[Cell(x, bfid=d.bf(all=ln), align='CENTER', va='CENTER', size=10, color='#222222', font=F['head'], nowrap=True) for x in (head,) + tuple(scale)]]
        for it in items:
            out.append([Cell(it, bfid=d.bf(all=ln, fill=K['cell']), va='CENTER', size=10, color='#222222', margin=(3.0, 1.0, 0, 0))] +
                       [Cell('', bfid=d.bf(all=ln, fill=K['cell'])) for _ in scale])
        self._obj(d.table(cols, out, heights=[8.0] * len(out), margin=(1.8, 1.8, 0, 0), grid=False), prev=0.6, nxt=1.5)
        self._keep('table')

    def _star_check(self, items, head):
        W = self._wk()
        sw = 28.0
        cols = [round(self.W - sw, 2), sw]
        out = [[self._wcell(head if head != '점검 항목' else '평가 기준', head=True, j=0, n=2, first=True),
                self._wcell('점검하기', head=True, j=1, n=2, first=True)]]
        for i, it in enumerate(items):
            last = i == len(items) - 1
            out.append([self._wcell(f'{i + 1}. {it}', j=0, n=2, last=last, va='CENTER'),
                        self._wcell('☆ ☆ ☆', j=1, n=2, last=last, align='CENTER', va='CENTER')])
        self._wtable(cols, out, [8.0] + [8.6] * len(items))

    # ------------------------------------------------------------------ 정답·해설
    def key_title(self, title='정답 및 해설 (교사용)', note='이 쪽은 교사용 정답해설지입니다. 학생용으로 인쇄하지 마세요.', label='교사용', page_break=True):
        """정답·해설 쪽의 시작: 새 쪽(두 단이면 한 단으로 돌아감), 큰 제목, 옅은 상자의 교사용 알림."""
        d, K = self.D, self._sc()
        if getattr(self, '_W_full', None):
            self.columns(1)
        pb = bool(page_break) and self._n_added > 0
        if pb:
            self._loose_pages = True
        self.add(d.p(title, pp=d.pp(align='LEFT', line=150, nxt=1.5, keep_word=True), size=16, color=K['acc'], font=self.F['head'], page_break=pb))
        if note:
            self.tag_box(label, note)
        self._keep('head')

    def answer_key(self, num, answer='', why='', model='', points=''):
        """정답 한 문항: 'N번: 정답 ②' + '해설: …'. 서술형은 model(모범 답안)과 points(채점 포인트)를 준다."""
        d, K = self.D, self._sc()
        head = f'{num}번: 모범 답안' if model else f'{num}번: 정답 {answer}'.rstrip()
        prev = 0.0 if self._top() else (1.0 if getattr(self, '_school_last', None) == 'mini' else 1.2)
        self.add(d.p(head, pp=d.pp(align='LEFT', line=150, prev=prev, keep_next=True, keep_word=True), size=11, color=K['text'], font=self.F['head']))
        pp = d.pp(align='JUSTIFY', line=162, prev=0.6)
        for t in ((model,) if model else ()) + ((f'해설: {why}',) if why else ()) + ((f'채점 포인트: {points}',) if points else ()):
            self.add(d.p(t, pp=pp, size=10.5, color=K['text']))
        self._keep('key')
