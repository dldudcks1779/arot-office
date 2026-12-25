# -*- coding: utf-8 -*-
"""쪽 채움 맞춤(한글 여유 포함). 지금 판(글자 너비 100%)과 넓힌 판(102%)을 함께 만들어,
넓힌 판에서도 쪽이 넘치지 않는 범위에서 지금 판의 쪽을 가장 많이 채운다.
python3 fit2.py ver [iters]"""
import sys, os, re, json, subprocess, importlib.util
sys.argv_keep = sys.argv[:]
V = sys.argv[1]; N = int(sys.argv[2]) if len(sys.argv) > 2 else 6
spec = importlib.util.spec_from_file_location('fit', '/home/claude/tools/fit.py'); fit = importlib.util.module_from_spec(spec)
sys.argv = ['fit.py', V, '0']; spec.loader.exec_module(fit)
ST = float(os.environ.get('STRESSFIT', '1.02'))
LOW, HIGH, SMAX = [float(x) for x in os.environ.get('FITRANGE', '244.5,252.5,255.8').split(',')]      # 지금 판의 쪽 높이 범위, 넓힌 판의 한계(본문 높이 257mm)
TGT = (LOW + HIGH) / 2 + 0.5
def run(r):
    out = f'/home/claude/out/plan_{V}{"" if r == 1 else "_s"}.hwpx'; d = f'/home/claude/out/rhwp_{V}{"" if r == 1 else "_s"}'
    x = subprocess.run(['python3', 'build.py', out], cwd='/home/claude/gen', capture_output=True, text=True, env=dict(os.environ, RSTRESS=str(r)))
    if 'saved' not in x.stdout: print(x.stdout[-300:], x.stderr[-900:]); sys.exit(1)
    subprocess.run(f'rm -rf {d}; timeout 300 python3 /home/claude/rhwp/render.py {out} {d}', shell=True, capture_output=True)
    return fit.pages(d)
def starts(pg):
    st = {}
    for i in range(1, 11):
        for k, (f, t) in enumerate(pg):
            if k >= 1 and fit.MARK[i] in t[:300] and i not in st and k not in st.values():
                st[i] = k; break
    return st
fs, ls = fit.load(fit.FSP), fit.load(fit.LSP)
cap = {}
for it in range(N):
    pn, ps = run(1.0), run(ST)
    sn, ss = starts(pn), starts(ps)
    res, done = [], True
    for i in range(1, 11):
        if i not in sn or i not in ss: res.append((i, '?')); done = False; continue
        over_n = sn.get(i + 1, len(pn)) - sn[i] > 1
        over_s = ss.get(i + 1, len(ps)) - ss[i] > 1
        x, xs = pn[sn[i]][0], ps[ss[i]][0]
        cl, cf = ls.get(i, 1.0), fs.get(i, 1.0)
        fmin, fmax = fit.FS_RANGE[i]
        if over_n or over_s or x > HIGH or xs > SMAX:
            cap[i] = min(cap.get(i, 9), cl)
            step = 0.965 if over_n else (0.98 if over_s else 0.99)
            if cl > fit.LS_MIN + 1e-4:
                ls[i] = round(max(fit.LS_MIN, cl * step), 4); done = False
            elif cf > fmin + 1e-4:
                fs[i] = round(max(fmin, cf * 0.985), 4); done = False
            res.append((i, f'{"N" if over_n else ""}{"S" if over_s else ""}{x}/{xs}'))
        elif x < LOW and i not in cap:
            need = (TGT - x) / x
            new = round(min(fit.LS_MAX, cl * (1 + min(max(need * 0.7, 0.004), 0.04))), 4)
            if new > cl + 0.0004: ls[i] = new; done = False
            res.append((i, f'{x}/{xs}'))
        else:
            res.append((i, f'{x}/{xs}'))
    print(it, len(pn), len(ps), res)
    if done: break
    json.dump(fs, open(fit.FSP, 'w')); json.dump(ls, open(fit.LSP, 'w'))
run(1.0)
print('ls', json.dumps(ls), 'fs', json.dumps(fs))
