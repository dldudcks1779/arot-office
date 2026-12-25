# -*- coding: utf-8 -*-
"""받은 HWPX 양식에 내용을 채우거나, 있는 문서의 글 몇 곳만 고친다. 양식의 서식(글꼴, 표, 여백, 머리말)은 그대로 둔다.

    python3 tools/fill_form.py form.hwpx --map                     # 채울 자리 찾기: 이름 칸, 빈 줄이 있는 표, 안내문, 제목 문단, 표시
    python3 tools/fill_form.py form.hwpx --map --json > data.json  # 위 결과를 data.json 뼈대로
    python3 tools/fill_form.py form.hwpx out.hwpx data.json        # 채우기
    python3 tools/fill_form.py doc.hwpx out.hwpx --replace "안녕하십니가" "안녕하십니까" [--replace 전 후 …]   # 글 몇 곳만 고치기

data.json
{
  "replace": {"{{학교명}}": "한글초등학교"},          글 안의 표시를 찾아 바꾼다(글자 모양은 그 자리 그대로)
  "cells":   {"동아리명": "누리 코딩단"},              이름 칸을 찾아 그 오른쪽 칸을 채운다
  "below":   {"운영 목표": "첫 줄\\n둘째 줄"},         이름 칸을 찾아 그 아래 칸을 채운다
  "after":   {"1. 동아리 소개": "첫 문단\\n둘째 문단"},  표 밖의 제목 문단을 찾아 그 아래에 문단을 넣는다(바로 아래 빈 문단 자리에)
  "rows":    {"월|활동 내용|장소|참여 인원": [["3월", "…", "…", "18명"], …]},   머리 줄로 표를 찾아 빈 줄부터 채우고, 모자라면 줄을 늘린다
  "total":   {"합계": "1,200,000"},                    '합계' 줄의 마지막 칸(목록이면 이름 칸 뒤 칸들)을 채운다
  "drop":    ["※ 동아리를 만든"],                      이 글로 시작하는 문단을 지운다
  "drop_guides": true,                                 색 글씨(파랑·빨강 등) 안내문 문단을 모두 지운다
  "trim_rows": false                                   채우고 남은 빈 줄을 지운다(기본은 둔다)
}

- 여러 줄 값('\\n')은 줄마다 문단이 된다. 새 문단은 그 자리 문단의 문단 모양·글자 모양을 그대로 쓴다.
- 글 바꾸기는 글자 모양이 다른 조각에 걸쳐 있어도 조각을 나눈 채 바꾼다(앞 조각에 새 글, 뒤 조각에서 지운 만큼 뺌).
- 채운 문단의 줄 배치 정보는 지운다. 한글이 열 때 다시 계산한다.
- 못 찾은 항목은 끝에 알린다. 하나라도 있으면 종료 코드 1.
- HWP(5.0) 양식은 HWPX로 바꿔 채운다(tools/hwp2hwpx.py, python-hwpx). 결과는 HWPX다. 바꾸지 못하면 한글에서 HWPX로 저장해 달라고 한다.
"""
import sys, re, json, zipfile, copy, random
from lxml import etree
import utf8io      # 윈도 기본 코드 페이지(cp949)에서도 다른 도구와 UTF-8로 주고받게

HP = '{http://www.hancom.co.kr/hwpml/2011/paragraph}'
HH = '{http://www.hancom.co.kr/hwpml/2011/head}'
norm = lambda s: re.sub(r'\s', '', s or '')
TOTAL = {'계', '합계', '총계', '소계', '합'}
SPACE_TAGS = {'tab', 'fwSpace', 'nbSpace', 'lineBreak', 'hyphen'}


def lname(el):
    return etree.QName(el).localname if isinstance(el.tag, str) else ''


def flat(t):
    """글 요소 하나의 글. 안에 든 탭·묶음 빈칸·줄 바꿈은 빈칸으로 본다."""
    out = t.text or ''
    for ch in t:
        out += ' ' + (ch.tail or '')
    return out


def own_ts(p):
    """문단 바로 아래 run의 글 요소(칸 안 표·도형의 글은 뺀다)."""
    return [t for r in p.findall(HP + 'run') for t in r.findall(HP + 't')]


