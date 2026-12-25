# -*- coding: utf-8 -*-
"""예시 문서(사용자가 준 HWPX) 모양 그대로 새 내용을 짠다. 글꼴·크기·문단 모양·기호·표 모양·여백·머리말은 예시의 것을 쓴다.

    python3 tools/like.py 예시.hwpx --show                 # 예시의 문단 종류(제목, Ⅰ., □, ㅇ, -, 표, 붙임…)와 글꼴·크기
    python3 tools/like.py 예시.hwpx 내용.txt out.hwpx      # 예시 모양으로 새 문서

'작년 보고서 모양으로 올해 것', '우리 과 보고서는 늘 이 모양' 같은 요청에 쓴다. 이 스킬의 프리셋 디자인을 입히지 않는다.

내용.txt: 한 줄이 한 문단이다. 줄머리 기호로 예시의 같은 종류 문단을 찾아 그 모양을 쓴다.
    # 2026년 시민 독서 마라톤 결과 보고           제목(예시의 제목 문단)
    > 2026. 12. 4.(금) 평생학습과                  날짜·부서처럼 오른쪽에 붙는 줄(예시의 오른쪽 정렬 문단)
    Ⅰ. 추진 개요                                    장 제목(Ⅰ.)      1. 절 제목    가. 항 제목    1) 아래 항목
    □ (목적) 시민 독서 습관 만들기                  □ ㅇ(○) - · ※ 는 예시의 같은 기호 문단 모양
    | 구분 | 신청(명) | 참여(명) |                  표: 첫 줄이 머리 줄. 예시의 첫 표 모양(머리 칸 바탕, 선, 글자)을 쓴다
    | 1주차 | 380 | 341 |                          '계'·'합계' 줄은 예시 표의 합계 줄 모양
    붙임 1. 완주자 현황 1부.                         붙임
    (빈 줄)                                          예시의 빈 문단
    그 밖의 줄                                       예시의 본문 문단
- 굵은 이름표가 붙은 예시 문단('□ (목적) …'의 '(목적)'만 굵게)이면 새 글도 같은 자리에 같은 글자 모양이 들어간다.
- 예시에 없는 종류는 가까운 종류로 대신하고 알린다(예: 가. → 1. → Ⅰ.).
- 예시의 본문 글·표 글·미리 보기 글·쓰지 않는 그림은 새 문서에 남기지 않는다(머리말·꼬리말·쪽 번호·로고는 남긴다).
"""
import sys, re, zipfile, copy, random, io, os
from lxml import etree
import utf8io      # 윈도 기본 코드 페이지(cp949)에서도 다른 도구와 UTF-8로 주고받게

HP = '{http://www.hancom.co.kr/hwpml/2011/paragraph}'
HH = '{http://www.hancom.co.kr/hwpml/2011/head}'
HC = '{http://www.hancom.co.kr/hwpml/2011/core}'
TOTAL = {'계', '합계', '총계', '소계', '합'}
ROMAN = 'ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ'
KINDS = [
    ('h1', re.compile(r'^\s*[' + ROMAN + r']+\s*\.')),
    ('h2', re.compile(r'^\s*\d{1,2}\s*\.\s')),
    ('h3', re.compile(r'^\s*[가-하]\s*\.\s')),
    ('h4', re.compile(r'^\s*\d{1,2}\)\s')),
    ('b1', re.compile(r'^\s*[□■◆◇▣]')),
    ('b2', re.compile(r'^\s*[ㅇ○◦∘●]')),
    ('b3', re.compile(r'^\s*[-‐－]\s')),
    ('b4', re.compile(r'^\s*[·∙ㆍ•]\s?')),
    ('note', re.compile(r'^\s*[※＊*]')),
    ('att', re.compile(r'^\s*붙\s*임')),
]
FALLBACK = {'title': ['h1', 'h2', 'body'], 'meta': ['body', 'b1'], 'h1': ['h2', 'b1', 'body'], 'h2': ['h1', 'h3', 'b1', 'body'],
            'h3': ['h2', 'h1', 'b2', 'body'], 'h4': ['h3', 'h2', 'b3', 'body'], 'b1': ['body', 'h2', 'b2'], 'b2': ['b1', 'b3', 'body'],
            'b3': ['b2', 'b4', 'b1', 'body'], 'b4': ['b3', 'b2', 'body'], 'note': ['b3', 'body', 'b2'], 'att': ['note', 'body', 'b3'],
            'body': ['b1', 'b2', 'b3', 'h2'], 'blank': ['body']}
