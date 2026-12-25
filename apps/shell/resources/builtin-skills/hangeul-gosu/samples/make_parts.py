# -*- coding: utf-8 -*-
"""부품 견본: 디자인 부품을 프리셋별로 한 문서에 늘어놓는다. 한글초등학교는 지어낸 학교이고 숫자도 견본용이다.

    python3 samples/make_parts.py casual samples/out/parts_casual.hwpx
    GOSU_PRESET=casual python3 tools/autofit.py samples/make_parts.py samples/out/parts_casual.hwpx     # 쪽 채움
"""
import sys, os
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'engine'))
from gosu import Book

# 쓰는 법 두 가지: make_parts.py <프리셋> <출력>  |  GOSU_PRESET=<프리셋> make_parts.py <출력> (tools/autofit.py가 이렇게 부른다)
if len(sys.argv) > 2:
    preset, out = sys.argv[1], sys.argv[2]
else:
    preset = os.environ.get('GOSU_PRESET', 'casual')
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'out', f'parts_{preset}.hwpx')
b = Book(preset=preset, running_head='한글 고수 부품 견본', images=os.path.join(HERE, 'images'), fit_state=os.path.join(HERE, f'parts_{preset}.fit.json'))

b.page(1)
b.hero('「함께 읽는 교실」 운영 결과', '한글초등학교 2026학년도 독서교육 운영 결과 요약', tag='부품 견본', scene='books', issue='2026. 12. 한글초등학교')
b.tags(['아침 독서', '학급 문고', '독서 기록', '작가와의 만남'])
b.chapter('1', '주요 실적', lede='참여 학급과 대출 권수가 모두 늘었고, 만족도는 학생·학부모 모두 높게 나왔다.')
b.tiles([('24', '학급', '참여 학급', '전 학년'), ('3,180', '권', '학급 문고 대출'), ('92', '%', '학생 만족도'), ('17', '회', '작가와의 만남')])
b.section(1, '참여와 만족')
b.donuts([(92, '학생 만족도', '4점 이상 응답'), (88, '학부모 만족도', '4점 이상 응답'), (76, '기록 참여율', '주 1회 이상')])
b.section(2, '월별 대출 권수')
b.linechart(['3월', '4월', '5월', '6월', '7월', '9월', '10월'], [[210, 260, 340, 390, 300, 420, 480], [180, 200, 240, 260, 250, 300, 330]], names=['2026', '2025'], unit='권')
b.section(3, '운영 흐름')
b.steps([('도서 선정', '학년 협의로 권장 도서 정하기'), ('문고 정비', '학급마다 80권 갖추기'), ('함께 읽기', '아침 20분, 주 3회'), ('나눔', '기록 전시와 발표')])

b.page(2)
b.chapter('2', '운영 내용')
b.icon_cards([('book-open', '아침 독서', '등교 후 20분 동안 모두가 같은 시간에 책을 읽는다.'), ('library', '학급 문고', '학년 권장 도서를 학급마다 80권씩 갖추었다.'),
              ('pencil-line', '독서 기록', '읽은 책을 한 줄 평과 그림으로 남긴다.'), ('mic', '작가와의 만남', '학년별로 한 학기에 한 번 작가를 초청했다.')], cols=4)
b.section(1, '달라진 점')
b.compare(('2025학년도', ['학급마다 문고 권수가 달랐다', '독서 기록 양식이 학급마다 달랐다']), ('2026학년도', ['학급 문고를 80권으로 맞추었다', '학년 공통 기록 양식을 쓴다']))
b.quote('아침 독서를 시작한 뒤로 1교시 수업을 시작하기가 수월해졌다.', by='5학년 담임교사, 2학기 운영 협의록(견본)')
b.section(2, '한 해 일정')
b.timeline([('3월', '권장 도서 선정', '학년 협의회에서 학년별 20권을 정했다.'), ('4월', '학급 문고 정비', '학급마다 80권을 갖추고 대출 기록을 시작했다.'),
            ('6월', '작가와의 만남', '1학기 만남을 학년별로 한 번씩 열었다.'), ('11월', '독서 기록 전시', '복도와 도서관에 한 해 기록을 전시한다.')])
b.section(3, '안내')
b.info([('calendar-days', '일시', '2026. 11. 18.(수) 14:00~15:30'), ('map-pin', '장소', '한글초등학교 도서관(본관 2층)'), ('users', '대상', '학부모 누구나(사전 신청 40명)')])
b.checklist(['실내화를 가져옵니다', '주차 공간이 좁으니 걸어서 오시기를 권합니다', '사진 촬영은 행사 뒤 포토존에서만 합니다', '신청은 11. 11.(수)까지 받습니다'], cols=2)

b.page(3)
b.chapter('3', '그림과 서식')
b.spot_text(('scene', 'books'), '아침 독서 운영 결과', '아침 20분 읽기를 한 해 동안 운영한 학급은 2학기 학급 문고 대출 권수가 1학기보다 늘었다. 읽는 시간을 날마다 같은 때로 정한 학급에서 대출이 더 많았다.',
            bullets=['읽는 시간은 등교 직후 20분으로 정한다', '읽던 책을 바꾸는 것은 학생이 정한다'])
b.gallery([('reading-room', '도서관 정비', ('scene', 'desk')), ('morning-reading', '아침 독서 시간', ('scene', 'books')), ('author-talk', '작가와의 만남', ('scene', 'team'))], cols=3)
b.section(1, '달력과 연결')
b.calendar(2026, 11, {4: '도서 선정', 11: '신청 마감', 18: '공개 수업', 25: '기록 전시'}, row_h=9.5)
b.qr('https://example.com/hangeul-reading', '독서 기록 전시 누리집', '휴대전화 카메라로 비추면 학년별 독서 기록 전시 누리집이 열립니다(견본 주소).')
b.cutline()
b.slip('공개 수업 참가 신청서', [('학년·반', ''), ('학생 이름', ''), ('참석 여부', ['참석', '불참']), ('참석 인원', '')], note='11. 11.(수)까지 담임 교사에게 내 주십시오.')
b.page(4)
b.chapter('4', '구조 도식')
b.pyramid([('비전', '', '책과 함께 자라는 한글초'), ('목표', '기록 70%', '읽은 책을 기록하는 학생을 64%에서 70%로 늘린다.'),
           ('과제', '환경 · 시간 · 수업', '학급 문고, 함께 읽는 시간, 교과 연계 수업을 함께 운영한다.')])
b.funnel([('신청', 120, '1차 모집'), ('참여', 96, '안내 연수 이수'), ('완주', 80, '12주 기록')], unit='명', band=8.6)
b.roadmap([('3~4월', '준비', ['도서 선정', '문고 정비']), ('5~10월', '운영', ['함께 읽는 시간', '기록장']), ('11~12월', '나눔', ['기록 전시', '문장집'])])
b.combine([('학급 문고', '학년 권장 도서 40권'), ('함께 읽는 시간', '주 3회 20분')], ('독서 습관', '스스로 고르고 끝까지 읽는다'))
b.matrix([('문고 교체', 0.3, 0.8), ('작가 초청', 0.75, 0.7), ('기록장', 0.25, 0.35)], x_title='준비 부담', y_title='읽기 효과', quads=('먼저', '계획 세워', '', ''), mh=46.0)
b.save(out)
print(out)