def ptext(p):
    return ''.join(flat(t) for t in own_ts(p))


def drop_lines(p):
    for ls in p.findall(HP + 'linesegarray'): p.remove(ls)


DATE = re.compile(r'(\d\.) (?=\d{1,2}\.(?:[\s(~)]|$|\d))')


def glue(text):
    """날짜('2026. 12. 31.', '2. 23.(화)')가 두 줄로 갈리지 않게 안의 빈칸을 묶음 빈칸으로."""
    return DATE.sub(lambda m: m.group(1) + chr(160), text)


def set_ptext(p, text):
    ts = own_ts(p)
    if not ts:
        runs = p.findall(HP + 'run')
        run = runs[0] if runs else etree.SubElement(p, HP + 'run', charPrIDRef='0')
        ts = [etree.SubElement(run, HP + 't')]
    for t in ts:
        for ch in list(t): t.remove(ch)
        t.text = ''
    parts = text.split(chr(160))      # 묶음 빈칸은 한글의 <hp:nbSpace/>로
    ts[0].text = parts[0]
    for part in parts[1:]:
        etree.SubElement(ts[0], HP + 'nbSpace').tail = part
    drop_lines(p)


# ---------- 글 바꾸기: 글자 모양 조각을 지킨다 ----------
def _segments(p):
    """문단의 글을 조각 목록으로: (글 요소, 종류, 자식) — 종류 text/tail/elem. elem은 빈칸 한 자로 센다."""
    seg = []
    for t in own_ts(p):
        seg.append([t, 'text', None, t.text or ''])
        for ch in t:
            seg.append([t, 'elem', ch, ' '])
            seg.append([t, 'tail', ch, ch.tail or ''])
    return seg


def replace_in_para(p, old, new):
    """문단 안의 old를 모두 new로. 새 글은 바뀔 글이 시작하는 조각(글자 모양)에 들어간다. 바꾼 횟수를 돌려준다."""
    n, start = 0, 0
    while old:
        seg = _segments(p)
        whole = ''.join(s[3] for s in seg)
        i = whole.find(old, start)
        if i < 0: return n
        j = i + len(old)
        pos, placed, rm = 0, False, []
        for t, kind, ch, s in seg:
            a, b = pos, pos + len(s); pos = b
            if b <= i or a >= j: continue
            lo, hi = max(i, a) - a, min(j, b) - a
            if kind == 'elem':      # 바뀔 글 안의 탭·묶음 빈칸은 지운다
                rm.append((t, ch)); continue
            ns = s[:lo] + ('' if placed else new) + s[hi:]
            placed = True
            if kind == 'text': t.text = ns
            else: ch.tail = ns
        if not placed and rm:
            rm[0][1].tail = new + (rm[0][1].tail or '')
        for t, ch in rm:
            prev = ch.getprevious()
            if prev is not None: prev.tail = (prev.tail or '') + (ch.tail or '')
            else: t.text = (t.text or '') + (ch.tail or '')
            t.remove(ch)
        n += 1
        drop_lines(p)
        start = i + len(new)
    return n


# ---------- 칸 ----------
def cell_paras(tc):
    sl = tc.find(HP + 'subList')
    return sl.findall(HP + 'p') if sl is not None else []


def cell_text(tc):
    return norm(cell_raw(tc))


def cell_raw(tc):
    return ' '.join(ptext(p).strip() for p in cell_paras(tc)).strip()


UNITS = ('명', '원', '개', '%', '회', '건', '시간', '천 원', '천원', '만 원', '권')


def put_lines(ps, lines):
    """문단 목록 ps 자리에 lines를 넣는다. 모자라면 마지막 문단을 복제해 잇는다(같은 모양), 남으면 뒤 문단을 지운다."""
    if not ps: return False
    last = ps[-1]
    lines = [glue(str(x)) for x in lines]
    for i, line in enumerate(lines):
        if i < len(ps): set_ptext(ps[i], line)
        else:
            q = copy.deepcopy(ps[-1]); set_ptext(q, line)
            last.addnext(q); last = q
    for p in ps[max(len(lines), 1):]:
        if p.getparent() is not None: p.getparent().remove(p)
    return True