NAMES = {'title': '제목', 'meta': '날짜·부서 줄', 'h1': 'Ⅰ. 장 제목', 'h2': '1. 절 제목', 'h3': '가. 항 제목', 'h4': '1) 아래 항목',
         'b1': '□ 항목', 'b2': 'ㅇ 항목', 'b3': '- 항목', 'b4': '· 항목', 'note': '※ 참고', 'att': '붙임', 'body': '본문', 'blank': '빈 문단', 'table': '표'}
HEAD = re.compile(r'^(\s*(?:[' + ROMAN + r']+\s*\.|\d{1,2}\s*\.|[가-하]\s*\.|\d{1,2}\)|[□■◆◇▣ㅇ○◦∘●‐－·∙ㆍ•※＊*-]|붙\s*임(?:\s*\d+\.)?)\s*)?'
                  r'(\([^()]{1,14}\)\s*|[^:：()]{1,12}[:：]\s+)?(.*)$', re.S)



def _tx(t):
    """글 요소(hp:t)의 글. 안에 든 묶음 빈칸·탭은 빈칸, 줄 바꿈은 줄 바꿈으로(그 뒤 글까지)."""
    s = t.text or ''
    for ch in t:
        n = ch.tag.split('}')[-1] if isinstance(ch.tag, str) else ''
        s += ('\n' if n == 'lineBreak' else ' ' if n in ('nbSpace', 'fwSpace', 'tab') else '') + (ch.tail or '')
    return s

def lname(el):
    return etree.QName(el).localname if isinstance(el.tag, str) else ''


def ptext(p):
    out = ''
    for r in p.findall(HP + 'run'):
        for t in r.findall(HP + 't'):
            out += t.text or ''
            for ch in t: out += (' ' if lname(ch) in ('tab', 'nbSpace', 'fwSpace') else '') + (ch.tail or '')
    return out


def objs(p):
    return [x for r in p.findall(HP + 'run') for x in r if lname(x) not in ('t',)]


