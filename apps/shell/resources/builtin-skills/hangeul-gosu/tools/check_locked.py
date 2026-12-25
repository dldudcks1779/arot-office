# -*- coding: utf-8 -*-
"""확정 문구 점검: 바꾸면 안 되는 문단이 문서에 그대로 있는지 본다.
python3 tools/check_locked.py file.hwpx locked.txt
locked.txt에는 확정된 문단을 한 줄에 하나씩(또는 빈 줄로 나눠) 적는다. 빈칸과 줄 바꿈의 차이는 보지 않는다."""
import sys, re, os, difflib
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게
src, lock = sys.argv[1], sys.argv[2]
here = os.path.dirname(os.path.abspath(__file__))
for f in (src, lock):
    if not os.path.exists(f): sys.exit(f'파일이 없습니다: {f}')
text = utf8io.run([sys.executable, os.path.join(here, 'dumptext.py'), src]).stdout if src.endswith('.hwpx') \
    else open(src, encoding='utf8').read()
norm = lambda s: re.sub(r'[\s ]', '', re.sub(r'\*\*|\{[a-z]:[0-9A-Fa-f]{6}:|\}', '', s))
doc = norm(text)
paras = [p.strip() for p in re.split(r'\n\s*\n|\n', open(lock, encoding='utf8').read()) if len(norm(p)) >= 8]
docp = [norm(p) for p in text.split('\n') if p.strip()]
bad = 0
for p in paras:
    n = norm(p)
    if n in doc: continue
    bad += 1
    best = max(docp, key=lambda d: difflib.SequenceMatcher(None, n, d).ratio()) if docp else ''
    sm = difflib.SequenceMatcher(None, n, best)
    diffs = [f'"{n[i1:i2]}" → "{best[j1:j2]}"' for tag, i1, i2, j1, j2 in sm.get_opcodes() if tag != 'equal'][:4]
    print(f'바뀜: {p[:40]}…')
    print('   ' + ('  /  '.join(diffs) if sm.ratio() > 0.6 else '문서에서 비슷한 문단을 찾지 못함'))
print(f'\n확정 문단 {len(paras)}개 가운데 바뀐 것 {bad}개')
sys.exit(1 if bad else 0)
