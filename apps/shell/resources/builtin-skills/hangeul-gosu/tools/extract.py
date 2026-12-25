# -*- coding: utf-8 -*-
"""자료 읽기: 받은 자료에서 글과 표를 뽑는다. 계획서·보고서를 쓰기 전에 정책 문서, 다른 학교 보고서, 통계 엑셀,
회의록, 공문 첨부 압축 파일, 사진을 읽을 때 쓴다. 읽기만 하고 원본은 고치지 않는다.

    python3 tools/extract.py 자료.hwp                  # 화면에 글
    python3 tools/extract.py 자료.pdf -o 자료.txt
    python3 tools/extract.py 통계.xlsx --json           # 표를 JSON으로(문서 표에 그대로 옮기기)
    python3 tools/extract.py 통계.xlsx --sheet 2학기     # 시트 하나만
    python3 tools/extract.py 통계.xlsx --sheet 1학기 --range B2:F14   # 필요한 범위만(엑셀 칸 이름)
    python3 tools/extract.py 통계.xlsx --raw            # 엑셀 표시 형식 대신 저장된 값 그대로
    python3 tools/extract.py 폴더/ -o 모음.txt [-r]     # 폴더 안의 읽을 수 있는 파일을 차례로(-r: 하위 폴더까지)
    python3 tools/extract.py 첨부.zip                   # 압축 안의 파일을 차례로
    python3 tools/extract.py --formats                  # 읽는 형식 목록

- 표는 '▦ 칸 | 칸' 줄로 보인다(tools/dumptext.py와 같다). --json이면 표마다 행과 열이 그대로 나온다.
- 엑셀 수치는 엑셀 화면에 보이는 모양(소수 자리, 천 단위 쉼표, %, 날짜)으로 읽는다. 날짜는 공문서 표기 '2027. 3. 1.'로 쓴다.
- 엑셀·csv는 수치의 원자료다. 자료에 맞춰 표(필요한 범위만 --range), 그래프, 핵심 숫자 문장 가운데 고르거나 섞는다
  (rules/content.md '엑셀·csv 자료 쓰기'). 파이썬: from extract import data; d = data('통계.xlsx', sheet='월별', rng='A1:C13') 뒤
  표 b.table(None, d.header, d.body), 그래프 b.linechart(d.labels, [d.nums('2026')]), 문장 d.total('대출'), d.change('대출').
  JSON 설계서는 {"$data": "통계.xlsx", "get": "nums", "col": "2026"}처럼 값을 파일에서 바로 가져온다(docs/spec.md).
  값만 한글의 일반 표·도형으로 들어가므로 한글에서 고치기 쉽다(엑셀 수식은 따라오지 않는다).
- 그림 파일은 크기, 찍은 날, 찍은 곳(GPS) 정보가 남아 있는지를 알려 준다. 그림 속 글자는 AI가 그림을 직접 보고 읽는 쪽이
  정확하다. tesseract와 한국어 데이터(kor)가 깔려 있으면 글자 인식(OCR) 결과도 붙인다(틀릴 수 있으니 원본과 대조).
- 한셀(.cell)·한쇼(.show)는 형식 설명이 공개되지 않아 읽지 않는다: 한셀·한쇼에서 xlsx·pptx로 저장해서 쓴다.
- 옛 형식(doc, xls, ppt)은 리브레오피스(soffice)가 있으면 바꿔서 읽는다. xls는 xlrd가 있으면 그것으로 읽는다.
- 이 도구는 읽기만 한다. HWP 양식을 채울 때는 tools/fill_form.py에 .hwp를 그대로 준다(HWPX로 바꿔 채운다).
"""
import sys, os, re, io, csv, json, zlib, struct, shutil, zipfile, tempfile, subprocess, datetime, pathlib
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
import utf8io      # 윈도 기본 코드 페이지(cp949)에서도 다른 도구와 UTF-8로 주고받게

HERE = os.path.dirname(os.path.abspath(__file__))
MAX_FILE = 300 * 1024 * 1024          # 이보다 큰 파일은 읽지 않는다
MAX_PART = 200 * 1024 * 1024          # 압축 형식(docx 등) 안의 한 부분이 풀렸을 때의 크기 한도
MAX_ROWS = 20000                      # 표 하나에서 글로 보여 줄 행 수
MAX_COLS = 300


class Result:
    def __init__(self, kind):
        self.kind, self.lines, self.tables, self.notes = kind, [], [], []

    def table(self, rows, name=''):
        rows = [[('' if c is None else str(c)) for c in r] for r in rows]
        while rows and not any(c.strip() for c in rows[-1]):
            rows.pop()
        w = max((len(r) for r in rows), default=0)
        while w and not any(len(r) >= w and r[w - 1].strip() for r in rows):
            w -= 1
        rows = [(r + [''] * w)[:w] for r in rows]
        self.tables.append({'name': name, 'rows': rows})
        if name:
            self.lines.append(f'---- {name} (행 {len(rows)}, 열 {w}) ----')
        shown = 0
        for r in rows:
            if not any(c.strip() for c in r):
                continue
            if shown >= MAX_ROWS:
                self.lines.append(f'… 그 밖에 {len(rows) - shown}행(--json으로 모두 볼 수 있음)')
                break
            self.lines.append('▦ ' + ' | '.join(c.replace('\n', ' ').strip() for c in r))
            shown += 1

    def text(self):
        t = '\n'.join(self.lines).strip()
        if self.notes:
            t += ('\n' if t else '') + '\n'.join(f'({n})' for n in self.notes)
        return t

    def as_dict(self, name):
        return {'file': name, 'kind': self.kind, 'text': '\n'.join(self.lines).strip(), 'tables': self.tables, 'notes': self.notes}


def _local(tag):
    return tag.rsplit('}', 1)[-1] if '}' in tag else tag


def _decode(raw):
    for enc in ('utf-8-sig', 'cp949'):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            pass
    return raw.decode('latin-1')


class Zip:
    """docx·xlsx·pptx·hwpx 같은 압축 형식을 크기 한도 안에서 연다."""
    def __init__(self, path):
        self.z = zipfile.ZipFile(path)
        self.names = set(self.z.namelist())

    def has(self, name):
        return name in self.names

    def read(self, name):
        info = self.z.getinfo(name)
        if info.file_size > MAX_PART:
            raise ValueError(f'{name} 부분이 너무 큽니다({info.file_size // 1048576}MB)')
        return self.z.read(name)

    def xml(self, name):
        return ET.fromstring(self.read(name))

    def rels(self, name):
        """name의 관계 파일에서 Id → 경로."""
        d, b = os.path.split(name)
        rp = f'{d}/_rels/{b}.rels' if d else f'_rels/{b}.rels'
        out = {}
        if not self.has(rp):
            return out
        for r in self.xml(rp):
            t = r.get('Target', '')
            if r.get('TargetMode') == 'External':
                continue
            out[r.get('Id')] = t.lstrip('/') if t.startswith('/') else os.path.normpath(os.path.join(d, t)).replace('\\', '/')
        return out


# ------------------------------------------------------------------ 한글
EXT8 = {1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23}      # 8글자(16바이트)를 차지하는 조판 부호
PARA_TEXT = 0x10 + 51