class Ref:
    def __init__(self, path):
        if path.lower().endswith('.hwp'):      # HWP 예시는 HWPX로 바꿔 읽는다
            import tempfile
            sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
            import hwp2hwpx
            try:
                path = hwp2hwpx.ensure_hwpx(path, tempfile.mkdtemp(prefix='gosu-hwp-'))
            except RuntimeError as e:
                sys.exit(str(e))
        self.path = path
        self.z = zipfile.ZipFile(path)
        self.header = etree.fromstring(self.z.read('Contents/header.xml'))
        self.secs = sorted(n for n in self.z.namelist() if re.match(r'Contents/section\d+\.xml', n))
        self.root = etree.fromstring(self.z.read(self.secs[0]))
        self.cp = {c.get('id'): c for c in self.header.iter(HH + 'charPr')}
        self.pp = {c.get('id'): c for c in self.header.iter(HH + 'paraPr')}
        self.fonts = {}
        for ff in self.header.iter(HH + 'fontface'):
            if ff.get('lang') == 'HANGUL':
                self.fonts = {f.get('id'): f.get('face') for f in ff.iter(HH + 'font')}
        self.tmpl, self.table, self.ctrls = {}, None, []
        self.classify()

    def size(self, p):
        r = [r for r in p.findall(HP + 'run') if ''.join(_tx(t) for t in r.findall(HP + 't')).strip()]
        if not r: return 0
        c = self.cp.get(r[0].get('charPrIDRef'))
        return int(c.get('height', '1000')) / 100 if c is not None else 10

    def font(self, p):
        r = [r for r in p.findall(HP + 'run') if ''.join(_tx(t) for t in r.findall(HP + 't')).strip()] or p.findall(HP + 'run')
        if not r: return ''
        c = self.cp.get(r[0].get('charPrIDRef'))
        fr = c.find(HH + 'fontRef') if c is not None else None
        return self.fonts.get(fr.get('hangul'), '') if fr is not None else ''

    def align(self, p):
        pp = self.pp.get(p.get('paraPrIDRef'))
        a = pp.find(HH + 'align') if pp is not None else None
        if a is None and pp is not None:
            a = next(pp.iter(HH + 'align'), None)
        return a.get('horizontal', 'JUSTIFY') if a is not None else 'JUSTIFY'

    def classify(self):
        paras = [p for p in self.root if lname(p) == 'p']
        self.paras = paras
        texts = [(p, ptext(p).strip()) for p in paras]
        first_text = [p for p, t in texts if t][:3]
        big = max(first_text, key=self.size) if first_text else None
        counts, prev = {}, None
        for p, t in texts:
            for o in objs(p):
                if lname(o) in ('secPr',) or (lname(o) == 'ctrl' and any(lname(c) in ('colPr', 'header', 'footer', 'pageNum', 'pageHiding', 'newNum') for c in o)):
                    self.ctrls.append(o)
            if any(lname(o) == 'tbl' for o in objs(p)):
                if self.table is None: self.table = p
                continue
            if any(lname(o) in ('pic', 'container', 'rect', 'ellipse', 'line', 'polygon', 'equation', 'ole') for o in objs(p)):
                continue
            raw = ptext(p)
            if not t: k = 'blank'
            elif prev == 'att' and raw[:1].isspace(): k = 'att'      # 붙임 둘째 줄(앞을 띄운 '2. …')
            elif p is big and self.size(p) >= max(self.size(q) for q in first_text): k = 'title'
            elif self.align(p) == 'RIGHT' and len(t) <= 60: k = 'meta'
            else:
                k = next((k for k, rx in KINDS if rx.match(t)), 'body')
            counts.setdefault(k, []).append(p)
            prev = k
        for k, ps in counts.items():
            if k == 'blank':      # 가장 흔한 빈 문단 모양
                key = lambda q: (q.get('paraPrIDRef'), (q.find(HP + 'run').get('charPrIDRef') if q.find(HP + 'run') is not None else ''))
                tally = {}
                for q in ps: tally[key(q)] = tally.get(key(q), 0) + 1
                best = max(tally, key=tally.get)
                self.tmpl[k] = next(q for q in ps if key(q) == best)
            else:
                self.tmpl[k] = ps[0]
        self.count = {k: len(v) for k, v in counts.items()}

    def pick(self, kind, warn):
        if kind in self.tmpl: return self.tmpl[kind]
        for k in FALLBACK.get(kind, []):
            if k in self.tmpl:
                warn.add(f'예시에 {NAMES[kind]} 문단이 없어 {NAMES[k]} 모양으로 대신함')
                return self.tmpl[k]
        return next(iter(self.tmpl.values()))

    def show(self):
        print(f'예시: {os.path.basename(self.path)} (구역 {len(self.secs)}개, 문단 {len(self.paras)}개)')
        for k in ['title', 'meta', 'h1', 'h2', 'h3', 'h4', 'b1', 'b2', 'b3', 'b4', 'note', 'att', 'body', 'blank']:
            if k in self.tmpl:
                p = self.tmpl[k]
                print(f'  {NAMES[k]:<10} {self.count[k]:>3}개  {self.font(p) or "?"} {self.size(p):g}pt {self.align(p).lower():<8} 예: {ptext(p).strip()[:34]}')
        if self.table is not None:
            tbl = next(o for o in objs(self.table) if lname(o) == 'tbl')
            print(f'  {"표":<10}        {tbl.get("rowCnt")}×{tbl.get("colCnt")} 첫 표의 모양을 씀')
        print('내용 파일 줄머리: # 제목, > 날짜·부서 줄, Ⅰ. 1. 가. 1), □ ㅇ - · ※, | 표 |, 붙임, 빈 줄')


