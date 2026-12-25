# 부품 목록

`python3 tools/build.py --parts`로도 볼 수 있다. 파이썬에서는 `b.<부품>(…)`, JSON 설계서에서는 `["<부품>", 위치 인자…, {이름 인자}]`로 부른다.

`Book(preset=, theme=, fonts=, margins=(위, 아래, 왼쪽, 오른쪽))`: 프리셋은 formal(격식) · refined(정제) · casual(캐주얼) · plain(담백: 검정·회색, 장·절 제목이 문단) · report-box(개조식 보고서 요약 상자형) · report-band(개조식 보고서 굵은 띠형). margins는 쪽 여백(mm, 공문은 30, 15, 20, 15).

## 뼈대

- `cover(title, subtitle='', org='', date='', tag='', art=None, scene=None, field=None, figures=None, figures_note='', mark=None)`  
  표지. 편집형 표지에 그림(scene)과 숫자(figures)를 함께 주면 위쪽을 먹색 면으로 깔고 제목을 흰 글자로 올린다(mark=('JUMP', [뜻…])이면 면 위 오른쪽에 사업 로고). field=[('연구 영역', '교육과정'), ('과제 번호', '교-4')]: 공모 계획서 표지 왼쪽 위 칸. figures=[(값, 단위, 이름), …]: 결과 보고서 표지의 큰 숫자(그림 대신), figures_note: 숫자 아래 한 줄. 프리셋의 cover: band(색 바탕 제목 칸) | rule(위아래 선) | card(둥근 색 판) | classic(겹선 틀) |
- `toc(entries=None, title='차례', levels=2)`  
  차례. 새 쪽에서 시작하고, 차례 다음 내용도 새 쪽에서 시작한다. 쪽 번호 앞은 점선으로 채운다(오른쪽 탭).
- `page(n)`  
  n쪽을 여기서 시작한다. 쪽 구성을 미리 정한 문서에서 쪽마다 한 번 부른다.
- `motif(word, words=None, color=None)`  
  문서의 상징 표지: 사업·모형 이름의 낱자 네모(예: JUMP, READ)를 이 뒤로 부르는 장 머리 오른쪽 끝에 작게 되풀이한다. 표지·머리말 로고와 같은 낱자라 문서마다 다른 얼굴이 생긴다. color를 주면 한 색.
- `chapter(num, title, page_break=False, lede='')`  
  장 제목. 프리셋의 chapter: text(표·도형 없는 문단 '1. 제목', plain 프리셋) | plate(둥근 제목판) | rule(번호 + 굵은 제목 + 가는 선) | ribbon(색 띠) | strip(번호 칸 + 그러데이션 띠 + 밑줄 제목, report-box) | frame(번호 칸 + 테두리 상자 제목, report-band) |
- `section(num, title, page_break=False)`  
  절 제목. 프리셋의 section: text(표 없는 문단 '가. 제목', plain 프리셋) | boxnum(번호 칸 + 밑줄) | plain(번호. 제목 + 가는 선) | tag(오각 이름표) | dot(색 원 번호 + 점선) | numline(번호 칸 + 밑줄 친 제목, 개조식 보고서).
- `heading(title, page_break=False)`  
  번호 없는 제목(참고문헌, 부록). 차례에 장과 같은 수준으로 오른다.
- `sub(text, page_break=False)`  
  소제목(가. 나. …).
- `para(text, size=None, footnote=None, prev=None, **kw)`  
  줄글 문단(양쪽 정렬. 줄 나눔은 프리셋의 wrap: char=글자 단위, word=어절 단위). footnote를 주면 문단 끝에 각주를 단다.
- `line(text, align='LEFT', size=None, bold=False, color=None, prev=0.0, nxt=0.0)`  
  한 줄짜리 글(날짜, 발신 명의, 인사말처럼 줄글 문단이 아닌 것). align: LEFT | CENTER | RIGHT.
- `bullets(items, size=None)`  
  개조식 목록. 둘째 줄은 글 첫 글자 자리에서 시작한다(내어쓰기).
- `outline(items, marks=None, size=None, bold_top=None, prev=None, color=None, numbers=None, indent=0.0)`  
  개조식 위계. items = [글 | (글, [아래 항목…]), …]. 차례로 □ ○ - · (프리셋의 outline_marks)를 단다. indent: 목록 전체를 들여 쓰는 너비(mm).
- `note(text)`  
  참고 표시(※). 회색 작은 글이 아니라 본문 색으로 쓴다.
- `caption(text)`  
  
- `references(items, size=None)`  
  참고문헌 목록. 둘째 줄부터 들여 쓴다. 확인하지 못한 서지는 지어내지 말고 self.unsure()를 붙여 둔다.
- `gap(h=2.0)`  
  
- `flex(weight=1.0, base=0.0)`  
  늘림 자리: 쪽을 채우고 남는 높이를 여기에 나눠 넣는다(자동 쪽 채움이 값을 정한다). 발신 명의나 회신서를 쪽 아래로 밀 때,
