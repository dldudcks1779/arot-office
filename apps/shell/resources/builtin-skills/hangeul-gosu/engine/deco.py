# -*- coding: utf-8 -*-
"""한글 고수: 디자인 부품.

Book에 섞여 들어가는 부품 묶음이다(gosu.Book이 이 클래스를 물려받는다). 글은 모두 한글의 글로 두고(고칠 수 있다),
모양은 한글 도형·표 칸과 art.py가 만든 그림(둥근 카드, 배너, 마디, 도넛)을 함께 쓴다.

    b.hero('학부모 공개 수업 안내', '11월 셋째 주, 교실 문을 엽니다', tag='가정통신문', scene='school')
    b.tiles([('24', '학급', '참여 학급'), ('92', '%', '만족도')])
    b.steps([('신청', '11. 3.까지'), ('배정', '11. 7.'), ('참관', '11. 17.~21.')])
    b.icon_cards([('book-open', '읽기', '아침 20분 함께 읽기'), ...])

부품마다 생김새(style)는 프리셋의 look(formal | refined | casual)을 따르고, style=로 따로 고를 수 있다.
"""
import os, re, math, json
from xml.sax.saxutils import escape
from hwpx import Cell, mm, ICONS, register_icons
import shapes as S
from art import Art, tint, shade, mix


def _plain(t):
    """조판 표기를 뺀 글(너비 어림용)."""
    t = re.sub(r'\{[a-z]:[0-9A-Fa-f]{6}:([^{}]*)\}', r'\1', t)
    return t.replace('**', '')



def _usp(u):
    """숫자와 단위 사이: %·%p는 붙이고, 권·명 같은 말은 한 칸 띄운다."""
    return '' if str(u).startswith('%') else ' '