def part_cps(p):
    """문단의 (기호, 이름표, 나머지) 자리마다 글자 모양 번호."""
    runs = [(r.get('charPrIDRef'), ''.join(_tx(t) for t in r.findall(HP + 't'))) for r in p.findall(HP + 'run')]
    runs = [(c, s) for c, s in runs if s] or [(p.find(HP + 'run').get('charPrIDRef') if p.find(HP + 'run') is not None else '0', '')]
    text = ''.join(s for _, s in runs)
    m = HEAD.match(text)
    def cp_at(i):
        pos = 0
        for c, s in runs:
            if i < pos + len(s): return c
            pos += len(s)
        return runs[-1][0]
    a = len(m.group(1) or '')
    b = a + len(m.group(2) or '')
    rest = cp_at(b) if b < len(text) else runs[-1][0]
    return {'mark': cp_at(0) if m.group(1) else rest, 'label': cp_at(a) if m.group(2) else rest, 'rest': rest}


def make_para(tmpl, text):
    p = copy.deepcopy(tmpl)
    cps = part_cps(tmpl)
    for r in list(p):
        if lname(r) in ('run', 'linesegarray'): p.remove(r)
    m = HEAD.match(text)
    parts = [('mark', m.group(1) or ''), ('label', m.group(2) or ''), ('rest', m.group(3) or '')]
    merged = []
    for role, s in parts:
        if not s: continue
        c = cps[role]
        if merged and merged[-1][0] == c: merged[-1][1] += s
        else: merged.append([c, s])
    if not merged: merged = [[cps['rest'], '']]
    for c, s in merged:
        r = etree.SubElement(p, HP + 'run', charPrIDRef=c)
        t = etree.SubElement(r, HP + 't'); t.text = s
    p.set('pageBreak', '0'); p.set('columnBreak', '0')
    return p


def cell_set(tc, text):
    sl = tc.find(HP + 'subList')
    ps = sl.findall(HP + 'p')
    keep = ps[0]
    for q in ps[1:]: sl.remove(q)
    run = keep.find(HP + 'run')
    cp = run.get('charPrIDRef') if run is not None else '0'
    for r in list(keep):
        if lname(r) in ('run', 'linesegarray'): keep.remove(r)
    r = etree.SubElement(keep, HP + 'run', charPrIDRef=cp)
    t = etree.SubElement(r, HP + 't'); t.text = text


def make_table(tpara, rows):
    p = copy.deepcopy(tpara)
    for ls in p.findall(HP + 'linesegarray'): p.remove(ls)
    tbl = next(o for r in p.findall(HP + 'run') for o in r if lname(o) == 'tbl')
    for r in p.findall(HP + 'run'):
        for t in r.findall(HP + 't'): r.remove(t)
    trs = tbl.findall(HP + 'tr')
    def cells(tr): return tr.findall(HP + 'tc')
    plain = [tr for tr in trs if all(c.find(HP + 'cellSpan').get('colSpan') == '1' and c.find(HP + 'cellSpan').get('rowSpan') == '1' for c in cells(tr))] or trs
    head_tr = trs[0]
    body_trs = [tr for tr in plain if tr is not head_tr]
    first_txt = lambda tr: re.sub(r'\s', '', ''.join(ptext(q) for q in cells(tr)[0].iter(HP + 'p'))) if cells(tr) else ''
    tot_tr = next((tr for tr in trs[1:] if first_txt(tr) in TOTAL), None)
    body_tr = next((tr for tr in body_trs if tr is not tot_tr), body_trs[0] if body_trs else head_tr)
    n = max(len(r) for r in rows)
    W = int(tbl.find(HP + 'sz').get('width'))
    tw = [int(c.find(HP + 'cellSz').get('width')) for c in cells(body_tr)]
    if len(tw) == n: widths = tw
    else:
        lens = [max(len(r[c]) if c < len(r) else 0 for r in rows) for c in range(n)]
        wt = [min(max(L, 3), 24) for L in lens]
        widths = [int(W * w / sum(wt)) for w in wt]
        widths[-1] = W - sum(widths[:-1])
    for tr in trs: tbl.remove(tr)
    total_h = 0
    for ri, row in enumerate(rows):
        src = head_tr if ri == 0 else (tot_tr if (tot_tr is not None and row and re.sub(r'\s', '', row[0]) in TOTAL) else body_tr)
        stc = cells(src)
        tr = copy.deepcopy(src)
        for c in cells(tr): tr.remove(c)
        h = max(int(c.find(HP + 'cellSz').get('height', '0')) for c in stc)
        for ci in range(n):
            tc = copy.deepcopy(stc[min(ci, len(stc) - 1)])
            tc.find(HP + 'cellAddr').set('colAddr', str(ci)); tc.find(HP + 'cellAddr').set('rowAddr', str(ri))
            tc.find(HP + 'cellSpan').set('colSpan', '1'); tc.find(HP + 'cellSpan').set('rowSpan', '1')
            tc.find(HP + 'cellSz').set('width', str(widths[ci]))
            cell_set(tc, row[ci] if ci < len(row) else '')
            tr.append(tc)
        tbl.append(tr); total_h += h
    tbl.set('rowCnt', str(len(rows))); tbl.set('colCnt', str(n))
    tbl.set('id', str(random.randint(10 ** 8, 2 * 10 ** 9)))
    tbl.find(HP + 'sz').set('height', str(total_h))
    return p


