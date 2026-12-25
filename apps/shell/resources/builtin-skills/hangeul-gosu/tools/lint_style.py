# -*- coding: utf-8 -*-
"""문장 점검: AI 말투·번역투·풀어쓴 표현·문장부호, 용어 흔들림, 개조식 끝맺음, 긴 문장.
python3 lint_style.py file.hwpx|file.txt [rules.json] [terms.json] [--kind plan|letter]
terms.json: {"묶음 이름": ["표현1", "표현2", ...]} 같은 대상을 가리키는 표현 묶음. 둘 이상이 함께 쓰이면 알린다.
--kind letter: 가정통신문·안내문. 계획서 말뭉치에서 나온 규칙("only": ["plan"])은 건너뛴다. 기본은 plan(계획서·보고서)."""
import sys, re, json, os, collections
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게
KIND = sys.argv[sys.argv.index('--kind') + 1] if '--kind' in sys.argv else 'plan'
if '--kind' in sys.argv:
    i = sys.argv.index('--kind'); del sys.argv[i:i + 2]
src = sys.argv[1]
here = os.path.dirname(os.path.abspath(__file__))
rules = json.load(open(sys.argv[2] if len(sys.argv) > 2 else os.path.join(here, 'style_rules.json'), encoding='utf8'))
terms = json.load(open(sys.argv[3], encoding='utf8')) if len(sys.argv) > 3 else {}
use = lambda r: 'only' not in r or KIND in r['only']
if not os.path.exists(src):
    sys.exit(f'파일이 없습니다: {src}')
if src.endswith('.hwpx'):
    text = utf8io.run([sys.executable, os.path.join(here, 'dumptext.py'), src]).stdout
else:
    text = open(src, encoding='utf8').read()
# 옮겨 실은 시·지문(엔진이 <문서>.heads.json 'quoted'에 적어 둔 줄)은 원문이라 문장 점검에서 뺀다
quoted = []
if src.endswith('.hwpx') and os.path.exists(src + '.heads.json'):
    try:
        quoted = sorted({q for q in json.load(open(src + '.heads.json', encoding='utf8')).get('quoted', []) if len(q) >= 2}, key=len, reverse=True)
    except (ValueError, OSError):
        quoted = []
if quoted:
    for q in quoted:
        text = text.replace(q, ' ')
paras = [p for p in text.split('\n') if p.strip()]
def show(p, m):
    a, b = max(0, m.start() - 16), min(len(p), m.end() + 16)
    return '…' + p[a:b] + '…'
nb = nw = 0
print('== 반드시 고침 ==')
for r in [x for x in rules['block'] if use(x)]:
    for p in paras:
        for m in re.finditer(r['p'], p):
            if m.group(0) == '?' : continue
            print(f"  [{r['why']}] {show(p, m)}  → {r['fix']}"); nb += 1
print('== 살펴봄 ==')
doc_cnt = collections.Counter()
for r in [x for x in rules['warn'] if use(x)]:
    tot = 0; hits = []
    for p in paras:
        ms = list(re.finditer(r['p'], p)); tot += len(ms)
        if 'per_sent' in r:
            for s in re.split(r'(?<=[다음함임됨])\. |\n| / | \| ', p):
                if len(re.findall(r['p'], s)) >= r['per_sent']: hits.append('…' + s[:60] + '…')
        elif 'per_para' in r:
            for cell in re.split(r' \| | / ', p):
                if len(re.findall(r['p'], cell)) >= r['per_para']: hits.append('…' + cell[:60] + '…')
        elif 'per_doc' not in r:
            hits += [show(p, m) for m in ms]
    if 'per_doc' in r:
        if tot > r['per_doc']: print(f"  [{r['why']}] 문서 전체 {tot}회(기준 {r['per_doc']}회) → {r['fix']}"); nw += 1
    for h in hits:
        print(f"  [{r['why']}] {h}  → {r['fix']}"); nw += 1
print('== 용어 흔들림 ==')
nt = 0
for g, vs in terms.items():
    if g.startswith('_'): continue      # '_설명'처럼 밑줄로 시작하는 항목은 설명이다
    c = [(v, len(re.findall(v, text))) for v in vs]
    used = [x for x in c if x[1]]
    if len(used) > 1:
        print(f"  [{g}] " + ', '.join(f'{v} {n}회' for v, n in used)); nt += 1
print('== 개조식 끝맺음(한 줄 안에서 섞임) ==')
ne = 0
for p in paras:
    if not p.lstrip().startswith('▦'): continue
    items = [x.strip() for x in re.split(r' \| | / |▸', p) if len(x.strip()) > 14]
    v = [x for x in items if re.search(rules['ending']['verb'], x)]
    n = [x for x in items if re.search(rules['ending']['noun'], re.sub(r'\s*(\[지표 [①-⑤]\]|\([^()]*\))+$', '', x))]
    if v and n and len(v) + len(n) >= 3 and min(len(v), len(n)) >= 1 and len(v) != len(items):
        print(f"  서술형 {len(v)} / 명사형 {len(n)}: …{v[0][-28:]} ↔ …{n[0][-24:]}"); ne += 1
print('== 긴 문장 ==')
nl = 0
for p in paras:
    if p.lstrip().startswith('▦'): continue
    for s in re.split(r'(?<=다)\. ', p):
        if len(s) > rules.get('sentence_max', 120): print(f'  {len(s)}자: {s[:46]}…'); nl += 1
if quoted:
    print(f'(옮겨 실은 시·지문 {len(quoted)}줄은 원문이라 문장 점검에서 뺐다)')
print(f'\n반드시 고침 {nb} · 살펴봄 {nw} · 용어 흔들림 {nt} · 끝맺음 섞임 {ne} · 긴 문장 {nl}')
sys.exit(1 if nb else 0)
