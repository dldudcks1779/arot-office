# -*- coding: utf-8 -*-
"""채워 넣기 시험용 빈 양식을 만든다. tools/fill_form.py로 채운다.
python3 samples/make_form.py out/form.hwpx
python3 tools/fill_form.py out/form.hwpx out/form_filled.hwpx samples/form_data.json"""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'engine'))
from gosu import Book
from hwpx import Cell

out = sys.argv[1] if len(sys.argv) > 1 else 'out/form.hwpx'
b = Book(preset='formal', page_number=False)
d, C = b.D, b.C
d.p  # noqa
b.add(d.p('{{연도}}학년도 독서교육 선도학교 운영 신청서', pp=d.pp(align='CENTER', line=140, nxt=3.0), size=16, bold=True, color=C['ink']))
ln = ('SOLID', 0.2, '#000000')
lab = lambda t: Cell(t, bfid=d.bf(fill=C['head_fill'], all=ln), align='CENTER', va='CENTER', size=10, bold=True)
val = lambda cs=1: Cell('', cs=cs, bfid=d.bf(all=ln), va='CENTER', size=10)
t = d.table([30, 60, 30, 60],
            [[lab('학교명'), val(), lab('담당자'), val()],
             [lab('학급 수'), val(), lab('학생 수'), val()],
             [Cell('운영 목표', cs=4, bfid=d.bf(fill=C['head_fill'], all=ln), align='CENTER', va='CENTER', size=10, bold=True)],
             [val(4)]],
            heights=[9, 9, 8, 24], grid=False)
b._obj(t)
# 제목 문단 + 색 글씨 안내문 + 빈 문단, 빈 줄이 있는 예산표(합계 줄)
b.add(d.p('1. 운영 계획', pp=d.pp(line=160, prev=5.0), size=12, bold=True, color=C['ink']))
b.add(d.p('{c:0000FF:※ 운영 계획을 3줄 이내로 씁니다.}', pp=d.pp(line=160), size=10))
b.add(d.p('', pp=d.pp(line=160), size=11))
b.add(d.p('2. 예산', pp=d.pp(line=160, prev=4.0), size=12, bold=True, color=C['ink']))
t2 = d.table([30, 90, 60],
             [[lab('항목'), lab('산출 근거'), lab('금액(원)')],
              [val(), val(), val()], [val(), val(), val()],
              [lab('합계'), val(), val()]],
             heights=[8, 8, 8, 8], grid=False)
b._obj(t2)
b.add(d.p('문의: **교무실**(전화 000-0000)', pp=d.pp(line=160, prev=3.0), size=10))
b.add(d.p('위와 같이 신청합니다.', pp=d.pp(align='CENTER', line=160, prev=6.0), size=11))
b.add(d.p('○○○○. ○○. ○○.', pp=d.pp(align='CENTER', line=160), size=11))
b.add(d.p('{{학교명}}장', pp=d.pp(align='CENTER', line=160, prev=3.0), size=14, bold=True))
b.save(out)
print('saved', out)