class Deco:
    # ------------------------------------------------------------------ 도움 함수
    @property
    def A(self):
        """그림 재료 공장(art.Art). 색은 프리셋의 palette를 따른다."""
        if getattr(self, '_art', None) is None:
            P = self.P
            self._art = Art(self.art_dir, colors=[P[0], P[1 % len(P)], self.T.get('pop', '#F2B01E'), P[2 % len(P)]])
            if self.T.get('image_tone', True) and self._mh():      # 흑백 삽화는 문서의 주제 색으로 입힌다
                self._art.tone = (shade(self.C['accent'], 0.35), mix(tint(self.C['accent'], 0.35), tint(self.C.get('pop', self.C['accent']), 0.5), 0.45))
            self._art.ink = self.C['ink']
            self._art.tone_sat = float(self.T.get('image_tone_sat', 8.0))
        return self._art

    def _mh(self):
        """항목(과제·단계·계열)마다 팔레트 색을 나누는가."""
        return bool(self.T.get('hue_cycle') or self.T.get('multi_hue'))

    def hue(self, i=None):
        """지금 장의 색(캐주얼형은 장마다 팔레트 색이 바뀐다). i를 주면 팔레트의 i번째 색."""
        if i is not None:
            return self.P[i % len(self.P)]
        if self.T.get('hue_cycle'):
            return self.P[max(self._chap_i - 1, 0) % len(self.P)]
        return self.C['accent']

    def _lh(self, size, line):
        """줄 높이(mm). 쪽 채움 배율(글자 크기, 줄 간격)을 따라 같이 늘고 준다: 그래야 칸 높이도 쪽 배율을 따라 움직인다."""
        d = self.D
        ls = getattr(d, 'lscale', 1.0) if line > 104 else 1.0
        return size * getattr(d, 'fscale', 1.0) * 0.3528 * line * ls / 100.0

    def _nlines(self, text, w, size):
        """글이 너비 w(mm)에서 차지할 줄 수 어림(넉넉하게). 어절 단위로 실제처럼 줄을 채워 센다: 글자 수로만 나누면
        줄 끝에 들어가지 못한 어절이 남기는 빈자리를 놓쳐, 높이가 고정된 도형(카드·말풍선·알약)에서 글이 아래로 삐져나온다.
        글자 폭은 글꼴 보정 없이(한글 낱자 0.97em) 넓게 잡는다: 한글의 실제 폭(0.88~0.95em)보다 넓어 줄 수를 모자라게 세지 않는다."""
        D = self.D
        sp = D.est_mm(' ', size)
        cap = max(w, 1.0) * 0.985
        n = 0
        for seg in re.split('[↵\n]', str(text)):
            words = [x for x in _plain(seg).split(' ') if x != ''] or ['']
            lines, lw = 1, 0.0
            for wd in words:
                ww = D.est_mm(wd, size)
                if lw > 0 and lw + sp + ww > cap:
                    lines += 1; lw = 0.0
                if ww > cap:      # 칸보다 긴 낱말: 한글이 글자 단위로 꺾는다
                    extra = int(ww // cap)
                    lines += extra; lw = ww - extra * cap
                else:
                    lw = ww if lw == 0 else lw + sp + ww
            n += lines
        return n

    def _fitname(self, text, w, size, min_size=None, maxl=2):
        """좁은 도형(원·알약·이름표) 안 이름을 맞춘다: 한 줄에 들면 그대로, 아니면 글자를 조금(최소 min_size) 줄여 보고,
        그래도 안 들면 어절 자리에서 나눈다(↵, maxl줄까지, 가장 긴 줄이 가장 짧아지게). (글, 크기)를 돌려준다.
        너비 어림은 넉넉하게(4% 여유). 끝내 들지 않으면 알린다(이름을 줄여야 한다)."""
        import itertools, sys as _sys
        est = lambda t, s_: self.D.est_mm(_plain(t), s_) * 1.04
        min_size = max(min_size if min_size is not None else size - 1.0, 8.0)
        if '↵' in text:
            s_ = size
            while s_ > min_size and max(est(x, s_) for x in text.split('↵')) > w:
                s_ = round(s_ - 0.2, 2)
            return text, s_
        s_ = size
        while s_ >= min_size - 1e-9:
            if est(text, s_) <= w:
                return text, s_
            s_ = round(s_ - 0.2, 2)
        words = text.split(' ')

        def best_split(s_):
            best = None
            for k in range(2, min(maxl, len(words)) + 1):
                for cut in itertools.combinations(range(1, len(words)), k - 1):
                    parts = [' '.join(words[a:b]) for a, b in zip((0,) + cut, cut + (len(words),))]
                    mw = max(est(x, s_) for x in parts)
                    short = min(len(x) for x in parts)
                    key = (mw > w, k if mw <= w else 0, mw + (3.0 if short <= 1 else 0.0))
                    if best is None or key < best[0]:
                        best = (key, parts, mw)
            return best
        for s_ in (size, round((size + min_size) / 2, 2), min_size):
            b_ = best_split(s_)
            if b_ and b_[2] <= w:
                return '↵'.join(b_[1]), s_
        b_ = best_split(min_size)
        if b_ is None:
            print(f'△ 도형 안 이름 "{text}"이 도형보다 깁니다. 짧게 줄이세요.', file=_sys.stderr)
            return text, min_size
        if b_[2] > w:
            print(f'△ 도형 안 이름 "{text}"이 도형보다 깁니다. 짧게 줄이세요.', file=_sys.stderr)
        return '↵'.join(b_[1]), min_size

    def _th(self, text, w, size, line):
        return self._nlines(text, w, size) * self._lh(size, line)

    def ico(self, name, color=None, bg=None, shape='circle', scale=None):
        """줄 안에 넣는 아이콘 표기를 돌려준다. b.para(b.ico('phone') + ' 031-000-0000')"""
        color = color or self.hue()
        key = f'{name}|{color}|{bg}|{shape}'
        if key not in ICONS:
            register_icons({key: self.A.icon(name, color, 6.0, bg=bg, shape=shape)}, {key: scale or (1.25 if bg else 1.08)})
        return f'⟦{key}⟧'

    def _pic(self, path, w, h=None, alt='그림입니다.'):
        return self.D.pic(path, w, h, alt=alt)

    def _picp(self, path, w, h=None, align='CENTER', alt='그림입니다.'):
        d = self.D
        return d.p_obj(self._pic(path, w, h, alt), pp=d.pp(align=align, line=100))

    # ------------------------------------------------------------------ 그림 자리(외부 그림 연결)
    def slot(self, name, w, h, brief='', fallback=None, shape='round', r=None, focus=(0.5, 0.5), kind='art'):
        """그림 자리. images 폴더에 name.png|jpg|jpeg|webp가 있으면 그 그림을 w×h mm에 맞춰 잘라 쓰고,
        없으면 대신할 그림(fallback: ('scene', 이름) | ('spot', 아이콘) | 파일 경로 | None=자리 표시)을 쓴다.
        자리 목록은 <출력>.images.json에 적힌다: 외부 도구로 만든 그림을 그 이름으로 넣고 다시 지으면 바뀐다.
        brief: 그 자리에 들어갈 그림을 설명하는 글(그림 생성 도구에 줄 주문).
        kind='art'(삽화: 생성 도구로 만들어도 된다) | 'photo'(실제 사진 자리: 행사·수업 실적 사진은 학교가 찍은 사진만 넣는다.
        생성 그림을 실제 사진처럼 넣지 않는다. tools/images.py prompts는 이 자리의 주문을 만들지 않는다)."""
        found = None
        for ext in ('png', 'jpg', 'jpeg', 'webp'):
            p = os.path.join(self.image_dir, f'{name}.{ext}')
            if os.path.exists(p):
                found = p
                break
        rr = self.T.get('radius', 3.0) if r is None else r
        rec = {'name': name, 'w_mm': round(w, 1), 'h_mm': round(h, 1), 'min_px': [int(w / 25.4 * 200), int(h / 25.4 * 200)],
               'brief': brief, 'style': self.T.get('image_style', ''), 'status': 'filled' if found else 'empty', 'kind': kind,
               'file': os.path.join(self.image_dir, f'{name}.png')}
        self.slots = [s for s in self.slots if s['name'] != name] + [rec]
        if found:
            return self.A.photo(found, w, h, shape=shape, r=rr, focus=focus)
        if kind == 'photo':      # 실적 사진 자리는 꾸밈 그림으로 메우지 않고 사진 자리임을 그대로 보인다(옅은 회색 판 + 점선 + 사진기)
            return self.A.placeholder(w, h, r=rr if shape != 'rect' else 0)
        if isinstance(fallback, str) and os.path.exists(fallback):
            return self.A.photo(fallback, w, h, shape=shape, r=rr, focus=focus)
        if isinstance(fallback, str) and fallback in getattr(self.A, 'SCENES', ()):      # 삽화 이름만 준 것('city')
            fallback = ('scene', fallback)
        if isinstance(fallback, tuple) and fallback[0] == 'scene':
            return self._fit_art(self.A.scene(fallback[1], max(w, h * 1.5)), w, h, rr, shape)
        if isinstance(fallback, tuple) and fallback[0] == 'spot':
            return self._fit_art(self.A.spot(fallback[1], max(w, h)), w, h, rr, shape)
        return self.A.placeholder(w, h, r=rr if shape != 'rect' else 0)

    def _fit_art(self, path, w, h, r, shape):
        """삽화를 옅은 바탕의 w×h 판 가운데에 비율 그대로 올린다(늘이지 않는다)."""
        from PIL import Image
        import hashlib
        pm = self.A.ppmm
        key = hashlib.md5(repr((path, w, h, r, shape, self.hue(0))).encode()).hexdigest()[:12]
        tmp = os.path.join(self.A.dir, f'fit-{key}.png')
        if not os.path.exists(tmp):
            W, H = int(w * pm), int(h * pm)
            base = Image.new('RGB', (W, H), '#FFFFFF')      # 흰 바탕(옅은 색 판 위의 아이콘처럼 보이지 않게)
            im = Image.open(path).convert('RGBA')
            s = min(W * 0.92 / im.width, H * 0.92 / im.height)
            im = im.resize((max(int(im.width * s), 1), max(int(im.height * s), 1)), Image.LANCZOS)
            base.paste(im, ((W - im.width) // 2, (H - im.height) // 2), im)
            base.save(tmp)
        return self.A.photo(tmp, w, h, shape=shape, r=r)

    # ------------------------------------------------------------------ 머리 배너
    def hero(self, title, sub='', tag='', scene=None, icon=None, h=None, color=None, deco=None, style=None, issue='', art=None):
        """문서 머리(제호). 제목과 한 줄 설명을 문서 맨 위에 크게 놓는다.
        style: masthead(왼쪽 큰 제목 + 오른쪽 삽화 + 굵은 밑줄: 소식지·가정통신문) | head(왼쪽 정렬 큰 제목 + 위아래 선: 보고서) |
               rule(가운데 제목 + 겹선: 공문서형) | art(그림 띠 바탕) | block(색 면). 정하지 않으면 look을 따른다.
        scene: 장면 삽화 이름, art: 그림 파일이나 그림 자리 이름(외부에서 만든 그림), issue: 제호 아래 한 줄(발행일·호수·기관)."""
        self._doc_title = getattr(self, '_doc_title', '') or __import__('re').sub(r'\s+', ' ', str(title).replace('↵', ' ')).strip()
        d, C = self.D, self.C
        style = style or {'casual': 'masthead', 'refined': 'head', 'formal': 'rule'}[self.look]
        color = color or self.hue()
        F = self.F
        if isinstance(scene, (tuple, list)) and len(scene) == 2 and scene[0] == 'scene':      # JSON 꼴 ["scene", "books"]도 받는다
            scene = scene[1]
        if style in ('masthead', 'head'):
            aw = 0.0
            pic = None
            if style == 'masthead' and (scene or art):
                # 그림 높이는 왼쪽 글 묶음(이름표 + 제목 + 설명)의 높이에 맞추고, 너비는 16:9로 둔다.
                # 그림이 글보다 높으면 제호 칸이 그림만큼 커져 제목이 가운데 떠 보인다.
                tw0 = self.W - 46.0
                ts0 = 24.0
                while ts0 > 16.0 and d.est_mm(title, ts0) * 1.05 > tw0 - 2.0:
                    ts0 -= 0.5
                th0 = (5.6 if tag else 0) + self._lh(ts0, 120) * self._nlines(title, tw0 - 2, ts0) + ((1.6 + self._th(sub, tw0 - 2, 10.5, 140)) if sub else 0)
                ah = round(max(22.0, min(30.0, th0 + 1.0)), 1)
                aw = round(ah * 16 / 9, 1)
                if art and os.path.exists(str(art)):
                    pic = self.A.photo(art, aw, ah, r=self.T.get('radius', 3.0))
                elif isinstance(art, tuple):
                    pic = self._side_art(art, aw, ah, brief=title)
                elif art:
                    pic = self.slot(str(art), aw, ah, brief=title, fallback=('scene', scene) if scene else None)
                else:
                    pic = self._fit_art(self.A.scene(scene, aw * 1.2), aw, ah, self.T.get('radius', 3.0), 'round')
            tw = self.W - aw - (4.0 if aw else 0.0)
            tsz = 24.0 if style == 'masthead' else 22.0
            while tsz > 16.0 and d.est_mm(title, tsz) * 1.05 > tw - 2.0:
                tsz -= 0.5
            ps = []
            if tag:
                ps.append(d.p(tag, pp=d.pp(align='LEFT', line=125, nxt=1.4), size=9.5, bold=True, color=shade(C.get('pop', C['accent']), 0.08) if style == 'masthead' else C['accent'], font=F['head'], spacing=6))
            ps.append(d.p(title, pp=d.pp(align='LEFT', line=120, keep_word=True), size=tsz, bold=True, color=C['ink'], font=F['display'], spacing=-4))
            if sub:
                ps.append(d.p(sub, pp=d.pp(align='LEFT', line=140, prev=1.6, keep_word=True), size=10.5, color=C['muted'], font=F['body']))
            th = (5.6 if tag else 0) + self._lh(tsz, 120) * self._nlines(title, tw - 2, tsz) + ((1.6 + self._th(sub, tw - 2, 10.5, 140)) if sub else 0)
            hh = h or round(max(th + 5.0, (ah + 3.0) if aw else 0), 1)
            if style == 'masthead':
                top, bot = None, ('SOLID', 1.1, color)
            else:
                top, bot = ('SOLID', 1.0, C['ink']), ('SOLID', 0.2, C['ink'])
            cells = [Cell(ps, bfid=d.bf(t=top, b=bot), va='CENTER', margin=(0.6, 1.0, 2.0, 2.6))]
            cols = [self.W]
            if aw:
                cols = [round(self.W - aw - 2.0, 2), aw + 2.0]
                cells.append(Cell([self._picp(pic, aw, ah, align='RIGHT', alt='머리 삽화입니다.')], bfid=d.bf(t=top, b=bot), va='BOTTOM',
                                  margin=(0, 0, 0.5, 1.2)))
            self._obj(d.table(cols, [cells], heights=[hh], grid=False), prev=0.0, nxt=1.0 if issue else 2.6)
            if issue:
                self.add(d.p(issue, pp=d.pp(align='RIGHT', line=125, nxt=2.0), size=8.6, color=C['muted'], font=F['body']))
            return
        if style == 'rule':
            ps = []
            if tag:
                ps.append(d.p(tag, pp=d.pp(align='CENTER', line=130, nxt=0.6), size=9.5, bold=True, color=C['accent'], font=F['head']))
            ps.append(d.p(title, pp=d.pp(align='CENTER', line=125, keep_word=True), size=19, bold=True, color=C['ink'], font=F['display']))
            if sub:
                ps.append(d.p(sub, pp=d.pp(align='CENTER', line=135, prev=0.8, keep_word=True), size=10.5, color=C['text'], font=F['body']))
            hh = h or (8 + self._lh(19, 125) + (6 if tag else 0) + (6 if sub else 0))
            t = d.table([self.W], [[Cell(ps, bfid=d.bf(t=('DOUBLE_SLIM', 0.7, C['ink']), b=('SOLID', 0.4, C['ink'])), va='CENTER', margin=(4, 4, 3, 3))]],
                        heights=[hh], grid=False)
            return self._obj(t, prev=0.0, nxt=2.2)
        hh = h or (40.0 if style == 'art' else 32.0)
        if style == 'art':
            bg = self.A.hero(self.W, hh, color=color, deco=deco or 'circles', scene=scene, icon=icon, r=self.T.get('radius', 4.0) + 0.8)
            right = (self.A.hero_art_w(hh) + 4.0) if (scene or icon) else 8.0
        else:
            bg = self.A.hero(self.W, hh, color=C['ink'], deco=deco or 'dots', icon=icon, r=0.0, flat=True, accent=C['accent'])
            right = (self.A.hero_art_w(hh) * 0.55 + 4.0) if icon else 8.0
        ps = []
        if tag:
            ps.append(d.p(tag, pp=d.pp(align='LEFT', line=120, nxt=1.0), size=9.5, bold=True, color=tint(color, 0.80) if style == 'art' else tint(C['accent'], 0.55),
                          font=F['head']))
        tsz = 21.0 if style == 'art' else 19.0
        avail = self.W - 9.0 - right
        while tsz > 15.0 and d.est_mm(title, tsz) * 1.06 > avail:      # 제목이 한 줄에 들어가도록 글자 크기를 줄인다(15pt까지)
            tsz -= 0.5
        ps.append(d.p(title, pp=d.pp(align='LEFT', line=118, keep_word=True), size=tsz, bold=True, color='#FFFFFF', font=F['display']))
        if sub:
            ps.append(d.p(sub, pp=d.pp(align='LEFT', line=135, prev=1.2, keep_word=True), size=10.5, color='#FFFFFF', font=F['body']))
        t = d.table([self.W], [[Cell(ps, bfid=d.bf(img=bg), va='CENTER', margin=(9.0, right, 3.0, 3.0))]], heights=[hh], grid=False)
        self._obj(t, prev=0.0, nxt=2.6)

    # ------------------------------------------------------------------ 핵심 숫자
    def tiles(self, items, style=None, h=None, colors=None):
        """핵심 숫자 타일. items = [(값, 단위, 이름[, 덧붙임]), …] (2~5개). 숫자는 확인한 값만 넣는다.
        style: card(둥근 카드) | rule(가는 세로선) | box(표 칸)."""
        d, C, F = self.D, self.C, self.F
        style = style or {'casual': 'plain', 'refined': 'rule', 'formal': 'box'}[self.look]
        n = len(items)
        w = round(self.W / n, 2)
        ws = [w] * (n - 1) + [round(self.W - w * (n - 1), 2)]
        has_note = any(len(it) > 3 and it[3] for it in items)
        if style == 'box':
            r0 = [Cell(it[2], bfid=d.bf(fill=C['head_fill'], t=('SOLID', 0.5, C['accent']), b=self._ln(0.2, C['ink']), l=self._ln() if i else None),
                       align='CENTER', va='CENTER', size=self.Z['table'], bold=True, color=C['ink'], line=120, font=F['head']) for i, it in enumerate(items)]
            r1 = []
            for i, it in enumerate(items):
                ps = [d.p(f'{it[0]}', pp=d.pp(align='CENTER', line=110), size=15, bold=True, color=C['accent'], font=F['num'],
                          after_runs=(f'<hp:run charPrIDRef="{d.cp(9.5, C["muted"], False, None, F["body"])}"><hp:t>{_usp(it[1])}{escape(str(it[1]))}</hp:t></hp:run>' if it[1] else ''))]
                if len(it) > 3 and it[3]:
                    ps.append(d.p(it[3], pp=d.pp(align='CENTER', line=120, keep_word=True), size=8.4, color=C['muted'], font=F['body']))
                r1.append(Cell(ps, bfid=d.bf(b=self._ln(0.3, C['ink']), l=self._ln() if i else None), va='CENTER', margin=(1.0, 1.0, 0.8, 0.8)))
            return self._obj(d.table(ws, [r0, r1], heights=[6.0, 11.0 + (4.0 if has_note else 0)], grid=False), prev=1.0, nxt=1.0)
        cells = []
        hh = h or (22.0 + (4.2 if has_note else 0))
        if style == 'plain':      # 상자 없이: 위아래 선 사이에 큰 숫자, 칸 사이는 점선
            hh = h or (17.0 + (4.0 if has_note else 0))
            top, bot = ('SOLID', 0.5, C['accent']), ('SOLID', 0.2, C['accent'])
            for i, it in enumerate(items):
                ps = [d.p(f'{it[0]}', pp=d.pp(align='CENTER', line=100), size=21, bold=True, color=(shade(C['pop'], 0.1) if (i == 0 and C.get('pop')) else C['accent']), font=F['num'],
                          after_runs=(f'<hp:run charPrIDRef="{d.cp(10.0, C["muted"], False, None, F["body"])}"><hp:t>{_usp(it[1])}{escape(str(it[1]))}</hp:t></hp:run>' if it[1] else '')),
                      d.p(it[2], pp=d.pp(align='CENTER', line=125, prev=0.6, keep_word=True), size=9.2, bold=True, color=C['ink'], font=F['head'])]
                if len(it) > 3 and it[3]:
                    ps.append(d.p(it[3], pp=d.pp(align='CENTER', line=120, prev=0.2, keep_word=True), size=8.2, color=C['muted'], font=F['body']))
                cells.append(Cell(ps, bfid=d.bf(t=top, b=bot, l=('DOT', 0.3, C['line']) if i else None), va='CENTER', margin=(1.5, 1.5, 1.6, 1.6)))
            return self._obj(d.table(ws, [cells], heights=[hh], grid=False), prev=1.0, nxt=1.2)
        for i, it in enumerate(items):
            col = (colors[i % len(colors)] if colors else (self.hue(i) if style == 'card' and self._mh() else C['accent']))
            ps = []
            if style == 'rule':
                ps.append(d.p(it[2], pp=d.pp(align='LEFT', line=120, nxt=0.8), size=8.8, bold=True, color=C['muted'], font=F['head']))
                ps.append(d.p(f'{it[0]}', pp=d.pp(align='LEFT', line=100), size=24, bold=True, color=C['ink'], font=F['num'],
                              after_runs=(f'<hp:run charPrIDRef="{d.cp(10.5, C["muted"], False, None, F["body"])}"><hp:t>{_usp(it[1])}{escape(str(it[1]))}</hp:t></hp:run>' if it[1] else '')))
                if len(it) > 3 and it[3]:
                    ps.append(d.p(it[3], pp=d.pp(align='LEFT', line=125, prev=0.6), size=8.6, color=C['accent'], bold=True, font=F['body']))
                cells.append(Cell(ps, bfid=d.bf(l=self._ln(0.15, C['line']) if i else None, t=('SOLID', 0.6, C['ink']), b=self._ln(0.15, C['ink'])), va='CENTER',
                                  margin=(3.0 if i else 0.6, 1.0, 1.6, 1.6)))
            else:
                bg = self.A.card(ws[i], hh, fill=tint(col, 0.92), r=self.T.get('radius', 3.2), shadow=self.T.get('shadow', 0.0), pad=1.0)
                ps.append(d.p(f'{it[0]}', pp=d.pp(align='CENTER', line=100), size=22, bold=True, color=col, font=F['num'],
                              after_runs=(f'<hp:run charPrIDRef="{d.cp(10.5, C["muted"], True, None, F["body"])}"><hp:t>{_usp(it[1])}{escape(str(it[1]))}</hp:t></hp:run>' if it[1] else '')))
                ps.append(d.p(it[2], pp=d.pp(align='CENTER', line=125, prev=0.5, keep_word=True), size=9.2, bold=True, color=C['ink'], font=F['head']))
                if len(it) > 3 and it[3]:
                    ps.append(d.p(it[3], pp=d.pp(align='CENTER', line=120, prev=0.2, keep_word=True), size=8.2, color=C['muted'], font=F['body']))
                cells.append(Cell(ps, bfid=d.bf(img=bg), va='CENTER', margin=(3.0, 3.0, 2.6, 2.0)))
        self._obj(d.table(ws, [cells], heights=[hh], grid=False), prev=1.0, nxt=1.2)

    # ------------------------------------------------------------------ 아이콘 카드
    def icon_cards(self, items, cols=None, style=None, size=None, body_h=None):
        """아이콘 카드. items = [(아이콘 이름, 제목, 글), …]. cols: 한 줄에 놓을 수(기본 3, 4개면 4 또는 2).
        style: soft(둥근 카드 + 색 아이콘 원) | line(위 굵은 선 + 선 아이콘) | box(표 칸)."""
        d, C, F = self.D, self.C, self.F
        style = style or {'casual': 'plain', 'refined': 'line', 'formal': 'box'}[self.look]
        size = size or self.Z['table']
        n = len(items)
        cols = cols or (n if n <= 4 else 3)
        if style == 'plain':      # 상자 없이: 칸 사이 점선, 줄 사이 가는 선. 제목 앞에 작은 아이콘(없으면 번호)
            cw = round(self.W / cols, 2)
            rows_ = [items[i:i + cols] for i in range(0, n, cols)]
            trows, hs = [], []
            for ri, row in enumerate(rows_):
                cells, hmax = [], 0.0
                for i in range(cols):
                    last_row = ri == len(rows_) - 1
                    bf = d.bf(l=('DOT', 0.3, C['line']) if i else None, t=('SOLID', 0.5, C['accent']) if ri == 0 else self._ln(0.15, C['line']),
                              b=('SOLID', 0.2, C['accent']) if last_row else None)
                    if i >= len(row):
                        cells.append(Cell('', bfid=bf)); continue
                    ic, title, body = row[i]
                    mark = self.ico(ic, C['accent']) if ic else f'{{b:{C["accent"][1:]}:{ri * cols + i + 1}}}'
                    ps = [d.p(mark + ' ' + title, pp=d.pp(align='LEFT', line=128, nxt=0.7, keep_word=True), size=size + 1.0, bold=True, color=C['ink'], font=F['head']),
                          d.p(body, pp=d.pp(align='LEFT', line=142, keep_word=True), size=size, color=C['text'], font=F['body'])]
                    hmax = max(hmax, 2.0 + self._lh(size + 1.0, 128) + 0.7 + self._th(body, cw - 6.0, size, 142) + 2.0)
                    cells.append(Cell(ps, bfid=bf, va='TOP', margin=(3.0 if i else 0.8, 2.4, 2.0, 1.6)))
                trows.append(cells); hs.append(round(body_h or hmax + 0.6, 1))
            return self._obj(d.table([cw] * (cols - 1) + [round(self.W - cw * (cols - 1), 2)], trows, heights=hs, grid=False), prev=1.0, nxt=1.2)
        rows = [items[i:i + cols] for i in range(0, n, cols)]
        gap = 0.0 if style == 'soft' else (4.0 if style == 'line' else 0.0)
        cw = round((self.W - gap * (cols - 1)) / cols, 2)
        isz = 9.0 if style == 'soft' else 6.5
        for ri, row in enumerate(rows):
            widths, cells, hs = [], [], []
            for i in range(cols):
                if i and gap:
                    widths.append(gap); cells.append(Cell('', margin=(0, 0, 0, 0)))
                widths.append(cw)
                if i >= len(row):
                    cells.append(Cell('', margin=(0, 0, 0, 0))); continue
                ic, title, body = row[i]
                col = self.hue(ri * cols + i) if self._mh() and style == 'soft' else C['accent']
                inner = cw - (10.0 if style == 'soft' else 2.0 if style == 'line' else 5.0)
                th = self._th(body, inner, size, 142)
                if style == 'soft':
                    pic = self._pic(self.A.icon(ic, col, isz, bg=tint(col, 0.86), shape='circle'), isz, isz)
                    hs.append(5.0 + isz + 1.6 + self._lh(size + 1.2, 125) + 0.8 + th + 4.6)
                    ps = [d.p_obj(pic, pp=d.pp(align='LEFT', line=100, nxt=1.6)),
                          d.p(title, pp=d.pp(align='LEFT', line=125, nxt=0.8, keep_word=True), size=size + 1.2, bold=True, color=C['ink'], font=F['head']),
                          d.p(body, pp=d.pp(align='LEFT', line=142, keep_word=True), size=size, color=C['text'], font=F['body'])]
                    cells.append(Cell(ps, va='TOP', margin=(5.0, 5.0, 5.0, 3.0), bfid=None))
                elif style == 'line':
                    pic = self._pic(self.A.icon(ic, C['accent'], isz), isz, isz)
                    hs.append(2.2 + isz + 1.2 + self._lh(size + 1.2, 125) + 0.8 + th + 1.6)
                    ps = [d.p_obj(pic, pp=d.pp(align='LEFT', line=100, nxt=1.2)),
                          d.p(title, pp=d.pp(align='LEFT', line=125, nxt=0.8, keep_word=True), size=size + 1.2, bold=True, color=C['ink'], font=F['head']),
                          d.p(body, pp=d.pp(align='LEFT', line=142, keep_word=True), size=size, color=C['text'], font=F['body'])]
                    cells.append(Cell(ps, bfid=d.bf(t=('SOLID', 0.6, C['ink'])), va='TOP', margin=(0.6, 0.6, 2.2, 1.0)))
                else:
                    hs.append(1.4 + self._lh(size + 0.6, 125) + 0.6 + th + 1.6)
                    ps = [d.p(self.ico(ic, C['accent']) + ' ' + title, pp=d.pp(align='LEFT', line=125, nxt=0.6, keep_word=True), size=size + 0.6, bold=True, color=C['ink'],
                              font=F['head']),
                          d.p(body, pp=d.pp(align='LEFT', line=142, keep_word=True), size=size, color=C['text'], font=F['body'])]
                    ln = self._ln(0.25, C['ink'])
                    cells.append(Cell(ps, bfid=d.bf(t=('SOLID', 0.5, C['accent']), b=ln, l=self._ln() if i else ln, r=ln if i == cols - 1 else None),
                                      va='TOP', margin=(2.4, 2.4, 1.4, 1.2)))
            hh = body_h or round(max(hs) + 0.6, 1)
            if style == 'soft':      # 카드 바탕 그림은 줄의 높이가 정해진 뒤 칸 크기대로 만든다
                k = 0
                for j, c in enumerate(cells):
                    if widths[j] == cw and k < len(row):
                        c.bfid = d.bf(img=self.A.card(cw, hh, r=self.T.get('radius', 3.2), shadow=self.T.get('shadow', 1.0)))
                        k += 1
            widths[-1] = round(self.W - sum(widths[:-1]), 2)
            self._obj(d.table(widths, [cells], heights=[hh], grid=False), prev=1.0 if ri == 0 else 0.0, nxt=1.0 if ri == len(rows) - 1 else (0.0 if style == 'soft' else 2.0))

    # ------------------------------------------------------------------ 단계(가로)
    def steps(self, items, style=None, size=None, highlight=None):
        """단계. items = [(이름, 글), …] (3~6개). 번호 원을 이음선으로 잇는다. 이음선은 칸 끝에서 끝까지 닿아 틈이 없다.
        style: node(색 원 + 이음선) | ring(테 원 + 이음선) | chevron(화살 머리띠: flow()와 같다)."""
        d, C, F = self.D, self.C, self.F
        style = style or {'casual': 'node', 'refined': 'ring', 'formal': 'chevron'}[self.look]
        if style == 'chevron':
            return self.flow(items, size=size)
        size = size or self.Z['table']
        n = len(items)
        w = round(self.W / n, 2)
        ws = [w] * (n - 1) + [round(self.W - w * (n - 1), 2)]
        nh = 9.0
        r0, r1, r2 = [], [], []
        bh = 0.0
        for i, (name, body) in enumerate(items):
            # 단계 원은 한 색(색이 뜻 없이 바뀌지 않게). 색 열쇠가 있으면 단계 이름의 뜻 색, highlight=i면 그 단계만 강조색
            col = self._kcol(name, i) if getattr(self, '_ckeys', None) else (C.get('pop', C['accent']) if highlight == i else C['accent'])
            img = self.A.node(ws[i], nh, color=col, left=i > 0, right=i < n - 1, kind='ring' if style == 'ring' else 'fill', line=mix(C['line'], C['muted'], 0.35), r=nh * 0.44)
            r0.append(Cell(str(i + 1), bfid=d.bf(img=img), align='CENTER', va='CENTER', size=10.5, bold=True, color=col if style == 'ring' else '#FFFFFF',
                           line=100, margin=(0, 0, 0, 0), font=F['num']))
            r1.append(Cell(name, align='CENTER', va='CENTER', size=size + 0.8, bold=True, color=C['ink'], line=120, margin=(1.0, 1.0, 1.0, 0.2), font=F['head'], word=True))
            r2.append(Cell(body, align='CENTER', va='TOP', size=size, color=C['text'], line=138, margin=(1.6, 1.6, 0.2, 0.6), font=F['body'], word=True))
            bh = max(bh, self._th(body, ws[i] - 3.2, size, 138))
        self._obj(d.table(ws, [r0, r1, r2], heights=[nh, self._lh(size + 0.8, 120) + 1.4, round(bh + 1.2, 1)], grid=False), prev=1.2, nxt=1.2)

    # ------------------------------------------------------------------ 연표(세로)
    def _side_art(self, art, w, h, brief=''):
        """옆에 놓을 그림을 w×h mm로 마련한다. art: 그림 파일 | 그림 자리 이름 | ('scene', 이름) | ('spot', 아이콘) | (자리 이름, 대신할 그림)."""
        r = self.T.get('radius', 3.0)
        if isinstance(art, tuple) and art[0] in ('scene', 'spot'):
            return self._fit_art(self.A.scene(art[1], max(w, h * 1.5)) if art[0] == 'scene' else self.A.spot(art[1], max(w, h)), w, h, r, 'round')
        if isinstance(art, tuple):      # (자리 이름, 대신할 그림[, 그림 주문 글])
            return self.slot(str(art[0]), w, h, brief=art[2] if len(art) > 2 else brief, fallback=art[1])
        if os.path.exists(str(art)):
            return self.A.photo(art, w, h, r=r)
        return self.slot(str(art), w, h, brief=brief)

    def timeline(self, items, style=None, when_w=24.0, size=None, art=None, art_w=52.0):
        """연표·일정. items = [(때, 제목, 글), …]. style: node(마디 그림) | line(칸 선: 줄 높이가 달라져도 모양이 그대로다).
        art: 글이 짧아 오른쪽이 비면 그 자리에 놓을 그림(그림 파일, 그림 자리 이름, ('scene', 이름), (자리 이름, 대신할 그림))."""
        d, C, F = self.D, self.C, self.F
        style = style or {'casual': 'node', 'refined': 'line', 'formal': 'line'}[self.look]
        size = size or self.Z['table']
        n = len(items)
        rows, hs = [], []
        nw = 7.0
        aw = (art_w + 4.0) if art else 0.0
        tw = self.W - when_w - (nw if style == 'node' else 0) - aw
        for i, (when, title, body) in enumerate(items):
            col = self.hue(i) if self._mh() else C['accent']
            hh = round(1.0 + self._lh(size + 0.8, 125) + (0.5 + self._th(body, tw - 4.0, size, 140) if body else 0) + 2.4, 1)
            hs.append(hh)
            ps = [d.p(title, pp=d.pp(align='LEFT', line=125, keep_word=True), size=size + 0.8, bold=True, color=C['ink'], font=F['head'])]
            if body:
                ps.append(d.p(body, pp=d.pp(align='LEFT', line=140, prev=0.5, keep_word=True), size=size, color=C['text'], font=F['body']))
            if style == 'node':
                img = self.A.vnode(nw, hh, color=col, top=i > 0, bottom=i < n - 1, line=C['line'], y=1.0 + self._lh(size + 0.8, 125) / 2)
                rows.append([Cell(when, align='RIGHT', va='TOP', size=size + 0.4, bold=True, color=col, line=125, margin=(0.5, 1.2, 1.0, 0.5), font=F['num']),
                             Cell('', bfid=d.bf(img=img), margin=(0, 0, 0, 0)),
                             Cell(ps, va='TOP', margin=(1.6, 1.0, 1.0, 1.4))])
            else:
                last = i == n - 1
                rows.append([Cell(when, bfid=d.bf(r=('SOLID', 0.7, C['accent']), b=None if last else self._ln(0.15, C['line'], 'DOT')), align='RIGHT', va='TOP',
                                  size=size + 0.4, bold=True, color=C['accent'], line=125, margin=(0.5, 2.6, 1.0, 0.5), font=F['num']),
                             Cell(ps, bfid=d.bf(b=None if last else self._ln(0.15, C['line'], 'DOT')), va='TOP', margin=(3.0, 1.0, 1.0, 1.4))])
        cols = [when_w, nw, tw] if style == 'node' else [when_w, tw]
        if art:      # 오른쪽 그림 칸: 모든 줄을 합친 한 칸에 그림을 놓는다(그림 높이는 연표 높이에 맞춘다)
            ah = round(min(sum(hs) - 1.0, art_w * 1.5), 1)
            pic = self._side_art(art, art_w, ah, brief='일정 옆 삽화')
            rows[0].append(Cell([self._picp(pic, art_w, ah, align='RIGHT', alt='일정 옆 그림입니다.')], rs=n, va='CENTER', margin=(4.0, 0, 0, 0)))
            cols.append(aw)
            cols[-2] = round(self.W - sum(cols) + cols[-2], 2)
        self._obj(d.table(cols, rows, heights=hs, grid=False), prev=1.0, nxt=1.0)

    # ------------------------------------------------------------------ 비교
    def compare(self, left, right, style=None, size=None, icon='arrow-right'):
        """앞뒤 비교. left, right = (이름, [항목, …]) 또는 (이름, 글). 가운데 화살표로 잇는다."""
        d, C, F = self.D, self.C, self.F
        style = style or {'casual': 'line', 'refined': 'line', 'formal': 'box'}[self.look]
        size = size or self.Z['table']
        mid = 12.0
        cw = round((self.W - mid) / 2, 2)

        def body(x):
            return [x] if isinstance(x, str) else list(x)
        lb, rb = body(left[1]), body(right[1])
        inner = cw - (11.0 if style == 'soft' else 6.0)
        th = max(sum(self._th(('· ' if len(b_) > 1 else '') + x, inner - 3.0, size, 142) for x in b_) for b_ in (lb, rb))
        hh = round((5.2 if style == 'soft' else 2.4) + self._lh(size + 1.0, 125) + 1.4 + th + (4.6 if style == 'soft' else 2.0), 1)

        def cell(name, items, on):
            col = C['accent'] if on else C['muted']
            ps = [d.p(name, pp=d.pp(align='LEFT', line=125, nxt=1.4, keep_word=True), size=size + 1.0, bold=True, color=col, font=F['head'])]
            for x in items:
                if len(items) > 1:
                    ps.append(d.p('▸⇥' + x, pp=self.pp_cell_bul, size=size, color=C['text'], font=F['body']))
                else:
                    ps.append(d.p(x, pp=d.pp(align='LEFT', line=142, keep_word=True), size=size, color=C['text'], font=F['body']))
            if style == 'soft':
                bg = self.A.card(cw, hh, fill=tint(C['accent'], 0.92) if on else '#FFFFFF', stroke=None if on else C['line'], r=self.T.get('radius', 3.2),
                                 shadow=self.T.get('shadow', 0.0), pad=0.6)
                return Cell(ps, bfid=d.bf(img=bg), va='TOP', margin=(6.4, 4.6, 5.2, 3.0))
            if style == 'line':
                return Cell(ps, bfid=d.bf(t=('SOLID', 0.6, col), fill=C['tint'] if on else None), va='TOP', margin=(3.0, 3.0, 2.4, 1.6))
            ln = self._ln(0.25, C['ink'])
            return Cell(ps, bfid=d.bf(all=ln, fill=C['label_fill'] if on else None), va='TOP', margin=(3.0, 3.0, 2.4, 1.6))
        arrow = self._pic(self.A.icon(icon, C['accent'], 7.0), 7.0, 7.0)
        t = d.table([cw, mid, round(self.W - cw - mid, 2)],
                    [[cell(left[0], lb, False), Cell([d.p_obj(arrow, pp=d.pp(align='CENTER', line=100))], va='CENTER', margin=(0, 0, 0, 0)), cell(right[0], rb, True)]],
                    heights=[hh], grid=False)
        self._obj(t, prev=1.0, nxt=1.2)

    # ------------------------------------------------------------------ 인용·강조
    def quote(self, text, by='', style=None):
        """인용·핵심 문장. style: mark(큰 따옴표 + 위아래 선) | bubble(옅은 둥근 판) | bar(왼쪽 굵은 선)."""
        d, C, F = self.D, self.C, self.F
        style = style or {'casual': 'bubble', 'refined': 'mark', 'formal': 'rule'}[self.look]
        col = self.hue()
        size = 11.5 if style != 'bar' else self.Z['body'] + 0.4
        byp = [d.p(by, pp=d.pp(align='RIGHT' if style == 'mark' else 'LEFT', line=130, prev=1.0), size=self.Z['table'], color=C['muted'], font=F['body'])] if by else []
        if style == 'mark':
            tw = self.W - 16.0
            hh = round(3.0 + self._th(text, tw - 2, size, 150) + (5.0 if by else 0) + 3.0, 1)
            t = d.table([16.0, tw],
                        [[Cell('“', bfid=d.bf(t=('SOLID', 0.6, C['ink']), b=self._ln(0.2, C['ink'])), align='CENTER', va='TOP', size=34, bold=True, color=C['accent'],
                               line=100, margin=(0, 0, 1.8, 0), font=F['display']),
                          Cell([d.p(text, pp=d.pp(align='LEFT', line=150, keep_word=True), size=size, bold=True, color=C['ink'], font=F['head'])] + byp,
                               bfid=d.bf(t=('SOLID', 0.6, C['ink']), b=self._ln(0.2, C['ink'])), va='CENTER', margin=(1.0, 1.0, 3.0, 3.0))]],
                        heights=[hh], grid=False)
        elif style == 'bubble':
            tw = self.W - 26.0
            hh = round(max(5.2 + self._th(text, tw - 2, size, 150) + (5.0 if by else 0) + 5.0, 20.0), 1)
            bg = self.A.card(self.W, hh, fill=tint(col, 0.90), r=self.T.get('radius', 3.2) + 1.0, shadow=0, pad=0.0)
            mark = f'{{b:{col[1:]}:“}} '
            t = d.table([self.W], [[Cell([d.p(mark + text, pp=d.pp(align='LEFT', line=150, keep_word=True), size=size, bold=True, color=C['ink'], font=F['head'])] + byp,
                                         bfid=d.bf(img=bg), va='CENTER', margin=(8.0, 8.0, 4.0, 4.0))]], heights=[hh], grid=False)
        elif style == 'rule':
            hh = round(2.4 + self._th(text, self.W - 16, size, 150) + (5.0 if by else 0) + 2.4, 1)
            ln = self._ln(0.2, C['ink'])
            byc = [d.p(by, pp=d.pp(align='CENTER', line=130, prev=1.0), size=self.Z['table'], color=C['muted'], font=F['body'])] if by else []
            t = d.table([self.W], [[Cell([d.p('“' + text + '”', pp=d.pp(align='CENTER', line=150, keep_word=True), size=size, bold=True, color=C['ink'], font=F['head'])] + byc,
                                         bfid=d.bf(t=ln, b=ln), va='CENTER', margin=(8.0, 8.0, 2.4, 2.4))]], heights=[hh], grid=False)
        else:
            hh = round(1.6 + self._th(text, self.W - 8, size, 150) + (5.0 if by else 0) + 1.6, 1)
            t = d.table([self.W], [[Cell([d.p(text, pp=d.pp(align='LEFT', line=150, keep_word=True), size=size, bold=True, color=C['ink'], font=F['head'])] + byp,
                                         bfid=d.bf(l=('SOLID', 1.2, C['accent']), fill=C['tint']), va='CENTER', margin=(4.0, 3.0, 1.6, 1.6))]], heights=[hh], grid=False)
        self._obj(t, prev=1.4, nxt=1.4)

    def checklist(self, items, cols=1, icon='circle-check', size=None, color=None):
        """확인 목록(준비물, 유의 사항). items = [글, …]. 줄머리에 확인 표시 아이콘을 단다. cols=2면 두 단."""
        d, C, F = self.D, self.C, self.F
        size = size or self.Z['body']
        col = color or self.hue()
        mark = self.ico(icon, col)
        if cols == 1:
            for x in items:
                self.add(d.p(mark + '⇥' + x, pp=d.pp(align='LEFT', line=self.T['line']['bullet'], left=5.2, indent=-5.2, tab=d.tabstop(5.2), keep_word=True),
                             size=size, color=C['text'], font=F['body']))
            return
        half = (len(items) + cols - 1) // cols
        cw = round(self.W / cols, 2)
        cells = []
        for c in range(cols):
            part = items[c * half:(c + 1) * half]
            ps = [d.p(mark + '⇥' + x, pp=d.pp(align='LEFT', line=self.T['line']['bullet'], left=5.2, indent=-5.2, tab=d.tabstop(5.2), keep_word=True),
                      size=size, color=C['text'], font=F['body']) for x in part] or [d.p('', size=size)]
            cells.append(Cell(ps, va='TOP', margin=(0, 2.0, 0.2, 0.2)))
        hh = max(sum(self._th(x, cw - 8, size, self.T['line']['bullet']) for x in items[c * half:(c + 1) * half]) for c in range(cols)) + 0.6
        self._obj(d.table([cw] * (cols - 1) + [round(self.W - cw * (cols - 1), 2)], [cells], heights=[round(hh, 1)], grid=False), prev=0.4, nxt=0.4)

    def tags(self, items, color=None, size=9.0, align='LEFT', fill=None):
        """알약 모양 이름표 줄(핵심어, 대상, 분류). 한글 도형(둥근 사각형 + 글)이라 그대로 고칠 수 있다."""
        d, C, F = self.D, self.C, self.F
        fill = (self.look == 'formal') if fill is None else fill
        lines, runs, used = [], '', 0.0
        for i, x in enumerate(items):      # 줄 너비를 넘으면 다음 줄로(글자처럼 취급한 개체의 줄 나눔을 렌더러마다 다르게 하지 않게 직접 나눈다)
            col = color or (self.hue(i) if self._mh() else C['accent'])
            w = round(d.est_mm(x, size) + 5.6, 1)
            if runs and used + w + 2.6 > self.W:
                lines.append(runs)
                runs, used = '', 0.0
            tp = d.p(x, pp=d.pp(align='CENTER', line=100), size=size, bold=True, color='#FFFFFF' if fill else col, font=F['head'])
            ob = self.G.el('rect', w, 5.6, text=tp, fill=col if fill else '#FFFFFF', line=S.NOLINE if fill else ('SOLID', 0.3, col), round_=50, margin=(0.5, 0.5, 0, 0))
            runs += f'<hp:run charPrIDRef="{d.cp(7.0)}">{ob}<hp:t> </hp:t></hp:run>'      # 이름표 사이 틈
            used += w + 2.6
        if runs:
            lines.append(runs)
        for k, rr in enumerate(lines):
            pid = d._next_pid()
            self.add(f'<hp:p id="{pid}" paraPrIDRef="{d.pp(align=align, line=100, prev=(0.0 if self._top() else 0.6) if k == 0 else 1.0, nxt=1.0 if k == len(lines) - 1 else 0)}" '
                     f'styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">{rr}</hp:p>')

    # ------------------------------------------------------------------ 그래프
    def donuts(self, items, size=None, color=None):
        """도넛 줄. items = [(백분율, 이름[, 덧붙임]), …] (1~4개). 가운데 숫자는 칸의 글이다. 값은 확인한 것만."""
        d, C, F = self.D, self.C, self.F
        n = len(items)
        s = size or (26.0 if n <= 3 else 22.0)
        cw = round(self.W / n, 2)
        cols, cells = [], []
        for i, it in enumerate(items):
            col = color or (self.hue(i) if self._mh() else C['accent'])
            img = self.A.donut(float(it[0]), s, color=col, track=tint(col, 0.84))
            cols += [s, round(cw - s, 2)]
            cells.append(Cell(f'**{it[0]:g}**{{c:{C["muted"][1:]}:%}}' if not isinstance(it[0], str) else it[0], bfid=d.bf(img=img), align='CENTER', va='CENTER',
                              size=13 if s >= 26 else 11.5, color=C['ink'], line=100, margin=(0, 0, 0, 0), font=F['num']))
            lw_ = cw - s - 5.0
            ps = [d.p(self._balance(it[1], lw_, self.Z['table'] + 0.8), pp=d.pp(align='LEFT', line=128), size=self.Z['table'] + 0.8, bold=True, color=C['ink'], font=F['head'])]
            if len(it) > 2 and it[2]:
                ps.append(d.p(self._balance(it[2], lw_, self.Z['table']), pp=d.pp(align='LEFT', line=135, prev=0.5), size=self.Z['table'], color=C['muted'], font=F['body']))
            cells.append(Cell(ps, va='CENTER', margin=(3.0, 2.0, 0.5, 0.5)))
        cols[-1] = round(self.W - sum(cols[:-1]), 2)
        self._obj(d.table(cols, [cells], heights=[s], grid=False), prev=1.2, nxt=1.2)

    def linechart(self, labels, series, names=None, h=34.0, unit='', values=True, colors=None, ymin=None, ymax=None, area=False):
        """선 그래프. labels: 가로 이름, series: [[값…], …], names: 계열 이름. 그림 아래에 가로 이름과 값 줄을 표로 붙인다(값은 글이라 고칠 수 있다)."""
        d, C, F = self.D, self.C, self.F
        n = len(labels)
        lw = 26.0 if (names and values) else 0.0
        cwid = self.W - lw
        cw = round(cwid / n, 2)
        cols = ([lw] if lw else []) + [cw] * (n - 1) + [round(cwid - cw * (n - 1), 2)]
        colors = colors or ([C['accent'], '#9AA3AD'] + self.P)      # 견주는 계열(지난해 등)은 회색으로 물러나게
        img = self.A.linechart(series, cwid, h, colors=colors, centers=True, ymin=ymin, ymax=ymax, area=area)
        rows = [([Cell('', margin=(0, 0, 0, 0))] if lw else []) + [Cell([self._picp(img, cwid, h, align='LEFT')], cs=n, margin=(0, 0, 0, 0))]]
        size = self.Z['table'] - 0.2
        rows.append(([Cell(unit and f'({unit})', align='CENTER', va='CENTER', size=size - 0.6, color=C['muted'], line=110, bfid=d.bf(t=self._ln(0.3, C['ink'])))] if lw else []) +
                    [Cell(x, bfid=d.bf(t=self._ln(0.3, C['ink'])), align='CENTER', va='CENTER', size=size, bold=True, color=C['ink'], line=110, font=F['head']) for x in labels])
        hs = [h, 5.4]
        if values:
            for k, sv in enumerate(series):
                col = colors[k % len(colors)]
                rows.append(([Cell(f'{{c:{col[1:]}:●}} ' + (names[k] if names else ''), align='LEFT', va='CENTER', size=size, bold=True, color=C['ink'], line=110,
                                   bfid=d.bf(t=self._ln(0.12, C['line'])), font=F['head'])] if lw else []) +
                            [Cell(f'{v:g}', bfid=d.bf(t=self._ln(0.12, C['line'])), align='CENTER', va='CENTER', size=size, color=C['text'], line=110, font=F['num']) for v in sv])
                hs.append(5.0)
        self._obj(d.table(cols, rows, heights=hs, grid=False, margin=(0.6, 0.6, 0.3, 0.3)), prev=1.2, nxt=1.2)

    # ------------------------------------------------------------------ 사진·삽화
    def photo(self, path, w, h=None, caption='', shape='round', align='CENTER', border=None, shadow=0.0, duotone=None):
        """사진 한 장을 다듬어 넣는다(둥근 모서리·원·그림자·두 색 톤). h를 주지 않으면 4:3."""
        d = self.D
        h = h or round(w * 0.75, 1)
        p = self.A.photo(path, w, h, shape=shape, r=self.T.get('radius', 3.0), border=border, shadow=shadow, duotone=duotone)
        self.add(d.p_obj(self._pic(p, w, h, alt=caption or '사진입니다.'), pp=d.pp(align=align, line=100, prev=0.0 if self._top() else 1.0)))
        if caption:
            self.caption(caption)

    def gallery(self, items, cols=3, h=None, shape='round', gap=3.0, caption_size=None, kind='art'):
        """사진·삽화 여러 장을 한 줄에. items = [(파일 | 그림 자리 이름, 캡션[, 대신할 그림[, 주문 글]]), …]. 자르는 비율은 모두 같다.
        그림 자리 이름을 주면 images 폴더에서 그 이름의 그림을 찾고, 없으면 대신할 그림(('scene', 'books') 등)이나 자리 표시를 넣는다."""
        d, C, F = self.D, self.C, self.F
        n = len(items)
        cols = min(cols, n)
        cw = round((self.W - gap * (cols - 1)) / cols, 2)
        h = h or round(cw * 0.70, 1)
        for r0 in range(0, n, cols):
            row = items[r0:r0 + cols]
            widths, c0, c1 = [], [], []
            for i in range(cols):
                if i:
                    widths.append(gap); c0.append(Cell('', margin=(0, 0, 0, 0))); c1.append(Cell('', margin=(0, 0, 0, 0)))
                widths.append(cw)
                if i >= len(row):
                    c0.append(Cell('', margin=(0, 0, 0, 0))); c1.append(Cell('', margin=(0, 0, 0, 0))); continue
                src, cap = row[i][0], row[i][1]
                fb = row[i][2] if len(row[i]) > 2 else None      # 그림을 아직 받지 못했을 때 대신 넣을 그림: ('scene', 이름) | ('spot', 아이콘) | 파일
                brief = row[i][3] if len(row[i]) > 3 else cap      # 넷째 값: 그림 생성 도구에 줄 주문 글(없으면 캡션)
                p = self.A.photo(src, cw, h, shape=shape, r=self.T.get('radius', 3.0)) if os.path.exists(str(src)) else self.slot(str(src), cw, h, brief=brief, fallback=fb, kind=kind)
                c0.append(Cell([self._picp(p, cw, h, alt=cap or '사진입니다.')], margin=(0, 0, 0, 0)))
                c1.append(Cell(cap, align='CENTER', va='TOP', size=caption_size or self.Z['table'] - 0.4, color=C['muted'], line=128, margin=(0.5, 0.5, 1.0, 0.4), font=F['body'], word=True))
            widths[-1] = round(self.W - sum(widths[:-1]), 2)
            has_cap = any(x[1] for x in row)
            self._obj(d.table(widths, [c0, c1] if has_cap else [c0], heights=[h, 5.4] if has_cap else [h], grid=False), prev=1.0, nxt=1.0)

    def spot_text(self, art, title, text, side='right', w=34.0, bullets=None, size=None):
        """삽화와 글을 나란히. art: ('spot', 아이콘 이름) | ('scene', 장면 이름) | 그림 파일 | 그림 자리 이름 |
        ('slot', 그림 자리 이름, 대신할 그림[, 주문 글]).
        글은 제목 + 문단(+ 글머리표)."""
        d, C, F = self.D, self.C, self.F
        size = size or self.Z['body']
        if isinstance(art, tuple) and art[0] == 'spot':
            path, ah = self.A.spot(art[1], w), w
        elif isinstance(art, tuple) and art[0] == 'scene':
            path, ah = self.A.scene(art[1], w), round(w * 2 / 3, 2)
        elif isinstance(art, tuple) and art[0] == 'slot':      # ('slot', 그림 자리 이름, 대신할 그림): 그림이 없으면 내장 삽화
            ah = round(w * 0.75, 1)
            path = self.slot(str(art[1]), w, ah, brief=art[3] if len(art) > 3 else title, fallback=art[2] if len(art) > 2 else None)
        elif os.path.exists(str(art)):
            ah = round(w * 0.75, 1)
            path = self.A.photo(art, w, ah, r=self.T.get('radius', 3.0))
        else:
            ah = round(w * 0.75, 1)
            path = self.slot(str(art), w, ah, brief=title)
        tw = self.W - w - 5.0
        ps = [d.p(title, pp=d.pp(align='LEFT', line=128, nxt=1.0, keep_word=True), size=size + 2.0, bold=True, color=C['ink'], font=F['head'])]
        th = self._lh(size + 2.0, 128) + 1.0
        if text:
            ps.append(d.p(text, pp=d.pp(align='JUSTIFY', line=self.T['line']['body'], keep_word=False), size=size, color=C['text'], font=F['body']))
            th += self._th(text, tw - 1.0, size, self.T['line']['body'])
        for x in (bullets or []):
            ps.append(d.p('▸⇥' + x, pp=self.pp_cell_bul, size=size, color=C['text'], font=F['body']))
            th += self._th(x, tw - 4.0, size, self.T['line']['table'])
        hh = round(max(ah, th + 1.0), 1)
        pic = Cell([self._picp(path, w, ah)], va='CENTER', margin=(0, 0, 0, 0))
        txt = Cell(ps, va='CENTER', margin=(0, 0, 0.5, 0.5))
        sp = Cell('', margin=(0, 0, 0, 0))
        cols, cells = ([tw, 5.0, w], [txt, sp, pic]) if side == 'right' else ([w, 5.0, tw], [pic, sp, txt])
        self._obj(d.table(cols, [cells], heights=[hh], grid=False), prev=1.0, nxt=1.0)

    # ------------------------------------------------------------------ 안내 정보
    def info(self, rows, label_w=22.0, size=None, style=None, art=None, art_w=44.0):
        """안내 정보(일시·장소·대상처럼 이름과 내용이 짝인 것). rows = [(아이콘 이름, 이름, 내용), …].
        style: soft(옅은 둥근 판) | line(점선 줄) | box(표). art: 오른쪽이 비면 그 자리에 놓을 그림(timeline과 같다)."""
        d, C, F = self.D, self.C, self.F
        style = style or {'casual': 'line', 'refined': 'line', 'formal': 'box'}[self.look]
        size = size or self.Z['body']
        iw = 8.0
        full_w = self.W
        if art and style != 'box':
            self.W = round(full_w - art_w - 4.0, 2)      # 글 쪽 너비만 줄여 만들고, 그림 칸을 덧붙인다
        tw = self.W - iw - label_w - (8.0 if style == 'soft' else 0)
        hs = [round(max(self._th(r[2], tw - 2.0, size, 140) + 2.2, 6.6), 1) for r in rows]
        if style == 'box':
            trows = [[Cell(r[1], bfid=d.bf(fill=C['label_fill'], all=self._ln(0.2, C['ink'])), align='CENTER', va='CENTER', size=size, bold=True, color=C['ink'], line=125,
                           font=F['head']),
                      Cell(r[2], bfid=d.bf(all=self._ln(0.2, C['ink'])), va='CENTER', size=size, color=C['text'], line=140, margin=(2.4, 2.0, 1.0, 1.0), font=F['body'])]
                     for r in rows]
            return self._obj(d.table([label_w + iw, self.W - label_w - iw], trows, heights=hs, grid=False), prev=1.0, nxt=1.0)
        trows = []
        n = len(rows)
        pad = 4.0 if style == 'soft' else 0.0
        for i, r in enumerate(rows):
            col = self.hue(i) if self._mh() else C['accent']
            pic = self._pic(self.A.icon(r[0], col, 5.6, bg=tint(col, 0.86) if style == 'soft' else None), 5.6, 5.6)
            under = None if (i == n - 1 or style == 'soft') else self._ln(0.15, C['line'], 'DOT')
            fill = tint(self.hue(0), 0.94) if style == 'soft' else None
            mk = lambda **kw: d.bf(fill=fill, b=under, **kw)
            row = [Cell([d.p_obj(pic, pp=d.pp(align='CENTER', line=100))], bfid=mk(), va='CENTER', margin=(pad, 0, 0.4, 0.4)),
                   Cell(r[1], bfid=mk(), va='CENTER', size=size, bold=True, color=C['ink'], line=125, margin=(1.6, 0.5, 0.6, 0.6), font=F['head']),
                   Cell(r[2], bfid=mk(), va='CENTER', size=size, color=C['text'], line=140, margin=(1.0, pad or 0.5, 1.0, 1.0), font=F['body'])]
            trows.append(row)
        cols = [iw + pad, label_w, round(self.W - iw - pad - label_w, 2)]
        if art and style != 'box':
            self.W = full_w
            ah = round(min(sum(hs), art_w * 1.2), 1)
            pic = self._side_art(art, art_w, ah, brief='안내 옆 삽화')
            trows[0].append(Cell([self._picp(pic, art_w, ah, align='RIGHT', alt='안내 옆 그림입니다.')], rs=len(trows), va='CENTER', margin=(4.0, 0, 0, 0)))
            cols.append(art_w + 4.0)
        self._obj(d.table(cols, trows, heights=hs, grid=False), prev=1.0, nxt=1.0)

    # ------------------------------------------------------------------ 구분선·여백
    def divider(self, kind=None, color=None, w=None):
        """구분선. kind: line(가는 선) | wave | dots | zigzag(그림)."""
        d, C = self.D, self.C
        kind = kind or {'casual': 'dots', 'refined': 'line', 'formal': 'line'}[self.look]
        if kind == 'line':
            t = d.table([self.W], [[Cell('', bfid=d.bf(t=self._ln(0.2, C['line'])), margin=(0, 0, 0, 0))]], heights=[1.0], grid=False)
            return self._obj(t, prev=1.6, nxt=0.6)
        w = w or 60.0
        self.add(d.p_obj(self._pic(self.A.divider(w, kind, color or self.hue()), w, 2.4, alt='구분선입니다.'), pp=d.pp(align='CENTER', line=100, prev=1.6, nxt=1.6)))

    # ------------------------------------------------------------------ 서식 조각
    def cutline(self, text='자르는 선'):
        """절취선: 가위 아이콘 + 점선."""
        d, C = self.D, self.C
        pic = self._pic(self.A.icon('scissors', C['muted'], 4.2), 4.2, 4.2)
        dash = ('DASH', 0.2, C['muted'])
        lw = d.est_mm(text, 8.5) + 4.0
        side = round((self.W - 7.0 - lw) / 2, 2)
        t = d.table([7.0, side, lw, round(self.W - 7.0 - side - lw, 2)],
                    [[Cell([d.p_obj(pic, pp=d.pp(align='LEFT', line=100))], rs=2, va='CENTER', margin=(0, 0, 0, 0)),
                      Cell('', bfid=d.bf(b=dash), margin=(0, 0, 0, 0)),
                      Cell(text, rs=2, align='CENTER', va='CENTER', size=8.5, color=C['muted'], line=100, margin=(0, 0, 0, 0)),
                      Cell('', bfid=d.bf(b=dash), margin=(0, 0, 0, 0))],
                     [Cell('', margin=(0, 0, 0, 0)), Cell('', margin=(0, 0, 0, 0))]],
                    heights=[2.4, 2.4], grid=False)
        self._obj(t, prev=2.0, nxt=1.6)

    def slip(self, title, fields, note='', sign='보호자', date_line=True, size=None, to=''):
        """회신서(참가 신청서, 동의서). fields = [(이름, 내용 또는 ''), …]. 내용이 ''이면 적을 빈칸.
        ('참석 여부', ['참석', '불참'])처럼 목록을 주면 □ 고르기 칸이 된다.
        note: 제출 기한·제출처(윗부분은 집에 남으므로 회신서에 다시 적는다). to: 받는 이('한글초등학교장' → 맨 아래 '한글초등학교장 귀하')."""
        d, C, F = self.D, self.C, self.F
        size = size or self.Z['body']
        self.add(d.p(title, pp=d.pp(align='CENTER', line=130, prev=0.0 if self._top() else 0.6, nxt=1.4), size=size + 3.0, bold=True, color=C['ink'], font=F['display']))
        ln = self._ln(0.25, C['ink'])
        # 두 쌍씩 한 줄에 놓는다
        lw = 24.0
        vw = round((self.W - lw * 2) / 2, 2)
        rows, hs = [], []
        pend = None
        def val(v):
            if isinstance(v, (list, tuple)):
                return '   '.join('□ ' + x for x in v)
            return v
        wide = [(k, v) for k, v in fields]
        i = 0
        while i < len(wide):
            k, v = wide[i]
            long_ = isinstance(v, (list, tuple)) and d.est_mm(val(v), size) > vw - 4
            if not long_ and i + 1 < len(wide) and not (isinstance(wide[i + 1][1], (list, tuple)) and d.est_mm(val(wide[i + 1][1]), size) > vw - 4):
                k2, v2 = wide[i + 1]
                rows.append([Cell(k, bfid=d.bf(fill=C['label_fill'], all=ln), align='CENTER', va='CENTER', size=size, bold=True, color=C['ink'], line=120, font=F['head']),
                             Cell(val(v), bfid=d.bf(all=ln), va='CENTER', size=size, color=C['text'], line=120, margin=(2.4, 1.0, 0.5, 0.5)),
                             Cell(k2, bfid=d.bf(fill=C['label_fill'], all=ln), align='CENTER', va='CENTER', size=size, bold=True, color=C['ink'], line=120, font=F['head']),
                             Cell(val(v2), bfid=d.bf(all=ln), va='CENTER', size=size, color=C['text'], line=120, margin=(2.4, 1.0, 0.5, 0.5))])
                i += 2
            else:
                rows.append([Cell(k, bfid=d.bf(fill=C['label_fill'], all=ln), align='CENTER', va='CENTER', size=size, bold=True, color=C['ink'], line=120, font=F['head']),
                             Cell(val(v), cs=3, bfid=d.bf(all=ln), va='CENTER', size=size, color=C['text'], line=120, margin=(2.4, 1.0, 0.5, 0.5))])
                i += 1
            hs.append(8.4)
        self._obj(d.table([lw, vw, lw, round(self.W - lw * 2 - vw, 2)], rows, heights=hs, grid=False), prev=0.4, nxt=1.2)
        if note:
            self.add(d.p(note, pp=d.pp(align='LEFT', line=140, keep_word=True), size=size - 0.6, color=C['text'], font=F['body']))
        if date_line and sign:      # 날짜와 서명을 한 줄에(회신서는 짧을수록 한 쪽에 들어간다)
            self.add(d.p(f'20    년      월      일          {sign}:                         (서명)', pp=d.pp(align='RIGHT', line=150, prev=1.2), size=size, color=C['text'], font=F['body']))
        elif date_line:
            self.add(d.p('20    년      월      일', pp=d.pp(align='CENTER', line=150, prev=1.4), size=size, color=C['text'], font=F['body']))
        elif sign:
            self.add(d.p(f'{sign}:                              (서명)', pp=d.pp(align='RIGHT', line=150, prev=0.6), size=size, color=C['text'], font=F['body']))
        if to:
            self.add(d.p(f'{to} 귀하', pp=d.pp(align='LEFT', line=150, prev=1.0, keep_word=True), size=size + 1.0, bold=True, color=C['ink'], font=F['head']))

    def approval(self, roles=('담당', '부장', '교감', '교장'), label='결재', w=20.0, h=13.0, align='RIGHT'):
        """결재란. 오른쪽 위에 놓는 작은 표."""
        d, C, F = self.D, self.C, self.F
        ln = self._ln(0.25, C['ink'])
        n = len(roles)
        cols = [7.0] + [w] * n
        r0 = [Cell('↵'.join(label), rs=2, bfid=d.bf(all=ln, fill=C['label_fill']), align='CENTER', va='CENTER', size=9.0, bold=True, color=C['ink'], line=130, margin=(0, 0, 0, 0),
                   font=F['head'])]
        r0 += [Cell(x, bfid=d.bf(all=ln, fill=C['label_fill']), align='CENTER', va='CENTER', size=9.0, bold=True, color=C['ink'], line=110, font=F['head']) for x in roles]
        r1 = [Cell('', bfid=d.bf(all=ln)) for _ in roles]
        self._obj(d.table(cols, [r0, r1], heights=[5.6, h], grid=False), align=align, prev=0.0, nxt=2.0)

    def calendar(self, year, month, marks=None, size=None, row_h=11.0, title=True):
        """달력. marks = {날짜: 글} 날짜 칸에 적을 일정. 일요일은 붉은색, 토요일은 푸른색."""
        import calendar as _cal
        d, C, F = self.D, self.C, self.F
        size = size or self.Z['table']
        marks = {int(k): v for k, v in (marks or {}).items()}      # JSON에서 온 문자열 날짜도 받는다
        cw = round(self.W / 7, 2)
        cols = [cw] * 6 + [round(self.W - cw * 6, 2)]
        ln = self._ln(0.15, C['line'])
        if title:
            self.add(d.p(f'{year}년 {month}월', pp=d.pp(align='LEFT', line=130, prev=0.0 if self._top() else 1.0, nxt=1.0), size=size + 3.0, bold=True, color=C['ink'],
                         font=F['display']))
        head = [Cell(x, bfid=d.bf(fill=C['head_fill'], t=('SOLID', 0.5, C['accent']), b=self._ln(0.25, C['ink'])), align='CENTER', va='CENTER', size=size, bold=True,
                     color='#B42318' if i == 0 else ('#1864AB' if i == 6 else C['ink']), line=110, font=F['head']) for i, x in enumerate('일월화수목금토')]
        rows = [head]
        cal = _cal.Calendar(firstweekday=6)
        for wk in cal.monthdayscalendar(year, month):
            r = []
            for i, day in enumerate(wk):
                if not day:
                    r.append(Cell('', bfid=d.bf(b=ln, l=ln if i else None))); continue
                col = '#B42318' if i == 0 else ('#1864AB' if i == 6 else C['ink'])
                mk = marks.get(day)
                txt = f'{{b:{col[1:]}:{day}}}' + (f'↵{{c:{C["accent"][1:]}:{mk}}}' if mk else '')
                r.append(Cell(txt, bfid=d.bf(b=ln, l=ln if i else None, fill=C['tint'] if mk else None), align='LEFT', va='TOP', size=size - 0.4, color=C['text'],
                              line=125, margin=(1.2, 0.8, 0.8, 0.5), font=F['body'], word=True))
            rows.append(r)
        self._obj(d.table(cols, rows, heights=[5.8] + [row_h] * (len(rows) - 1), grid=False), prev=0.6, nxt=1.0)

    def qr(self, url, title='', text='', w=24.0):
        """QR 코드 + 안내 글. 인쇄물에서 누리집·설문으로 이을 때."""
        d, C, F = self.D, self.C, self.F
        img = self.A.qr(url, w)
        ps = []
        if title:
            ps.append(d.p(title, pp=d.pp(align='LEFT', line=128, nxt=0.8, keep_word=True), size=self.Z['body'] + 1.0, bold=True, color=C['ink'], font=F['head']))
        if text:
            ps.append(d.p(text, pp=d.pp(align='LEFT', line=142, keep_word=True), size=self.Z['table'], color=C['text'], font=F['body']))
        ps.append(d.p('', pp=d.pp(align='LEFT', line=130, prev=0.8), size=self.Z['table'] - 0.6,
                      extra_runs=d.link_runs(url, url, size=self.Z['table'] - 0.6, color=C['muted'])))      # 누르면 열리는 주소(하이퍼링크)
        t = d.table([w + 2.0, self.W - w - 2.0], [[Cell([self._picp(img, w, w, align='LEFT', alt='QR 코드입니다.')], va='CENTER', margin=(0, 0, 0, 0)),
                                                   Cell(ps, va='CENTER', margin=(3.0, 1.0, 0.5, 0.5))]], heights=[w], grid=False)
        self._obj(t, prev=1.0, nxt=1.0)

    def sign(self, org, date='', seal=False, size=None):
        """발신 명의(날짜 + 기관장). 가정통신문·공문 끝."""
        d, C, F = self.D, self.C, self.F
        if date:
            self.add(d.p(date, pp=d.pp(align='CENTER', line=150, prev=2.0), size=size or self.Z['body'] + 0.5, color=C['text'], font=F['body']))
        self.add(d.p(org, pp=d.pp(align='CENTER', line=140, prev=1.2, keep_word=True), size=(size or self.Z['body']) + 7.0, bold=True, color=C['ink'], font=F['display'],
                     spacing=8))