def read_hwp(path, opt):
    r = Result('한글 문서(HWP)')
    try:
        import olefile
    except ImportError:
        raise ValueError('olefile이 필요합니다: pip install olefile')
    if not olefile.isOleFile(path):
        conv = _soffice(path, 'txt:Text', r)
        if conv:
            r.lines.append(_decode(open(conv, 'rb').read()))
            return r
        raise ValueError('한글 5.0(OLE) 파일이 아닙니다. 한글 97 이전 파일이면 한글에서 HWPX로 다시 저장하세요')
    ole = olefile.OleFileIO(path)
    head = ole.openstream('FileHeader').read()
    flags = struct.unpack('<I', head[36:40])[0]
    compressed, encrypted, distribute = bool(flags & 1), bool(flags & 2), bool(flags & 4)
    if encrypted:
        raise ValueError('암호가 걸린 문서입니다. 한글에서 암호를 풀고 다시 저장하세요')
    if distribute:
        raise ValueError('배포용 문서입니다(본문이 잠겨 있음). 한글에서 배포용 해제 후 다시 저장하세요')
    secs = sorted((e for e in ole.listdir() if len(e) == 2 and e[0] == 'BodyText' and e[1].startswith('Section')), key=lambda e: int(e[1][7:]))
    for e in secs:
        data = ole.openstream(e).read()
        if compressed:
            data = zlib.decompress(data, -15)
        i = 0
        while i + 4 <= len(data):
            h = struct.unpack('<I', data[i:i + 4])[0]
            tag, size = h & 0x3FF, (h >> 20) & 0xFFF
            i += 4
            if size == 0xFFF:
                size = struct.unpack('<I', data[i:i + 4])[0]
                i += 4
            body = data[i:i + size]
            i += size
            if tag != PARA_TEXT:
                continue
            chars, k, n = [], 0, len(body) // 2
            while k < n:
                c = struct.unpack('<H', body[2 * k:2 * k + 2])[0]
                if c in EXT8:
                    if c == 9:
                        chars.append('\t')
                    k += 8
                    continue
                if c in (10, 13):
                    chars.append('\n' if c == 10 else '')
                elif c in (24, 25, 26, 27, 28, 29, 30, 31):
                    chars.append(' ' if c in (30, 31) else '')
                elif c >= 32:
                    chars.append(chr(c))
                k += 1
            t = ''.join(chars).rstrip()
            t = t.encode('utf-16-le', 'surrogatepass').decode('utf-16-le', 'replace')      # 한자 확장 글자 같은 짝 글자를 합친다
            if t:
                r.lines.append(t)
    ole.close()
    r.notes.append('HWP는 문단 글만 읽습니다(표는 칸마다 한 줄). 표 모양까지 보려면 python3 tools/hwp2hwpx.py로 HWPX로 바꿔 다시 읽으세요')
    return r


def read_hwpx(path, opt):
    r = Result('한글 문서(HWPX)')
    r.lines.append(utf8io.run([sys.executable, os.path.join(HERE, 'dumptext.py'), path]).stdout.rstrip())
    z = Zip(path)
    secs = sorted((n for n in z.names if re.match(r'Contents/section\d+\.xml$', n)), key=lambda n: int(re.findall(r'\d+', n)[0]))
    k = 0
    for s in secs:
        for tbl in z.xml(s).iter():
            if _local(tbl.tag) != 'tbl':
                continue
            rows = []
            for tr in tbl:
                if _local(tr.tag) != 'tr':
                    continue
                rows.append([' '.join(''.join(t.itertext()) for t in tc.iter() if _local(t.tag) == 't').strip() for tc in tr if _local(tc.tag) == 'tc'])
            k += 1
            r.tables.append({'name': f'표 {k}', 'rows': rows})
    return r


# ------------------------------------------------------------------ PDF
def _has_ocr():
    if not shutil.which('tesseract'):
        return False
    try:
        out = utf8io.run(['tesseract', '--list-langs'], timeout=30).stdout
    except Exception:
        return False
    return 'kor' in out.split()


def _ocr(img_path):
    p = utf8io.run(['tesseract', img_path, 'stdout', '-l', 'kor+eng', '--psm', '3'], timeout=180)
    return re.sub(r'\n{3,}', '\n\n', p.stdout).strip()


def read_pdf(path, opt):
    r = Result('PDF')
    try:
        from pypdf import PdfReader
    except ImportError:
        p = utf8io.run(['pdftotext', '-enc', 'UTF-8', '-layout', path, '-'])
        if p.returncode:
            raise ValueError('pypdf나 pdftotext가 필요합니다: pip install pypdf')
        r.lines.append(p.stdout)
        return r
    rd = PdfReader(path)
    if rd.is_encrypted:
        try:
            rd.decrypt('')
        except Exception:
            raise ValueError('암호가 걸린 PDF입니다')
    empty = []
    for k, pg in enumerate(rd.pages, 1):
        t = (pg.extract_text() or '').strip()
        if not t:
            empty.append(k)
        r.lines.append(f'---- {k}쪽 ----\n{t}')
    if empty:
        can = not opt.get('no_ocr') and _has_ocr() and shutil.which('pdftoppm')
        if can:
            tmp = tempfile.mkdtemp()
            try:
                done = 0
                for k in empty[:30]:
                    subprocess.run(['pdftoppm', '-r', '200', '-f', str(k), '-l', str(k), '-png', path, os.path.join(tmp, 'p')], capture_output=True, timeout=180)
                    pngs = sorted(f for f in os.listdir(tmp) if f.endswith('.png'))
                    if not pngs:
                        continue
                    t = _ocr(os.path.join(tmp, pngs[-1]))
                    for f in pngs:
                        os.remove(os.path.join(tmp, f))
                    r.lines.append(f'---- {k}쪽(글자 인식) ----\n{t}')
                    done += 1
                r.notes.append(f'글이 없는 쪽 {len(empty)}개 가운데 {done}개를 글자 인식(OCR)으로 읽었습니다. 틀릴 수 있으니 수치·이름은 원본과 대조하세요')
            finally:
                shutil.rmtree(tmp, ignore_errors=True)
        elif len(empty) == len(rd.pages):
            r.notes.append('글이 없는 PDF입니다. 스캔본이면 글자 인식(OCR)이 필요합니다. AI에게 쪽 그림을 직접 보여 주거나 tesseract와 한국어 데이터(kor)를 설치하세요')
        else:
            r.notes.append(f'글이 없는 쪽 {len(empty)}개: 그림만 있거나 스캔한 쪽({", ".join(map(str, empty[:10]))}{"…" if len(empty) > 10 else ""})')
    return r


# ------------------------------------------------------------------ 워드(docx)
W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
MC_FALLBACK = '{http://schemas.openxmlformats.org/markup-compatibility/2006}Fallback'


def _walk(el, skip=(MC_FALLBACK,)):
    """대체 내용(mc:Fallback)은 같은 글이 두 번 나오므로 건너뛰며 차례로 돈다."""
    for c in el:
        if c.tag in skip:
            continue
        yield c
        yield from _walk(c, skip)


def _w_par_text(p):
    out = []
    for e in _walk(p):
        t = e.tag
        if t == W + 't':
            out.append(e.text or '')
        elif t == W + 'tab':
            out.append('\t')
        elif t in (W + 'br', W + 'cr'):
            out.append('\n')
        elif t == W + 'noBreakHyphen':
            out.append('-')
    return ''.join(out)


def _w_styles(z):
    names = {}
    if z.has('word/styles.xml'):
        for s in z.xml('word/styles.xml').iter(W + 'style'):
            n = s.find(W + 'name')
            names[s.get(W + 'styleId')] = (n.get(W + 'val') if n is not None else '') or ''
    return names


