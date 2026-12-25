# -*- coding: utf-8 -*-
"""인쇄·가독성 점검: 글자와 바탕의 대비, 작은 글자, 흑백으로 찍으면 같아지는 바탕색, 쓰인 글꼴.
python3 tools/check_print.py file.hwpx [--min-pt 7.5] [--fonts "맑은 고딕,HY헤드라인M"]

1) 대비: 글자색과 바탕색(칸 바탕, 도형 바탕, 글자 바탕)의 밝기 비가 3 미만이면 '고칠 것', 4.5 미만이면 '살펴볼 것'
2) 작은 글자: --min-pt보다 작은 글자가 쓰인 곳(빈 줄의 1pt 글자는 뺀다)
3) 흑백: 한 표 안에서 색은 다른데 회색으로 바꾸면 밝기가 거의 같은 바탕색 짝
4) 글꼴: 실제로 쓰인 글꼴. --fonts를 주면 그 밖의 글꼴을 알린다(받는 쪽 PC에 없으면 다른 글꼴로 바뀐다)"""
import sys, os, re, zipfile, collections
from lxml import etree
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게
f = sys.argv[1]
arg = lambda k, d=None: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
MIN_PT = float(arg('--min-pt', '7.5'))
ALLOW = [x.strip() for x in arg('--fonts', '').split(',') if x.strip()]
z = zipfile.ZipFile(f)
hdr = z.read('Contents/header.xml').decode('utf8')
HP = '{http://www.hancom.co.kr/hwpml/2011/paragraph}'
HC = '{http://www.hancom.co.kr/hwpml/2011/core}'

fonts = dict(re.findall(r'<hh:font id="(\d+)" face="([^"]+)"', re.search(r'<hh:fontface lang="HANGUL".*?</hh:fontface>', hdr, re.S).group(0)))
cp = {}
for m in re.finditer(r'<hh:charPr id="(\d+)" height="(\d+)" textColor="([^"]+)" shadeColor="([^"]+)"(.*?)</hh:charPr>', hdr, re.S):
    fr = re.search(r'<hh:fontRef hangul="(\d+)"', m.group(5))
    cp[m.group(1)] = (int(m.group(2)) / 100, m.group(3), None if m.group(4) == 'none' else m.group(4), fonts.get(fr.group(1), '?') if fr else '?',
                      '<hh:bold' in m.group(5))
bf = {}
for m in re.finditer(r'<hh:borderFill id="(\d+)".*?</hh:borderFill>', hdr, re.S):
    c = re.search(r'<hc:winBrush faceColor="(#[0-9A-Fa-f]{6})"', m.group(0))
    g = re.findall(r'<hc:color value="(#[0-9A-Fa-f]{6})"', m.group(0))
    bf[m.group(1)] = [c.group(1)] if c else (g or [])
    im_ = re.search(r'<hc:imgBrush[^>]*><hc:img binaryItemIDRef="([^"]+)"', m.group(0))
    if im_:      # 칸 바탕이 그림이면 그림 가운데 부분의 대표 색을 바탕색으로 본다(번호 원, 도넛 가운데, 배너의 글 자리)
        try:
            import io
            from PIL import Image
            href = re.search(r'<opf:item id="%s" href="([^"]+)"' % re.escape(im_.group(1)), z.read('Contents/content.hpf').decode('utf8')).group(1)
            pic = Image.open(io.BytesIO(z.read(href))).convert('RGB')
            w_, h_ = pic.size
            mid = pic.crop((int(w_ * 0.42), int(h_ * 0.42), max(int(w_ * 0.58), int(w_ * 0.42) + 1), max(int(h_ * 0.58), int(h_ * 0.42) + 1))).resize((1, 1))
            bf[m.group(1)] = ['#%02X%02X%02X' % mid.getpixel((0, 0))]
        except Exception:
            bf[m.group(1)] = []


def lum(c):
    r, g, b = (int(c[i:i + 2], 16) / 255 for i in (1, 3, 5))
    k = lambda v: v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    return 0.2126 * k(r) + 0.7152 * k(g) + 0.0722 * k(b)


def contrast(a, b):
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