def parse(lines):
    """내용 줄 → (종류, 글 또는 표 줄)."""
    out, tbl, prev = [], None, None
    for raw in lines:
        line = raw.rstrip('\n').rstrip()
        if line.startswith('|'):
            cells = [c.strip() for c in line.strip().strip('|').split('|')]
            if all(re.fullmatch(r':?-{2,}:?', c) for c in cells if c): continue
            if tbl is None: tbl = []; out.append(('table', tbl))
            tbl.append(cells); continue
        tbl = None
        if prev == 'att' and line[:1].isspace() and line.strip():
            out.append(('att', line)); continue      # 붙임 둘째 줄은 앞 칸을 그대로 둔다
        if not line.strip(): out.append(('blank', '')); prev = 'blank'; continue
        if line.startswith('# '): out.append(('title', line[2:].strip())); continue
        if line.startswith('> '): out.append(('meta', line[2:].strip())); continue
        s = line.strip()
        k = next((k for k, rx in KINDS if rx.match(s)), 'body')
        out.append((k, s)); prev = k
    return out


def build(ref_path, content_path, out_path):
    ref = Ref(ref_path)
    items = parse(open(content_path, encoding='utf8').read().split('\n'))
    warn = set()
    new = []
    for kind, val in items:
        if kind == 'table':
            if ref.table is None:
                warn.add('예시에 표가 없어 표를 본문 줄로 넣음')
                for row in val: new.append(make_para(ref.pick('body', warn), '  '.join(row)))
            else:
                new.append(make_table(ref.table, val))
        else:
            new.append(make_para(ref.pick(kind, warn), val))
    if not new: sys.exit('내용이 비었음')
    # 구역 설정(용지·여백·단)과 머리말·꼬리말·쪽 번호는 첫 문단 맨 앞 조각에 옮긴다
    first = new[0]
    if ref.ctrls:
        r0 = first.find(HP + 'run')
        holder = etree.Element(HP + 'run', charPrIDRef=r0.get('charPrIDRef') if r0 is not None else '0')
        for c in ref.ctrls: holder.append(copy.deepcopy(c))
        first.insert(0, holder)
        # 표만 있는 첫 문단이면 표 앞에 두어야 하므로 그대로 둔다(조각 차례: 설정 → 표)
    root = ref.root
    for p in [p for p in root if lname(p) == 'p']: root.remove(p)
    for i, p in enumerate(new):
        p.set('id', str(2147483648 + i) if False else str(random.randint(10 ** 8, 2 * 10 ** 9)))
        root.append(p)
    body = etree.tostring(root, xml_declaration=True, encoding='UTF-8', standalone=True)
    # 쓰는 그림만 남긴다(본문에서 지운 그림은 꾸러미에서도 뺀다)
    used = set(re.findall(rb'binaryItemIDRef="([^"]+)"', body)) | set(re.findall(rb'binaryItemIDRef="([^"]+)"', ref.z.read('Contents/header.xml')))
    hpf = ref.z.read('Contents/content.hpf')
    hroot = etree.fromstring(hpf)
    title = next((v for k, v in items if k == 'title'), '')
    drop_files = set()
    for it in list(hroot.iter('{http://www.idpf.org/2007/opf/}item')):
        href = it.get('href', '')
        if href.startswith('BinData/') and it.get('id', '').encode() not in used:
            drop_files.add(href); it.getparent().remove(it)
    for t in hroot.iter('{http://www.idpf.org/2007/opf/}title'): t.text = title
    for m in hroot.iter('{http://www.idpf.org/2007/opf/}meta'):
        if m.get('name') in ('subject', 'description', 'keyword'): m.text = None
    gone = {n for n in ref.secs[1:]}
    for it in list(hroot.iter('{http://www.idpf.org/2007/opf/}item')):
        if it.get('href') in gone:
            iid = it.get('id'); it.getparent().remove(it)
            for ir in list(hroot.iter('{http://www.idpf.org/2007/opf/}itemref')):
                if ir.get('idref') == iid: ir.getparent().remove(ir)
    hpf = etree.tostring(hroot, xml_declaration=True, encoding='UTF-8', standalone=True)
    hdr = ref.z.read('Contents/header.xml')
    if gone: hdr = re.sub(rb'secCnt="\d+"', b'secCnt="1"', hdr, count=1)
    plain = '\n'.join(v if isinstance(v, str) else ' '.join(' '.join(r) for r in v) for k, v in items)[:1000]
    zout = zipfile.ZipFile(out_path, 'w')
    for info in ref.z.infolist():
        n = info.filename
        if n in drop_files: continue
        if n in ref.secs[1:]: continue      # 둘째 구역부터는 쓰지 않는다
        raw = ref.z.read(n)
        if n == ref.secs[0]: raw = body
        elif n == 'Contents/content.hpf': raw = hpf
        elif n == 'Contents/header.xml': raw = hdr
        elif n == 'Preview/PrvText.txt': raw = plain.encode('utf-16-le') if raw[:2] in (b'\xff\xfe',) or (len(raw) > 1 and raw[1:2] == b'\x00') else plain.encode('utf-8')
        elif n == 'Preview/PrvImage.png': raw = _blank_png()
        zi = zipfile.ZipInfo(n, date_time=info.date_time)
        zi.compress_type = zipfile.ZIP_STORED if n == 'mimetype' else zipfile.ZIP_DEFLATED
        zi.external_attr = info.external_attr
        zout.writestr(zi, raw)
    zout.close()
    if len(ref.secs) > 1:
        warn.add(f'예시에 구역이 {len(ref.secs)}개라 첫 구역 모양만 씀(나머지 구역 목록은 한글에서 확인)')
    print(f'{len(new)}문단(표 {sum(1 for k, _ in items if k == "table")}개) → {out_path}')
    try:      # 쪽 어림: 렌더러를 돌리기 전에 쪽수·채움을 본다(내용 양을 맞출 때 되풀이해 그리지 않아도 된다)
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import estimate
        H, pages, _k = estimate.estimate(out_path)
        print('  쪽 어림(±7%): ' + ', '.join(f'{i}쪽 {v / H:.0%}' for i, v in enumerate(pages, 1)))
    except Exception:
        pass
    for w in sorted(warn): print('  알림:', w)


def _blank_png():
    try:
        from PIL import Image
        b = io.BytesIO(); Image.new('RGB', (177, 250), 'white').save(b, 'PNG'); return b.getvalue()
    except Exception:
        return b''


if __name__ == '__main__':
    utf8io.stdio()
    a = sys.argv[1:]
    if not a: sys.exit(__doc__)
    if '--show' in a:
        Ref([x for x in a if x != '--show'][0]).show()
    else:
        build(a[0], a[1], a[2])