- `page_break()`  
  
- `columns(n=2, gap=6.0, line=True, balance=False)`  
  여기서부터 n단으로 쓴다(소식지). b.columns(1)로 한 단으로 돌아간다. 단 안에서는 부품 너비가 단 너비가 된다.
- `column_break()`  
  다단에서 다음 내용을 다음 단(오른쪽 단) 맨 위에서 시작한다. 단마다 들어갈 내용을 정해 두면 한글과 렌더러의 모양이 같아진다.
- `art_direction(topic, audience='', setting='', mood='', medium=None, avoid=None, people=True)`  
  문서 전체의 그림 방향. 외부 도구로 그림을 만들 때(tools/images.py prompts) 모든 그림 주문에 같이 들어가서

## 표

- `table(cols, header, rows, aligns=None, label_col=True, size=None, row_h=6.0, bullets=False, prev=0.6, nxt=0.6, caption=None, repeat_header=False, unit=None, source=None, note=None, total=False, zebra=None, corner=None, merge_labels=False, hl=None, em=None)`  
  머리행 + 본문행 표. cols: 칸 너비(mm, 합이 본문 너비. None이면 글 길이로 자동), rows: 문자열이나 Cell. label_col: 첫 칸을 이름 칸으로 꾸밈. merge_labels=True: 첫 칸에 같은 이름이 이어지면 한 칸으로 합침. 수치 열은 가운데 정렬.
  hl=[열 번호, …]: 그 열을 강조색 옅은 바탕 + 굵은 짙은 글로(학습한 계획서의 '시사점'·'반영 사항' 열). em=[열 번호, …]: 바탕 없이 글만 굵은 짙은 주색으로(목표 값 같은 핵심 열). 표 너비가 본문 너비의 85% 이상이면 본문 너비까지 넓힌다.
- `keyvalue(pairs, label_w=27.0, size=None)`  
  이름 칸 | 내용 칸 표(머리행 없음).
- `bar_table(header, rows, value_col, cols=None, max_value=None, unit='', size=None, bar_w=46.0, aligns=None, caption=None, source=None)`  
  표 오른쪽 칸에 값 막대를 붙인다(표와 그래프를 한 번에). value_col: 막대로 그릴 값이 든 칸 번호.

## 계획서·보고서

- `rule_title(title, em=(), size=21.0)`  
  개조식 보고서 첫머리 제목(표지 없이 바로 본문을 쓰는 보고서): 가운데 큰 헤드라인 + 가는 겹밑줄. em=['무인 반납함']: 핵심 낱말만 강조색(파랑) 글자로(report-box).
- `band_title(title, org='', em=(), size=22.0, bar=3.4)`  
  개조식 보고서 첫머리 제목(굵은 띠형): 위아래 두 색 굵은 띠(먹색·파랑 / 빨강·먹색) 사이의 큰 제목. org를 주면 띠 아래 오른쪽에 부서 이름(report-band).
- `byline(org, size=12.0)`  
  제목 아래 오른쪽에 맞춘 부서·기관 이름 한 줄.
- `lead_box(text, size=None)`  
  개조식 보고서 제목 아래의 요약 상자: 보고 목적을 한두 문장으로 담은 가는 테두리 상자.
- `evidence(items, title='', source='', size=None, note=None)`  
  근거 상자: 필요성·실태의 숫자를 출처와 함께 보인다. items = [(값, 단위, 이름), …](2~4개). 값은 확인한 숫자만.
- `summary(points, label='요약', size=None, title=None)`  
  요약 상자: 보고서·계획서 맨 앞에 두는 핵심 메시지 3~5개. points = [(머리말, 글) | 글, …].
- `swot(S=(), W=(), O=(), T=(), strategy=None, size=None, labels=None)`  
  SWOT 분석(2×2) + 전략(SO·ST·WO·WT). 각 칸은 짧은 항목 2~4개.
- `system(rows, label_w=22.0, size=None, arrows=True)`  
  연구 체계도: 위에서 아래로 비전 → 주제 → 과제 → 세부 과제 → 기대 효과.
- `acronym(items, size=None, node=11.0, color=None)`  
  머리글자 모형: items = [(글자, 낱말, 설명), …](3~6개). 글자는 원 안의 글(고칠 수 있다), 원은 이음선으로 잇는다.
- `cycle(steps, center='', size=62.0, text_size=None, side=True, color=None)`  
  순환 도식: 원 둘레에 단계(3~6개)를 놓고 화살표로 잇는다. 모두 한글 도형(묶음)이라 글과 색을 고칠 수 있다. 원 안 이름은 모든 단계가 같은 크기로 들어가는 가장 큰 글자로 쓰고, 그래도 긴 이름만 어절 자리에서 두세 줄로 나눈다(원 밖으로 나가지 않게). 이름은 짧게, 설명은 옆 글에.
- `gantt(months, rows, task_w=58.0, cat_w=0.0, size=None, terms=None, row_h=None, note_w=0.0, caption=None)`  
  월별 추진 일정. months = ['3', '4', …](달 이름), rows = [(추진 내용, [하는 달…]) | (분류, 추진 내용, [하는 달…]) | (…, 비고)].
