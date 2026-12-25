# -*- coding: utf-8 -*-
"""기안문(공문) 견본, 1쪽. 「행정업무의 운영 및 혁신에 관한 규정 시행규칙」 별지 제1호서식(기안문)의 짜임:
두문(기관명, 수신, (경유), 제목) → 본문(1. 2. 가. 항목, 붙임, 끝.) → 결문(발신 명의, 결재 줄, 협조자, 시행·접수, 주소·연락처, 공개 구분).
쪽 여백 위 30mm, 아래 15mm, 왼쪽 20mm, 오른쪽 15mm. 검정 글자, 꾸밈 없음. 채울 자리(결재자, 번호, 주소)는 빨간 ○로 남긴다.
아래 '내용'만 바꿔 쓴다. 한글초등학교와 숫자는 모두 지어낸 견본이다.

python3 samples/make_official.py out/official.hwpx
python3 tools/autofit.py samples/make_official.py out/official.hwpx --ls 1.0,1.0 --fs 1.0,1.0 --flex-from 1.0 --flex-max 200 --bottom 4.0,2.6,1.6 --tails
      # 결문을 쪽 아래로 민다(글자 크기·줄 간격은 그대로)"""
import sys, os
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'engine'))
from gosu import Book
from hwpx import Cell

# ------------------------------------------------------------------ 내용
기관 = '한글초등학교'
수신 = '한글교육지원청교육장(초등교육지원과장)'
경유 = ''
제목 = '2026학년도 2학기 학부모 공개수업 운영 결과 보고(견본)'
본문 = [      # (단계, 글): 1 = '1.', 2 = '가.', 3 = '1)'
    (1, '관련: 한글교육지원청 초등교육지원과-0000(2026. 9. 1.)'),
    (1, '2026학년도 2학기 학부모 공개수업 운영 결과를 붙임과 같이 보고합니다.'),
    (2, '운영 기간: 2026. 10. 19.~10. 30.'),
    (2, '운영 학급: 전 학년 24학급'),
    (2, '참관 인원: 학부모 612명'),
    (2, '사후 설문 만족도: 4.4점(5점 만점)'),
]
붙임 = ['학부모 공개수업 운영 결과 보고서 1부.']
발신 = '한글초등학교장'
결재 = ['교사', '교무부장', '교감', '교장']
공개 = '대국민 공개'

out = sys.argv[1] if len(sys.argv) > 1 else 'out/official.hwpx'
b = Book(preset='plain', margins=(30, 15, 20, 15), page_number=False, tabs=False, running_head='',
         fonts=('휴먼명조', '휴먼명조', 'HY헤드라인M', '휴먼명조', '휴먼명조'),
         fit_state=os.path.join(HERE, 'official.fit.json'), tight_state=os.path.join(HERE, 'official.tight.json'))
d = b.D
SZ = 13.0      # 본문 13pt(공문에 흔한 크기)
EM = SZ * 0.3528      # 한 글자 너비(mm): 편람의 '2타'
RED = lambda t: '{c:C00000:' + t + '}'


def P(text, size=SZ, align='LEFT', left=0.0, indent=0.0, prev=0.0, nxt=0.0, font=None, spacing=0, tab=0):
    b.add(d.p(text, pp=d.pp(align=align, line=160, left=left, indent=indent, prev=prev, nxt=nxt, tab=tab, keep_word=True), size=size, color='#000000',
              font=font, spacing=spacing))


def rule(prev=1.0, nxt=1.0):
    t = d.table([b.W], [[Cell('', bfid=d.bf(t=('SOLID', 0.4, '#000000')), margin=(0, 0, 0, 0))]], heights=[0.6], grid=False)
    b.add(d.p_obj(t, pp=d.pp(align='LEFT', line=100, prev=prev, nxt=nxt)))


# 항목 자리: '1.'은 왼쪽 끝, 아래 단계는 2타(한 글자)씩 들어가고, 줄을 넘긴 글은 항목 글 첫 자리에 맞춘다
MARK = {1: lambda i: f'{i}.', 2: lambda i: '가나다라마바사아자차카타파하'[i - 1] + '.', 3: lambda i: f'{i})'}
b.page(1)
P(' '.join(기관), size=22.0, align='CENTER', font='HY헤드라인M', nxt=7.0)
P('수신  ' + 수신)
P('(경유)' + ('  ' + 경유 if 경유 else ''))
P('제목  ' + 제목)
rule(prev=1.2, nxt=3.6)
cnt = {1: 0, 2: 0, 3: 0}
for lv, text in 본문:
    cnt[lv] += 1
    for k in range(lv + 1, 4): cnt[k] = 0
    start = EM * (lv - 1)
    body = start + EM * (1.32 if lv == 1 else 1.78)
    P(MARK[lv](cnt[lv]) + '⇥' + text, left=body, indent=-(body - start), tab=1)
for i, a in enumerate(붙임):
    head = '붙임  ' if i == 0 else '      '
    num = f'{i + 1}. ' if len(붙임) > 1 else ''
    P(head + num + a + ('  끝.' if i == len(붙임) - 1 else ''), prev=4.0 if i == 0 else 0)
b.gap(16.0)
P(' '.join(발신), size=20.0, align='CENTER', font='HY헤드라인M')
for _ in range(5):      # 결문 칸을 쪽 아래로 민다
    b.flex(0.2)
rule(prev=0.0, nxt=1.4)
C0 = (0, 0, 0.5, 0.5)
c = lambda text, cs=1: Cell(text, cs=cs, align='LEFT', va='CENTER', size=10.0, color='#000000', line=130, margin=C0, word=True)
n = len(결재)
cols = [round(b.W / n, 2)] * (n - 1) + [round(b.W - round(b.W / n, 2) * (n - 1), 2)]
half = lambda k: (n + 1) // 2 if k == 0 else n - (n + 1) // 2
rows = [[c(f'{x} ' + RED('○○○')) for x in 결재],
        [c('협조자', n)],
        [c('시행  ' + 기관 + '-' + RED('○○○○') + '(' + RED('2026. ○○. ○○.') + ')', half(0)), c('접수', half(1))],
        [c('우 ' + RED('○○○○○') + '  ' + RED('도로명 주소'), half(0)), c('/ ' + RED('누리집 주소'), half(1))],
        [c('전화 ' + RED('000-000-0000') + '  전송 ' + RED('000-000-0000'), half(0)), c('/ ' + RED('전자우편 주소') + '  / ' + 공개, half(1))]]
t = d.table(cols, rows, heights=[6.0] * len(rows), grid=False)
b.add(d.p_obj(t, pp=d.pp(align='LEFT', line=100)))
b.save(out)
print('saved', out)
