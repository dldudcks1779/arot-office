# -*- coding: utf-8 -*-
"""디자인 점검: 그림이 찌그러지거나 흐리지 않은지, 색과 글꼴을 너무 많이 쓰지 않았는지 본다.

    python3 tools/check_design.py out.hwpx [--max-fonts 4] [--max-hues 5]

고칠 것(✗)
- 그림 비율: 그림의 가로세로 비율이 놓인 크기의 비율과 3% 넘게 다르다(늘어나거나 눌린 그림).
- 칸 바탕 그림 비율: 칸 크기와 바탕 그림의 비율이 4% 넘게 다르다(둥근 모서리와 원이 찌그러진다).
- 칸 바탕 그림에 반투명 화소가 있다(한글에서 가장자리가 검게 나온다).
- 해상도: 놓인 크기에서 100dpi에 못 미친다(인쇄하면 흐리다).
살필 것(△)
- 해상도 100~150dpi, 글꼴 가짓수, 색상(색조) 가짓수.
"""
import sys, re, io, zipfile, argparse, colorsys
from PIL import Image
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게

ap = argparse.ArgumentParser()
ap.add_argument('hwpx'); ap.add_argument('--max-fonts', type=int, default=4); ap.add_argument('--max-hues', type=int, default=5)
A = ap.parse_args()
z = zipfile.ZipFile(A.hwpx)
sec = ''.join(z.read(n).decode('utf8') for n in z.namelist() if re.match(r'Contents/section\d+\.xml', n))
head = z.read('Contents/header.xml').decode('utf8')
hpf = z.read('Contents/content.hpf').decode('utf8')
items = dict(re.findall(r'<opf:item id="([^"]+)" href="([^"]+)"', hpf))
fix, warn = [], []
_cache = {}


def img(item):
    if item not in _cache:
        try:
            _cache[item] = Image.open(io.BytesIO(z.read(items[item])))
        except Exception:
            _cache[item] = None
    return _cache[item]


def dpi(px, hu):
    return px / (hu / 7200.0) if hu else 0


# 1) 그림 개체
for m in re.finditer(r'<hp:pic .*?</hp:pic>', sec, re.S):
    x = m.group(0)
    it = re.search(r'binaryItemIDRef="([^"]+)"', x)
    sz = re.search(r'<hp:curSz width="(\d+)" height="(\d+)"', x)
    if not it or not sz or img(it.group(1)) is None:
        continue
    im = img(it.group(1)); w, h = int(sz.group(1)), int(sz.group(2))
    clip = re.search(r'<hp:imgClip left="(-?\d+)" right="(-?\d+)" top="(-?\d+)" bottom="(-?\d+)"', x)
    pw, ph = im.size
    if clip:      # 잘라 쓴 그림은 잘린 영역의 비율로 본다(단위: 1/75 화소)
        l, r, t, b = [int(v) for v in clip.groups()]
        if r > l and b > t:
            pw, ph = (r - l) / 75.0, (b - t) / 75.0
    if w and h and abs((w / h) / (pw / ph) - 1) > 0.03:
        fix.append(f'그림 비율: {items[it.group(1)]} 원본 {pw:.0f}×{ph:.0f}px({pw / ph:.2f}) → 놓인 크기 {w / 283.46:.1f}×{h / 283.46:.1f}mm({w / h:.2f})')
    d = dpi(im.size[0], w)
    name = items[it.group(1)]
    if 0 < d < 100:
        fix.append(f'해상도: {name} {d:.0f}dpi(놓인 너비 {w / 283.46:.0f}mm에 {im.size[0]}px). 150dpi 이상으로 다시 만든다')
    elif 0 < d < 150:
        warn.append(f'해상도: {name} {d:.0f}dpi. 인쇄물은 150dpi 이상을 권한다')

# 2) 칸 바탕 그림
bf_img = {m.group(1): m.group(2) for m in re.finditer(r'<hh:borderFill id="(\d+)".*?</hh:borderFill>', head, re.S)
          for m in [re.match(r'<hh:borderFill id="(\d+)".*?<hc:imgBrush mode="TOTAL"><hc:img binaryItemIDRef="([^"]+)"', m.group(0), re.S)] if m}
seen_alpha = set()
for m in re.finditer(r'<hp:tc [^>]*borderFillIDRef="(\d+)".*?<hp:cellSz width="(\d+)" height="(\d+)"/>', sec, re.S):
    if m.group(1) not in bf_img:
        continue
    it = bf_img[m.group(1)]; im = img(it)
    if im is None:
        continue
    w, h = int(m.group(2)), int(m.group(3))
    if abs((w / h) / (im.size[0] / im.size[1]) - 1) > 0.04:
        fix.append(f'칸 바탕 그림 비율: {items[it]} 그림 {im.size[0] / im.size[1]:.2f} ↔ 칸 {w / 283.46:.1f}×{h / 283.46:.1f}mm({w / h:.2f}). 칸 크기대로 다시 만든다')
    if it not in seen_alpha and im.mode in ('RGBA', 'LA', 'P'):
        seen_alpha.add(it)
        a = im.convert('RGBA').getchannel('A')
        lo, hi = a.getextrema()
        if lo < 255:
            fix.append(f'칸 바탕 그림 비침: {items[it]}에 투명·반투명 화소가 있다. 한글에서 가장자리가 검게 나온다(바탕색 위에 올려 다시 만든다)')

# 3) 글꼴 가짓수(쓰인 글꼴만)
used_cp = set(re.findall(r'charPrIDRef="(\d+)"', sec))
faces = re.findall(r'<hh:font id="(\d+)" face="([^"]+)"', re.search(r'<hh:fontface lang="HANGUL".*?</hh:fontface>', head, re.S).group(0))
fmap = dict(faces)
used_fonts = set()
hues = {}
for m in re.finditer(r'<hh:charPr id="(\d+)" height="(\d+)" textColor="(#[0-9A-Fa-f]{6})".*?<hh:fontRef hangul="(\d+)"', head, re.S):
    if m.group(1) in used_cp:
        used_fonts.add(fmap.get(m.group(4), m.group(4)))
        r, g, b = (int(m.group(3)[i:i + 2], 16) / 255 for i in (1, 3, 5))
        hh, ss, vv = colorsys.rgb_to_hsv(r, g, b)
        if ss > 0.35 and vv > 0.25:
            hues.setdefault(int(hh * 12 + 0.5) % 12, set()).add(m.group(3).upper())
fam = set(re.sub(r'\s*(Regular|Bold|Medium|Light|Semilight|[LMB]|\d{3})$', '', f) for f in used_fonts)
if len(fam) > A.max_fonts:
    warn.append(f'글꼴 {len(fam)}가지: {", ".join(sorted(fam))}. 본문·제목·숫자용으로 {A.max_fonts}가지 안에서 쓴다')
if len(hues) > A.max_hues:
    warn.append(f'글자 색조 {len(hues)}가지. 강조색은 {A.max_hues}가지 안에서 쓴다: ' + ', '.join(sorted(next(iter(v)) for v in hues.values())))

for x in fix:
    print('✗', x)
for x in warn:
    print('△', x)
print(f'디자인 점검: 고칠 것 {len(fix)}, 살필 것 {len(warn)} (그림 {len(_cache)}개, 글꼴 {len(fam)}가지)')
sys.exit(1 if fix else 0)
