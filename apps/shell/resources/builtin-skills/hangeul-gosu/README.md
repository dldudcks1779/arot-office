# 한글 고수 (hangeul-gosu)

[![selftest](https://github.com/yoorrard/hangeul-gosu/actions/workflows/selftest.yml/badge.svg)](https://github.com/yoorrard/hangeul-gosu/actions/workflows/selftest.yml)
![version](https://img.shields.io/badge/version-3.9.0-1F3A5F)
![license](https://img.shields.io/badge/license-MIT-2E7D5B)
![HWPX](https://img.shields.io/badge/HWPX-%EA%B8%B0%EB%B3%B8%20%ED%98%95%EC%8B%9D-2F6DB5)
![한글 2018~2024 · 한컴독스](https://img.shields.io/badge/%ED%95%9C%EA%B8%80-2018~2024%20%C2%B7%20%ED%95%9C%EC%BB%B4%EB%8F%85%EC%8A%A4%20%EB%8C%80%EC%9D%91-1F7A6E)

### 자료를 주면, 결재·제출에 바로 올릴 수 있는 한글(HWPX) 문서를 만듭니다.

계획서, 보고서, 제안서, 공문, 안내문, 소식지, 행사 안내를 한글 파일로 쓰고, 디자인하고, 점검하는 AI 스킬입니다. 공공기관, 기업, 학교, 단체 문서를 가리지 않습니다. 받은 양식이 있으면 그 양식에 채우고, 예시 문서가 있으면 그 모양 그대로 쓰고, 둘 다 없으면 문서 종류에 맞는 디자인으로 새로 짭니다. Claude, ChatGPT, Codex, Gemini CLI처럼 스킬을 읽는 AI라면 어디서든 같은 방식으로 만듭니다. 2026년 11월부터 공공기관 문서의 기본 저장 형식이 된 HWPX로 작성합니다.

![한글 표·도형으로 그린 견본 쪽](docs/images/hero.png)

<sub>한글 고수로 작성한 견본 쪽(정제형·격식형·캐주얼형, 여러 색상 테마). 도식과 그래프는 모두 한글 표·도형이고, 수치는 견본입니다.</sub>

## 한눈에 보기

| 무엇이 다른가 | 쓰는 사람이 얻는 것 |
|---|---|
| **내 양식과 지시가 먼저**<br>신청서·계획서 양식(.hwp도)은 그 파일에 글만 채우고, 칸이 모자라면 같은 모양으로 줄을 늘리고, 파란 작성 안내는 지웁니다. 예시 문서를 주면 그 글꼴·기호·표 모양 그대로 새 문서를 씁니다. '오탈자만', '표지 없이', '구성안 먼저'도 그대로 따릅니다. | 기관 양식이 깨지거나 엉뚱한 디자인으로 바뀌지 않습니다. 받은 양식 그대로 제출하고, 고친 곳만 확인하면 됩니다. |
| **작업에 맞춘 절차**<br>양식 채우기, 문서 고치기, 점검만 할 때는 미리보기 확인 한 번으로 끝냅니다. 새 문서는 같은 종류의 견본에서 시작합니다. 작업 지침을 한 파일(SKILL.md)로 관리해 Claude, ChatGPT, Codex, Gemini, Cursor가 모두 같은 순서로 일합니다. | 같은 보고서를 지침 없는 AI보다 짧은 시간에, 적은 사용량으로 만듭니다. 어떤 AI를 써도 작업 순서가 같습니다. |
| **고칠 수 있는 도식과 그래프**<br>그림을 붙이지 않고 한글 표·도형으로 그립니다. 그래프 막대 길이도 값에 비례합니다. | 결재 중에 "이 숫자 바꿔 주세요"가 와도 한글에서 그 자리를 고치면 끝납니다. 문서를 다시 만들 필요가 없습니다. |
| **딱 맞게 끝나는 쪽**<br>쪽 높이를 재서 아래까지 채우고, 한두 글자만 다음 줄로 넘어간 꼬리 줄과 두 줄로 갈린 날짜를 없앱니다. 미리보기 프로그램(렌더러)이 없는 Claude 앱·ChatGPT에서도 쪽 높이를 어림해 많이 비거나 넘치는 쪽을 막습니다. | 쪽 끝을 맞추려고 줄 간격과 글자 크기를 만지는 시간이 사라집니다. 견본은 모두 한글 2022에서 쪽수를 확인했습니다. |
| **넘치지 않는 글**<br>도형·알약·원 안 글이 도형 밖으로 삐져나오지 않도록 글자 폭을 넉넉하게 재서 줄을 나누고, 저장 전에 한 번 더 점검합니다. | 한글에서 열었을 때 글자가 잘리거나 겹친 도식을 손으로 고칠 일이 없습니다. |
| **지어내지 않는 숫자**<br>받은 자료의 수치만 쓰고, 엑셀은 코드로 계산하며, 없는 값은 빨간 `○○`로 남깁니다. | 그럴듯한 가짜 통계가 제출 문서에 섞일 걱정이 없습니다. |
| **내기 전 점검 16가지**<br>표 합계, 인용, 개인정보, 인쇄 대비, 날짜·항목 기호, 한글이 열지 못하는 구조까지 봅니다. | 사람이 눈으로 찾기 어려운 실수를 '고칠 것' 목록으로 받습니다. |
| **심사 문서다운 짜임**<br>계획서·보고서 49편의 구성을 분석해 쪽마다 서술, 표, 도식, 그래프를 섞습니다. 색상 테마 32종, 글꼴 조합 13종. | 일반 AI가 주는 줄글·글머리표 문서가 아니라, 심사위원과 결재권자가 익숙한 꼴로 나옵니다. |

### 블라인드 평가

출처를 가린 세 묶음을 AI 평가자(Claude)가 같은 기준 7가지로 견줬습니다. 사람이 만든 문서는 실제 기관 문서에서 고른 쪽입니다([REVIEW.md](REVIEW.md)).

| 묶음 | 색 | 도식 | 조판 | 위계·강조 | 기술력 | 공들인 느낌 | 전체 인상 | 평균 |
|---|---|---|---|---|---|---|---|---|
| **한글 고수** | **8.8** | **9.0** | **8.8** | **8.9** | **8.7** | 7.6 | **8.9** | **8.7** |
| 사람이 만든 실제 문서 | 6.0 | 7.8 | 5.5 | 6.0 | 8.5 | 8.5 | 7.0 | 7.0 |
| 일반 AI(지침 없이) | 5.0 | 3.5 | 6.0 | 6.0 | 3.0 | 3.5 | 5.5 | 4.6 |

<sub>10점 만점, 2026년 12월 평가.</sub>

### 새 대화에서 맡겨 본 결과

처음 쓰는 사용자처럼 새 대화에서 일을 맡기고, 결과를 출처를 가린 AI 평가자(Claude)가 매겼습니다(10점 만점). 렌더러가 없는 Claude 앱·ChatGPT의 조건에서도 맡겼습니다.

| 맡긴 일 | 쓰는 곳(조건) | 요청·양식 충실도 | 과한 개입 없음 | 문서 품질 |
|---|---|---|---|---|
| 받은 신청서 양식에 채우기(모자란 줄 늘리기) | Claude Code | 9.5 | 9.5 | 8.0 |
| 예시 보고서 모양 그대로 새 보고서 | Claude Code | 9.0 | 9.0 | 8.5 |
| 조건이 많은 회의 자료(표지·그림 없이, 목차 고정) | Claude Code | 8.5 | 9.0 | 7.5 |
| 안내문에서 오탈자만 고치기 | Claude Code | 9.5 | 10.0 | 9.0 |
| 공문 기안문 | Claude Code | 9.0 | 9.0 | 8.5 |
| HWP 양식에 안내 책자 채우기 | ChatGPT(렌더러·인터넷 없음) | 9.0 | 9.0 | 7.0 |
| 메모·엑셀로 회사 결과 보고서 | Claude Code | 9.0 | 8.0 | 9.0 |
| 주민 안내문 한 장(어르신용) | Cursor(AGENTS.md) | 8.0 | 9.0 | 8.0 |
| 메모로 협회 사업 계획서 | ChatGPT(렌더러·인터넷 없음) | 9.0 | 7.0 | 9.0 |
| 보도자료 | Claude 앱(렌더러 없음) | 9.0 | 8.0 | 8.0 |

같은 요청을 지침 없는 일반 AI 에이전트에게도 맡겨 디자인 기준 7가지 평균을 견줬습니다.

| 맡긴 일 | 한글 고수 | 일반 AI | 사람이 만든 실제 문서 | 걸린 시간(한글 고수 / 일반 AI) |
|---|---|---|---|---|
| 메모·엑셀로 회사 결과 보고서(렌더러 있음) | **8.4** | 7.6 | 7.4 | 24분 / 27분 |
| 메모로 협회 사업 계획서(렌더러 없음) | **7.9** | 6.6 | 7.9 | 18분 / 37분 |

<sub>사람 문서 점수는 평가마다 같은 묶음을 다시 매긴 값입니다. 같은 일에 든 토큰도 한글 고수 쪽이 12~19% 적었습니다. '구성안을 먼저 보여 줘'에는 한글 파일을 만들지 않고 구성안에서 멈췄습니다.</sub>

## 바로 써 보기

| 쓰는 곳 | 설치 |
|---|---|
| Claude 앱(claude.ai, 데스크톱) | [`hangeul-gosu.skill` 받기](https://github.com/yoorrard/hangeul-gosu/releases/latest/download/hangeul-gosu.skill) → 설정의 스킬 메뉴에서 올립니다. |
| ChatGPT | [`hangeul-gosu-offline.zip` 받기](https://github.com/yoorrard/hangeul-gosu/releases/latest/download/hangeul-gosu-offline.zip) → 스킬 메뉴의 '내 컴퓨터에서 올리기'로 올립니다. 스킬 메뉴가 없으면 대화에 zip을 올리고 "올린 zip을 풀고 hangeul-gosu/SKILL.md를 읽은 뒤 그대로 해 줘"라고 먼저 말합니다. |
| Claude Code | `/plugin marketplace add yoorrard/hangeul-gosu` 다음 `/plugin install hangeul-gosu@hangeul-gosu`, 또는 아래 한 줄 설치 |
| Codex | 아래 한 줄 설치(스킬 폴더 `~/.agents/skills`에 넣습니다) |
| Gemini CLI | `gemini skills install https://github.com/yoorrard/hangeul-gosu`(MCP 도구까지는 `gemini extensions install https://github.com/yoorrard/hangeul-gosu`) |
| Cursor, GitHub Copilot 등 | `npx skills add yoorrard/hangeul-gosu`, 또는 저장소를 열면 `AGENTS.md`를 읽습니다. |

셸을 쓰는 AI(Claude Code, Codex, Gemini CLI, Cursor)에게는 이 저장소 주소를 주고 "README대로 한글 고수를 설치해 줘"라고만 해도 됩니다. 직접 설치하려면 한 줄이면 됩니다.

```bash
# 맥·리눅스: Claude Code·Codex·Gemini CLI의 스킬 폴더에 넣고 파이썬 꾸러미까지 설치
curl -fsSL https://raw.githubusercontent.com/yoorrard/hangeul-gosu/main/install.sh | bash
```

```powershell
# 윈도(PowerShell)
irm https://raw.githubusercontent.com/yoorrard/hangeul-gosu/main/install.ps1 | iex
```

설치가 끝나면 남은 준비로 쪽 채움 렌더러 명령을 알려 줍니다. 새 문서를 만들 곳(맥·리눅스·윈도)에서는 그 명령까지 한 번 실행해야 쪽을 재서 아래까지 채웁니다(렌더러를 이미 갖춘 곳은 '있음'으로 알리고 건너뜁니다). 설치한 곳에서 `python3 install.py --check`를 실행하면 파이썬, 꾸러미, 스킬 폴더, 쪽 채움 렌더러가 갖춰졌는지와 남은 할 일을 한 화면에 보여 줍니다. 윈도에서 파이썬이 없으면 한 줄 설치가 설치할지 묻습니다.

설치한 뒤에는 이렇게 부탁합니다.

- "이 자료로 2027년 사업 계획서를 한글 파일로 만들어 줘. 색상 테마는 cool-persimmon으로."
- "행사 안내문 한 쪽으로, 참가 신청서 붙여서."
- "이 엑셀로 분기 실적 보고서 2쪽, 표지 없이."
- "이 보고서 hwpx 점검해 줘."
- "첨부한 신청서 양식(hwp)에 이 내용 채워 줘. 양식은 그대로."
- "작년 보고서랑 같은 모양으로 올해 결과 보고서 만들어 줘."
- "이 공지문에서 오탈자만 고쳐 줘."
- "계획서 만들 건데 목차랑 쪽별 구성안부터 보여 줘."

AI마다 자세한 설정과 MCP 연결은 [docs/ai-platforms.md](docs/ai-platforms.md)에 있습니다.

## 견본

견본 한글 파일 열여덟 편(`sample-*.hwpx`: 계획서, 짧은 계획서, 결과 보고서, 기관 보고서, 개조식 보고서 두 가지(요약 상자형·굵은 띠형), 공문 기안문, 도식 모음, 소식지, 한 쪽 안내문, 행사 안내, 활동지 세 가지(쓰는 표·사고 도식·생각 틀), 형성평가지 두 가지(과학·긴 지문 국어), 색상 테마, 글꼴 조합)은 [Releases](https://github.com/yoorrard/hangeul-gosu/releases/latest)에서 받아 한글에서 바로 열어 볼 수 있습니다. 모두 한글 2022에서 쪽수와 쪽 나눔을 확인했습니다.

### 사업 계획: 도식 모음(정제형, 색상 테마 `cool-persimmon`, 표지 + 6쪽)

![사업 계획 도식 모음 견본](docs/images/parts.png)

<sub>표지 그림과 핵심 수치, 청년 인구 꺾은선, 비전 체계 피라미드, 개요 표, 결합 모형(색 낱자 로고와 목표 수치), 참여 절차, 벌집 역량 모형, 추진 조직도, 방사형 구조도(여섯 지원, 화살표 연결), 3열 비교표, 강조 열이 있는 분석 표, SWOT과 2×2 전략, 우선순위 매트릭스(칸별 설명), 단계 로드맵, 월별 일정표, 예산 표(합계)와 구성비 막대, 인원에 비례하는 단계 막대, 시범·목표 묶은 막대, 전후 비교, 그림과 글, 면담 인용, 핵심 문장. 실습·고용·정착·멘토를 모든 도식에서 같은 색으로 썼습니다. 시청 사업을 가정한 견본입니다.</sub>

### 기관 보고서(격식형, 2쪽)

![기관 보고서 견본](docs/images/memo.png)

<sub>결재란, 보고 요지 상자, 현황 수치, 설문 막대그래프, 목표 수치, 과제 기둥, 추진 일정표, 예산, 예상 문제와 대책, 추진 체계와 협조 사항.</sub>

### 서로 이어지는 문서 다섯 편

가상 기관의 한 해 **결과 보고서** 숫자가 이듬해 **운영 계획서**의 '현재 값'이 되고, **소식지**, **한 쪽 안내문**, **행사 안내**가 같은 사실을 전합니다. 문서끼리 숫자와 이름이 맞습니다.

![운영 계획서 견본](docs/images/plan.png)

<sub>공모 사업 운영 계획서(격식형, 공모 서식 목차, 표지·차례 + 본문 10쪽): 프로그램 로고, 장 색인, 벤 다이어그램, 강조 열이 있는 선행 연구 분석, 기초조사(대각선 칸, 5단계 응답 막대, 면담 인용), 꽃잎형 SWOT, READ 머리글자 모형, 연구 체계도(2차 연도 목표 줄), 추진 절차, 조직도, 아이콘이 든 연구 도구 표, READ 순환 모형, 단계 화살표, 월별 일정표, 성과 지표, 예산 구성비 막대, 참고문헌.</sub>

![결과 보고서 견본](docs/images/report.png)

<sub>운영 결과 보고서(정제형, 표지·차례 + 본문 7쪽): 표지 수치, 운영 요약, 과제별 실적과 사진, 지표 달성 표, 월별 추이, 사전·사후 비교와 효과 크기, 면담 인용, 제한점, 예산 집행.</sub>

![소식지 견본](docs/images/news.png)

<sub>소식지(캐주얼형, 두 단 2쪽): 제호, 핵심 수치, 두 단 기사, 추천 도서 표, 분야별 막대그래프, 연간 일정, 달력, QR 코드.</sub>

![한 쪽 안내문과 행사 안내](docs/images/letter_guide.png)

<sub>한 쪽 안내문과 행사 안내(표지 + 2쪽): 일시·장소·문의, 진행 순서, 마당별 시간표, 이동·식사·돌봄 안내, 회신서와 자르는 선.</sub>

견본의 그림은 Canva AI 이미지 생성으로 만들어 이 도구의 그림 연결로 넣었습니다([출처](samples/images/CREDITS.md)). 실제 문서의 실적 사진 자리에는 찍은 사진만 넣습니다.

## 색상 테마 32종

문서 성격에 맞는 네 색(주색, 강조색, 과제 색 두 가지)을 고르면 표 머리, 옅은 바탕, 선, 그래프 색을 자동으로 만듭니다. 흰 글자를 올려도 읽히도록 색상과 채도는 유지하고 밝기만 조정합니다. 테마는 단정, 세련, 2026 유행색, 산뜻한 색, 계절·자연, 한국 전통색의 여섯 계열입니다.

![색상 테마 32종](docs/images/themes.png)

```python
b = Book(preset='refined', theme='cool-persimmon')       # 테마 이름(전체 목록은 samples/make_themes.py)
b = Book(preset='casual', theme=('#2A55C8', '#EA7A1E'))  # 두 색만 주면 나머지 두 색은 자동으로 만든다
```

## 글꼴 조합 13종

본문, 제목, 표지, 수치, 표에 쓸 글꼴을 한 번에 정합니다. 모두 한글 설치 시 함께 설치되는 글꼴이라 받는 사람이 글꼴을 따로 설치할 필요가 없습니다(한글 2022에서 글꼴마다 실제로 표시되는지 확인).

| 이름 | 생김새 | 어울리는 문서 |
|---|---|---|
| `classic` | 함초롬바탕 본문 + 윤고딕 제목 + HY헤드라인 표지 | 계획서, 공문, 기관 보고서 |
| `modern` · `impact` | 윤고딕 한 집안 · 굵은 윤고딕 760 제목 | 결과·정책 보고서, 제안서 · 발표 자료, 캠페인 |
| `friendly` · `round` | 산뜻돋움 + 말랑말랑 · 둥근 헤드라인 | 안내문, 소식지, 어린이·가족 행사 |
| `humanist` · `myeongjo` · `press` | 윤체 · 휴먼명조 + 견명조 · 신명조 + 견고딕 | 문화 사업, 연구 보고서, 보도 자료 |
| `poster` · `sturdy` | 휴먼엑스포 · 양재튼튼체 제목 | 행사 포스터형 안내, 축제, 동아리 모집 |
| `handwrite` · `heritage` | HY엽서 손글씨 · HY궁서 제목 | 편지글, 감사 인사 · 한글날, 전통문화 |
| `basic` | 함초롬바탕 + 함초롬돋움만 | 한컴독스 웹·맥·모바일에서 볼 문서 |

```python
b = Book(preset='casual', theme='mint-coral', fonts='handwrite')
```

## 쓰는 곳과 명령

설치는 위 [바로 써 보기](#바로-써-보기)에 있습니다. AI마다 자세한 설정과 MCP 연결은 [docs/ai-platforms.md](docs/ai-platforms.md)에 있습니다.

<details>
<summary><b>명령으로 쓰기</b></summary>

```bash
pip install -r requirements.txt                    # Pillow, lxml, resvg-py, qrcode, numpy, olefile, pypdf, xlrd, python-hwpx
python3 samples/make_diagrams.py out/diagrams.hwpx # 사업 계획 도식 모음(정제형, 표지 + 6쪽)
python3 samples/make_plan.py out/plan.hwpx         # 공모 사업 운영 계획서(격식형, 표지·차례 + 10쪽)
python3 samples/make_report.py out/report.hwpx     # 운영 결과 보고서(정제형, 표지·차례 + 7쪽)
python3 samples/make_themes.py out/themes.hwpx     # 색상 테마 32종
python3 tools/check_all.py out/report.hwpx --no-render   # 점검 한 번에
python3 tools/selftest.py                          # 자체 시험

python3 tools/build.py samples/spec_letter.json out/letter.hwpx --check    # 코드 없이 JSON 설계서로(docs/spec.md)
python3 tools/mcp_server.py                                                # MCP 서버(바깥 꾸러미 없음)
python3 tools/extract.py 받은자료.hwp                                      # 받은 자료 읽기
python3 tools/extract.py 통계.xlsx --range B2:F14 --json                  # 엑셀 표의 필요한 범위
python3 tools/fill_form.py 양식.hwp --map                                  # 받은 양식에서 채울 자리 찾기(.hwp도)
python3 tools/fill_form.py 양식.hwp 제출본.hwpx data.json                  # 양식에 글만 넣기(줄 늘리기, 안내문 지우기)
python3 tools/fill_form.py 원본.hwpx 수정본.hwpx --replace "전" "후"        # 있는 문서의 그 글만 고치기
python3 tools/like.py 작년보고서.hwpx 내용.txt 올해보고서.hwpx              # 예시 문서 모양 그대로 새 문서
python3 tools/flowfit.py build.py out.hwpx                                 # 렌더러 없이 쪽 채우기(ChatGPT 등)

bash tools/setup_renderer.sh                       # 쪽 채움에 쓰는 렌더러(rhwp)와 chromium 준비
python tools/setup_renderer.py                     # 윈도에서 같은 준비(npm 없이)
python3 tools/autofit.py samples/make_plan.py out/plan.hwpx --tails   # 쪽 채우기와 꼬리 줄 정리
python3 tools/toc.py samples/make_plan.py out/plan.hwpx              # 차례 쪽 번호
python3 tools/preview_pdf.py out/plan.hwpx out/미리보기.pdf          # 한글 없는 사람에게 보여 줄 미리 보기(제출용 아님)
```
</details>

<details>
<summary><b>문서 만들기 맛보기(파이썬)</b></summary>

```python
import sys; sys.path.insert(0, 'engine')
from gosu import Book

b = Book(preset='refined', theme='cool-persimmon', running_head='2027 ○○ 사업 계획')
b.cover('2027 ○○\n사업 계획', subtitle='한 줄 소개', org='○○과', date='2026. 12.', tag='사업 계획',
        figures=[('○○', '명', '참여 인원'), ('○○', '곳', '참여 기관')])
b.page(1)
b.chapter('01', '사업 개요', lede='이 장의 한 줄 요약')
b.para('참여 인원은 ' + b.unsure('○○명') + '이다.')      # 확인하지 못한 숫자는 빨간 표시로
b.ring([('모집', '2월'), ('실습', '12주'), ('고용', '6개월'), ('정착', '1년')], center='운영↵순환',
       side=[('모집', '…'), ('실습', '…'), ('고용', '…'), ('정착', '…')])
b.venn([('청년', '배우며 번다'), ('기업', '사람을 키운다'), ('시', '머물 까닭')], center='사업', overlaps=['실습', '주거', '고용'])
b.table([40, 100, 40], ['항목', '내용', '시사점'], [['…', '…', '…']], hl=[2])
b.save('out/plan.hwpx')
```
</details>

## 부품

| 무리 | 부품 |
|---|---|
| 뼈대 | `cover`(표지 숫자·그림·연구 영역 칸), `toc`, `page`, `chapter`(한 줄 요약), `section`, `heading`, `sub`, `para`(각주), `bullets`, `outline`(□ ○ - ·), `note`, `caption`, `references` |
| 표 | `table`(칸 너비 자동, 단위·자료·주·합계 줄·줄무늬·대각선 머리칸·두 줄 머리·칸 합치기·쪽 넘김 머리 반복·강조 열 `hl`), `keyvalue`, `bar_table` |
| 구조 도식 | `pyramid`(피라미드), `combine`(결합 모형, 색 낱자 로고), `funnel`(깔때기·단계 막대), `roadmap`(단계 로드맵), `matrix`(2×2 매트릭스), `pillars`(기둥형 체계), `chevrons`(단계 화살표), `hexagons`(벌집 모형) |
| 원형 도식 | `venn`(벤 다이어그램, 겹친 영역 이름), `ring`(순환 모형), `radial`(방사형 구조도, 화살표 연결), `swot(style='circle' \| 'petal')` |
| 강조 | `voices`(면담 인용), `keyline`(핵심 문장), `stack`(구성비 막대), `logo`(색 글자 로고), `color_keys`(낱말별 색 고정) |
| 계획서·보고서 | `evidence`, `summary`, `system`(체계도), `acronym`, `cycle`, `gantt`, `task`, `flow`, `org`, `steps`, `timeline`, `compare` |
| 숫자·그래프 | `colchart`(한글 도형 막대·꺾은선), `tiles`, `bars`, `likert`, `prepost`, `donuts`, `linechart` |
| 안내·소식 | `hero`(제호), `info`, `icon_cards`, `checklist`, `tags`, `quote`, `calendar`, `qr`, `columns`(다단), `cutline`·`slip`(회신서), `approval`(결재란), `sign` |
| 개조식 보고서 머리 | `rule_title`(겹밑줄 제목), `band_title`(두 색 굵은 띠 제목), `byline`(부서 이름), `lead_box`(요약 상자) |
| 학습지 | `sheet_card`·`sheet_head`(이름 칸), `goal`(학습 목표), `instruction`(큰 번호 지시문), `step_head`·`step_band`(활동 단계), `poem`, `rule_table`, `tag_box`, `question`(선택형·단답형·서술형, 선택지는 길이로 배치), `bogi`(<보기>·<조건>), `passage`(지문 상자), `write_area`, `self_check`, `answer_grid`(빠른 정답 표), `answer_key`(정답·해설) |
| 쓰는 표·생각 틀·사고 도식 | `work_table`·`ask_table`·`label_rows`(쓰는 표), `thinking_frame`(관찰·해석·질문, 전에는·이제는 등 여덟 가지), `compare_grid`, `flow_blank`, `cause_effect`, `concept_frame`, `claim_frame`, `tug_frame`, `venn_blank`, `idea_web`, `viewpoints` |
| 그림 | `slot`(그림 자리), `photo`, `gallery`, `photo_story`, `spot_text`, 내장 장면 삽화 8종, Lucide 아이콘 2,500여 개 |

네 프리셋(`formal` 격식형, `refined` 정제형, `casual` 캐주얼형, `plain` 담백형: 공문·회의 자료처럼 꾸밈 없이)과 갈래 전용 프리셋(`report-box`·`report-band`: 표지 없는 개조식 보고서, `school`: 활동지·형성평가지)에 따라 색뿐 아니라 글꼴, 표지, 장·절 제목, 표, 개조식 기호, 수치 표시가 함께 바뀝니다. 전체 목록은 [docs/parts.md](docs/parts.md).

## 한글 버전과 호환

| 판 | 이 도구의 문서 |
|---|---|
| 한글 2022(윈도) | 견본 전부를 열어 쪽수, 쪽 시작, 쪽 아래 채움, 글꼴을 확인했습니다 |
| 한글 2018 · 2020 · 2024, 한컴독스 설치형(윈도) | 같은 HWPX 표준 구조와 같은 딸림 글꼴만 써서 2022와 같게 나오도록 맞췄습니다. 2026년 11월 업데이트로 공공기관에서 쓰는 이 판들은 HWPX로 기본 저장합니다 |
| 맥용 한글, 한컴독스 웹·모바일 | 글꼴이 없으면 함초롬으로 바뀌도록 파일마다 대체 글꼴을 적습니다. 이런 곳이 주 무대면 `fonts='basic'` |

- 한글 2024가 한컴의 마지막 연식판입니다. '한컴오피스 2026'은 나오지 않았고, 그 뒤로는 구독형 한컴독스가 연식 없이 계속 고쳐집니다. 그래서 한글 고수는 특정 판에만 있는 기능 대신 여러 판에 걸쳐 있는 표, 글상자, 도형 묶음, 화살표 선만 씁니다.
- 문서 정보(제목, 주제, 핵심어, 설명)를 채워 한컴 문서 찾기와 문서 데이터화에서 바로 찾히게 합니다. 지은이 이름은 정해 줄 때만 적습니다.
- HWP나 PDF가 필요하면 한글에서 다시 저장합니다. 판별로 볼 것은 [refs/hangul-check.md](refs/hangul-check.md) 4절에 있습니다.

## 점검

```bash
python3 tools/check_all.py out/plan.hwpx doc.json
```

- 한글이 열지 못하는 표 구조(시작하는 칸이 없는 줄), 본문 끝선을 넘는 표, 서로 가리는 도형 글, 도형(알약·원·카드·말풍선) 밖으로 넘칠 글, 표 안의 표, 꼬리 줄, 어긋난 표 세로선
- AI 말투·번역 투·풀어쓴 표현, 줄표·이모지, 날짜·시간·항목 기호, 용어 흔들림
- 인원과 비율의 짝, 표 합계, 채우지 않은 자리(`○○`)
- 참고문헌에 없는 인용, 바뀐 확정 문구, 빠진 심사 기준, 쪽수 초과
- 글자와 바탕 대비, 작은 글자, 흑백 인쇄 겹침, 받는 쪽에 없을 수 있는 글꼴
- 늘어나거나 흐린 그림, 쪽 아래·옆의 큰 빈 자리
- 주민등록번호·전화번호·전자우편·생년월일·주소, 반 번호와 함께 적힌 이름, 사진에 남은 위치 정보

'고칠 것'은 0이 될 때까지 고치고, '살펴볼 것'은 사람이 보고 판단합니다.

## 지키는 원칙

- 숫자·서지·인명은 받은 자료에 있는 것만 씁니다.
- 출처의 용어는 출처대로 쓰고, 합의된 문구는 바꾸지 않습니다.
- 상자는 구분에 꼭 필요한 곳에만. 그림자, 그러데이션, 무지개 색 같은 화면용 꾸밈을 인쇄 문서에 올리지 않습니다.
- 개인정보를 넣지 않고, 다른 기관 문서의 문장·그림을 옮겨 오지 않습니다. 참고한 문서의 본문과 그림은 이 저장소에 싣지 않았고 구성 통계와 규칙만 담았습니다.

## 폴더

```text
SKILL.md        AI가 따르는 작업 순서와 쓰는 법(Agent Skills 표준)
install.py      스킬 폴더에 넣기와 꾸러미 설치(install.sh·install.ps1은 한 줄 설치)
AGENTS.md       다른 AI 에이전트의 작업 지침(GEMINI.md는 이것을 불러온다)
docs/           JSON 설계서, 부품 목록, 여러 AI에서 쓰기, ChatGPT 지침
engine/         HWPX 엔진(hwpx.py), 문서 만들기(gosu.py), 디자인 부품(deco.py), 계획서·보고서 부품(blocks.py), 과제 색 도식(show.py), 도형(shapes.py), 그림 재료(art.py)
presets/        formal · refined · casual · plain
tools/          쪽 채움, 차례, 렌더러, 그림 자리, 점검, JSON 만들기, MCP 서버, 자료 읽기, 미리 보기 PDF, 배포 묶음, 자체 시험
rules/          문장, 용어, 내용 구성, 조판, 디자인, 공문서 표기, 전달 전 점검표
refs/           HWPX 기능 목록, 한글 확인 순서, 외부 도구, 문서 유형별 기본값
templates/      문서 설정(doc.json), 근거 대장, 심사 기준 대응표, 그림·글꼴 대장
samples/        견본 만드는 스크립트와 쪽 채움 상태
```

## 라이선스와 출처

- 이 저장소: MIT([LICENSE](LICENSE)). Lucide 아이콘: ISC. 렌더러 rhwp(@rhwp/core): MIT, 저장소에 싣지 않고 `setup_renderer.sh`(윈도는 `setup_renderer.py`)가 받습니다.
- 의존 꾸러미: Pillow, lxml, resvg-py, qrcode, numpy, olefile, pypdf, xlrd, python-hwpx(Apache-2.0, HWP 양식 읽기). 글꼴 파일은 싣지 않습니다.
- 색상 테마의 '2026 유행색' 계열은 팬톤·핀터레스트·페인트 회사들이 발표한 2025~2026년 색을 참고해 문서용으로 다시 고른 것입니다.

## In English

**hangeul-gosu** is an open-source AI toolkit packaged as an Agent Skill (Claude, ChatGPT, Codex, Gemini CLI, Cursor and any MCP client; one-line installers for macOS, Linux and Windows) that writes Korean Hangul documents (HWPX) you can actually submit: reports, plans, proposals, official letters, newsletters and notices. It follows what you give it first: a received form (HWPX or HWP) is filled in place, with rows added in the form's own style and instruction text removed; a reference document is followed exactly (fonts, bullet marks, table style); typo-only edits touch nothing else; and fixed outlines, page limits and 'outline first' requests are kept. HWPX became the default format for Korean public documents in November 2026. Every diagram and chart is drawn as native Hangul tables and shapes, so recipients can edit every word: pyramids, funnels, milestone roadmaps, 2×2 priority matrices, combination models, Venn diagrams with labelled overlaps, ring models, hub-and-spoke diagrams with arrow connectors, SWOT, honeycomb models, Gantt charts, 100% stacked bars and more than 40 parts in all, with 32 four-colour themes (formal, refined, 2026 trend, youthful, natural, Korean traditional) and 13 font pairings that use only fonts bundled with Hangul, falling back to Hamchorom where a font is missing (Hancom Docs web, Mac, mobile). A renderer-driven autofit fills every page to the bottom and removes one-word widow lines; 15 checkers catch structures Hangul cannot open, tables crossing the margin, overlapping text in shapes, number and citation errors, print contrast and privacy problems. Numbers are never invented. All samples were opened and verified in Hangul 2022; files use only structures shared by Hangul 2018 to 2024 and Hancom Docs, the last boxed edition being Hangul 2024. MIT licensed.

## 기여

문제 알리기와 제안은 [Issues](https://github.com/yoorrard/hangeul-gosu/issues)에, 고친 코드는 끌어오기 요청으로 보내 주세요. 기여 방법은 [CONTRIBUTING.md](CONTRIBUTING.md)에 있습니다.

3.7.0의 윈도 지원, 다른 쪽 그리기 명령, 설계서 쪽 채움, 개조식 보고서, 활동지·형성평가지와 3.8.0의 생각 틀·사고 도식, 문제지 조판은 [@pblsketch](https://github.com/pblsketch)님이 이음오피스에 한글 고수를 기본 스킬로 넣으면서 보내 주셨습니다.
