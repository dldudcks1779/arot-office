# -*- coding: utf-8 -*-
"""부품 높이 맞춤용 문서. 부품 사이에 검은 띠를 두어, 한글과 렌더러에서 부품 하나가 차지하는 높이를 견준다(refs/calibration.md).
python3 samples/make_calibration.py out/calib.hwpx"""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'engine'))
from gosu import Book
from hwpx import Cell

out = sys.argv[1] if len(sys.argv) > 1 else 'out/calib.hwpx'
b = Book(preset=os.environ.get('GOSU_PRESET', 'formal'), page_number=False)
d = b.D
d.lscale = float(os.environ.get('GOSU_LS', '1.0'))      # 줄 간격 배율을 바꿔서도 견줘 본다(GOSU_LS=1.2)
PARTS = []


def bar():
    """검은 띠(높이 1.5mm)."""
    b.add(d.p_obj(d.table([b.W], [[Cell('', bfid=d.bf(fill='#000000'), margin=(0, 0, 0, 0), size=1, line=100)]], heights=[1.5], grid=False),
                  pp=d.pp(align='LEFT', line=100)))


def part(name, fn, new_page=False):
    """띠 - 부품 - 띠. 두 띠 사이의 거리가 그 부품이 차지하는 높이다(부품 위아래 간격 포함)."""
    if new_page: b.page_break()
    bar(); fn(); bar()
    b.gap(1.5)
    PARTS.append(name)


T3 = [['운영 위원회', '교장, 교감, 부장교사', '계획 심의, 예산 조정'], ['실행 팀', '학년별 담당 교사', '학급 문고 정비, 수업 사례 개발'], ['지원 팀', '사서교사', '도서 선정 지원']]
part('줄글 3줄', lambda: b.para('2022 개정 교육과정은 국어과의 「한 학기 한 권 읽기」를 유지하면서 교과 전반의 읽기 활동을 강조한다. 그러나 본교의 2026학년도 독서 실태 조사에서 '
                             '학생의 월평균 독서량은 학년이 올라갈수록 줄었고, 읽은 책을 기록하는 학생은 절반에 미치지 못하였다. 이에 본교는 학급 문고를 정비하고자 한다.'))
part('글머리표 4줄', lambda: b.bullets(['학급 문고를 학년별 교육과정에 맞게 정비한다.', '독서 기록을 교과 수업과 연결한다.', '운영 결과를 관내 학교와 공유한다.', '학기 말 협의에서 점검한다.']))
part('장 제목', lambda: b.chapter('Ⅰ', '운영의 개요'))
part('절 제목', lambda: b.section(1, '운영의 필요성'))
part('표(머리 + 3행)', lambda: b.table([27, 53, 100], ['구분', '구성', '역할'], T3))
part('캡션 표(머리 + 3행)', lambda: b.table([27, 53, 100], ['구분', '구성', '역할'], T3, caption='<표 1> 추진 체계'))
part('이름·내용 표 3행', lambda: b.keyvalue([('학생', '교실에서 책을 읽고 기록하는 습관 형성'), ('교사', '교과 연계 독서 수업 사례 축적'), ('학교', '학급 문고 운영 기준 마련')]))
part('알림 상자', lambda: b.callout('운영 중점', '모든 학급이 주 1회 이상 「함께 읽는 시간」을 운영하고, 학기별로 독서 기록 결과를 점검한다.'))
part('흐름 4단계', lambda: b.flow([('준비(3월)', '▸⇥현황 조사\n▸⇥기준 마련'), ('실행(4~10월)', '▸⇥함께 읽는 시간\n▸⇥교과 연계 수업'), ('점검(7·12월)', '▸⇥결과 분석\n▸⇥학년별 협의'),
                                 ('공유(12월)', '▸⇥사례집 제작\n▸⇥관내 공개')]))
part('카드 3장', lambda: b.cards([('과제 1  학급 문고 정비', '학년별 권장 도서와 교과 연계 도서를 갖춘다.'), ('과제 2  독서 기록 운영', '읽은 책을 한 줄로 기록한다.'),
                                ('과제 3  수업 사례 개발', '독서 기록을 활용한 수업을 개발한다.')]))
part('막대 그래프(두 계열 3줄)', lambda: b.bars([('1~2학년', [58.0, 71.0]), ('3~4학년', [46.0, 63.0]), ('5~6학년', [31.0, 52.0])], unit='%', series=['3월', '12월']), new_page=True)
part('막대 그래프(한 계열 3줄)', lambda: b.bars([('학생', 86.0), ('학부모', 79.0), ('교사', 91.0)], unit='%'))
part('조직도(3칸)', lambda: b.org(('운영 위원회', '교장, 교감, 부장교사'), [('실행 팀', '▸⇥학급 문고 정비\n▸⇥수업 사례 개발'), ('지원 팀', '▸⇥도서 선정 지원\n▸⇥책 읽어 주기'),
                                                                  ('평가 팀', '▸⇥기록 분석\n▸⇥설문')]))
part('참고 줄', lambda: b.note('세부 일정은 학사 일정에 따라 조정할 수 있다.'))
part('소제목', lambda: b.sub('가. 운영 방침'))
part('그림 캡션 줄', lambda: b.caption('[그림 1] 견본 캡션'))
part('참고문헌 2건', lambda: b.references(['교육부(2022). 초등학교 교육과정. 교육부 고시 제2022-33호 [별책 2].', '한글초등학교(2026). 2026학년도 독서교육 선도학교 운영 계획서.']))
part('각주 달린 줄글', lambda: b.para('학급 문고를 정비하고 독서 기록을 수업과 연결하는 「함께 읽는 교실」을 운영하였다.', footnote='「함께 읽는 교실」은 본교가 붙인 운영 이름이다.'))
b.save(out)
import json
json.dump(PARTS, open(out + '.parts.json', 'w', encoding='utf8'), ensure_ascii=False)
print('saved', out, len(PARTS))
