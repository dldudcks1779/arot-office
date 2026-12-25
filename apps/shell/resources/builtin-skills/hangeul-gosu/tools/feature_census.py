# -*- coding: utf-8 -*-
"""HWPX 기능 조사: 여러 HWPX에서 쓰인 요소(태그)·속성 값을 세어, 기준 문서(우리 엔진 결과물)와 견준다.
python3 feature_census.py ours.hwpx ref1.hwpx ref2.hwpx ... → 참고 문서에는 있는데 우리 결과물에는 없는 요소·속성"""
import sys, zipfile, re, collections
import xml.etree.ElementTree as ET
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게
def scan(path):
    tags, attrs = collections.Counter(), collections.Counter()
    try:
        z = zipfile.ZipFile(path)
    except Exception:
        return tags, attrs
    for n in z.namelist():
        if not re.match(r'Contents/(section\d+|header)\.xml', n): continue
        try:
            root = ET.fromstring(z.read(n))
        except Exception:
            continue
        for el in root.iter():
            t = el.tag.split('}')[-1]
            tags[t] += 1
            for k, v in el.attrib.items():
                if k in ('type', 'textWrap', 'textFlow', 'lineWrap', 'vertRelTo', 'horzRelTo', 'numberingType', 'shape', 'kind', 'breakLatinWord', 'breakNonLatinWord',
                         'treatAsChar', 'pageBreak', 'repeatHeader', 'lock', 'dropcapstyle', 'vertAlign', 'textDirection', 'slant', 'hatchStyle', 'alpha', 'headingType',
                         'underline', 'strikeout', 'outline', 'shadow', 'emboss', 'engrave', 'supscript', 'subscript', 'symMark', 'useKerning', 'condense', 'widowOrphan',
                         'keepWithNext', 'keepLines', 'pageBreakBefore', 'fillBrush', 'borderFillIDRef') and len(v) < 24 and k != 'borderFillIDRef':
                    attrs[f'{t}@{k}={v}'] += 1
    return tags, attrs
ours_t, ours_a = scan(sys.argv[1])
dt, da = collections.Counter(), collections.Counter()
tot = collections.Counter()
n = 0
for p in sys.argv[2:]:
    t, a = scan(p)
    if not t: continue
    n += 1
    for k in t: dt[k] += 1; tot[k] += t[k]
    for k in a: da[k] += 1
print(f'참고 문서 {n}편')
print('== 참고 문서에는 있고 우리 결과물에는 없는 요소(쓴 문서 수, 총 횟수) ==')
for k, c in sorted(dt.items(), key=lambda x: -x[1]):
    if k not in ours_t: print(f'  {k}: {c}편, {tot[k]}회')
print('== 참고 문서에는 있고 우리 결과물에는 없는 속성 값(쓴 문서 수) ==')
for k, c in sorted(da.items(), key=lambda x: -x[1]):
    if k not in ours_a and c >= 2: print(f'  {k}: {c}편')
print('== 우리 결과물이 쓰는 요소 ==')
print('  ' + ', '.join(sorted(ours_t)))