- `task(num, title, goal=None, size=None, label='연구과제', toc=True, hue=True)`  
  연구 과제 머리: 꼬리표(연구과제 n) + 과제 이름 + 목표 한 줄. 과제 이름은 체계도·검증 계획과 같은 낱말로. hue=False면 과제마다 색을 바꾸지 않고 주색 하나(과제 색이 문서에서 다른 뜻, 예: 주의할 수치에 쓰일 때).
- `flow(steps, size=None, body_h=12.0)`  
  단계 흐름: steps = [(이름, 내용), ...]. 머리는 화살 모양 도형, 아래는 내용 칸. 한 표로 만든다(칸 너비가 같아 세로선이 맞는다).
- `org(top, children, gap=None, size=None, body_h=11.0, colors=None, icons=None)`  
  조직도(2단). top='이름' 또는 (이름, 설명), children=[(이름, 설명), ...](1~5개). colors=[0, 1, 2, None]이면 팀 머리를 맡은 목표의 색으로, icons=['library', …]이면 팀 이름 앞에 아이콘.
- `steps(items, style=None, size=None)`  
  단계. items = [(이름, 글), …] (3~6개). 번호 원을 이음선으로 잇는다. 이음선은 칸 끝에서 끝까지 닿아 틈이 없다.
- `timeline(items, style=None, when_w=24.0, size=None, art=None, art_w=52.0)`  
  연표·일정. items = [(때, 제목, 글), …]. style: node(마디 그림) | line(칸 선: 줄 높이가 달라져도 모양이 그대로다).
- `compare(left, right, style=None, size=None, icon='arrow-right')`  
  앞뒤 비교. left, right = (이름, [항목, …]) 또는 (이름, 글). 가운데 화살표로 잇는다.
- `cards(items, gap=3.0, size=None, body_h=14.0)`  
  나란한 카드: items = [(머리, 글), ...]. 카드 사이에 빈 칸을 둔 한 표.
- `callout(label, text, size=None)`  
  알림 상자: 이름표 + 글. 프리셋의 callout: label(이름 칸 + 글 칸) | bar(왼쪽 굵은 선) | tint(옅은 바탕 + 색 이름표).

## 과제 색 도식(engine/show.py)

과제·영역마다 주제 색 4색을 나눠 칠한다(`b.series(i)`). 모두 한글 도형과 표라 받은 사람이 글자와 색을 고칠 수 있다.

- `color_keys({'실습': 0, '고용': 1, '정착': 2, '멘토': 3})`  
  색 열쇠: 낱말마다 과제 색을 문서 전체에 고정한다. 이름에 그 낱말이 든 단계(`steps`), 결합 모형 칸, 로드맵 카드, 월별 일정 줄, 구성비 막대, 단계 막대, 방사형 카드, 벌집 칸, 표지·근거 숫자는 쪽이 바뀌어도 같은 색이다. 맞는 낱말이 없는 칸은 회청색이고, 매트릭스·강조 열 표·핵심 문장 띠는 과제 색 대신 먹색을 쓴다(색 하나가 두 뜻을 갖지 않게). 로고(`logo`)의 낱자 색이 같은 차례라 로고가 곧 색 범례가 된다. 과제나 단계가 여러 도식에 되풀이되는 계획서에 쓴다.

- `pillars(items, top=None, bottom=None, size=None, gap=3.0, arrow=True, mono=False)`  
  과제 기둥형 모형: 주제 띠 → 기둥(큰 번호 원, 색 테 카드, 항목, 색 화살표, 결과 칸) → 성과 띠. items = [(제목, 부제, [항목…], 결과), …](2~4개). mono=True면 주색 하나(결재 문서처럼 과제를 색으로 가를 까닭이 없을 때).
- `swot(S, W, O, T, strategy=None, style='petal' | 'circle')`, `swot_petal(...)`, `swot_circle(...)`  
  petal: 가운데로 모이는 꽃잎 네 장(큰 글자 S·W·O·T) + 양옆 항목 + 색 머리 전략 칸. circle: 원을 네 조각으로 나눈 가운데 그림 + 네 모서리 항목 칸 + 전략 칸.
- `chevrons(items, icons=None, size=None, h=13.0, shades=None)`  
  화살 띠: items = [(이름, [항목…] 또는 글), …](3~5개). 옅은 색에서 짙은 색으로 가고, icons=['search', …]이면 띠 안에 아이콘.
- `venn(items, center='', side=None, size=None, dia=None, overlaps=None)`  
  겹친 원 2~3개: items = [(이름, 짧은 글), …]. 가운데 이름표(center)는 너비를 글에 맞추고, 지름의 0.4를 넘으면 글자를 조금 줄이거나 두 줄로 나눠 이름표 높이를 늘린다. 겹친 곳은 두 색을 곱해 섞은 조각을 덮어 한글과 렌더러가 똑같이 그리고, 원 테두리는 맨 위에 다시 그려 잘리지 않는다. overlaps=['두 원이 겹친 자리 이름', …](1·2, 1·3, 2·3 차례)이면 겹친 자리에 이름을 넣는다. center는 셋이 겹친 가운데. side=[(머리, 글), …]이면 오른쪽에 점 목록.
