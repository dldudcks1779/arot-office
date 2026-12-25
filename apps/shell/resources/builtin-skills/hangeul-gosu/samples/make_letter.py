# -*- coding: utf-8 -*-
"""가정통신문 견본(1쪽, 캐주얼형): 그림 배너, 아이콘 안내, 번호 단계, 확인 목록, 절취선과 회신서. 학교 이름과 일정은 지어낸 것이다.
python3 samples/make_letter.py out/letter.hwpx
python3 tools/autofit.py samples/make_letter.py out/letter.hwpx      # 내용을 바꿨으면 쪽을 다시 채운다"""
import sys, os
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'engine'))
from gosu import Book

out = sys.argv[1] if len(sys.argv) > 1 else 'out/letter.hwpx'
b = Book(preset=os.environ.get('GOSU_PRESET', 'casual'), theme='winter', page_number=False, fit_state=os.path.join(HERE, 'letter.fit.json'), tight_state=os.path.join(HERE, 'letter.tight.json'), images=os.environ.get('GOSU_IMAGES', os.path.join(HERE, 'images')))
b.page(1)
b.art_direction('가정통신문(공개의 날 안내)', audience='학부모', setting='한국 초등학교 교실, 겨울', mood='밝고 따뜻한, 겨울 분위기')
b.hero('「함께 읽는 교실」 공개의 날 안내', '2026. 12. 17.(목) 08:30, 각 학급 교실과 도서관(본관 2층)', tag='가정통신문(견본)', issue=None,
       art=('letter-head', ('scene', 'books'), '학부모 공개의 날 겨울 교실: 아이들이 책상에서 각자 책을 읽고, 교실 뒤에서 학부모 몇 명이 조용히 지켜보는 장면'))
b.para('학부모님, 안녕하십니까? 가정에 건강과 평안이 함께하기를 바랍니다. 본교는 올해 학급 문고를 새로 갖추고, 학생들이 읽은 책을 기록하고 이야기를 나누는 「함께 읽는 교실」을 운영하고 있습니다. '
       '아침 함께 읽는 시간에 학생들이 책을 읽고 이야기를 나누는 모습을 보실 수 있도록 **공개의 날**을 마련하였으니, 아래 내용을 살펴보시고 많이 참여해 주시기 바랍니다.')
b.section(1, '일정과 장소')
b.info([('calendar-days', '일시', '2026. 12. 17.(목) 08:30~10:00'), ('map-pin', '장소', '각 학급 교실, 도서관(본관 2층)'),
        ('book-open', '내용', '함께 읽는 시간 참관, 학급 문고 둘러보기, 독서 기록 전시'),
        ('phone', '문의', '담임교사 또는 교무실(031-000-0000, 견본 번호)')])
b.section(2, '진행 순서')
b.steps([('맞이 08:30', '방문증 받고 교실 입실'), ('참관 08:40', '함께 읽는 시간 20분'), ('둘러보기 09:00', '학급 문고, 기록 전시'),
         ('나눔 09:30', '담임교사와 이야기')])
b.section(3, '참가 신청과 유의 사항')
b.para('{b:' + b.series(1)[1:] + ':2026. 12. 7.(월)~12. 11.(금)}에 아래 신청서를 담임교사에게 내거나 학교 누리집에서 신청해 주십시오. **실내화**를 챙겨 오시기 바랍니다.')
b.checklist(['정문에서 방문증을 받아 목에 걸어 주십시오.', '주차 공간이 좁으니 대중교통을 이용해 주십시오.', '수업 장면의 사진 촬영은 삼가 주십시오.',
             '형제자매 학급도 옮겨 가며 참관하실 수 있습니다.'], cols=2)
b.flex(1.0, base=1.0)
b.sign('한 글 초 등 학 교 장', date='2026. 12. 4.')
b.flex(1.0, base=1.0)
b.cutline()
b.slip('「함께 읽는 교실」 공개의 날 참가 신청서', [('학년·반', '      학년       반'), ('학생 이름', ''), ('참가 여부', ['참가', '참가하지 않음']), ('참가 인원', '        명')],
       note='2026. 12. 11.(금)까지 담임교사에게 내 주십시오.', date_line=True, sign='보호자', to='한글초등학교장')
b.save(out)
print('saved', out)
