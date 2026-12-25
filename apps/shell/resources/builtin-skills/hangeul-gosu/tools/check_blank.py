# -*- coding: utf-8 -*-
"""빈 자리 점검: 쪽마다 본문 안에서 가장 큰 빈 직사각형을 찾아, 그림이나 보조 내용을 넣을 만한 자리를 알려 준다.

    python3 tools/render.py out.hwpx out/render      # PNG=1 환경 변수로 쪽 그림(r00.png …)을 만든다
    python3 tools/check_blank.py out/render [--min 45x30] [--skip 1]

- 글이 짧은 목록·연표·안내 표 옆처럼 한쪽이 길게 비는 자리, 쪽 아래에 남은 자리를 찾는다.
- 찾은 자리마다 크기(mm)와 위치를 적는다. 거기에 그 쪽 내용과 관련된 그림(b.timeline(art=…), b.info(art=…), b.spot_text(), b.gallery())이나
  보조 내용(핵심 숫자, 인용, 확인 목록)을 넣거나, 쪽 구성을 바꿔 메운다.
- --min: 알릴 빈 자리의 가장 작은 크기(가로x세로 mm). --skip: 앞에서 건너뛸 쪽 수(표지).
"""
import sys, os, glob, argparse
from PIL import Image
import numpy as np
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게

ap = argparse.ArgumentParser()
ap.add_argument('dir'); ap.add_argument('--min', default='45x30'); ap.add_argument('--skip', type=int, default=0)
ap.add_argument('--margin', default='15,20,15,20', help='본문 영역 바깥 여백(mm): 왼쪽, 위, 오른쪽, 아래')
A = ap.parse_args()
MW, MH = [float(x) for x in A.min.split('x')]
ML, MT, MR, MB = [float(x) for x in A.margin.split(',')]
CELL = 2.0      # 격자 한 칸(mm)
found = 0
for k, f in enumerate(sorted(glob.glob(os.path.join(A.dir, 'r*.png')))):
    if k < A.skip:
        continue
    im = Image.open(f).convert('L')
    ppm = im.width / 210.0
    box = (int(ML * ppm), int(MT * ppm), int((210 - MR) * ppm), int((297 - MB) * ppm))
    a = np.asarray(im.crop(box))
    gh, gw = int(a.shape[0] / (CELL * ppm)), int(a.shape[1] / (CELL * ppm))
    step = CELL * ppm
    ink = np.zeros((gh, gw), bool)
    for y in range(gh):
        for x in range(gw):
            blk = a[int(y * step):int((y + 1) * step), int(x * step):int((x + 1) * step)]
            ink[y, x] = blk.size > 0 and blk.min() < 235
    # 가장 큰 빈 직사각형(히스토그램 방법)
    best = (0, 0, 0, 0, 0)
    hgt = np.zeros(gw, int)
    for y in range(gh):
        hgt = np.where(ink[y], 0, hgt + 1)
        st = []
        for x in range(gw + 1):
            h = hgt[x] if x < gw else 0
            start = x
            while st and st[-1][1] >= h:
                sx, sh = st.pop()
                area = sh * (x - sx)
                if area > best[0] and (x - sx) * CELL >= MW and sh * CELL >= MH:
                    best = (area, sx, y - sh + 1, x - sx, sh)
                start = sx
            st.append((start, h))
    if best[0]:
        _, x, y, w, h = best
        where = ('오른쪽' if x * CELL > 180 * 0.4 else ('왼쪽' if (x + w) * CELL < 180 * 0.6 else '가운데')) + ' ' + \
                ('아래' if (y + h) * CELL > 257 * 0.85 else ('위' if y * CELL < 257 * 0.2 else '중간'))
        print(f'△ {k + 1 - A.skip}쪽: 빈 자리 {w * CELL:.0f}×{h * CELL:.0f}mm ({where}, 본문 왼쪽 위에서 {x * CELL:.0f}mm·{y * CELL:.0f}mm). 관련 그림이나 보조 내용으로 채운다')
        found += 1
print(f'빈 자리 점검: 알릴 자리 {found}곳')