- `ring(items, center='', side=None, size=None, dia=None, inner=0.5, sub='')`  
  조각 고리 모형: 가운데 흰 원(center, sub) 둘레를 영역 조각 3~8개가 감싼다. 조각 이름은 조각 가운데에 맞춰 넣고, 바깥에 점선 고리를 두른다. side=[(머리, 글), …]이면 오른쪽에 번호 목록.
- `hexagons(items, center=None, size=None, hx=None, side=None, icons=None, tags=None)`  
  벌집 모형: 가운데 육각형(center = (이름, 짧은 글), 짙은 주색, 큰 제목 글꼴) 둘레에 영역 육각형 2~6개(과제 색 테). hx는 육각형 한 변(mm). icons=['wrench', …]이면 둘레 이름 위에 두 톤 아이콘. tags=['실습', …]이면 칸마다 뜻 낱말의 색(색 열쇠)으로 칸과 옆 목록을 칠한다.
- `radial(center, items, side=None, size=None, box=None, icons=None)`  
  가운데 원을 둘러싼 영역 원(3~8개): items = [(이름, 짧은 글[, 설명]), …]. side=True면 가운데 원(옅은 테두리 원 포함) + 양옆 둥근 카드를 화살표 선으로 잇는다. 카드 쪽 끝에 색 점, 원 쪽 끝에 화살촉. 왼쪽·오른쪽 카드 수가 달라도 한쪽 높이를 꽉 채운다. 가운데 이름은 원 안에 드는 한 가장 크게. icons=[…]이면 카드 왼쪽에 색 원 아이콘.
- `pyramid(items, size=None, pw=None, band=None, caption=None, mono=True)`  
  피라미드(위계·비전 체계): items = [(이름, 짧은 글, 설명), …](3~5층, 위층부터). 층 안에 이름과 짧은 글, 오른쪽에 층 높이에 맞춘 설명과 점선. 먹색 한 색의 짙기로 층을 나눠 꼭대기(비전)가 가장 짙고, 꼭대기 설명은 크고 굵다. mono=False면 꼭대기 먹색 + 아래층 과제 색.
- `combine(parts, result, size=None, lw=None, logo=False, logo_words=None, icons=None)`  
  결합 모형: 왼쪽 요소들(parts = [(이름, 짧은 글), …], 2~4개)을 +로 더해 큰 화살표로 오른쪽 결과 판(result = (이름, 짧은 글[, [항목…]]))에 잇는다. 항목을 (값, 이름) 짝으로 주면 결과 판 아래에 큰 숫자 줄로 둔다. logo=True면 결과 이름의 영문 낱자에 과제 색, logo_words=['실습', …]이면 네모 아래에 낱자의 뜻. icons=[…]이면 왼쪽 칸마다 색 원 아이콘(색 막대 대신).
- `funnel(items, unit='', size=None, fw=None, band=9.6, fmt='{:,.0f}', note=None, kind='funnel')`  
  단계를 거치며 줄어드는 수. items = [(단계, 값, 짧은 글), …](3~6단계). kind='funnel': 깔때기 띠 안에 단계와 값. kind='bars': 막대 길이가 값에 비례하는 단계 막대(수치가 정직하게 보인다, 왼쪽에 단계 이름). 어느 쪽이든 오른쪽에 앞 단계 대비 비율과 짧은 글을 두 칸으로 둔다(짧은 글이 두 줄이 되어도 글의 시작선이 맞는다). 값은 받은 자료의 숫자만.
- `roadmap(phases, size=None, card_h=None, icons=None)`  
  단계 로드맵: phases = [(기간, 단계 이름, [할 일…], 이정표), …](3~5단계). 화살촉이 있는 시간 축 위에 기간과 이정표(◆), 아래에 같은 높이의 단계 카드. 계단식 대신 나란히 둔다. icons=[…]이면 축의 단계 표지가 색 원 아이콘이 된다.
- `matrix(items, x_label=('낮음', '높음'), y_label=('낮음', '높음'), x_title='', y_title='', quads=None, side=None, size=None, mw=None, mh=None, side_pos='right')`  
  2×2 매트릭스: items = [(이름, x, y), …](x·y는 0~1). quads = (왼쪽 위, 오른쪽 위, 왼쪽 아래, 오른쪽 아래) 칸 이름. 오른쪽 위 칸이 가장 짙다. 점·칸 이름·설명 머리가 칸마다 같은 색이고, 점 이름은 가운데 선을 넘지 않는 쪽에 붙는다. side=[(칸 이름, 글), …]이면 번호 설명: side_pos='right'(오른쪽) | 'below'(매트릭스를 본문 너비로 키우고 아래에 칸 색 단으로 나란히).