def _w_block(el, r, styles, depth=0):
    for c in el:
        if c.tag == W + 'p':
            t = _w_par_text(c).rstrip()
            ppr = c.find(W + 'pPr')
            pre = ''
            if ppr is not None:
                st = ppr.find(W + 'pStyle')
                name = styles.get(st.get(W + 'val'), st.get(W + 'val')) if st is not None else ''
                m = re.match(r'(?i)(heading|제목)\s*(\d)', name or '')
                if m and t:
                    pre = '#' * int(m.group(2)) + ' '
                elif t and (ppr.find(W + 'numPr') is not None or re.match(r'(?i)list|목록', name or '')):
                    pre = '- '
            if t:
                r.lines.append(pre + t)
        elif c.tag == W + 'tbl':
            rows = []
            for tr in c.findall(W + 'tr'):
                cells = []
                for tc in tr.findall(W + 'tc'):
                    cells.append(' '.join(_w_par_text(p).strip() for p in tc.iter(W + 'p')).strip())
                rows.append(cells)
            r.table(rows)
        elif c.tag in (W + 'sdt', W + 'sdtContent', W + 'customXml', W + 'ins'):
            _w_block(c, r, styles, depth + 1)


def read_docx(path, opt):
    r = Result('워드 문서(docx)')
    z = Zip(path)
    styles = _w_styles(z)
    body = z.xml('word/document.xml').find(W + 'body')
    _w_block(body, r, styles)
    for part, label in (('word/footnotes.xml', '각주'), ('word/endnotes.xml', '미주')):
        if z.has(part):
            notes = []
            for fn in z.xml(part).iter(W + 'footnote' if label == '각주' else W + 'endnote'):
                if fn.get(W + 'type') in ('separator', 'continuationSeparator'):
                    continue
                t = ' '.join(_w_par_text(p).strip() for p in fn.iter(W + 'p')).strip()
                if t:
                    notes.append(f'[{label} {fn.get(W + "id")}] {t}')
            if notes:
                r.lines.append(f'---- {label} ----')
                r.lines.extend(notes)
    return r


# ------------------------------------------------------------------ 엑셀(xlsx)
S = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
RID = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'
BUILTIN_FMT = {0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00',
               12: '# ?/?', 13: '# ??/??', 14: 'yyyy-mm-dd', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM',
               19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'yyyy-mm-dd h:mm', 37: '#,##0 ;(#,##0)',
               38: '#,##0 ;[Red](#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;[Red](#,##0.00)', 45: 'mm:ss',
               46: '[h]:mm:ss', 47: 'mmss.0', 48: '##0.0E+0', 49: '@'}
for _i in list(range(27, 37)) + list(range(50, 59)):       # 한국어 엑셀의 날짜 기본 형식
    BUILTIN_FMT[_i] = 'yyyy-mm-dd'


def _col_index(ref):
    n = 0
    for ch in re.match(r'[A-Z]+', ref).group(0):
        n = n * 26 + ord(ch) - 64
    return n - 1


def _date_str(serial, base1904, with_time):
    base = datetime.datetime(1904, 1, 1) if base1904 else datetime.datetime(1899, 12, 30)
    d = base + datetime.timedelta(days=serial)
    s = f'{d.year}. {d.month}. {d.day}.'
    if with_time and (d.hour or d.minute):
        s += f' {d.hour:02d}:{d.minute:02d}'
    return s


def num_text(v, code, base1904=False):
    """엑셀 표시 형식(code)대로 수치를 글자로 만든다. 모르는 형식이면 저장된 값을 반올림 없이 보인다."""
    try:
        f = float(v)
    except (TypeError, ValueError):
        return str(v)
    sec = (code or 'General').split(';')[0]
    clean = re.sub(r'"[^"]*"|\\.|_.|\*.|\[[^\]]*\]', '', sec)
    low = clean.lower()
    if low not in ('general', '@') and (re.search(r'[yd]', low) or (re.search(r'm', low) and not re.search(r'[0#?]', low) and 'h' not in low and 's' not in low)):
        return _date_str(f, base1904, 'h' in low)
    if low not in ('general', '@') and re.search(r'h', low) and ':' in low:
        t = datetime.timedelta(days=f)
        hh, mm = divmod(int(round(t.total_seconds() / 60)), 60)
        return f'{hh:02d}:{mm:02d}'
    if low in ('general', '@') or 'e' in low or '?' in low or not re.search(r'[0#]', low):
        if f.is_integer() and abs(f) < 1e15:
            return str(int(f))
        return f'{f:.10f}'.rstrip('0').rstrip('.')
    pct = '%' in clean
    if pct:
        f *= 100
    m = re.search(r'\.([0#]+)', clean)
    dec = len(m.group(1).rstrip('#')) if m else 0
    comma = bool(re.search(r'[#0],[#0]', clean))
    s = f'{f:,.{dec}f}' if comma else f'{f:.{dec}f}'
    if s.startswith('-') and float(s.replace(',', '')) == 0:
        s = s[1:]
    return s + ('%' if pct else '')


def read_xlsx(path, opt):
    r = Result('엑셀 통합 문서(xlsx)')
    z = Zip(path)
    wb = z.xml('xl/workbook.xml')
    pr = wb.find(S + 'workbookPr')
    base1904 = pr is not None and pr.get('date1904') in ('1', 'true')
    rels = z.rels('xl/workbook.xml')
    shared = []
    if z.has('xl/sharedStrings.xml'):
        for si in z.xml('xl/sharedStrings.xml').findall(S + 'si'):
            shared.append(''.join(t.text or '' for t in _walk(si, skip=(S + 'rPh', MC_FALLBACK)) if t.tag == S + 't'))
    fmts, xf_fmt = dict(BUILTIN_FMT), []
    if z.has('xl/styles.xml'):
        st = z.xml('xl/styles.xml')
        nf = st.find(S + 'numFmts')
        if nf is not None:
            for f in nf.findall(S + 'numFmt'):
                fmts[int(f.get('numFmtId'))] = f.get('formatCode')
        cx = st.find(S + 'cellXfs')
        if cx is not None:
            xf_fmt = [int(x.get('numFmtId', 0)) for x in cx.findall(S + 'xf')]
    want = opt.get('sheet')
    sheets = wb.find(S + 'sheets')
    found = False
    for k, sh in enumerate(sheets.findall(S + 'sheet') if sheets is not None else [], 1):
        name = sh.get('name')
        if want and want not in (name, str(k)):
            continue
        found = True
        part = rels.get(sh.get(RID))
        if not part or not z.has(part):
            r.notes.append(f'시트 "{name}"를 찾지 못했습니다')
            continue
        grid, maxr, maxc, formulas_wo_value = {}, 0, 0, 0
        root = z.xml(part)
        for row in root.iter(S + 'row'):
            ri = int(row.get('r', maxr + 1)) - 1
            ci_auto = 0
            for c in row.findall(S + 'c'):
                ref = c.get('r')
                ci = _col_index(ref) if ref else ci_auto
                ci_auto = ci + 1
                if ci >= MAX_COLS:
                    continue
                t, v = c.get('t'), c.find(S + 'v')
                val = None
                if t == 'inlineStr':
                    isn = c.find(S + 'is')
                    val = ''.join(x.text or '' for x in isn.iter(S + 't')) if isn is not None else ''
                elif v is None or v.text is None:
                    if c.find(S + 'f') is not None:
                        formulas_wo_value += 1
                    continue
                elif t == 's':
                    val = shared[int(v.text)] if v.text and int(v.text) < len(shared) else ''
                elif t == 'b':
                    val = 'TRUE' if v.text == '1' else 'FALSE'
                elif t in ('str', 'e'):
                    val = v.text or ''
                else:
                    if opt.get('raw'):
                        val = num_text(v.text, 'General')
                    else:
                        si = int(c.get('s', 0))
                        fid = xf_fmt[si] if si < len(xf_fmt) else 0
                        val = num_text(v.text, fmts.get(fid, 'General'), base1904)
                grid[(ri, ci)] = val
                maxr, maxc = max(maxr, ri + 1), max(maxc, ci + 1)
        rows = [[grid.get((i, j), '') for j in range(maxc)] for i in range(maxr)]
        label = f'시트: {name}' + (' (숨긴 시트)' if sh.get('state') in ('hidden', 'veryHidden') else '')
        r.table(rows, label)
        mc = root.find(S + 'mergeCells')
        if mc is not None and len(mc):
            r.notes.append(f'"{name}" 시트에 합친 칸 {len(mc)}곳: 합친 칸의 글은 첫 칸에만 있습니다')
        if formulas_wo_value:
            r.notes.append(f'"{name}" 시트에 계산값이 저장되지 않은 수식 {formulas_wo_value}칸: 엑셀에서 열어 저장한 뒤 다시 읽으세요')
    if want and not found:
        raise ValueError(f'시트 "{want}"가 없습니다')
    if not opt.get('raw'):
        r.notes.append('수치는 엑셀에 보이는 모양(소수 자리·쉼표·%)으로 읽었습니다. 저장된 값 그대로 보려면 --raw')
    return r


