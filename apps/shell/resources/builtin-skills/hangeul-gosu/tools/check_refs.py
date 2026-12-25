# -*- coding: utf-8 -*-
"""본문 인용과 참고문헌 목록 맞추기. 틀렸다고 단정하지 않고 다시 볼 곳을 알려 준다.
python3 tools/check_refs.py file.hwpx|file.txt

1) 본문에서 '(저자, 2025)', '(저자 외, 2025; 저자, 2026)'처럼 괄호로 인용한 문헌이 참고문헌에 있는지
2) '저자(2025)는'처럼 글 안에서 부른 문헌의 연도가 참고문헌과 같은지
3) 참고문헌에 있는데 본문에서 한 번도 부르지 않은 문헌
4) 참고문헌 가운데 [확인] 표시가 남은 것
참고문헌 목록은 '참고문헌'(또는 '참고 문헌', '참고자료') 제목 다음부터 문서 끝까지로 본다. 저자는 첫 저자만 견준다."""
import sys, re, os
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게
src = sys.argv[1]
here = os.path.dirname(os.path.abspath(__file__))
if not os.path.exists(src): sys.exit(f'파일이 없습니다: {src}')
text = utf8io.run([sys.executable, os.path.join(here, 'dumptext.py'), src]).stdout if src.endswith('.hwpx') \
    else open(src, encoding='utf8').read()
lines = text.split('\n')
at = None
for i, l in enumerate(lines):      # 차례에도 '참고문헌'이 나오므로 마지막 것을 고른다
    m = re.search(r'참고\s?문헌|참고\s?자료', l)
    if m and len(re.sub(r'[\s▦◇|./0-9ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]', '', l[:m.start()])) <= 2: at = (i, m.end())
if at is None:
    print('참고문헌 목록을 찾지 못했습니다(제목이 \'참고문헌\'인 절이 있어야 합니다).'); sys.exit(0)
body = '\n'.join(lines[:at[0]])
tail = lines[at[0]][at[1]:] + '\n' + '\n'.join(lines[at[0] + 1:])
YEAR = r'(\d{4}[a-z]?)'
first = lambda a: re.split(r'[·,&;]|\s외|\set al|\sand\s', a.strip())[0].strip(' ▦◇|/')
refs = []
for item in re.split(r'\n| / | \| ', tail):
    item = item.strip(' ▦◇')
    m = re.match(r'([^()]{1,70}?)\s?\(' + YEAR + r'\)', item)
    if m: refs.append((first(m.group(1)), m.group(2), item))
print(f'참고문헌 {len(refs)}건')
ref_keys = {(a, y) for a, y, _ in refs}
ref_auth = {}
for a, y, _ in refs: ref_auth.setdefault(a, set()).add(y)
cited, n = set(), 0
print('== 괄호 인용이 참고문헌에 없음 ==')
for m in re.finditer(r'\(([^()\n]{1,60}?,\s?\d{4}[a-z]?(?:\s?[;,]\s?[^()\n]{1,60}?,\s?\d{4}[a-z]?)*)\)', body):
    for part in re.split(r';', m.group(1)):
        mm = re.match(r'\s*(.+),\s?' + YEAR + r'\s*$', part)
        if not mm: continue
        y = mm.group(2)
        segs = [first(x) for x in mm.group(1).split(',')]      # '(38%가 어려워함, 김가람 외, 2024)'처럼 설명이 앞에 붙은 인용도 있다
        hit = [x for x in segs if (x, y) in ref_keys]
        a = hit[0] if hit else segs[-1]
        if hit: cited.add((a, y))
        else:
            n += 1
            hint = f' (참고문헌에는 {", ".join(sorted(ref_auth[a]))}년)' if a in ref_auth else ''
            print(f'  ({part.strip()}){hint} | …{body[max(0, m.start() - 24):m.start()].strip()[-24:]}')
print('== 글 안 인용의 연도가 참고문헌과 다름 ==')
n2 = 0
for a, ys in ref_auth.items():
    for m in re.finditer(re.escape(a) + r'(?:[·,]\s?[가-힣A-Za-z. ]{1,30}){0,4}(?:\s외|\set al\.?)?\s?\(' + YEAR + r'\)', body):
        y = m.group(1)
        if y in ys: cited.add((a, y))
        else:
            n2 += 1; print(f'  {m.group(0)} (참고문헌에는 {", ".join(sorted(ys))}년)')
print('== 참고문헌에 있으나 본문에서 부르지 않음 ==')
n3 = 0
for a, y, item in refs:
    if (a, y) not in cited:
        n3 += 1; print(f'  {item[:70]}')
print('== 확인 표시가 남은 참고문헌 ==')
n4 = 0
for a, y, item in refs:
    if re.search(r'\[[^\]]{0,14}확인\]|○○', item):
        n4 += 1; print(f'  {item[:80]}')
print(f'\n참고문헌에 없는 인용 {n} · 연도 다름 {n2} · 부르지 않은 문헌 {n3} · 확인 표시 {n4}')
