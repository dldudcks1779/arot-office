# -*- coding: utf-8 -*-
"""렌더러 없이 쪽 채우기(Claude 앱·ChatGPT·Gemini 웹처럼 렌더러를 못 쓰는 곳). 많이 빈 쪽(어림 80% 아래) 뒤의 억지 쪽 나눔을 풀어
다음 쪽 내용을 이어 쓴다. 꽉 찬 쪽(어림 97% 넘음) 뒤의 억지 쪽 나눔도 푼다(넘치면 다음 쪽이 한두 줄만 남고 비므로).
쪽 수를 정해 둔 계획보다 '쪽 아래가 크게 빈 문서'를 막는 것이 먼저다.

    python3 tools/flowfit.py build.py out.hwpx          # build.py는 쪽마다 b.page(n)을 부르는 만드는 스크립트

- 결과는 <출력>.fit.json의 'join'(앞 쪽에 이어 쓰는 쪽 번호)에 남는다. Book(fit_state=…)로 넘기면 같은 모양으로 다시 만든다.
- 표지·차례 쪽, 마지막 쪽은 건드리지 않는다. b.page()가 아닌 page_break()·chapter(page_break=True)로 나눈 쪽은 풀지 못하니 그렇게 나누지 않는다.
- 렌더러가 있으면 tools/autofit.py가 정확히 재서 채운다(그쪽이 먼저다). 어림이라 마지막 확인은 한글에서 한다.
"""
import sys, os, json
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import estimate
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게

if len(sys.argv) < 3: sys.exit(__doc__)
script, out = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
FIT = out + '.fit.json'
LOW = 0.80
HIGH = 0.97      # 억지 쪽 나눔 앞 쪽이 이만큼 차면 어림 오차(±7%)로 넘칠 수 있다: 넘치면 다음 쪽이 한두 줄만 남고 비므로 쪽 나눔을 푼다
st = json.load(open(FIT, encoding='utf8')) if os.path.exists(FIT) else {}
st.setdefault('join', [])
norm = lambda t: (t or '').replace(' ', '')


def build():
    json.dump(st, open(FIT, 'w', encoding='utf8'), ensure_ascii=False)
    r = utf8io.run([sys.executable, script, out], env=dict(os.environ, GOSU_FIT=FIT))
    if r.returncode or not os.path.exists(out):
        sys.exit('문서를 만들지 못했습니다:\n' + r.stderr[-1200:])


for it in range(30):
    build()
    marks = json.load(open(out + '.marks.json', encoding='utf8')) if os.path.exists(out + '.marks.json') else {}
    if not marks:
        sys.exit('쪽 표지가 없습니다. 만드는 스크립트에서 쪽마다 b.page(n)을 불러 주세요.')
    H, pgs = estimate.flow(out)
    active = [k for k in sorted(marks, key=int) if k not in st['join']]
    starts = [i for i, p in enumerate(pgs) if (p['forced'] or i == 0) and not p['kind']]      # 억지 쪽 나눔으로 시작한 쪽(표지·차례 빼고)
    by_order = dict(zip(starts, active)) if len(starts) == len(active) else {}      # 쪽 나눔 수가 쪽 표지 수와 같으면 차례대로 짝짓는다
    cand = None
    for i, p in enumerate(pgs[:-1]):
        if p['kind'] or LOW <= p['fill'] < HIGH: continue
        nx = pgs[i + 1]
        if not nx['forced']: continue
        n = by_order.get(i + 1) or next((k for k in active if norm(marks[k])[:12] and norm(marks[k])[:12] in norm(nx['top'])), None)
        if n and n not in st['join']: cand = n; break
    if not cand: break
    st['join'].append(cand)
build()
H, pgs = estimate.flow(out)
print(f'이어 쓴 쪽: {", ".join(st["join"]) or "없음"} | 쪽 어림: ' + ', '.join(f'{i}쪽 {p["kind"] or format(p["fill"], ".0%")}' for i, p in enumerate(pgs, 1)))
low = [i for i, p in enumerate(pgs[:-1], 1) if not p['kind'] and p['fill'] < LOW]
if low: print('  아직 많이 빈 쪽: ' + ', '.join(f'{i}쪽' for i in low) + ' → page_break()로 나눈 곳이면 b.page()로 바꾸거나, 받은 자료 안에서 내용을 더한다')