gray = lambda c: 0.299 * int(c[1:3], 16) + 0.587 * int(c[3:5], 16) + 0.114 * int(c[5:7], 16)
dist = lambda a, b: sum((int(a[i:i + 2], 16) - int(b[i:i + 2], 16)) ** 2 for i in (1, 3, 5)) ** 0.5
low, small, used = [], collections.Counter(), collections.Counter()
small_ex = {}
gray_pairs = set()


def text_of(run):
    return ''.join((t.text or '') + ''.join(' ' + (ch.tail or '') for ch in t) for t in run.findall(HP + 't')).strip()


FLOAT = {'bg': []}      # 글 뒤에 띄운 색 면(표지의 색 판). 그 쪽의 글은 색 면 위일 수도, 흰 종이 위일 수도 있다


def float_fill(p):
    """문단에 붙은 '글 뒤로' 띄운 도형의 바탕색들."""
    out = []
    for shp in p.iter(HP + 'rect', HP + 'polygon', HP + 'ellipse'):
        pos = shp.find(HP + 'pos')
        if shp.get('textWrap') == 'BEHIND_TEXT' and pos is not None and pos.get('treatAsChar') == '0':
            out += [m.get('faceColor').upper() for m in shp.findall(HC + 'fillBrush/' + HC + 'winBrush') if (m.get('faceColor') or '').startswith('#')]
    return out


SHAPES = (HP + 'rect', HP + 'ellipse', HP + 'polygon')


def _box(el):
    """묶음 안 도형의 (x, y, w, h): 바깥 묶음까지 자리를 더한다(hwpunit)."""
    x = y = 0
    e = el
    while e is not None and e.tag in SHAPES + (HP + 'container',):
        o = e.find(HP + 'offset')
        if o is not None:
            x += int(o.get('x', 0)); y += int(o.get('y', 0))
        e = e.getparent()
        if e is None or e.tag != HP + 'container' or e.getparent() is None or e.getparent().tag != HP + 'container':
            break
    sz = el.find(HP + 'curSz')
    return x, y, int(sz.get('width', 0)) if sz is not None else 0, int(sz.get('height', 0)) if sz is not None else 0


def under_fill(shape):
    """바탕이 없는 글 상자 아래(같은 묶음에서 먼저 그려진, 글 상자 가운데를 덮는) 도형의 바탕색."""
    top = shape
    while top.getparent() is not None and top.getparent().tag == HP + 'container':
        top = top.getparent()
    if top is shape: return []
    x, y, w, h = _box(shape); cx, cy = x + w / 2, y + h / 2
    best = None
    for el in top.iter(*SHAPES):
        if el is shape: break
        f = [m.get('faceColor') for m in el.findall(HC + 'fillBrush/' + HC + 'winBrush') if (m.get('faceColor') or '').startswith('#')]
        if not f: continue
        bx, by, bw, bh = _box(el)
        if bx <= cx <= bx + bw and by <= cy <= by + bh: best = f[0].upper()
    return [best] if best else []


