# -*- coding: utf-8 -*-
"""두 판의 글을 견주어 '고친 곳 전후 목록'을 만든다(마크다운 표). 서식만 바뀐 곳은 나오지 않는다.
python3 tools/difftext.py old.hwpx new.hwpx [-o changes.md] [--full]
파일은 hwpx나 txt. 바뀐 문단은 전·후를 나란히 적고 바뀐 부분을 굵게 표시한다. 새로 생긴 문단과 없어진 문단은 따로 모은다."""
import sys, re, os, difflib
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게
FULL = '--full' in sys.argv      # 바뀌지 않은 부분도 줄이지 않고 다 싣는다
args = [a for a in sys.argv[1:] if a not in ('-o', '--full')]
out = sys.argv[sys.argv.index('-o') + 1] if '-o' in sys.argv else None
if out: args.remove(out)
old, new = args[0], args[1]
here = os.path.dirname(os.path.abspath(__file__))


def load(f):
    if not os.path.exists(f): sys.exit(f'파일이 없습니다: {f}')
    t = utf8io.run([sys.executable, os.path.join(here, 'dumptext.py'), f]).stdout if f.endswith('.hwpx') \
        else open(f, encoding='utf8').read()
    return [l.strip() for l in t.split('\n') if l.strip()]


def mark(a, b):
    """두 글에서 서로 다른 부분을 **굵게** 표시해 돌려준다."""
    sm = difflib.SequenceMatcher(None, a, b, autojunk=False)
    ra, rb = '', ''
    ops = sm.get_opcodes()
    for k, (tag, i1, i2, j1, j2) in enumerate(ops):
        if tag == 'equal':
            seg = a[i1:i2]
            if len(seg) > 60 and not FULL:      # 바뀌지 않은 긴 부분은 앞뒤 22자만 남긴다
                seg = ('' if k == 0 else seg[:22]) + ' … ' + ('' if k == len(ops) - 1 else seg[-22:])
            ra += seg; rb += seg
        else:
            if i2 > i1: ra += '**' + a[i1:i2] + '**'
            if j2 > j1: rb += '**' + b[j1:j2] + '**'
    return ra, rb


esc = lambda s: s.replace('|', '¦')
A, B = load(old), load(new)
sm = difflib.SequenceMatcher(None, A, B, autojunk=False)
changed, added, removed = [], [], []
for tag, i1, i2, j1, j2 in sm.get_opcodes():
    if tag == 'equal': continue
    xs, ys = A[i1:i2], B[j1:j2]
    used = set()
    for x in xs:      # 없어진 문단마다 가장 닮은 새 문단을 찾아 짝짓는다
        best, br = None, 0.55
        for k, y in enumerate(ys):
            if k in used: continue
            r = difflib.SequenceMatcher(None, x, y, autojunk=False).ratio()
            if r > br: best, br = k, r
        if best is None: removed.append(x)
        else:
            used.add(best); changed.append(mark(x, ys[best]))
    added += [y for k, y in enumerate(ys) if k not in used]
L = [f'# 고친 곳 전후 목록', '', f'- 전: {os.path.basename(old)}', f'- 후: {os.path.basename(new)}',
     f'- 바뀐 문단 {len(changed)} · 새 문단 {len(added)} · 없어진 문단 {len(removed)}', '']
if changed:
    L += ['## 바뀐 문단', '', '| 번호 | 전 | 후 |', '|---|---|---|'] + [f'| {i} | {esc(a)} | {esc(b)} |' for i, (a, b) in enumerate(changed, 1)] + ['']
if added:
    L += ['## 새 문단', ''] + [f'- {x}' for x in added] + ['']
if removed:
    L += ['## 없어진 문단', ''] + [f'- {x}' for x in removed] + ['']
res = '\n'.join(L)
if out:
    open(out, 'w', encoding='utf8').write(res); print(f'바뀐 문단 {len(changed)} · 새 문단 {len(added)} · 없어진 문단 {len(removed)} → {out}')
else:
    print(res)
