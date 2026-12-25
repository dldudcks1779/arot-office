# -*- coding: utf-8 -*-
"""기능 시험 문서: 표 제목 줄 반복, 표 캡션, 겹선·굵은 선 테두리, 각주. 한글에서 열어 눈으로 확인한다.
python3 samples/make_feature_test.py out/feature_test.hwpx"""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'engine'))
from gosu import Book
from hwpx import Cell

out = sys.argv[1] if len(sys.argv) > 1 else 'out/feature_test.hwpx'
b = Book(preset='formal', running_head='기능 시험 문서')
d = b.D
b.chapter('1', '기능 시험')
b.section(1, '각주')
b.para('각주가 달린 문단이다. 문단 끝에 각주 번호가 붙고 쪽 아래에 각주 글이 나와야 한다.', footnote='각주 글이다. 쪽 아래 구분선 밑에 나온다.')
b.para('둘째 각주가 달린 문단이다.', footnote='둘째 각주 글이다.')
b.section(2, '겹선·굵은 선 테두리')
dbl = ('DOUBLE_SLIM', 0.7, '#17396B')
t = d.table([60, 60, 60],
            [[Cell('위아래 겹선', bfid=d.bf(t=dbl, b=dbl), align='CENTER'),
              Cell('굵고 가는 겹선', bfid=d.bf(t=('THICK_SLIM', 1.0, '#17396B'), b=('SLIM_THICK', 1.0, '#17396B')), align='CENTER'),
              Cell('점선·파선', bfid=d.bf(t=('DOT', 0.3, '#17396B'), b=('DASH', 0.3, '#17396B'), l=('DOT', 0.3, '#17396B'), r=('DASH', 0.3, '#17396B')),
                   align='CENTER')]], heights=[9], grid=False)
b._obj(t, prev=1.0, nxt=1.0)
b.section(3, '표 캡션과 제목 줄 반복')
b.para('아래 표는 캡션이 위에 붙고, 쪽을 넘으면 머리행(번호·항목·내용)이 다음 쪽 맨 위에 다시 나와야 한다.')
b.table([20, 60, 100], ['번호', '항목', '내용'], [[str(i), f'항목 {i}', f'{i}번째 줄의 내용이다. 표가 쪽을 넘는지 보려고 길게 만든 표다.'] for i in range(1, 46)],
        caption='<표 1> 제목 줄 반복 시험', repeat_header=True)
b.save(out)
print('saved', out)