- `voices(items, cols=2, size=None)`  
  면담·설문에서 들은 말: items = [(아이콘 이름, 누구, 말), …]. 얼굴 자리는 아이콘 원, 말은 말풍선 도형.
- `keyline(text, mark='★', color=None, size=None, style=None)`  
  핵심 문장 띠(한 문서에 한두 번). style: star(격식형, 별은 한글 도형) | rule(정제형, 위아래 선) | marker(캐주얼형, 형광 띠).
- `stack(items, total=None, unit='', h=9.0, label='')`  
  구성비 띠 막대(가로 100%): items = [(이름, 값), …]. 칸 너비가 값에 비례하는 한 줄 표, 아래 줄에 이름과 값. 예산·응답 구성비에 쓴다(도넛 여러 개보다 견주기 쉽다). 작은 칸도 이름과 값이 한 줄에 들어가도록 너비를 넉넉히 잡는다.
- `logo(text, parts=None, color=None)` → 줄 안 표기  
  프로그램 이름을 낱자마다 과제 색으로: `b.para(b.logo('READ') + ' 모형은 …')`. `b.running_head = b.logo('READ') + ' 운영 계획서'`처럼 머리말에도 쓴다. 모형이 한 과제에 딸리면 `color=`로 그 과제 색 하나(로고·머리글자 모형·순환 도식 모두 같은 색).
- `series(i)` → 색  
  i번째 과제 색. 줄 안 표기에는 `{b:` + `b.series(0)[1:]` + `:글자}`.

## 숫자·그래프

그래프·도식 부품(bars, likert, prepost, donuts, linechart, cycle, system, swot, acronym)은 `caption=`(아래 캡션 [그림 n] …)과 `source=`(자료 줄)를 받는다.

- `tiles(items, style=None, h=None, colors=None)`  
  핵심 숫자 타일. items = [(값, 단위, 이름[, 덧붙임]), …] (2~5개). 숫자는 확인한 값만 넣는다.
- `bars(items, unit='', max_value=None, label_w=34.0, bar_h=3.4, series=None, fmt='{:g}', size=None)`  
  가로 막대 그래프. items=[(이름, 값)] 또는 [(이름, [값1, 값2])](사전·사후처럼 두세 계열). series=['사전', '사후']를 주면 범례를 단다.
- `likert(items, labels=('매우 그렇다', '그렇다', '보통이다', '그렇지 않다', '전혀 그렇지 않다'), label_w=52.0, size=None, bar_h=5.0, positive=True)`  
  5단계 응답 비율을 100% 누적 막대로. items = [(문항, [매우 그렇다 %, 그렇다 %, 보통 %, 그렇지 않다 %, 전혀 %]), …].
- `prepost(items, labels=('사전', '사후'), unit='%', label_w=30.0, size=None, bar_h=3.6, fmt='{:g}', max_value=None)`  
  사전·사후 비교 막대 + 차이. items = [(이름, 사전 값, 사후 값), …]. 값은 받은 자료의 숫자만.
- `donuts(items, size=None, color=None)`  
  도넛 줄. items = [(백분율, 이름[, 덧붙임]), …] (1~4개). 가운데 숫자는 칸의 글이다. 값은 확인한 것만.
- `linechart(labels, series, names=None, h=34.0, unit='', values=True, colors=None, ymin=None, ymax=None, area=False)`  
  선 그래프(그림). labels: 가로 이름, series: [[값…], …], names: 계열 이름. 그림 아래에 가로 이름과 값 줄을 표로 붙인다(값은 글이라 고칠 수 있다).
- `colchart(labels, series, names=None, unit='', suffix='', h=36.0, w=None, fmt='{:g}', colors=None, ymin=None, ymax=None, kind='bar', note=None, align='CENTER', key_colors=None, point_labels='all')`  
  세로 막대(계열이 둘 이상이면 묶은 막대) 또는 꺾은선(kind='line') 그래프를 한글 도형으로 그린다. 막대·점·값·이름이 모두 도형과 글이라 받은 사람이 한글에서 고친다(그림 그래프와 다르다). 두 계열(시범·목표, 지난해·올해)이면 앞 계열은 회색, 뒤 계열은 주색. 막대는 0에서 시작하고, 꺾은선에 ymin을 주면 왼쪽에 눈금 값과 옅은 눈금선을 둔다(어디서 시작하는지 보이게). suffix='%'는 값 뒤에, unit='천 명'은 왼쪽 위 '(단위: …)'로. 값은 받은 자료의 숫자만. 색 열쇠가 있는 문서의 막대는 가로 이름의 뜻 색을 쓰고 앞 계열은 같은 색을 옅게(`key_colors=False`로 끔). 꺾은선 여러 개는 아래 선의 값을 점 아래에 두고, `point_labels=['all', 'end']`처럼 계열마다 값을 모두·처음과 끝만·없이 고른다.

## 안내·소식

- `hero(title, sub='', tag='', scene=None, icon=None, h=None, color=None, deco=None, style=None, issue='', art=None)`  
  문서 머리(제호). 제목과 한 줄 설명을 문서 맨 위에 크게 놓는다.
