# -*- coding: utf-8 -*-
"""꼬리 줄(한두 글자·한 낱말만 넘어간 줄) 정리. 지금 판과 글자를 넓힌 판(한글의 줄 너비가 rhwp보다 넓은 것을 흉내)을 함께 보고,
어느 쪽에서든 꼬리 줄이 생기는 문단의 자간을 줄인다(tight.json, 문단 글 지문 기준). 줄여도 안 되는 문단은 보고한다.
python3 tailfix.py ver [돌림 횟수=4]"""
import sys, re, glob, json, os, zipfile, subprocess
from lxml import etree
sys.path.insert(0, '/home/claude/tools')
import svgtext
V = sys.argv[1]; N = int(sys.argv[2]) if len(sys.argv) > 2 else 4
TP = '/home/claude/gen/tight.json'
HP = '{http://www.hancom.co.kr/hwpml/2011/paragraph}'
STRESS = [1.0, 1.025, 1.05]
MAXC = 4
def build(r):
    out = f'/home/claude/out/plan_{V}_t{int(r * 1000)}.hwpx'; d = f'/home/claude/out/rhwp_{V}_t{int(r * 1000)}'
    env = dict(os.environ, RSTRESS=str(r))
    x = subprocess.run(['python3', 'build.py', out], cwd='/home/claude/gen', capture_output=True, text=True, env=env)
    if 'saved' not in x.stdout: print(x.stdout[-300:], x.stderr[-800:]); sys.exit(1)
    subprocess.run(f'rm -rf {d}; timeout 300 python3 /home/claude/rhwp/render.py {out} {d}', shell=True, capture_output=True)
    return out, d
def paras(hw):
    root = etree.fromstring(zipfile.ZipFile(hw).read('Contents/section0.xml'))
    ps = []
    for p in root.iter(HP + 'p'):
        t = ''
        for run in p.findall(HP + 'run'):
            for tt in run.findall(HP + 't'):
                t += ''.join(tt.itertext())
                if tt.find(HP + 'lineBreak') is not None: t += '\x01'      # 구절 줄 나눔이 있는 문단
        n = re.sub(r'\s', '', t)
        if len(n) >= 6: ps.append((p.get('id'), n))
    return ps
def tails(hw, d):
    ps = paras(hw); pm = json.load(open(hw + '.pidmap.json'))
    found = {}
    for f in sorted(glob.glob(os.path.join(d, 'r*.svg')))[1:]:
        L = svgtext.lines(open(f).read())
        for i in range(1, len(L)):
            a, b = L[i - 1], L[i]
            bt = re.sub(r'\s', '', b['t']); at = re.sub(r'\s', '', a['t'])
            core = re.sub(r'[^0-9A-Za-z가-힣]', '', bt)
            if not (0 < b['y'] - a['y'] <= 2.1 * max(a['fs'], b['fs'])): continue
            wa, wb = a['x1'] - a['x0'] + a['fs'], b['x1'] - b['x0'] + b['fs']
            # 꼬리: 네 글자 이하이거나, 앞줄 너비의 13%도 안 되는 짧은 줄(인용 표시 '2026c).' 같은 것)
            short = (len(core) <= MAXC and 1 <= len(bt) <= MAXC + 2) or (1 <= len(core) <= 7 and wb <= 0.13 * wa)      # 기호만 넘어간 줄(」, ) 등)도 꼬리
            if not (short and len(at) >= 7): continue
            key = at[-9:] + bt
            for pid, n in ps:
                if '\x01' in n: continue
                if n.endswith(key):
                    k = pm.get(pid)
                    if k: found[k] = (at[-10:] + ' / ' + bt, os.path.basename(f)[1:3])
    return found
try: t = json.load(open(TP))
except Exception: t = {}
STEP = {0: -3, -3: -5, -5: -7, -7: -9, -9: 0.01}
for it in range(N):
    allf = {}
    for r in STRESS:
        hw, d = build(r)
        for k, v in tails(hw, d).items(): allf.setdefault(k, (v[0], v[1], r))
    n = 0; stuck = []
    for k, (txt, pg, r) in allf.items():
        cur = t.get(k, 0)
        nxt = STEP.get(cur)
        if nxt is None or nxt == 0.01:
            t[k] = 0.01; stuck.append((pg, txt, r))
        else:
            t[k] = nxt; n += 1
    json.dump(t, open(TP, 'w'))
    print(it, 'tails', len(allf), 'tightened', n, 'stuck', len(stuck))
    if n == 0: break
build(1.0)
print('--- 자간으로 풀리지 않은 꼬리 줄(구절 줄 나눔이나 칸 너비로 고칠 것)')
for pg, txt, r in sorted(stuck): print(pg, txt, f'(x{r})')
