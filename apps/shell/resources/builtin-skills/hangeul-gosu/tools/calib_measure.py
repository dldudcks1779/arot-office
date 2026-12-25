# -*- coding: utf-8 -*-
"""맞춤용 문서(samples/make_calibration.py)에서 부품별 높이를 잰다(렌더러 쪽). 한글 쪽 값과 견주는 법은 refs/calibration.md.
python3 tools/calib_measure.py out/calib.hwpx   → out/calib.hwpx.rhwp.json"""
import sys, os, re, json, glob
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게
HERE = os.path.dirname(os.path.abspath(__file__))
src = os.path.abspath(sys.argv[1]); d = src + '.render'
r = utf8io.run([sys.executable, os.path.join(HERE, 'render.py'), src, d])
if not glob.glob(os.path.join(d, 'r*.svg')):
    sys.exit('렌더러가 쪽 그림을 만들지 못했습니다. refs/external-tools.md의 렌더러 준비를 확인하세요.\n' + (r.stdout + r.stderr)[-600:])
PX = 3.7795
parts = json.load(open(src + '.parts.json', encoding='utf8'))
bars = []
for pi, f in enumerate(sorted(glob.glob(os.path.join(d, 'r*.svg')))):
    s = open(f, encoding='utf8').read(); body = s[s.find('</defs>'):]
    for m in re.finditer(r'<rect[^>]*>', body):
        a = m.group(0)
        if 'fill="#000000"' not in a: continue
        g = lambda k: float(re.search(k + r'="([0-9.]+)"', a).group(1))
        if g('width') > 600: bars.append((pi, g('y') / PX, (g('y') + g('height')) / PX))
res = {}
for k, name in enumerate(parts):
    (p1, t1, b1), (p2, t2, b2) = bars[2 * k], bars[2 * k + 1]
    res[name] = round(t2 - b1, 2) if p1 == p2 else None
    print(f'{name:<16} ' + (f'{t2 - b1:6.2f}mm  ({p1 + 1}쪽)' if p1 == p2 else '쪽을 넘어감'))
json.dump(res, open(src + '.rhwp.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
