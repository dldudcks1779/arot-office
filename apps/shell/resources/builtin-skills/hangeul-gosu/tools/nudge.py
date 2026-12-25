# -*- coding: utf-8 -*-
"""한글에서 본 뒤 한 번 더 채우기: 한글에서 쪽 아래가 남거나 넘친 만큼을 쪽 채움 상태에 더하고 뺀다.

    python3 tools/nudge.py out.hwpx --page 1 --mm 4        # 1쪽 아래가 4mm 남았다 → 4mm 더 채운다
    python3 tools/nudge.py out.hwpx --page 2 --mm -3       # 2쪽이 3mm 넘쳤다 → 3mm 줄인다
    python3 tools/nudge.py out.hwpx --page 1 --mm 4 --state samples/guide.fit.json     # 상태 파일을 따로 둔 경우

자동 쪽 채움(tools/autofit.py)은 렌더러의 높이로 맞춘다. 한글은 글꼴에 따라 그보다 몇 mm 짧거나 길게 나오므로,
한글에서 쪽 아래를 보고 남은 만큼을 이 도구로 더한 뒤 다시 만들어 확인한다. 늘림 자리가 있는 쪽은 간격으로, 없는 쪽은 줄 간격으로 맞춘다.
"""
import sys, os, json, argparse
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게

ap = argparse.ArgumentParser()
ap.add_argument('out'); ap.add_argument('--page', required=True); ap.add_argument('--mm', type=float, required=True)
ap.add_argument('--state', default=None, help='쪽 채움 상태 파일(기본: <out>.fit.json)')
A = ap.parse_args()
fit = A.state or (A.out + '.fit.json')
st = json.load(open(fit, encoding='utf8')) if os.path.exists(fit) else {'ls': {}, 'fs': {}, 'fx': {}}
st.setdefault('fx', {})
heads = A.out + '.heads.json'
wt = float(json.load(open(heads, encoding='utf8')).get('flex', {}).get(A.page, 0)) if os.path.exists(heads) else 0.0
if wt > 0:
    old = float(st['fx'].get(A.page, 0.0))
    st['fx'][A.page] = round(max(0.0, old + A.mm / wt), 2)
    print(f'{A.page}쪽: 늘림 간격 {old} → {st["fx"][A.page]}mm (늘림 자리 무게 {wt})')
else:
    old = float(st['ls'].get(A.page, 1.0))
    st['ls'][A.page] = round(old * (1 + A.mm / 250.0), 4)
    print(f'{A.page}쪽: 줄 간격 배율 {old} → {st["ls"][A.page]} (늘림 자리가 없어 줄 간격으로 맞춤)')
json.dump(st, open(fit, 'w', encoding='utf8'))
print('상태 파일:', fit, '→ 문서를 다시 만들고 한글에서 확인하세요.')
