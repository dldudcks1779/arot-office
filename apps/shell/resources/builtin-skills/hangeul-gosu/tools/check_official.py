# -*- coding: utf-8 -*-
"""공문서 표기 점검: 항목 기호의 차례, 날짜·시간 표기, (공문일 때) 금액·붙임·끝 표시.
python3 tools/check_official.py file.hwpx|file.txt [--letter]

근거는 rules/official-doc.md에 있다(행정업무의 운영 및 혁신에 관한 규정과 시행규칙, 행정업무운영 편람).
--letter: 기안문·시행문·가정통신문처럼 공문 꼴인 문서. 금액의 한글 병기, '붙임', '끝.' 표시도 본다.
계획서·보고서는 기관이나 요강이 정한 표기가 있으면 그것이 먼저다."""
import sys, re, os
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게
src = sys.argv[1]
LETTER = '--letter' in sys.argv
here = os.path.dirname(os.path.abspath(__file__))
if not os.path.exists(src): sys.exit(f'파일이 없습니다: {src}')
text = utf8io.run([sys.executable, os.path.join(here, 'dumptext.py'), src]).stdout if src.endswith('.hwpx') \
    else open(src, encoding='utf8').read()
lines = [l for l in text.split('\n') if l.strip()]
LV = [(1, r'\d{1,2}\.(?=\s)'), (2, r'[가나다라마바사아자차카타파하]\.(?=\s)'), (3, r'\d{1,2}\)(?=\s)'), (4, r'[가나다라마바사아자차카타파하]\)(?=\s)'),
      (5, r'\(\d{1,2}\)'), (6, r'\([가나다라마바사아자차카타파하]\)'), (7, r'[①-⑳]'), (8, r'[㉮-㉻]')]
NAME = {1: '1.', 2: '가.', 3: '1)', 4: '가)', 5: '(1)', 6: '(가)', 7: '①', 8: '㉮'}


def level(l):
    s = l.strip()
    for lv, p in LV:
        if re.match(p, s): return lv
    return None


print('== 항목 기호의 차례(1. → 가. → 1) → 가) → (1) → (가) → ① → ㉮) ==')
n1, prev, q1 = 0, None, ''
for l in lines:
    if l.lstrip()[:1] in '▦◇◈†':      # 표·도형·캡션·각주 안은 따로 센다
        prev = None; continue
    lv = level(l)
    if lv is None:
        continue
    if lv == 7 and prev == 1 and re.search(r'\?$|\[[^\]]{2,4}형\]', q1):      # 평가지의 물음 아래 선택지(①~⑤)는 항목 차례가 아니다
        prev = lv; continue
    if lv == 1:
        q1 = l.strip()
    if prev is not None and lv > prev + 1:
        n1 += 1; print(f'  {NAME[prev]} 아래에 {NAME[lv]}: 사이의 {NAME[prev + 1]} 단계를 건너뜀 | {l.strip()[:40]}')
    prev = lv
print('== 날짜 ==')
n2 = 0
DATE = [(r'(?<!\d)(?:19|20)\d{2}\.\d{1,2}\.\d{1,2}\.?', '연·월·일 사이를 한 칸씩 띄운다(2026. 12. 6.)'),
        (r'(?<!\d)(?:19|20)\d{2}\.\d{1,2}\.(?!\s?\d)', '연과 월 사이를 한 칸 띄운다(2026. 12.)'),
        (r'(?<!\d)(?:19|20)\d{2}\. 0\d\.|(?<!\d)(?:19|20)\d{2}\. \d{1,2}\. 0\d(?!\d)', '월·일 앞에 0을 쓰지 않는다(2026. 3. 2.)'),
        (r'(?<!\d)(?:19|20)\d{2}\. \d{1,2}\. \d{1,2}(?![\d.])', '일 뒤에도 온점을 찍는다(2026. 12. 6.)'),
        (r'(?<!\d)(?:19|20)\d{2}\. \d{1,2}(?![\d.])(?!\s?[~∼-])', '월까지만 적을 때도 온점으로 끝낸다(2026. 12.)'),
        (r'\d\.\s+[~∼]\s*\d|\d\.\s*[~∼]\s+\d', '기간의 물결표는 앞뒤를 붙인다(2026. 3. 2.~12. 31.)'),
        (r'(?<![가-힣])[천만백]원(?![가-힣])', '금액 단위는 띄어 쓴다(천 원, 만 원)')]
if LETTER:
    DATE.append((r'(?:19|20)\d{2}년\s?\d{1,2}월\s?\d{1,2}일', '공문에서는 숫자와 온점으로 적는다(2026. 12. 6.)'))
for p, why in DATE:
    for l in lines:
        for m in re.finditer(p, l):
            n2 += 1; print(f'  {m.group(0)} → {why}')
print('== 시간 ==')
n3 = 0
for l in lines:
    for m in re.finditer(r'(?:오전|오후|AM|PM|am|pm)\s?\d{1,2}\s?(?:시|:)\s?(?:\d{1,2}\s?분?)?', l):
        n3 += 1; print(f'  {m.group(0).strip()} → 24시각제로 시·분을 쌍점으로 적는다(14:00)')
    for m in re.finditer(r'(?<![\d:])\d:\d{2}(?!\d)', l):
        n3 += 1; print(f'  {m.group(0)} → 시가 한 자리면 앞에 0을 쓴다(09:00)')
n4 = 0
if LETTER:
    print('== 금액·붙임·끝 표시(공문) ==')
    for l in lines:
        for m in re.finditer(r'금\s?[\d,]{4,}\s?원(?!\s?\()', l):
            n4 += 1; print(f'  {m.group(0)} → 한글 금액을 괄호로 함께 적는다: 금113,560원(금일십일만삼천오백육십원)')
        if re.match(r'\s*(첨부|별첨)\s*[:：]?', l):
            n4 += 1; print(f'  {l.strip()[:30]} → \'붙임\'으로 적고 두 칸 띄운 뒤 이름과 수량을 적는다(붙임  계획서 1부.)')
    last = lines[-1].strip() if lines else ''
    if not re.search(r'끝\.$', last):
        n4 += 1; print(f'  본문(또는 붙임)의 끝에 두 칸 띄우고 \'끝.\'을 적는다 | 마지막 줄: {last[-30:]}')
print(f'\n항목 기호 {n1} · 날짜 {n2} · 시간 {n3}' + (f' · 금액·붙임·끝 {n4}' if LETTER else ''))