def fill_cell(tc, value):
    return put_lines(cell_paras(tc), str(value).split('\n'))


def grid_of(tbl):
    grid = {}
    for tr in tbl.findall(HP + 'tr'):
        for tc in tr.findall(HP + 'tc'):
            a = tc.find(HP + 'cellAddr'); s = tc.find(HP + 'cellSpan')
            grid[(int(a.get('rowAddr')), int(a.get('colAddr')))] = (tc, int(s.get('rowSpan')), int(s.get('colSpan')))
    return grid


def row_texts(tr):
    return [cell_text(tc) for tc in tr.findall(HP + 'tc')]


def fill_rows(tbl, data, trim):
    """머리 줄 아래 빈 줄부터 채우고, 모자라면 마지막 빈 줄(없으면 마지막 몸 줄)을 복제해 늘린다."""
    trs = tbl.findall(HP + 'tr')
    head = 1
    body = trs[head:]
    tot = [tr for tr in body if row_texts(tr) and row_texts(tr)[0] in TOTAL]
    body = [tr for tr in body if tr not in tot]
    for tr in body:
        for tc in tr.findall(HP + 'tc'):
            if int(tc.find(HP + 'cellSpan').get('rowSpan')) > 1:
                return '몸 줄에 세로로 합친 칸이 있어 줄을 늘리지 못함'
    empty = [tr for tr in body if not any(row_texts(tr))]
    tmpl = empty[-1] if empty else (body[-1] if body else None)
    if tmpl is None: return '채울 몸 줄이 없음'
    slots = list(empty)
    anchor = tmpl
    while len(slots) < len(data):
        q = copy.deepcopy(tmpl)
        for tc in q.findall(HP + 'tc'): put_lines(cell_paras(tc), [''])
        anchor.addnext(q); anchor = q; slots.append(q)
    for tr, vals in zip(slots, data):
        tcs = tr.findall(HP + 'tc')
        for tc, v in zip(tcs, vals): fill_cell(tc, '' if v is None else v)
    if trim:
        for tr in slots[len(data):]: tbl.remove(tr)
    # 줄 번호·줄 수·표 높이를 다시 매긴다
    trs = tbl.findall(HP + 'tr')
    for r, tr in enumerate(trs):
        for tc in tr.findall(HP + 'tc'): tc.find(HP + 'cellAddr').set('rowAddr', str(r))
    tbl.set('rowCnt', str(len(trs)))
    h = sum(max(int(tc.find(HP + 'cellSz').get('height', '0')) for tc in tr.findall(HP + 'tc')) for tr in trs)
    sz = tbl.find(HP + 'sz')
    if sz is not None and h > int(sz.get('height', '0')): sz.set('height', str(h))
    return None


# ---------- 표 밖 문단 ----------
def top_paras(root):
    """본문 바로 아래 문단(표 칸·글상자 안 문단은 뺀다)."""
    return [p for p in root if lname(p) == 'p']


def has_obj(p):
    return any(lname(x) in ('tbl', 'pic', 'container', 'rect', 'ellipse', 'line', 'polygon', 'secPr', 'ctrl') for r in p.findall(HP + 'run') for x in r)


def colors_of(header):
    """글자 모양 번호 → 글자 색."""
    out = {}
    if header is None: return out
    for cp in header.iter(HH + 'charPr'):
        out[cp.get('id')] = (cp.get('textColor') or '#000000').upper()
    return out


def is_colored(c):
    c = c.lstrip('#')
    if len(c) != 6: return False
    r, g, b = int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16)
    return max(r, g, b) - min(r, g, b) > 60


def is_guide(p, colors):
    runs = [r for r in p.findall(HP + 'run') if ''.join(flat(t) for t in r.findall(HP + 't')).strip()]
    return bool(runs) and all(is_colored(colors.get(r.get('charPrIDRef'), '#000000')) for r in runs)