def read_xls(path, opt):
    try:
        import xlrd
    except ImportError:
        return _via_soffice(path, 'xlsx', read_xlsx, opt, '엑셀 97-2003(xls)')
    r = Result('엑셀 97-2003(xls)')
    try:
        bk = xlrd.open_workbook(path, formatting_info=True)
    except Exception:
        bk = xlrd.open_workbook(path)

    def fmt_of(c):
        try:
            return bk.format_map[bk.xf_list[c.xf_index].format_key].format_str
        except Exception:
            return 'General'
    for k, sh in enumerate(bk.sheets(), 1):
        if opt.get('sheet') and opt['sheet'] not in (sh.name, str(k)):
            continue
        rows = []
        for i in range(min(sh.nrows, MAX_ROWS * 2)):
            row = []
            for j in range(min(sh.ncols, MAX_COLS)):
                c = sh.cell(i, j)
                if c.ctype == xlrd.XL_CELL_DATE:
                    row.append(_date_str(c.value, bk.datemode == 1, False))
                elif c.ctype == xlrd.XL_CELL_NUMBER:
                    row.append(num_text(c.value, 'General' if opt.get('raw') else fmt_of(c), bk.datemode == 1))
                elif c.ctype == xlrd.XL_CELL_BOOLEAN:
                    row.append('TRUE' if c.value else 'FALSE')
                else:
                    row.append(str(c.value))
            rows.append(row)
        r.table(rows, f'시트: {sh.name}')
    if not opt.get('raw'):
        r.notes.append('수치는 엑셀에 보이는 모양(소수 자리·쉼표·%)으로 읽었습니다. 저장된 값 그대로 보려면 --raw')
    return r


# ------------------------------------------------------------------ 파워포인트(pptx)
A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'
P = '{http://schemas.openxmlformats.org/presentationml/2006/main}'


def _a_par(p):
    out = []
    for e in _walk(p):
        if e.tag == A + 't':
            out.append(e.text or '')
        elif e.tag == A + 'br':
            out.append('\n')
    return ''.join(out)


def _ppt_shape_text(el, r):
    for c in el:
        if c.tag == MC_FALLBACK:
            continue
        if c.tag == A + 'tbl':
            r.table([[' '.join(_a_par(p).strip() for p in tc.iter(A + 'p')).strip() for tc in tr.findall(A + 'tc')] for tr in c.findall(A + 'tr')])
            continue
        if c.tag == P + 'txBody' or c.tag == A + 'txBody':
            for p in c.findall(A + 'p'):
                t = _a_par(p).strip()
                if t:
                    r.lines.append(t)
            continue
        _ppt_shape_text(c, r)


def read_pptx(path, opt):
    r = Result('파워포인트(pptx)')
    z = Zip(path)
    rels = z.rels('ppt/presentation.xml')
    lst = z.xml('ppt/presentation.xml').find(P + 'sldIdLst')
    slides = [rels.get(s.get(RID)) for s in (lst.findall(P + 'sldId') if lst is not None else [])]
    for k, part in enumerate(slides, 1):
        if not part or not z.has(part):
            continue
        r.lines.append(f'---- 슬라이드 {k} ----')
        _ppt_shape_text(z.xml(part), r)
        for t in z.rels(part).values():
            if 'notesSlide' in t and z.has(t):
                body = []
                for sp in z.xml(t).iter(P + 'sp'):
                    ph = sp.find(f'.//{P}ph')
                    if ph is not None and ph.get('type') in ('sldImg', 'sldNum', 'hdr', 'ftr', 'dt'):
                        continue
                    for p in sp.iter(A + 'p'):
                        s = _a_par(p).strip()
                        if s and not re.match(r'^<[^<>]{1,20}>$', s):      # '<number>' 같은 자리 표시
                            body.append(s)
                if body:
                    r.lines.append('(발표자 노트) ' + ' '.join(body))
    return r


# ------------------------------------------------------------------ 오픈오피스(odt, ods, odp)
TX = '{urn:oasis:names:tc:opendocument:xmlns:text:1.0}'
TB = '{urn:oasis:names:tc:opendocument:xmlns:table:1.0}'
DR = '{urn:oasis:names:tc:opendocument:xmlns:drawing:1.0}'
OF = '{urn:oasis:names:tc:opendocument:xmlns:office:1.0}'
PR = '{urn:oasis:names:tc:opendocument:xmlns:presentation:1.0}'


def _odf_par(p):
    out = [p.text or '']
    for c in p:
        if c.tag == OF + 'annotation':
            pass
        elif c.tag == TX + 's':
            out.append(' ' * int(c.get(TX + 'c', 1)))
        elif c.tag == TX + 'tab':
            out.append('\t')
        elif c.tag == TX + 'line-break':
            out.append('\n')
        else:
            out.append(_odf_par(c))
        out.append(c.tail or '')
    return ''.join(out)


