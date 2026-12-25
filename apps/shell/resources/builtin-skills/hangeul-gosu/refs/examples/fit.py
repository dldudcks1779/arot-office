# -*- coding: utf-8 -*-
"""쪽마다 줄 간격 배율(ls)로 본문 10쪽을 채운다. 글자 크기 배율(fs)은 좁은 범위에서만 쓴다.
python3 fit.py ver [iters]"""
import sys, os, re, glob, json, subprocess
sys.path.insert(0, '/home/claude/tools')
import svgtext
V = sys.argv[1]; N = int(sys.argv[2]) if len(sys.argv) > 2 else 4
FSP, LSP, CAPP = '/home/claude/gen/fs.json', '/home/claude/gen/ls.json', '/home/claude/gen/fs_cap.json'
TOP, BOT, PX = 75.573, 1046.907, 3.7795
TARGET, LOW, HIGH = 250.5, 248.0, 253.0      # 본문 높이 257mm 가운데 4~9mm를 남긴다(한글의 줄 너비 차이로 한 줄 늘어도 넘치지 않게)
LS_MIN, LS_MAX = 0.84, 1.24
FS_RANGE = {i: (0.94, 1.05) for i in range(1, 11)}
FS_RANGE[6] = (0.9, 1.02)      # Ⅳ장 한 쪽(표가 많은 쪽)
FS_RANGE[2] = (0.94, 1.035); FS_RANGE[4] = (0.94, 1.04)   # 내용이 적은 쪽은 글자를 조금 키움
MARK = ['', '<1쪽 첫 줄의 글>', '<2쪽 첫 줄의 글>', '...']      # 쪽마다 처음에 오는 글(빈칸 없이). 쪽이 밀렸는지 이것으로 안다
def pages(d):
    out = []
    for f in sorted(glob.glob(os.path.join(d, 'r*.svg'))):
        s = open(f).read(); body = s[s.find('</defs>'):]; bott = 0
        for _x, y, _fs, _ch in svgtext.chars(s):
            if TOP < y < BOT: bott = max(bott, y + 2)
        for m in re.finditer(r'<(?:rect|image)[^>]* y="([0-9.]+)"[^>]* height="([0-9.]+)"', body):
            y, h = float(m.group(1)), float(m.group(2))
            if TOP <= y < BOT and y + h <= BOT + 1: bott = max(bott, y + h)
        txt = ''.join(re.findall(r'<text[^>]*>([^<]*)</text>', body)).replace(' ', '').replace(' ', '')
        out.append((round((bott - TOP) / PX, 1), txt[:320]))
    return out
def run():
    r = subprocess.run(['python3', 'build.py', f'/home/claude/out/plan_{V}.hwpx'], cwd='/home/claude/gen', capture_output=True, text=True)
    if 'saved' not in r.stdout: print(r.stdout[-400:], r.stderr[-900:]); sys.exit(1)
    d = f'/home/claude/out/rhwp_{V}'
    subprocess.run(f'rm -rf {d}; timeout 300 python3 /home/claude/rhwp/render.py /home/claude/out/plan_{V}.hwpx {d}', shell=True, capture_output=True)
    return pages(d)
def load(p):
    return {int(k): v for k, v in json.load(open(p)).items()} if os.path.exists(p) else {}
if __name__ == '__main__':
    fs, ls, cap = load(FSP), load(LSP), load(CAPP)
    for it in range(N):
        pg = run()
        start = {}
        for i in range(1, 11):
            for k, (f, t) in enumerate(pg):
                if k >= 1 and MARK[i] in t[:300] and i not in start and k not in start.values():
                    start[i] = k; break
        res, done = [], True
        for i in range(1, 11):
            if i not in start: res.append((i, '?')); done = False; continue
            nxt = start.get(i + 1, len(pg))
            over = nxt - start[i] > 1
            x = pg[start[i]][0]
            cl, cf = ls.get(i, 1.0), fs.get(i, 1.0)
            fmin, fmax = FS_RANGE[i]
            if over or x > HIGH:
                if over: cap[i] = min(cap.get(i, 9), cl)
                if cl > LS_MIN + 1e-4:
                    ls[i] = round(max(LS_MIN, cl * (0.96 if over else 0.985)), 4); done = False
                elif cf > fmin + 1e-4:
                    fs[i] = round(max(fmin, cf * 0.985), 4); done = False
                res.append((i, f'OVER{x}' if over else x))
            elif x < LOW:
                need = (TARGET - x) / x
                new = round(min(LS_MAX, cl * (1 + min(max(need * 0.8, 0.004), 0.05))), 4)
                if i in cap: new = min(new, round(cap[i] * 0.996, 4))
                if new > cl + 0.0004:
                    ls[i] = new; done = False
                elif cf < fmax - 1e-4 and i not in cap:
                    fs[i] = round(min(fmax, cf * (1 + min(max(need * 0.5, 0.003), 0.015))), 4); done = False
                res.append((i, x))
            else:
                res.append((i, x))
        print(it, len(pg), res)
        if done: break
        json.dump(fs, open(FSP, 'w')); json.dump(ls, open(LSP, 'w')); json.dump(cap, open(CAPP, 'w'))
    print('ls', json.dumps(ls), 'fs', json.dumps(fs))