def paras(sublist_or_root, bgs, top=False, any_bg=False):
    for p in sublist_or_root.findall(HP + 'p'):
        if top:
            if p.get('pageBreak') == '1':
                FLOAT['bg'] = []
            FLOAT['bg'] = FLOAT['bg'] + float_fill(p)
        for run in p.findall(HP + 'run'):
            t = text_of(run)
            c = cp.get(run.get('charPrIDRef'))
            if t and c and c[0] > 2 and re.search(r'[0-9A-Za-z가-힣]', t):      # 글머리표·범례 네모 같은 기호만 있는 토막은 보지 않는다
                size, col, shade, font, bold = c
                used[font] += len(t)
                back = [shade] if shade else (bgs or ['#FFFFFF'])
                if re.fullmatch(r'#[0-9A-Fa-f]{6}', col):
                    r = (max if any_bg else min)(contrast(col, b) for b in back)
                    if top and not shade and not bgs and FLOAT['bg']:      # 색 판이 깔린 쪽: 색 판이나 흰 종이 가운데 하나와 대비가 맞으면 된다
                        r = max(contrast(col, b) for b in FLOAT['bg'] + ['#FFFFFF'])
                    if r < 4.5: low.append((round(r, 1), col, back[0], size, t[:22]))
                if size < MIN_PT:
                    small[size] += len(t); small_ex.setdefault(size, t[:22])
            for obj in run:
                if obj.tag == HP + 'tbl':
                    fills = set()
                    for tc in obj.iter(HP + 'tc'):
                        if any(a.tag == HP + 'tbl' and a is not obj for a in tc.iterancestors() if a is not obj and obj in a.iterancestors()): continue
                        b = bf.get(tc.get('borderFillIDRef'), [])
                        if b: fills.add(b[0])
                        for sl in tc.findall(HP + 'subList'): paras(sl, b)
                    fl = sorted(fills)
                    for i in range(len(fl)):
                        for j in range(i + 1, len(fl)):
                            if dist(fl[i], fl[j]) > 45 and abs(gray(fl[i]) - gray(fl[j])) < 10: gray_pairs.add((fl[i], fl[j]))
                elif obj.tag != HP + 't':
                    for dt in obj.iter(HP + 'drawText'):
                        shape = dt.getparent()
                        b = [m.get('faceColor') for m in shape.findall(HC + 'fillBrush/' + HC + 'winBrush') if (m.get('faceColor') or '').startswith('#')]
                        b += [m.get('value') for m in shape.findall(HC + 'fillBrush/' + HC + 'gradation/' + HC + 'color')]
                        b = [x.upper() for x in b if x and len(x) == 7]
                        any_ = False
                        if not b:      # 바탕 없는 글 상자: 같은 묶음 아래 도형의 색, 없으면 쪽에 깔린 색 판(그 위일 수도, 흰 종이 위일 수도)
                            b = under_fill(shape)
                            if not b and FLOAT['bg']:
                                b, any_ = FLOAT['bg'] + ['#FFFFFF'], True
                        for sl in dt.findall(HP + 'subList'): paras(sl, b, any_bg=any_)


for n in sorted(x for x in z.namelist() if re.match(r'Contents/section\d+\.xml', x)):
    FLOAT['bg'] = []
    paras(etree.fromstring(z.read(n)), [], top=True)
print('== 대비(글자색 / 바탕색) ==')
seen, nfix, nwarn = set(), 0, 0
for r, col, back, size, t in sorted(low):
    key = (col, back)
    if key in seen: continue
    seen.add(key)
    if r < 3: nfix += 1
    else: nwarn += 1
    print(f'  {"고칠 것" if r < 3 else "살펴볼 것"} 대비 {r}: 글자 {col} / 바탕 {back}, {size:g}pt | {t}')
print(f'== 작은 글자({MIN_PT:g}pt 미만) ==')
for sz in sorted(small): print(f'  {sz:g}pt {small[sz]}자 | {small_ex[sz]}')
print('== 흑백으로 찍으면 같아지는 바탕색(한 표 안) ==')
for a, b in sorted(gray_pairs): print(f'  {a} ↔ {b} (회색 밝기 {gray(a):.0f} / {gray(b):.0f})')
print('== 쓰인 글꼴 ==')
nfont = 0
try:      # 한글에 딸려 오는 글꼴(엔진의 HANGUL_FONTS). 허용 목록(--fonts)이 없으면 이 목록으로 본다
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'engine'))
    from hwpx import HANGUL_FONTS
except Exception:
    HANGUL_FONTS = set()
for k, v in used.most_common():
    bad = (ALLOW and k not in ALLOW) or (not ALLOW and HANGUL_FONTS and k not in HANGUL_FONTS)
    nfont += bool(bad)
    print(f'  {k} {v}자' + (('  ← 허용 목록에 없음' if ALLOW else '  ← 한글에 딸려 오지 않는 글꼴(받는 쪽에 없을 수 있음)') if bad else ''))
print(f'\n대비 고칠 것 {nfix} · 대비 살펴볼 것 {nwarn} · 작은 글자 {sum(small.values())}자 · 흑백 겹침 {len(gray_pairs)} · 목록 밖 글꼴 {nfont}')
sys.exit(1 if nfix else 0)
