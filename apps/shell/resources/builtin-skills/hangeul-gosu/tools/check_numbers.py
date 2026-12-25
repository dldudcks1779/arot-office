# -*- coding: utf-8 -*-
"""수치 점검: 인원과 비율의 짝, 표의 합계, 채우지 않은 자리. 틀렸다고 단정하지 않고 다시 볼 곳을 알려 준다.
python3 tools/check_numbers.py file.hwpx|file.txt

1) '15명, 75.0%'처럼 인원과 비율이 함께 적힌 곳: 한 문단 안의 짝들이 같은 전체 인원에서 나올 수 있는지 본다.
   문단에 '20명 전원', '20명 중', '응답자 20명'이 있으면 그 수를 전체로 보고 맞춰 본다.
2) 표에 '계', '합계' 줄이 있으면 그 위 줄들의 숫자를 더해 견준다. 비율 칸은 합이 100인지 본다.
3) ○○, [확인], 빈 괄호처럼 채우지 않은 자리를 모아 보여 준다."""
import sys, re, os
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게
src = sys.argv[1]
here = os.path.dirname(os.path.abspath(__file__))
if not os.path.exists(src): sys.exit(f'파일이 없습니다: {src}')
text = utf8io.run([sys.executable, os.path.join(here, 'dumptext.py'), src, '--pics']).stdout if src.endswith('.hwpx') \
    else open(src, encoding='utf8').read()
lines = [l for l in text.split('\n') if l.strip()]
num = lambda s: float(s.replace(',', ''))
n_issue = 0

print('== 인원과 비율 ==')
for l in lines:
    pairs = [(int(a), b) for a, b in re.findall(r'(\d+)\s*명[,·\s]*\(?\s*(\d+(?:\.\d+)?)\s*%', l)]
    if not pairs: continue
    tot = [int(x) for x in re.findall(r'(\d+)\s*명\s*(?:전원|중|가운데)', l)] + [int(x) for x in re.findall(r'(?:응답자|대상|총)\s*(\d+)\s*명', l)]
    def cands(n, p):
        dec = len(p.split('.')[1]) if '.' in p else 0
        return {t for t in range(max(n, 1), 5001) if round(n / t * 100, dec) == round(float(p), dec)}
    if tot:
        T = tot[0]
        bad = [(n, p) for n, p in pairs if T not in cands(n, p)]
        if bad:
            n_issue += 1
            print(f'  전체 {T}명 기준으로 맞지 않음: ' + ', '.join(f'{n}명 {p}%(계산 {n / T * 100:.1f}%)' for n, p in bad) + f' | …{l.strip()[:50]}…')
    else:
        common = None
        for n, p in pairs:
            c = cands(n, p); common = c if common is None else common & c
        if len(pairs) > 1 and not common:
            n_issue += 1
            print('  한 문단의 짝들이 같은 전체 인원에서 나오지 않음: ' + ', '.join(f'{n}명 {p}%' for n, p in pairs) + f' | …{l.strip()[:50]}…')
print('== 표의 합계 ==')
block = []
def check(block):
    global n_issue
    rows = [[c.strip() for c in r.split(' | ')] for r in block]
    for i, r in enumerate(rows):
        if not re.fullmatch(r'(합\s*계|총\s*계|소\s*계|계)', r[0].replace(' ', '')[:4] if r else ''): continue
        prev = [x for x in rows[:i] if len(x) == len(r)]
        if not prev:
            prev = [x for x in rows[:i] if len(x) >= 2]      # 합계 줄의 칸이 합쳐져 수가 다르면 오른쪽 끝부터 맞춘다
        head = rows[0] if rows else []
        for k in range(1, len(r) + 1):
            cell = r[-k]
            mt = re.fullmatch(r'([\d,]+(?:\.\d+)?)\s*%?', cell)
            if len(head) >= k and re.search(r'%|률|율|비율|평균|점수|지수|M\b|SD', head[-k]) and not (mt and abs(num(mt.group(1)) - 100) <= 0.6):
                continue      # 비율·평균 열은 더해서 견주지 않는다(합계가 100인 구성비 열만 본다)
            m = re.fullmatch(r'([\d,]+(?:\.\d+)?)\s*(%|천원|원|명|건|시간|차시)?', cell)
            if not m: continue
            vals = []
            for x in prev:
                if len(x) < k: continue
                mm_ = re.fullmatch(r'([\d,]+(?:\.\d+)?)\s*(%|천원|원|명|건|시간|차시)?', x[-k])
                if mm_: vals.append(num(mm_.group(1)))
            if m.group(2) == '%' and abs(num(m.group(1)) - 100) > 0.6:
                continue      # 합계 줄의 비율이 100%가 아니면 줄마다 따로 낸 비율(집행률·참여율)이다: 더해서 견주지 않는다
            if len(vals) >= 2 and abs(sum(vals) - num(m.group(1))) > 0.051:
                n_issue += 1
                print(f'  합계가 다름: 적힌 값 {cell}, 더한 값 {sum(vals):g} | {" | ".join(r)[:60]}')
for l in lines + ['']:
    if l.lstrip().startswith('▦'):
        block.append(l.lstrip()[1:].strip())
    else:
        if block: check(block)
        block = []
print('== 채우지 않은 자리 ==')
n_ph = 0
for l in lines:
    for m in re.finditer(r'○{1,}[.\d○]*|\[[^\]\n]{0,14}확인\]|\(\s*\)|_{3,}', l):
        if m.group(0) == '○' and re.match(r'\s*$', l[:m.start()]) and re.match(r'[\s\t]', l[m.end():m.end() + 1] or ' '):
            continue      # 줄 첫머리의 ○ 하나 + 빈칸·탭은 개조식 항목 기호다(채울 자리가 아니다)
        n_ph += 1
        print(f'  {m.group(0)} | …{l.strip()[max(0, m.start() - 18):m.end() + 14]}…')
print(f'\n다시 볼 수치 {n_issue}곳 · 채우지 않은 자리 {n_ph}곳')