def body_template(paras):
    """본문 문단 모양: 글이 긴 문단에서 가장 흔한 (문단 모양, 글자 모양)."""
    cnt = {}
    for p in paras:
        if len(ptext(p).strip()) >= 20 and not has_obj(p):
            r = p.find(HP + 'run')
            k = (p.get('paraPrIDRef'), r.get('charPrIDRef') if r is not None else '0')
            cnt[k] = cnt.get(k, 0) + 1
    return max(cnt, key=cnt.get) if cnt else None


def insert_after(root, anchor_text, value, colors, sink):
    paras = top_paras(root)
    idx = [i for i, p in enumerate(paras) if norm(ptext(p)) == norm(anchor_text) and not has_obj(p)]
    if not idx: return False
    i = idx[0]
    lines = str(value).split('\n')
    # 바로 아래(안내문은 건너뜀) 빈 문단이 있으면 그 자리와 모양을 쓴다
    j, slot = i + 1, None
    while j < len(paras) and j <= i + 3:
        q = paras[j]
        if has_obj(q): break
        if is_guide(q, colors) or ptext(q).strip().startswith('※'):
            j += 1; continue
        if not ptext(q).strip(): slot = q
        break
    if slot is None:
        slot = copy.deepcopy(paras[i])
        bt = body_template(paras)
        if bt:
            slot.set('paraPrIDRef', bt[0])
            for r in slot.findall(HP + 'run'): r.set('charPrIDRef', bt[1])
        paras[i].addnext(slot)
    put_lines([slot], lines)
    return True


# ---------- 자리 찾기(--map) ----------
MARK = re.compile(r'(\{\{[^}]+\}\}|○+(?=[가-힣])|○{2,}|◯{2,}|＿{2,}|_{3,}|\(\s{3,}\)|\[\s*\]|\d{2,4}\.\s{2,}\.\s{2,}\.|20\s+\.\s+\.)')


def map_form(path, as_json):
    z = zipfile.ZipFile(path)
    header = etree.fromstring(z.read('Contents/header.xml')) if 'Contents/header.xml' in z.namelist() else None
    colors = colors_of(header)
    sk = {'cells': {}, 'below': {}, 'rows': {}, 'total': {}, 'after': {}, 'replace': {}, 'drop_guides': False}
    notes = []
    for name in sorted(n for n in z.namelist() if re.match(r'Contents/section\d+\.xml', n)):
        root = etree.fromstring(z.read(name))
        for tbl in root.iter(HP + 'tbl'):
            grid = grid_of(tbl)
            trs = tbl.findall(HP + 'tr')
            if not trs: continue
            head = row_texts(trs[0])
            empty_rows = [tr for tr in trs[1:] if not any(row_texts(tr))]
            if len(empty_rows) >= 1 and all(head) and len(head) >= 2:
                key = '|'.join(cell_raw(tc) for tc in trs[0].findall(HP + 'tc'))
                sk['rows'][key] = [['' for _ in head]]
                notes.append(f'표(빈 줄 {len(empty_rows)}개): {key} → rows')
                for tr in trs[1:]:
                    rt = row_texts(tr)
                    if rt and rt[0] in TOTAL:
                        lab = cell_raw(tr.findall(HP + 'tc')[0])
                        sk['total'][lab] = ''; notes.append(f'  합계 줄: {lab} → total')
                continue
            for (r, c), (tc, rs, cs) in grid.items():
                lab = cell_raw(tc)
                if not lab or MARK.search(lab) or len(norm(lab)) > 14 or norm(lab) in UNITS: continue
                right = grid.get((r, c + cs)); down = grid.get((r + rs, c))
                if right and not cell_text(right[0]) or (right and cell_raw(right[0]) in UNITS):
                    sk['cells'][lab] = ''; notes.append(f'이름 칸: {lab} → cells(오른쪽 칸)')
                elif down and not cell_text(down[0]) and not right:
                    sk['below'][lab] = ''; notes.append(f'이름 칸: {lab} → below(아래 칸)')
        paras = top_paras(root)
        for i, p in enumerate(paras):
            t = ptext(p).strip()
            if not t: continue
            if is_guide(p, colors):
                sk['drop_guides'] = True; notes.append(f'안내문(색 글씨): {t[:40]}… → drop_guides')
                continue
            for m in MARK.finditer(t):
                sk['replace'][m.group(0)] = ''; notes.append(f'표시: {m.group(0)} ({t[:30]}) → replace')
            nxt = paras[i + 1:i + 4]
            if len(t) <= 30 and re.match(r'^([0-9]+\.|[가-하]\.|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\.|□|■|◆|▶)', t):
                for q in nxt:
                    if has_obj(q): break
                    if is_guide(q, colors) or ptext(q).strip().startswith('※'): continue
                    if not ptext(q).strip():
                        sk['after'][t] = ''; notes.append(f'제목 문단: {t} → after(아래 빈 문단에 내용)')
                    break
    sk = {k: v for k, v in sk.items() if v}
    if as_json: print(json.dumps(sk, ensure_ascii=False, indent=2))
    else:
        print('\n'.join(notes) or '찾은 자리 없음')
        print('\n뼈대(--json으로 data.json, 쓰지 않을 항목은 지우거나 빈 값으로 둔다):'); print(json.dumps(sk, ensure_ascii=False, indent=2))


