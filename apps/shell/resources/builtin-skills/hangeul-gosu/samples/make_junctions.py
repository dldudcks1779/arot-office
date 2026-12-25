# -*- coding: utf-8 -*-
"""부품을 이어 붙인 자리의 높이 맞춤용 문서(refs/calibration.md). 띠와 띠 사이가 이음새 하나다.
GOSU_PRESET=refined GOSU_LS=1.16 python3 samples/make_junctions.py out/junc.hwpx && python3 tools/calib_measure.py out/junc.hwpx"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'engine'))
from gosu import Book
from hwpx import Cell
out = sys.argv[1] if len(sys.argv) > 1 else 'out/junc.hwpx'
b = Book(preset=os.environ.get('GOSU_PRESET', 'refined'), page_number=False)
d = b.D
d.lscale = float(os.environ.get('GOSU_LS', '1.16'))
PARTS = []
def bar():
    b.add(d.p_obj(d.table([b.W], [[Cell('', bfid=d.bf(fill='#000000'), margin=(0, 0, 0, 0), size=1, line=100)]], heights=[1.5], grid=False), pp=d.pp(align='LEFT', line=100)))
def part(name, fn, new_page=False):
    if new_page: b.page_break()
    bar(); fn(); bar(); b.gap(1.5); PARTS.append(name)
def flat(fn):
    """위 간격 없이 놓는다(쪽 맨 위처럼)."""
    keep = b._top; b._top = lambda pb=False: True
    try: fn()
    finally: b._top = keep
P = lambda: b.para('학급 문고를 정비하고 독서 기록을 수업과 연결하는 「함께 읽는 교실」을 운영하였다.')
SEC = lambda: b.section(1, '운영의 필요성')
CH = lambda: b.chapter('Ⅰ', '운영의 개요')
TB = lambda cap=None: b.table([27, 53, 100], ['구분', '구성', '역할'], [['운영 위원회', '교장, 교감', '계획 심의'], ['실행 팀', '담당 교사', '문고 정비']], caption=cap)
BARS = lambda: b.bars([('학생', 86.0), ('교사', 91.0)], unit='%')
CAP = lambda: b.caption('[그림 1] 견본 캡션')
BUL = lambda: b.bullets(['학급 문고를 학년별 교육과정에 맞게 정비한다.', '독서 기록을 교과 수업과 연결한다.'])
part('J01 줄글→절', lambda: (P(), SEC()))
part('J02 줄글→빈줄2.8→절(간격0)', lambda: (P(), b.gap(2.8), flat(SEC)))
part('J03 막대→캡션→절', lambda: (BARS(), CAP(), SEC()))
part('J04 막대→캡션→빈줄→절0', lambda: (BARS(), CAP(), b.gap(2.8), flat(SEC)))
part('J05 표→절', lambda: (TB(), SEC()))
part('J06 표→빈줄→절0', lambda: (TB(), b.gap(2.8), flat(SEC)))
part('J07 캡션표→절', lambda: (TB('<표 1> 추진 체계'), SEC()))
part('J08 글머리표→장', lambda: (BUL(), CH()), new_page=True)
part('J09 글머리표→빈줄4→장0', lambda: (BUL(), b.gap(4.0), flat(CH)))
part('J10 장→절', lambda: (CH(), SEC()))
part('J11 알림→절', lambda: (b.callout('유의점', '학생의 독서 기록은 평가에 반영하지 않는다.'), SEC()))
part('J12 줄글→표', lambda: (P(), TB()))
part('J13 절→줄글→글머리표→절', lambda: (SEC(), P(), BUL(), SEC()))
part('J14 캡션줄→절', lambda: (CAP(), SEC()))
part('J16 줄글→줄글', lambda: (P(), P()))
b.save(out)
json.dump(PARTS, open(out + '.parts.json', 'w', encoding='utf8'), ensure_ascii=False)
print('saved', len(PARTS))