- `info(rows, label_w=22.0, size=None, style=None, art=None, art_w=44.0)`  
  안내 정보(일시·장소·대상처럼 이름과 내용이 짝인 것). rows = [(아이콘 이름, 이름, 내용), …].
- `icon_cards(items, cols=None, style=None, size=None, body_h=None)`  
  아이콘 카드. items = [(아이콘 이름, 제목, 글), …]. cols: 한 줄에 놓을 수(기본 3, 4개면 4 또는 2).
- `checklist(items, cols=1, icon='circle-check', size=None, color=None)`  
  확인 목록(준비물, 유의 사항). items = [글, …]. 줄머리에 확인 표시 아이콘을 단다. cols=2면 두 단.
- `tags(items, color=None, size=9.0, align='LEFT', fill=None)`  
  알약 모양 이름표 줄(핵심어, 대상, 분류). 한글 도형(둥근 사각형 + 글)이라 그대로 고칠 수 있다.
- `quote(text, by='', style=None)`  
  인용·핵심 문장. style: mark(큰 따옴표 + 위아래 선) | bubble(옅은 둥근 판) | bar(왼쪽 굵은 선).
- `calendar(year, month, marks=None, size=None, row_h=11.0, title=True)`  
  달력. marks = {날짜: 글} 날짜 칸에 적을 일정. 일요일은 붉은색, 토요일은 푸른색.
- `qr(url, title='', text='', w=24.0)`  
  QR 코드 + 안내 글. 인쇄물에서 누리집·설문으로 이을 때.
- `link_line(url, label='', text=None, size=None)`  
  누리집 주소 한 줄(누르면 열리는 하이퍼링크). label: 앞에 붙는 이름(예: '누리집').
- `cutline(text='자르는 선')`  
  절취선: 가위 아이콘 + 점선.
- `slip(title, fields, note='', sign='보호자', date_line=True, size=None, to='')`  
  회신서(참가 신청서, 동의서). fields = [(이름, 내용 또는 ''), …]. 내용이 ''이면 적을 빈칸. note: 제출 기한·제출처, to: 받는 이('한글초등학교장' → '한글초등학교장 귀하').
- `approval(roles=('담당', '부장', '교감', '교장'), label='결재', w=20.0, h=13.0, align='RIGHT')`  
  결재란. 오른쪽 위에 놓는 작은 표.
- `sign(org, date='', seal=False, size=None)`  
  발신 명의(날짜 + 기관장). 가정통신문·공문 끝.
- `divider(kind=None, color=None, w=None)`  
  구분선. kind: line(가는 선) | wave | dots | zigzag(그림).
- `spot_text(art, title, text, side='right', w=34.0, bullets=None, size=None)`  
  삽화와 글을 나란히. art: ('spot', 아이콘 이름) | ('scene', 장면 이름) | 그림 파일 | 그림 자리 이름.

## 학습지(활동지·형성평가지, engine/school.py)

`Book(preset='school')`과 함께 쓴다(한컴 윤고딕, 남색·파랑, 여백 위아래 9mm·좌우 12mm, 쪽 번호는 숫자만). 견본은 `samples/make_worksheet.py`, `make_formative.py`, 설계서는 `samples/spec_worksheet.json`(시 활동지), `spec_worksheet_organizers.json`(사고 도식), `spec_worksheet_routines.json`(생각 틀), `spec_formative.json`(과학 형성평가), `spec_formative_passage.json`(긴 지문 국어 형성평가).

- `sheet_head(kind, title, subtitle='', fields=('학년', '반', '번호', '이름'), kind_w=44.0)`  
  학습지 머리: 짙은 칸(과목 갈래, '국어 활동지'·'국어 형성평가') + 파란 칸(제목과 아래 한 줄 부제) + 학년·반·번호·이름 칸(값 칸은 옅은 바탕). fields=None이면 이름 칸 줄을 뺀다.
- `goal(text, label='학습 목표')`  
  학습 목표 띠: 옅은 바탕에 파란 이름표 + 한 문장.
- `tag_box(label, text, size=None)`  
  옅은 바탕 상자에 파란 이름표('예시', '단어 상자', '쓰기 전에 생각해 보기', '교사용') + 글. text를 목록으로 주면 '· '를 붙여 한 줄에 하나씩.
- `step_head(num, title, subtitle='', page_break=None)`  
  큰 활동 머리: 위 굵은 남색 선, 큰 번호 칸 + 옅은 칸(큰 제목, 파란 부제). 둘째 활동부터 새 쪽에서 시작한다(page_break로 바꾼다). 활동마다 새 쪽인 문서는 쪽 어림이 쪽 아래 빈 곳을 '많이 빔'으로 치지 않는다.
- `step_band(label, title='')`  
  작은 단계 띠: 본문 너비 파란 띠에 흰 글('1단계   함께 읽기').