# ---------- 채우기 ----------
def _hwpx(path):
    """받은 양식이 HWP(5.0)면 HWPX로 바꿔 쓴다(tools/hwp2hwpx.py)."""
    if not path.lower().endswith('.hwp'): return path
    import tempfile, os
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import hwp2hwpx
    try:
        out = hwp2hwpx.ensure_hwpx(path, tempfile.mkdtemp(prefix='gosu-hwp-'))
    except RuntimeError as e:
        sys.exit(str(e))
    print(f'  HWP 양식을 HWPX로 바꿔 씀: {os.path.basename(path)}', file=sys.stderr)
    return out


def main():
    a = sys.argv[1:]
    if '--map' in a:
        map_form(_hwpx([x for x in a if not x.startswith('--')][0]), '--json' in a); return
    reps = []
    while '--replace' in a:
        k = a.index('--replace'); reps.append((a[k + 1], a[k + 2])); del a[k:k + 3]
    src, out = _hwpx(a[0]), a[1]
    if out.lower().endswith('.hwp'): out = out[:-4] + '.hwpx'      # 결과는 HWPX로 저장한다(한글에서 열어 HWP로 다시 저장)
    data = json.load(open(a[2], encoding='utf8')) if len(a) > 2 else {}
    rep = dict(data.get('replace', {})); rep.update(dict(reps))
    cells, below, after = data.get('cells', {}), data.get('below', {}), data.get('after', {})
    rows, total = data.get('rows', {}), data.get('total', {})
    drop, guides, trim = data.get('drop', []), data.get('drop_guides', False), data.get('trim_rows', False)
    keep = lambda d: {k: v for k, v in d.items() if v not in ('', None, [], [['']])}      # --map 뼈대에서 비워 둔 항목은 건너뛴다
    cells, below, after, rows, total = keep(cells), keep(below), keep(after), keep(rows), keep(total)
    rep = {k: v for k, v in rep.items() if k}
    done, problems, dropped = {}, [], []
    zin = zipfile.ZipFile(src)
    header = etree.fromstring(zin.read('Contents/header.xml')) if 'Contents/header.xml' in zin.namelist() else None
    colors = colors_of(header)
    zout = zipfile.ZipFile(out, 'w')
    for info in zin.infolist():
        raw = zin.read(info.filename)
        if re.match(r'Contents/section\d+\.xml', info.filename):
            root = etree.fromstring(raw)
            # 1) 글 안의 표시 바꾸기(글자 모양 조각을 지킨다)
            for p in root.iter(HP + 'p'):
                if not own_ts(p): continue
                for k, v in rep.items():
                    if k in ptext(p):
                        n = replace_in_para(p, k, v)
                        if n: done[k] = done.get(k, 0) + n
            # 2) 표: 머리 줄로 찾아 줄 채우기, 합계 줄
            for tbl in list(root.iter(HP + 'tbl')):
                trs = tbl.findall(HP + 'tr')
                if not trs: continue
                head = row_texts(trs[0])
                for k, v in rows.items():
                    ks = [norm(x) for x in k.split('|')]
                    if head[:len(ks)] == ks and '줄:' + k not in done:
                        err = fill_rows(tbl, v, trim)
                        if err: problems.append(f'{k}: {err}')
                        else: done['줄:' + k] = len(v)
                for tr in tbl.findall(HP + 'tr'):
                    tcs = tr.findall(HP + 'tc')
                    if not tcs: continue
                    lab = cell_text(tcs[0])
                    for k, v in total.items():
                        if lab == norm(k) and len(tcs) > 1:
                            vals = v if isinstance(v, list) else [v]
                            targets = tcs[1:] if isinstance(v, list) else [tcs[-1]]
                            for tc, x in zip(targets, vals): fill_cell(tc, x)
                            done['합계:' + k] = 1
            # 3) 이름 칸 옆·아래 칸 채우기
            for tbl in root.iter(HP + 'tbl'):
                grid = grid_of(tbl)
                for (r, c), (tc, rs, cs) in list(grid.items()):
                    label = cell_text(tc)
                    for k, v in cells.items():
                        if label == norm(k) and (r, c + cs) in grid:
                            tgt = grid[(r, c + cs)][0]; unit = cell_raw(tgt)
                            if unit in UNITS and not str(v).rstrip().endswith(unit.replace(' ', '')) and not str(v).rstrip().endswith(unit):
                                v = f'{v}{unit}'      # '명'·'원'처럼 단위만 적힌 칸은 값 뒤에 단위를 남긴다
                            if not fill_cell(tgt, v): continue
                            done['칸:' + k] = done.get('칸:' + k, 0) + 1
                    for k, v in below.items():
                        if label == norm(k) and (r + rs, c) in grid and fill_cell(grid[(r + rs, c)][0], v):
                            done['아래:' + k] = done.get('아래:' + k, 0) + 1
            # 4) 제목 문단 아래에 내용 넣기
            for k, v in after.items():
                if '뒤:' + k not in done and insert_after(root, k, v, colors, None):
                    done['뒤:' + k] = 1
            # 5) 안내문 지우기
            for p in list(root.iter(HP + 'p')):
                t = ptext(p).strip()
                if not t or has_obj(p): continue
                if (guides and is_guide(p, colors)) or any(t.startswith(d) for d in drop):
                    par = p.getparent()
                    if lname(par) == 'subList' and len(par.findall(HP + 'p')) == 1: set_ptext(p, '')
                    else: par.remove(p)
                    dropped.append(t[:30])
            head = re.match(rb'\s*<\?xml[^>]*\?>', raw)      # XML 선언은 받은 파일의 것을 그대로 둔다
            body = etree.tostring(root, encoding='UTF-8')
            body = body[body.index(b'?>') + 2:].lstrip() if body.startswith(b'<?xml') else body
            raw = (head.group(0) if head else b'<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>') + body
        zi = zipfile.ZipInfo(info.filename, date_time=info.date_time)
        zi.compress_type = zipfile.ZIP_STORED if info.filename == 'mimetype' else zipfile.ZIP_DEFLATED
        zi.external_attr = info.external_attr
        zout.writestr(zi, raw)
    zout.close()
    missing = ([k for k in rep if k not in done] + [k for k in cells if '칸:' + k not in done] + [k for k in below if '아래:' + k not in done]
               + [k for k in rows if '줄:' + k not in done] + [k for k in total if '합계:' + k not in done] + [k for k in after if '뒤:' + k not in done])
    for k, n in done.items(): print(f'  채움 {k} ({n})')
    for t in dropped: print(f'  지움 {t}')
    for t in problems: print(f'  문제 {t}')
    for k in missing: print(f'  못 찾음 {k}')
    print(f'채움 {len(done)}종, 지움 {len(dropped)}문단, 못 찾음 {len(missing)}종 → {out}')
    sys.exit(1 if missing or problems else 0)


if __name__ == '__main__':
    utf8io.stdio()
    main()
