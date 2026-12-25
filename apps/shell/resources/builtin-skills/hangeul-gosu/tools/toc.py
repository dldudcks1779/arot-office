# -*- coding: utf-8 -*-
"""차례의 쪽 번호를 채운다. 문서를 만들어 렌더러로 쪽을 나눈 뒤, 장·절 제목이 놓인 쪽을 찾아 <출력 경로>.toc.json에 적고 다시 만든다.

    python3 tools/toc.py build.py out/report.hwpx

조건
- build.py는 `python3 build.py <출력 경로>`로 문서를 만들고, gosu.Book의 b.toc()를 쓴다(entries를 주지 않은 자동 차례).
- 쪽 채움(tools/autofit.py)을 쓰는 문서는 쪽 채움을 먼저 끝낸 뒤에 돌린다. 쪽이 달라지면 다시 돌린다.
- 렌더러가 나눈 쪽은 한글과 다를 수 있다. 쪽마다 b.page(n)이나 page_break로 쪽을 정해 둔 문서가 아니면 한글에서 차례의 쪽 번호를 꼭 대조한다.
"""
import sys, os, re, glob, json
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pagetext
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게
script, out = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
TOC = out + '.toc.json'
norm = lambda s: re.sub(r'\s', '', s)


def build():
    env = dict(os.environ)
    for k in ('GOSU_FIT', 'HWPX_TIGHT'):      # 쪽 채움 상태가 있으면 그대로 쓴다
        f = out + ('.fit.json' if k == 'GOSU_FIT' else '.tight.json')
        if os.path.exists(f): env.setdefault(k, f)
    r = utf8io.run([sys.executable, script, out], env=env)
    if r.returncode or not os.path.exists(out):
        sys.exit('문서를 만들지 못했습니다:\n' + r.stdout[-400:] + r.stderr[-1200:])
    d = out + '.render'
    for f in glob.glob(os.path.join(d, 'r*.svg')): os.remove(f)
    r = utf8io.run([sys.executable, os.path.join(HERE, 'render.py'), out, d])
    if not glob.glob(os.path.join(d, 'r*.svg')):      # 문서는 이미 만들었다: 차례 쪽 번호만 비워 두고 알린다
        print('렌더러가 쪽 그림을 만들지 못해 차례 쪽 번호 채우기를 건너뜁니다. 문서는 쪽 번호 없이 만들었습니다:', out)
        print('  렌더러 준비는 refs/external-tools.md(bash tools/setup_renderer.sh, 윈도는 python tools/setup_renderer.py, 또는 GOSU_RENDER_CMD). 차례 쪽 번호는 한글에서 확인하세요.')
        print('  ' + (r.stdout[-300:] + r.stderr[-600:]).strip().replace('\n', '\n  '))
        sys.exit(0)
    return [x['text'] for x in pagetext.page_infos(out, d)[0]]


if os.path.exists(TOC): os.remove(TOC)
texts = build()
info = json.load(open(out + '.heads.json', encoding='utf8'))
if not info.get('toc'):
    sys.exit('이 문서에는 b.toc()가 없습니다.')
heads = info['heads']
titles = [norm(h[2]) for h in heads]
span = pagetext.toc_span(texts, heads)
if span is None:
    sys.exit(f'차례에서 첫 제목을 찾지 못했습니다: {heads[0][2]}')
first, toc_end = [span[0]], span[1]
body, miss = pagetext.walk(texts, titles, toc_end + 1)
if miss:
    print('본문에서 못 찾은 제목(쪽 번호가 비게 됩니다):', ', '.join(miss[:5]))
if info.get('num_after_toc'):
    start = toc_end + 1                            # 차례 다음 쪽이 1쪽
elif info.get('cover'):
    start = 1                                      # 표지 다음 쪽이 1쪽
else:
    start = 0
pages = {str(i): p - start + 1 for i, p in enumerate(body) if p is not None}
json.dump({'pages': pages, 'toc_pages': [first[0] + 1, toc_end + 1], 'total': len(texts)}, open(TOC, 'w', encoding='utf8'), ensure_ascii=False)
texts2 = build()
print(f'차례: {first[0] + 1}~{toc_end + 1}쪽, 본문 1쪽 = 전체의 {start + 1}쪽째, 전체 {len(texts2)}쪽')
for i, h in enumerate(heads):
    print(f'  {"  " * (h[0] - 1)}{h[1]}. {h[2]}  {pages.get(str(i), "?")}')
if len(texts2) != len(texts):
    print(f'주의: 쪽 번호를 넣은 뒤 전체 쪽수가 {len(texts)}쪽에서 {len(texts2)}쪽으로 달라졌습니다. 다시 돌리세요.')
print('한글에서 차례의 쪽 번호와 실제 쪽을 대조하세요.')