- `mini_head(text, mark='▣', prev=None)`  
  작은 제목. mark=''이면 기호 없이(정답 쪽의 '5지선다'·'단답형'·'서술형').
- `poem(stanzas, title='', note='', size=11.5)`  
  시 전문: 가운데 정렬, 연 사이 빈 줄. stanzas = [[행, …], …] 또는 연을 빈 줄로 나눈 글. title: 위 출처 줄('「진달래꽃」 김소월'), note: 아래 ※ 줄.
- `rule_table(header, rows, cols=None, aligns=None, size=None, row_h=7.0)`  
  가로선만 있는 표(낱말 뜻): 머리 위 굵은 선, 줄 사이 옅은 선, 맨 아래 굵은 선. 세로선·바탕 없음.
- `question(num, text, kind=None, choices=None, lines=None, h=None, ruled=None, size=None)`  
  물음 'N. [유형] 물음'. choices: 선택지 목록(①②③…을 붙여 한 줄에 하나, 아래 한 줄 띄움). kind가 '단답형'이면 1줄, '서술형'이면 2줄 답 칸(가운데 옅은 선)을 저절로 단다. lines·h를 주면 그 높이의 쓰는 자리. num=None이면 번호 없이, '▣'처럼 숫자가 아니면 그 기호를 앞에.
- `write_area(lines=1, h=None, ruled=False, nxt=6.5)`  
  쓰는 자리: 위아래 굵은 선 사이 빈 곳(머리 줄·바탕 없음). 높이는 답 길이에 맞춘다: 1줄 14mm, 2\~3문장 18\~22mm, 5줄 넘으면 줄당 10mm. ruled=True면 12mm 칸마다 옅은 선.
- `self_check(items, scale=('잘함', '보통', '노력'), head='점검 항목')`  
  자기 점검 표: 점검 항목 + 잘함·보통·노력 칸(옅은 바탕).
- `key_title(title='정답 및 해설 (교사용)', note='이 쪽은 교사용 정답해설지입니다. 학생용으로 인쇄하지 마세요.', label='교사용', page_break=True)`  
  정답·해설 쪽의 시작: 새 쪽(두 단이면 한 단으로), 큰 제목, 교사용 알림 상자.
- `answer_key(num, answer='', why='', model='', points='')`  
  정답 한 문항: 'N번: 정답 ②' + '해설: …'. 서술형은 model(모범 답안), points(채점 포인트).

두 단 물음은 `columns(2)` → 선택형 물음들 → `column_break()` → 단답형·서술형 물음들, 끝맺음은 `line('수고했습니다.', align='CENTER')`. 정답 쪽의 근거·배점 줄은 `para`.

- `sheet_card(title, badge='', unit='', page_tag='', fields='학년      반      번호      이름:')`  
  카드형 머리(활동지·형성평가지 기본): 테두리 카드 안 위 가운데 이름표(badge: 활동 이름, '형성평가'), 큰 제목, 아래 옅은 띠(왼쪽 단원 unit, 오른쪽 이름 칸), 오른쪽 위 꼬리표(page_tag: '교과서 ○○쪽', '8문항 · 15분').
- `instruction(num, text, note='')`  
  큰 번호 지시문: 굵은 색 숫자 + 굵은 지시문, 아래 작은 안내(note: '점검: …').
- 옅은 꼴(`school` 프리셋 `color.step_style: light`, 기본): `step_head`는 옅은 바탕에 색 번호, `step_band`는 옅은 띠에 색 글, `self_check`는 쓰는 표와 같은 선, 물음의 답 칸은 왼쪽 '답' 칸이 붙은 가는 테두리 칸(서술형은 줄마다 점선). 큰 활동은 새 쪽으로 넘기지 않고 이어 쓴다(`page_break=True`로 넘긴다). `step_style: solid`면 예전 진한 꼴.
- `question(…, layout='auto', points=None, bogi=None, conditions=None)`  
  layout: 선택지 배치. auto(짧으면 한 줄에 다섯, 중간이면 셋·둘, 문장이면 한 줄에 하나와 내어쓰기) | row | 3 | 2 | line. points: 발문 끝 '[N점]'. bogi: 발문과 선택지 사이 <보기> 상자 항목. conditions: 서술형 <조건> 상자 항목(◦).
- `bogi(items, label='보 기', marks='ㄱㄴㄷㄹㅁㅂ')`  
  <보기> 상자: 이름이 위 테두리 가운데에 걸린다. marks=None이면 ◦ 항목(<조건>).
- `passage(text, title='', source='', sections=None, verse=False)`  
  지문 상자: title은 상자 밖 위 안내('[1~4] 다음 글을 읽고 물음에 답하시오.'), sections=[('(가)', [문단, …]), …]이면 (가)·(나) 이름을 한 줄씩, verse=True면 시(들여쓰기 없이 행·연), source는 끝 줄 오른쪽 '- 지은이, 「작품」 -'. 첫 물음과 같은 단에 붙는다. 어구 밑줄은 `{n:262626:㉠ 어구}`.
