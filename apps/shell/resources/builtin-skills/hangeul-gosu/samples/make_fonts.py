# -*- coding: utf-8 -*-
"""글꼴 짝 견본(정제형, 2쪽): engine/gosu.py의 FONT_SETS 13가지를 같은 글로 찍어 본다.
모두 윈도용 한글을 깔면 함께 깔리는 글꼴이라 한글이 있는 컴퓨터에서는 그대로 보인다. Book(fonts='이름')으로 고른다.
쪽 그림(렌더러)에는 글꼴이 대신 그려지므로 생김새는 한글에서 연 화면으로 본다.

python3 samples/make_fonts.py out/fonts.hwpx"""
import sys, os
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'engine'))
from gosu import Book, FONT_SETS, FONT_INFO
from hwpx import Cell

out = sys.argv[1] if len(sys.argv) > 1 else 'out/fonts.hwpx'
# 쪽 채움 도구를 쓰지 않는다: 한 쪽이 거의 표 하나라, 렌더러에 맞춰 줄 간격을 늘리면 한글에서는 큰 제목 글꼴 칸이 늘어나 표가 다음 쪽으로 넘어간다.
# 칸 높이(H1, H2)를 한글에서 연 화면에 맞춰 정했다.
b = Book(preset='refined', theme='nordic-sand', running_head='한글 고수 글꼴 짝 견본', tight_state=os.path.join(HERE, 'fonts.tight.json'))
d, C = b.D, b.C
P1 = b.series(1)[1:]


def row(name):
    body, head, disp, num, table = FONT_SETS[name]
    ko, use = FONT_INFO[name]
    left = [d.p(name, pp=d.pp(align='LEFT', line=120), size=10.5, bold=True, color=C['ink'], font='한컴 윤고딕 250'),
            d.p(ko, pp=d.pp(align='LEFT', line=125, prev=0.6, keep_word=True), size=8.6, color=C['muted'], font='한컴 윤고딕 230'),
            d.p(use, pp=d.pp(align='LEFT', line=125, prev=0.6, keep_word=True), size=8.2, color=C['text'], font='한컴 윤고딕 230')]
    mid = [d.p('2027 청년 일자리 사업 계획', pp=d.pp(align='LEFT', line=115), size=16, bold=True, color=C['ink'], font=disp),
           d.p('1. 추진 배경과 목적', pp=d.pp(align='LEFT', line=120, prev=0.8), size=11.5, bold=True, color=C['accent'], font=head),
           d.p('실습 12주와 직무 교육으로 청년이 지역 기업에 머물게 한다. 시범 사업의 정착률은 68%였다.', pp=d.pp(align='LEFT', line=140, prev=0.6, keep_word=True),
               size=10, color=C['text'], font=body)]
    right = [d.p(f'{{b:{P1}:120}}명', pp=d.pp(align='CENTER', line=110), size=20, bold=True, color=C['ink'], font=num),
             d.p('표 글  구분 · 내용', pp=d.pp(align='CENTER', line=125, prev=1.0), size=9, color=C['text'], font=table),
             d.p(f'본문 {body}', pp=d.pp(align='CENTER', line=120, prev=0.8, keep_word=True), size=7.6, color=C['muted'], font='한컴 윤고딕 230')]
    ln = ('SOLID', 0.12, '#C8C8C8')
    return [Cell(left, va='CENTER', margin=(1.6, 1.6, 1.2, 1.2), bfid=d.bf(b=ln)),
            Cell(mid, va='CENTER', margin=(2.4, 1.6, 1.2, 1.2), bfid=d.bf(b=ln, fill=None)),
            Cell(right, va='CENTER', margin=(1.0, 1.0, 1.2, 1.2), bfid=d.bf(b=ln, fill='#F7F5F0'))]


names = list(FONT_SETS)
W = b.W
cw = [40.0, round(W - 40.0 - 38.0, 2), 38.0]
H1, H2 = float(os.environ.get('H1', 32.0)), float(os.environ.get('H2', 30.0))      # 한글에서는 큰 제목 글꼴의 줄이 렌더러보다 높아 칸이 늘어난다: 쪽마다 여유를 둔다
b.page(1)
b.chapter('01', '글꼴 짝 13가지', lede='본문·제목·표지·숫자·표 다섯 자리의 글꼴을 한 번에 고른다. 모두 한글에 딸려 오는 글꼴이다.')
b._obj(d.table(cw, [row(n) for n in names[:7]], heights=[H1] * 7, grid=False), prev=0.6, nxt=1.0)
b.page(2)
b.chapter('02', '글꼴 짝 13가지(이어서)', lede="Book(fonts='이름')으로 고른다. 다섯 글꼴을 직접 줄 수도 있다: Book(fonts=('본문', '제목', '표지', '숫자', '표')).")
b._obj(d.table(cw, [row(n) for n in names[7:]], heights=[H2] * 6, grid=False), prev=0.6, nxt=1.0)
b.section(1, '고르는 법')
b.bullets(['격식이 필요한 계획서·공문은 classic이나 myeongjo, 보고서는 modern이나 humanist, 안내·소식은 friendly·round·handwrite가 어울린다.',
           '한 문서에 글꼴 집안은 셋까지. 제목만 바꾸고 본문은 그대로 두면 읽기 편하다.',
           '한글이 깔린 윈도 컴퓨터에서는 열세 짝이 모두 그대로 보인다(한글 2022에서 확인). 글꼴이 없는 곳에서는 함초롬으로 바뀌도록 대체 글꼴을 넣어 두었다.',
           '한컴독스 웹·맥·모바일처럼 글꼴이 적을 수 있는 곳에서도 같은 모양이어야 하면 basic을 쓴다.'])
b.save(out)
print('saved', out)