def _odf_block(el, r, pages):
    for c in el:
        if c.tag == TX + 'h':
            t = _odf_par(c).strip()
            if t:
                r.lines.append('#' * int(c.get(TX + 'outline-level', 1)) + ' ' + t)
        elif c.tag == TX + 'p':
            t = _odf_par(c).strip()
            if t:
                r.lines.append(t)
        elif c.tag == TX + 'list-item':
            before = len(r.lines)
            _odf_block(c, r, pages)
            if len(r.lines) > before:
                r.lines[before] = '- ' + r.lines[before]
        elif c.tag == TB + 'table':
            rows = []
            for tr in c.iter(TB + 'table-row'):
                rep_r = min(int(tr.get(TB + 'number-rows-repeated', 1)), 50)
                row = []
                for tc in tr:
                    if tc.tag not in (TB + 'table-cell', TB + 'covered-table-cell'):
                        continue
                    t = ' '.join(_odf_par(p).strip() for p in tc.iter(TX + 'p')).strip()
                    dv = tc.get(OF + 'date-value')
                    if dv and re.match(r'\d{4}-\d\d-\d\d', dv):
                        t = f'{int(dv[:4])}. {int(dv[5:7])}. {int(dv[8:10])}.'
                    rep = int(tc.get(TB + 'number-columns-repeated', 1))
                    row.extend([t] * (min(rep, MAX_COLS) if t else min(rep, 5)))
                    if len(row) >= MAX_COLS:
                        break
                if any(x for x in row):
                    rows.extend([row] * rep_r)
                if len(rows) > MAX_ROWS * 2:
                    break
            r.table(rows, c.get(TB + 'name', '') if pages is None else '')
        elif c.tag == DR + 'page':
            pages.append(1)
            r.lines.append(f'---- 슬라이드 {len(pages)} ----')
            _odf_block(c, r, pages)
        elif c.tag == OF + 'annotation':
            continue
        elif c.tag == PR + 'notes':
            sub = Result('')
            _odf_block(c, sub, [])
            body = [x for x in sub.lines if not re.match(r'^<[^<>]{1,20}>$', x)]
            if body:
                r.lines.append('(발표자 노트) ' + ' '.join(body))
        else:
            _odf_block(c, r, pages)


def read_odf(path, opt):
    ext = os.path.splitext(path)[1].lower()
    r = Result({'.odt': '오픈오피스 문서(odt)', '.ods': '오픈오피스 표(ods)', '.odp': '오픈오피스 발표(odp)'}.get(ext, 'ODF'))
    z = Zip(path)
    body = z.xml('content.xml').find(OF + 'body')
    _odf_block(body, r, None if ext == '.ods' else [])
    return r


# ------------------------------------------------------------------ 글 파일
def read_text(path, opt):
    ext = os.path.splitext(path)[1].lower()
    r = Result({'.md': '마크다운(md)', '.markdown': '마크다운(md)', '.json': 'JSON'}.get(ext, '글 파일(txt)'))
    t = _decode(open(path, 'rb').read())
    if ext == '.json':
        try:
            t = json.dumps(json.loads(t), ensure_ascii=False, indent=2)
        except ValueError:
            r.notes.append('JSON 형식이 맞지 않아 글 그대로 보였습니다')
    r.lines.append(t.replace('\r\n', '\n'))
    return r


def read_csv(path, opt):
    ext = os.path.splitext(path)[1].lower()
    r = Result('표 파일(tsv)' if ext == '.tsv' else '표 파일(csv)')
    raw = open(path, 'rb').read()
    t = _decode(raw)
    if ext == '.tsv':
        delim = '\t'
    else:
        try:
            delim = csv.Sniffer().sniff(t[:4096], delimiters=',;\t|').delimiter
        except csv.Error:
            delim = ','
    rows = list(csv.reader(io.StringIO(t), delimiter=delim))
    r.table(rows, os.path.basename(path))
    if raw[:3] != b'\xef\xbb\xbf':
        try:
            raw.decode('utf-8')
        except UnicodeDecodeError:
            r.notes.append('한국어 엑셀이 저장한 CP949(EUC-KR) 글자로 읽었습니다')
    return r