- `answer_grid(answers, per_row=10)`  
  빠른 정답 표(교사용 쪽 맨 위): answers = [(번호, 정답), …].
- `self_check(items, scale=…, head=…)`의 scale='stars'면 '평가 기준 | 점검하기 ☆ ☆ ☆'.

## 쓰는 표·생각 틀·사고 도식(engine/thinking.py)

학생이 손으로 채우는 자리다. 보고서 도식(과제 색 도식)과 달리 칸이 비어 있고, 옅은 바탕과 가는 선으로 나눠 흑백으로 찍어도 보인다. 색은 `school` 프리셋의 color `work_head`·`work_top`·`work_label`·`work_line`으로 바꾼다(기본 옅은 파랑). 틀은 학습 목표의 사고 동사로 고른다(`rules/content.md` '활동지·형성평가지').

- `work_table(header, rows=None, n=None, cols=None, number=False, example=None, row_h=None, label_col=True, size=None)`  
  쓰는 표: 머리 줄 옅은 바탕 + 위 색 선, 안쪽 세로·가로선, 바깥 좌우 선 없음. rows의 빈 칸은 쓰는 자리, rows 없이 n이면 빈 줄 n개. number=True면 왼쪽 번호 칸. example은 첫 줄 파란 '(예)' 줄.
- `ask_table(items, ask_head='질문', answer_head='나의 생각', h=None, ask_w=None, number=True)`  
  물음–답 표: 왼쪽 번호 붙은 물음, 오른쪽 답 칸.
- `label_rows(items, h=None, label_w=34.0, head=None)`  
  줄 머리 표: 왼쪽 옅은 바탕 이름 칸 + 오른쪽 쓰는 칸. items=[이름 | (이름, 예시 글), …].
- `thinking_frame(kind=None, heads=None, prompts=None, h=None, example=None, title=True, rows=1)`  
  생각 틀: 칸 머리 + 작은 안내 + 쓰는 칸. kind: observe(관찰·해석·질문) | prior(아는 것·헷갈리는 것·알아볼 것) | kwl | claim(주장·근거·질문) | pmi(좋은 점·아쉬운 점·흥미로운 점) | before_after(전에는·이제는) | connect(이어지기·넓어지기·걸리기) | bridge(3·2·1: 낱말 3, 질문 2, 비유 1). heads·prompts로 직접 짤 수도 있다.
- `compare_grid(items, criteria, h=None, common=True, head='비교 기준')`  
  기준별 비교 표: 왼쪽 기준, 위 대상, 맨 아래 '공통점' 줄.
- `flow_blank(n=4, labels=None, h=None, arrow='▶')`  
  흐름 칸: 화살표로 이은 빈 칸 3~6(labels: 칸 머리, 빈 글은 비운 머리).
- `cause_effect(event='', causes=2, effects=2, heads=('원인', '일어난 일', '결과'), h=None)`  
  원인 → 일어난 일 → 결과.
- `concept_frame(term, heads=('뜻', '특징', '예', '예가 아닌 것'), h=None)`  
  개념 네 칸: 가운데 낱말을 두고 네 칸.
- `claim_frame(claim='', reasons=2, counter=True, h=None)`  
  주장–근거 틀: 주장, 근거 칸과 뒷받침 자료 줄, 예상되는 반론과 답.
- `tug_frame(question, left='찬성', right='반대', n=3, h=None)`  
  줄다리기 틀: 가운데 쟁점, 양쪽으로 당기는 까닭 n개씩.
- `venn_blank(labels=('가', '나'), overlap='공통점', dia=None, notes=None)`  
  빈 벤다이어그램(원 둘): 원 위 이름, 겹친 곳 이름, 원 안은 비운다. notes=('왼쪽만의 특징', '오른쪽만의 특징').
- `idea_web(center, n=6, labels=None, box=None, h=None)`, `viewpoints(topic, who, box=None)`  
  생각 그물·여러 관점: 가운데 원 둘레에 쓰는 칸 4~8개를 선으로 잇는다. 둘레 칸은 묶음 가장자리에 닿게 놓는다(한컴은 자식이 차지한 범위를 묶음 크기로 늘려 그린다).

## 그림

- `photo(path, w, h=None, caption='', shape='round', align='CENTER', border=None, shadow=0.0, duotone=None)`  
  사진 한 장을 다듬어 넣는다(둥근 모서리·원·그림자·두 색 톤). h를 주지 않으면 4:3.
- `gallery(items, cols=3, h=None, shape='round', gap=3.0, caption_size=None, kind='art')`  
  사진·삽화 여러 장을 한 줄에. items = [(파일 경로나 그림 자리 이름, 설명[, 대신할 그림]), …]. 자르는 비율은 모두 같다.
- `photo_story(items, cols=3, img_ratio=0.66, gap=4.0, size=None, kind='art')`  
  사진(또는 그림 자리)과 제목·설명을 짝으로. items = [(파일 경로 | 그림 자리 이름, 제목, 설명[, 대신할 그림]), …].
- `figure(path, width, caption='')`  
  

