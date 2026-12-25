# -*- coding: utf-8 -*-
"""개조식 보고서 견본(굵은 띠형), 1쪽. 두 색 굵은 띠 사이의 제목, 오른쪽 부서 이름, Ⅰ 장 상자와 1 절 번호 칸, ❍ · ㅇ 개조식과
구분·내용 표를 쓰는 학교·기관의 운영 계획·연수 꼴이다(preset='report-band'). 아래 '내용'만 바꿔 쓴다. ○○중학교와 숫자는 모두 지어낸 견본이다.

python3 samples/make_report_band.py out/report_band.hwpx"""
import sys, os
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'engine'))
from gosu import Book

# ------------------------------------------------------------------ 내용
제목 = '2027 학교도서관 독서교육 운영 연수'
부서 = '○○중학교 도서관운영부'
목적 = ['학교도서관 독서교육의 방향 이해 및 교과 연계 독서 수업의 운영',
      '사서교사와 교과 교사의 협력 수업 사례 공유',
      '학생 독서 기록의 체계적 관리로 독서교육 근거 확보']
근거 = '근거: 「학교도서관진흥법」 제4조 및 2027 ○○도교육청 독서교육 기본계획'
운영 = [('수업', '교과 시간에 한 학기 한 권 읽기와 연계한 도서관 협력 수업을 학년별로 운영'),
      ('행사', '독서 주간, 작가 초청 강연, 북 토크 등 학교장이 정한 독서 행사'),
      ('동아리', '독서 토론 동아리와 도서부 활동')]
운영_주 = '협력 수업은 수업 계획 → 협의 → 수업 → 기록 순서를 지킴'
절차 = ['학기 초 교과 협의회에서 협력 수업 단원과 차시를 정함',
      '사서교사는 단원별 자료 목록과 활동지를 2주 전까지 나눔',
      '수업 뒤 학생 활동 결과를 독서 기록에 남김']
일정 = '일시: 2027. 3. 10.(수) 15:00~17:00 / 장소: 도서관 2층 세미나실'

# ------------------------------------------------------------------ 조판
out = sys.argv[1] if len(sys.argv) > 1 else 'out/report_band.hwpx'
b = Book(preset='report-band')
ㅇ = dict(marks=['ㅇ'], size=13.5, indent=3.0, prev=0.4)      # 절 아래 ㅇ 항목: 한 단 들여 조금 작게
b.band_title(제목, org=부서)
b.chapter('Ⅰ', '목\u3000\u3000\u3000적')
b.outline(목적, prev=0.6)
b.chapter('Ⅱ', '독서교육의 운영')
b.section(1, '운영의 기본 방향')
b.outline([근거], **ㅇ)
b.table([18, b.W - 18], ['구분', '내용'], [list(r) for r in 운영], aligns=['CENTER', 'LEFT'], label_col=False, size=12.0, prev=1.0, nxt=1.0)
b.note(운영_주)
b.section(2, '협력 수업 절차')
b.outline(절차, **ㅇ)
b.chapter('Ⅲ', '연수 일정')
b.outline([일정], **ㅇ)
b.save(out)
print('saved', out)