class _HTML(HTMLParser):
    BLOCK = {'p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'section', 'article', 'header', 'footer', 'blockquote', 'pre', 'dt', 'dd', 'caption'}

    def __init__(self, r):
        super().__init__(convert_charrefs=True)
        self.r, self.buf, self.skip, self.tables, self.title = r, [], 0, [], ''
        self.in_title = False

    def flush(self, pre=''):
        t = re.sub(r'[ \t\r\n]+', ' ', ''.join(self.buf)).strip()
        self.buf = []
        if t:
            if self.tables:
                self.tables[-1]['cell'].append(t)
            else:
                self.r.lines.append(pre + t)

    def handle_starttag(self, tag, attrs):
        if tag in ('script', 'style', 'noscript', 'template'):
            self.skip += 1
        elif tag == 'title':
            self.in_title = True
        elif tag == 'table':
            self.flush()
            self.tables.append({'rows': [], 'row': None, 'cell': []})
        elif tag == 'tr' and self.tables:
            self.tables[-1]['row'] = []
        elif tag in ('td', 'th') and self.tables:
            self.buf, self.tables[-1]['cell'] = [], []
        elif tag == 'br':
            self.buf.append('\n')
        elif tag in self.BLOCK:
            self.flush()

    def handle_endtag(self, tag):
        if tag in ('script', 'style', 'noscript', 'template'):
            self.skip = max(0, self.skip - 1)
        elif tag == 'title':
            self.in_title = False
        elif tag in ('td', 'th') and self.tables:
            self.flush()
            T = self.tables[-1]
            if T['row'] is None:
                T['row'] = []
            T['row'].append(' '.join(T['cell']))
            T['cell'] = []
        elif tag == 'tr' and self.tables:
            T = self.tables[-1]
            if T['row'] is not None:
                T['rows'].append(T['row'])
            T['row'] = None
        elif tag == 'table' and self.tables:
            T = self.tables.pop()
            if self.tables:
                self.tables[-1]['cell'].append(' / '.join(' | '.join(x) for x in T['rows']))
            else:
                self.r.table(T['rows'])
        elif tag in self.BLOCK:
            pre = '#' * int(tag[1]) + ' ' if re.match(r'h\d$', tag) else ('- ' if tag == 'li' else '')
            self.flush(pre)

    def handle_data(self, data):
        if self.skip:
            return
        if self.in_title:
            self.title += data
            return
        self.buf.append(data)


def read_html(path, opt):
    r = Result('웹 문서(html)')
    raw = open(path, 'rb').read()
    m = re.search(rb'charset=["\']?([A-Za-z0-9_-]+)', raw[:4096])
    enc = m.group(1).decode('ascii').lower() if m else None
    try:
        t = raw.decode(enc) if enc else _decode(raw)
    except (LookupError, UnicodeDecodeError):
        t = _decode(raw)
    h = _HTML(r)
    h.feed(t)
    h.flush()
    if h.title.strip():
        r.lines.insert(0, '# ' + h.title.strip())
    return r


RTF_SKIP = {'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'footer', 'headerl', 'headerr', 'footerl', 'footerr',
            'object', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'themedata', 'colorschememapping', 'datastore',
            'latentstyles', 'xmlnstbl', 'fldinst', 'filetbl', 'revtbl', 'pgdsctbl'}
RTF_CHAR = {'par': '\n', 'line': '\n', 'sect': '\n', 'page': '\n', 'tab': '\t', 'cell': ' | ', 'row': '\n', 'emdash': '-',
            'endash': '-', 'bullet': '·', 'lquote': "'", 'rquote': "'", 'ldblquote': '"', 'rdblquote': '"', '~': ' ', '_': '-'}


def read_rtf(path, opt):
    r = Result('서식 있는 글(rtf)')
    t = open(path, 'rb').read().decode('latin-1')
    m = re.search(r'\\ansicpg(\d+)', t)
    cp = f'cp{m.group(1)}' if m else 'cp949'
    try:
        ''.encode(cp)
    except LookupError:
        cp = 'cp949'
    tok = re.compile(r"\\([a-zA-Z]{1,32})(-?\d{1,10})? ?|\\'([0-9a-fA-F]{2})|\\([^a-zA-Z])|([{}])|[\r\n]+|([^\\{}\r\n]+)")
    stack, ignorable, uc, skip = [], False, 1, 0
    out, pend = [], bytearray()

    def flush_bytes():
        if pend:
            out.append(pend.decode(cp, errors='replace'))
            pend.clear()
    for mo in tok.finditer(t):
        word, arg, hexv, sym, brace, text = mo.groups()
        if hexv is None and pend:
            flush_bytes()
        if brace == '{':
            skip = 0
            stack.append((uc, ignorable))
        elif brace == '}':
            skip = 0
            uc, ignorable = stack.pop() if stack else (1, False)
        elif sym is not None:
            skip = 0
            if sym == '*':
                ignorable = True
            elif not ignorable and sym in RTF_CHAR:
                out.append(RTF_CHAR[sym])
            elif not ignorable and sym in '\\{}':
                out.append(sym)
        elif word is not None:
            skip = 0
            if word in RTF_SKIP:
                ignorable = True
            elif ignorable:
                pass
            elif word in RTF_CHAR:
                out.append(RTF_CHAR[word])
            elif word == 'uc':
                uc = int(arg or 1)
            elif word == 'u':
                c = int(arg or 0)
                out.append(chr(c + 65536 if c < 0 else c))
                skip = uc
        elif hexv is not None:
            if skip > 0:
                skip -= 1
            elif not ignorable:
                pend.append(int(hexv, 16))
        elif text is not None:
            if skip > 0:
                cut = min(skip, len(text))
                text, skip = text[cut:], skip - cut
            if not ignorable:
                out.append(text)
    flush_bytes()
    s = re.sub(r'[ \t]+\n', '\n', ''.join(out))
    r.lines.append(re.sub(r'\n{3,}', '\n\n', s).strip())
    return r


# ------------------------------------------------------------------ 그림
def image_info(path):
    """그림의 크기·찍은 날·위치 정보. (설명 줄 목록, 위치 정보가 있는가)"""
    from PIL import Image
    im = Image.open(path)
    lines = [f'크기 {im.width}×{im.height} 화소, 형식 {im.format}']
    frames = getattr(im, 'n_frames', 1)
    if frames > 1:
        lines.append(f'움직이는 그림 {frames}장(문서에는 첫 장만 들어감)')
    dpi = im.info.get('dpi')
    if dpi and dpi[0]:
        lines.append(f'해상도 {round(dpi[0])}dpi: 폭 {im.width / dpi[0] * 25.4:.0f}mm로 인쇄하면 제 해상도')
    gps = False
    try:
        ex = im.getexif()
    except Exception:
        ex = {}
    if ex:
        sub = ex.get_ifd(0x8769) if hasattr(ex, 'get_ifd') else {}
        when = sub.get(0x9003) or ex.get(0x0132)
        if when and re.match(r'\d{4}:\d\d:\d\d', str(when)):
            y, mo, d = str(when)[:10].split(':')
            lines.append(f'찍은 날 {int(y)}. {int(mo)}. {int(d)}.')
        cam = ' '.join(str(ex.get(k, '')).strip('\x00 ') for k in (0x010F, 0x0110)).strip()
        if cam:
            lines.append(f'찍은 기기 {cam}')
        if ex.get(0x0112, 1) not in (1, None):
            lines.append('방향 정보가 있어 문서에서 돌아가 보일 수 있음(엔진·images.py place로 넣으면 바로잡힘)')
        g = ex.get_ifd(0x8825) if hasattr(ex, 'get_ifd') else {}
        gps = bool(g) and any(k in g for k in (1, 2, 3, 4))
    if gps:
        lines.append('찍은 곳(GPS) 정보가 남아 있음(엔진·images.py place로 넣으면 지워짐)')
    return lines, gps


def read_image(path, opt):
    r = Result('그림')
    try:
        lines, gps = image_info(path)
    except Exception as e:
        if path.lower().endswith(('.heic', '.heif')):
            raise ValueError('아이폰 사진(HEIC)은 이 컴퓨터에서 열 수 없습니다. 사진 앱에서 JPG로 내보내거나, 아이폰 설정 > 카메라 > 포맷 > 높은 호환성으로 찍으세요')
        raise ValueError(f'그림을 열지 못했습니다: {e}')
    r.lines.extend(lines)
    if not opt.get('no_ocr') and _has_ocr():
        tmp = None
        src = path
        try:
            from PIL import Image
            im = Image.open(path)
            if im.format not in ('PNG', 'JPEG', 'TIFF', 'BMP'):
                tmp = tempfile.mktemp(suffix='.png')
                im.convert('RGB').save(tmp)
                src = tmp
            t = _ocr(src)
        finally:
            if tmp and os.path.exists(tmp):
                os.remove(tmp)
        if t:
            r.lines.append('---- 글자 인식(OCR) 결과: 틀릴 수 있으니 수치·이름은 그림과 대조 ----')
            r.lines.append(t)
        else:
            r.notes.append('그림에서 글자를 찾지 못했습니다')
    else:
        r.notes.append('그림 속 글자는 AI에게 그림을 직접 보여 주어 읽게 하세요(Claude·ChatGPT·Gemini 모두 가능). '
                       '이 도구로 글자를 뽑으려면 tesseract와 한국어 데이터(kor)를 설치하세요')
    return r


# ------------------------------------------------------------------ 옛 형식, 한셀·한쇼, 압축
def _soffice_exe():
    exe = shutil.which('soffice') or shutil.which('libreoffice')
    if exe or os.name != 'nt':
        return exe
    for base in (os.environ.get('ProgramFiles'), os.environ.get('ProgramFiles(x86)')):      # 윈도는 설치해도 PATH에 없는 일이 많다: 기본 설치 자리를 본다
        p = os.path.join(base, 'LibreOffice', 'program', 'soffice.exe') if base else ''
        if p and os.path.exists(p):
            return p
    return None


def _soffice(path, to, r):
    exe = _soffice_exe()
    if not exe:
        return None
    out = tempfile.mkdtemp()
    prof = tempfile.mkdtemp()
    try:
        subprocess.run([exe, '-env:UserInstallation=' + pathlib.Path(prof).as_uri(), '--headless', '--norestore', '--convert-to', to, '--outdir', out, path],
                       capture_output=True, timeout=240)
    except subprocess.TimeoutExpired:
        return None
    finally:
        shutil.rmtree(prof, ignore_errors=True)
    got = [os.path.join(out, f) for f in os.listdir(out)]
    if got:
        r.notes.append('리브레오피스로 바꿔서 읽었습니다(모양이 원본과 조금 다를 수 있음)')
        return got[0]
    return None


def _via_soffice(path, to, reader, opt, kind):
    r = Result(kind)
    conv = _soffice(path, to, r)
    if not conv:
        ext = os.path.splitext(path)[1].lower().lstrip('.')
        new = {'doc': 'docx', 'xls': 'xlsx', 'ppt': 'pptx'}.get(ext, to)
        raise ValueError(f'옛 형식({ext})입니다. 원래 프로그램에서 [다른 이름으로 저장]으로 {new}로 저장해서 주세요(리브레오피스가 있으면 바로 읽습니다)')
    got = reader(conv, opt)
    got.kind, got.notes = kind, r.notes + got.notes
    return got


def read_doc(path, opt):
    return _via_soffice(path, 'docx', read_docx, opt, '워드 97-2003(doc)')


def read_ppt(path, opt):
    return _via_soffice(path, 'pptx', read_pptx, opt, '파워포인트 97-2003(ppt)')


def read_hancom(path, opt):
    ext = os.path.splitext(path)[1].lower()
    if zipfile.is_zipfile(path):
        names = set(zipfile.ZipFile(path).namelist())
        if 'xl/workbook.xml' in names:
            return read_xlsx(path, opt)
        if 'ppt/presentation.xml' in names:
            return read_pptx(path, opt)
    prog, new = ('한셀', 'Excel 통합 문서(*.xlsx)') if ext in ('.cell', '.nxl') else ('한쇼', 'PowerPoint 프레젠테이션(*.pptx)')
    raise ValueError(f'{prog} 파일입니다. 형식 설명이 공개되지 않아 직접 읽으면 숫자나 글이 틀리게 읽힐 수 있습니다. '
                     f'{prog}에서 [다른 이름으로 저장] → {new}로 저장해서 주세요')


def _zip_name(info):
    if info.flag_bits & 0x800:
        return info.filename
    try:
        return info.filename.encode('cp437').decode('cp949')      # 윈도에서 만든 압축 파일의 한국어 이름
    except (UnicodeEncodeError, UnicodeDecodeError):
        return info.filename


def read_zip(path, opt, depth=0):
    """압축 안의 읽을 수 있는 파일을 차례로 읽는다. 결과는 (이름, Result) 목록."""
    if depth > 1:
        raise ValueError('압축 안의 압축은 한 번까지만 엽니다')
    z = zipfile.ZipFile(path)
    infos = [i for i in z.infolist() if not i.is_dir()]
    if len(infos) > 1000:
        raise ValueError(f'파일이 너무 많은 압축입니다({len(infos)}개)')
    total = sum(i.file_size for i in infos)
    if total > MAX_FILE:
        raise ValueError(f'풀면 너무 큰 압축입니다({total // 1048576}MB)')
    tmp = tempfile.mkdtemp()
    out = []
    try:
        for k, info in enumerate(infos):
            name = _zip_name(info)
            base = os.path.basename(name.replace('\\', '/'))
            ext = os.path.splitext(base)[1].lower()
            if base.startswith(('.', '~$')) or '__MACOSX' in name:
                continue
            if ext not in READERS and ext != '.zip':
                out.append((name, f'(읽지 않는 형식: {ext or "확장자 없음"})'))
                continue
            dst = os.path.join(tmp, f'{k}{ext}')
            with z.open(info) as src, open(dst, 'wb') as f:
                shutil.copyfileobj(src, f)
            if ext == '.zip':
                out.extend((f'{name}/{n}', res) for n, res in read_zip(dst, opt, depth + 1))
                continue
            try:
                out.append((name, READERS[ext][1](dst, opt)))
            except Exception as e:
                out.append((name, f'(읽지 못함: {e})'))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return out


READERS = {
    '.hwp': ('한글 5.0', read_hwp), '.hwt': ('한글 서식', read_hwp), '.hwpx': ('한글 HWPX', read_hwpx),
    '.pdf': ('PDF', read_pdf),
    '.docx': ('워드', read_docx), '.docm': ('워드', read_docx), '.dotx': ('워드 서식', read_docx), '.doc': ('워드 97-2003(리브레오피스 필요)', read_doc),
    '.xlsx': ('엑셀', read_xlsx), '.xlsm': ('엑셀', read_xlsx), '.xltx': ('엑셀 서식', read_xlsx), '.xls': ('엑셀 97-2003(xlrd나 리브레오피스)', read_xls),
    '.pptx': ('파워포인트', read_pptx), '.pptm': ('파워포인트', read_pptx), '.potx': ('파워포인트 서식', read_pptx), '.ppt': ('파워포인트 97-2003(리브레오피스 필요)', read_ppt),
    '.odt': ('오픈오피스 문서', read_odf), '.ods': ('오픈오피스 표', read_odf), '.odp': ('오픈오피스 발표', read_odf),
    '.csv': ('표 파일', read_csv), '.tsv': ('표 파일', read_csv),
    '.txt': ('글', read_text), '.md': ('마크다운', read_text), '.markdown': ('마크다운', read_text), '.json': ('JSON', read_text),
    '.html': ('웹 문서', read_html), '.htm': ('웹 문서', read_html), '.rtf': ('서식 있는 글', read_rtf),
    '.jpg': ('그림', read_image), '.jpeg': ('그림', read_image), '.png': ('그림', read_image), '.gif': ('그림', read_image),
    '.bmp': ('그림', read_image), '.tif': ('그림', read_image), '.tiff': ('그림', read_image), '.webp': ('그림', read_image),
    '.heic': ('아이폰 사진(JPG로 바꿔야 함)', read_image), '.heif': ('아이폰 사진(JPG로 바꿔야 함)', read_image),
    '.cell': ('한셀(xlsx로 저장해 주세요)', read_hancom), '.nxl': ('한셀(xlsx로 저장해 주세요)', read_hancom),
    '.show': ('한쇼(pptx로 저장해 주세요)', read_hancom), '.nxt': ('한쇼(pptx로 저장해 주세요)', read_hancom),
}


def read(path, opt=None):
    """파일 하나 또는 압축 하나를 읽어 (이름, Result 또는 오류 글) 목록을 돌려준다."""
    opt = opt or {}
    ext = os.path.splitext(path)[1].lower()
    if os.path.getsize(path) > MAX_FILE:
        return [(path, f'(읽지 않음: {os.path.getsize(path) // 1048576}MB로 너무 큽니다)')]
    if ext == '.zip':
        return read_zip(path, opt)
    if ext not in READERS:
        return [(path, f'(읽지 않는 형식입니다: {ext or "확장자 없음"}. --formats로 목록을 보세요)')]
    res = READERS[ext][1](path, opt)
    if opt.get('range') and ext in SHEETS:
        res = _cut(res, opt['range'])
    return [(path, res)]


SHEETS = {'.xlsx', '.xlsm', '.xltx', '.xls', '.ods', '.csv', '.tsv'}


def _cut(res, rng):
    """표마다 'B2:F14' 범위만 남긴다(엑셀 칸 이름). 'B2:F'처럼 끝 행을 비우면 마지막 행까지."""
    m = re.match(r'^([A-Za-z]+)(\d+)(?::([A-Za-z]+)(\d*))?$', rng.strip())
    if not m:
        raise ValueError(f'범위는 B2:F14 꼴로 적습니다: {rng}')
    c0, r0 = _col_index(m.group(1).upper()), int(m.group(2)) - 1
    c1 = _col_index(m.group(3).upper()) if m.group(3) else c0
    r1 = int(m.group(4)) - 1 if m.group(4) else None
    out = Result(res.kind)
    out.notes = [n for n in res.notes if '합친 칸' not in n]
    for t in res.tables:
        rows = t['rows'][r0:(r1 + 1) if r1 is not None else None]
        out.table([(r + [''] * (c1 + 1))[c0:c1 + 1] for r in rows], (t['name'] + ' ' if t['name'] else '') + rng.upper())
    return out


def num(s):
    """표에 적힌 글자에서 수치를 읽는다: '4,560' → 4560, '38%' → 38, '(1,200)' → -1200, '3.2권' → 3.2. 수치가 없으면 None('-', 빈칸)."""
    if s is None:
        return None
    if isinstance(s, (int, float)):
        return float(s)
    t = str(s).strip().replace(',', '').replace('\u2212', '-')
    neg = t.startswith('(') and t.endswith(')')
    m = re.search(r'[-+]?\d+(?:\.\d+)?', t)
    if not m or t in ('-', '–'):
        return None
    v = float(m.group(0))
    return -v if neg else v


class Data:
    """엑셀·csv 표를 문서에 쓰기 좋게 다루는 작은 상자. 표, 그래프, 문장 어디에든 쓴다.
        d = data('대출.xlsx', sheet='월별', rng='A1:C10')     # 첫 줄이 머리줄
        d.labels                → 첫 열(가로 이름): ['3월', '4월', …]
        d.col('2026학년도')      → 그 열의 글자 그대로
        d.nums('2026학년도')     → 그 열의 수치(쉼표·% 뗌)
        d.rows                  → 표 전체(머리줄 포함): b.table(None, d.header, d.body)에 바로
        d.pick('학년', '대출')   → 고른 열만 남긴 새 Data(열 차례도 바꿈)
        d.total('대출'), d.change('대출')  → 합계, 처음과 끝의 차이·증가율(%)
    수치 계산은 여기서 하고 문장에 넣는다(손으로 계산하지 않는다). 반올림 자리는 문서에서 정한다."""
    def __init__(self, rows, header=True):
        rows = [list(r) for r in rows]
        self.header = rows[0] if (header and rows) else [f'열{i + 1}' for i in range(len(rows[0]) if rows else 0)]
        self.body = rows[1:] if (header and rows) else rows
        self.rows = [self.header] + self.body

    def _i(self, key):
        if isinstance(key, int):
            return key
        if key in self.header:
            return self.header.index(key)
        hit = [i for i, h in enumerate(self.header) if key in h]
        if len(hit) == 1:
            return hit[0]
        if hit:
            raise KeyError(f'"{key}"가 여러 열과 맞습니다: {", ".join(self.header[i] for i in hit)}. 머리줄 이름을 다 적거나 번호(0부터)로 고르세요')
        raise KeyError(f'열 "{key}"를 찾지 못했습니다(머리줄: {", ".join(self.header)})')

    @property
    def labels(self):
        return [r[0] for r in self.body]

    def col(self, key):
        i = self._i(key)
        return [r[i] if i < len(r) else '' for r in self.body]

    def nums(self, key):
        v = [num(x) for x in self.col(key)]
        if v and all(x is None for x in v):
            raise ValueError(f'"{self.header[self._i(key)]}" 열에 수치가 없습니다. 계산값이 저장되지 않은 수식이면 엑셀에서 열어 저장한 뒤 다시 읽으세요')
        return v

    def pick(self, *keys):
        idx = [self._i(k) for k in keys]
        return Data([[r[i] if i < len(r) else '' for i in idx] for r in self.rows])

    def where(self, fn):
        """조건에 맞는 행만: d.where(lambda r: r[0] != '합계')"""
        return Data([self.header] + [r for r in self.body if fn(r)])

    def total(self, key):
        return sum(v for v in self.nums(key) if v is not None)

    def change(self, key):
        v = [x for x in self.nums(key) if x is not None]
        if len(v) < 2:
            return None, None
        diff = v[-1] - v[0]
        return diff, (diff / v[0] * 100 if v[0] else None)

    def pairs(self, key, label=0):
        """[(이름, 수치)]: b.bars(), b.donuts() 같은 부품에 넣기 좋게."""
        return [(a, b) for a, b in zip(self.col(label), self.nums(key)) if b is not None]


def data(path, sheet=None, rng=None, raw=False, header=True):
    """엑셀·csv 표를 Data로 읽는다(Data 설명 참고). 값은 엑셀 화면에 보이는 모양으로 읽고, nums()로 수치를 뽑는다."""
    return Data(table(path, sheet, rng, raw), header)


def table(path, sheet=None, rng=None, raw=False):
    """엑셀·csv 표 하나를 행 목록(글자)으로 돌려준다. 파이썬 견본에서 b.table()에 바로 넘긴다.
        sys.path.insert(0, 'tools'); from extract import table
        rows = table('통계.xlsx', sheet='1학기', rng='A1:E12')
    값만 가져온다(엑셀 수식·서식은 따라오지 않는다). 표 모양(머리줄, 단위, 열 고르기)은 문서에 맞게 다시 짠다."""
    res = read(path, {'sheet': sheet, 'range': rng, 'raw': raw})[0][1]
    if not isinstance(res, Result) or not res.tables:
        raise ValueError(f'표를 찾지 못했습니다: {path} {res if isinstance(res, str) else ""}')
    for n in res.notes:      # 계산값 없는 수식, 합친 칸 같은 알림은 파이썬에서도 보인다
        if '수식' in n or '합친 칸' in n:
            print(f'[자료] {os.path.basename(path)}: {n}', file=sys.stderr)
    return res.tables[0]['rows']


def formats():
    rows, seen = [], {}
    for ext, (label, _) in READERS.items():
        seen.setdefault(label, []).append(ext)
    for label, exts in seen.items():
        rows.append(f'  {" ".join(exts):<26} {label}')
    rows.append(f'  {".zip":<26} 압축(안의 파일을 차례로)')
    return '읽는 형식\n' + '\n'.join(rows)


def main():
    a = sys.argv[1:]
    if not a or a[0] in ('-h', '--help'):
        sys.exit(__doc__)
    if a[0] == '--formats':
        print(formats())
        return
    opt = {'raw': '--raw' in a, 'no_ocr': '--no-ocr' in a, 'sheet': a[a.index('--sheet') + 1] if '--sheet' in a else None,
           'range': a[a.index('--range') + 1] if '--range' in a else None}
    out = a[a.index('-o') + 1] if '-o' in a else None
    src = a[0]
    if not os.path.exists(src):
        sys.exit(f'파일이 없습니다: {src}')
    if os.path.isdir(src):
        paths = []
        for root, dirs, files in os.walk(src):
            dirs[:] = sorted(d for d in dirs if not d.startswith('.')) if '-r' in a else []
            paths += [os.path.join(root, f) for f in sorted(files) if os.path.splitext(f)[1].lower() in READERS or f.lower().endswith('.zip')]
    else:
        paths = [src]
    results = []
    for p in paths:
        try:
            results += read(p, opt)
        except Exception as e:
            results.append((p, f'(읽지 못함: {e})'))
    many = len(results) > 1
    if '--json' in a:
        data = [res.as_dict(os.path.basename(n)) if isinstance(res, Result) else {'file': os.path.basename(n), 'error': res.strip('()')} for n, res in results]
        text = json.dumps(data if many else data[0], ensure_ascii=False, indent=1)
        text = re.sub(r'\[\s+((?:"(?:[^"\\]|\\.)*",?\s*)+)\]', lambda m: '[' + re.sub(r'",\s+"', '", "', m.group(1).strip()) + ']', text)      # 한 행은 한 줄로
    else:
        chunks = []
        for n, res in results:
            body = res.text() if isinstance(res, Result) else res
            head = f'==== {os.path.basename(n) if os.path.exists(n) else n} [{res.kind}] ====\n' if (many and isinstance(res, Result)) else (f'==== {n} ====\n' if many else '')
            chunks.append(head + body)
        text = '\n\n'.join(chunks)
    if out:
        open(out, 'w', encoding='utf8', errors='replace').write(text)
        print(f'{out}: {len(results)}개 파일, {len(text):,}자')
    else:
        sys.stdout.write(text.encode('utf-8', 'replace').decode('utf-8') + '\n')
    bad = sum(1 for _, res in results if not isinstance(res, Result) and res.startswith('(읽지 못함'))
    if bad and bad == len(results):
        sys.exit(1)


if __name__ == '__main__':
    utf8io.stdio()
    main()
