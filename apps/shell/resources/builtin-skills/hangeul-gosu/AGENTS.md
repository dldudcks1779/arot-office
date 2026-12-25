# AGENTS.md: 한글 고수(hangeul-gosu) 작업 지침

이 저장소는 한글(HWPX) 계획서·보고서·안내문 같은 문서를 만들고 점검하는 도구 한 벌이다. ChatGPT(Codex·코드 실행), Gemini CLI, Cursor, GitHub Copilot 에이전트, Claude Code처럼 셸과 파이썬을 쓰는 AI 에이전트는 이 파일을 따른다. 더 자세한 작업 순서는 [`SKILL.md`](SKILL.md)에 있다(Claude 스킬용이지만 내용은 같다).

## 준비

```bash
python3 install.py                     # 꾸러미 설치 + Claude Code(~/.claude/skills)·Codex·Gemini CLI(~/.agents/skills) 스킬 폴더에 넣기
pip install -r requirements.txt        # 꾸러미만: Pillow, lxml, resvg-py, qrcode, numpy, olefile, pypdf, xlrd, python-hwpx (파이썬 3.10 이상)
python3 tools/selftest.py              # 자체 시험
# 인터넷이 없으면(오프라인 묶음 폴더에서): pip install --no-index --find-links wheels resvg-py qrcode olefile pypdf xlrd python-hwpx
```

## 자료 읽기와 다른 형식

- 받은 자료 읽기: `python3 tools/extract.py 파일`(폴더·zip이면 안의 파일을 모두). 한글(hwp·hwpx), PDF, docx·xlsx·pptx(오픈오피스 포함), csv, md, txt, html, rtf, json, 그림을 읽는다(`--formats`). 엑셀·csv는 수치의 원자료다: 자료에 맞춰 표(필요한 범위만, `--range B2:F14`), 그래프(흐름·비교·구성비), 핵심 숫자 문장 가운데 고르거나 섞는다. 파이썬은 `from extract import data`(`d.labels`, `d.nums()`, `d.pairs()`, `d.total()`, `d.change()`), JSON 설계서는 `--json` 결과의 값을 쓴다. 계산은 코드로 하고, 표 모양은 문서에 맞게 다시 짠다(`rules/content.md` '엑셀·csv 자료 쓰기'). 한셀·한쇼 파일은 xlsx·pptx로 저장해 달라고 한다. 배포용·암호 HWP는 못 읽는다.
- 사진의 찍은 곳·기기 정보는 엔진이 넣을 때 지운다(따로 할 일 없음).
- 한글이 없는 사람에게 보여 줄 때: `python3 tools/preview_pdf.py out.hwpx 미리보기.pdf`(렌더러 그림 PDF, **제출용 아님**). 제출 PDF는 한글에서 'PDF로 저장하기'.
- HWP(바이너리)로는 저장하지 않는다. 한글에서 HWPX를 열어 HWP로 다시 저장한다. HWP 양식·예시는 `tools/fill_form.py`·`tools/like.py`가 HWPX로 바꿔 쓴다(`tools/hwp2hwpx.py`).

## 먼저: 상황에 맞는 절차

사용자가 정한 것(문서 갈래·목차·쪽수·글꼴·표지와 차례·그림 유무·일하는 순서)이 이 도구의 기본값보다 먼저다. 기본값(프리셋, 쪽 채움, 도식)은 정해지지 않은 자리만 채운다. 상황 하나를 골라 그 절차만 밟는다([`SKILL.md`](SKILL.md) '먼저 정할 것').

1. 받은 양식에 채우기: 양식 파일(.hwpx·.hwp)이 있으면 그 파일을 채운 것이 결과물이다. `python3 tools/fill_form.py 양식 --map` → data.json(cells·below·after·rows·total·drop_guides) → `python3 tools/fill_form.py 양식 결과.hwpx data.json`(.hwp는 HWPX로 바꿔 채움). 양식이 HWP라서, 칸이 모자라서, 더 보기 좋게 하려고 새로 짜지 않는다.
2. 있는 문서 고치기: `python3 tools/fill_form.py 원본.hwpx 결과.hwpx --replace 전 후` → `python3 tools/difftext.py 원본.hwpx 결과.hwpx`. 고칠 곳 밖은 건드리지 않는다.
3. 예시 모양 따르기: `python3 tools/like.py 예시.hwpx --show` → 내용 파일(`# 제목`, `> 날짜 줄`, `Ⅰ.`, `□`, `ㅇ`, `-`, `| 표 |`, `붙임`) → `python3 tools/like.py 예시.hwpx 내용.txt 결과.hwpx`.
4. 자료로 새 문서 / 5. 새로 만들기: SKILL.md '작업 순서'와 `docs/engine.md`. 갈래는 사용자가 쓴 말로 정하고 같은 갈래의 견본을 쓴다(계획서 `make_plan.py`·`make_paged.py`, 결과 보고서 `make_report.py`, 기관 보고서 `make_memo.py`, 개조식 보고서 `make_report_box.py`·`make_report_band.py`, 공문 `make_official.py`, 안내문·가정통신문 `make_letter.py`, 소식지 `make_news.py`, 행사 안내 `make_guide.py`, 활동지 설계서 `spec_worksheet.json`·`spec_worksheet_organizers.json`·`spec_worksheet_routines.json`, 형성평가지 설계서 `spec_formative.json`·`spec_formative_passage.json`. 설계서는 `tools/build.py`로 짓는다).
6. 점검만: `python3 tools/check_all.py 문서.hwpx --no-render` 결과를 목록으로 준다. 고쳐 달라고 할 때만 2로.

- '구성안 먼저', '초안만'처럼 순서를 정했으면 그 단계에서 멈춘다. '표지·그림 없이', '표 하나만'이면 그대로(`preset='plain'`은 장·절 제목이 표가 아닌 문단).
- 쪽을 채우려고 사용자가 주지 않은 내용이나 절을 더하지 않는다. 공문·한 장 안내는 쪽 아래가 비어도 된다.
- 넣으라고 준 완성 문장·기호는 그대로 넣고, 고칠 만한 것은 제안 목록으로만 알린다.
- 1·2·6은 쪽 그림 한 번으로 충분하다(쪽 채움·그림 생성·웹 검색을 하지 않는다).
- 새 문서(4·5)를 만들기 전에 `python3 install.py --check-renderer`로 쪽 채움 렌더러를 본다(아무것도 깔지 않는다). '있음'(`GOSU_RENDER_CMD`, 또는 rhwp.js)이면 그대로 쓰고 다시 준비하지 않는다. '없음'이고 셸과 인터넷이 있으면 한 번 준비한다: 맥·리눅스는 `bash tools/setup_renderer.sh`, 윈도는 `python tools/setup_renderer.py`(실패하면 다시 붙들지 않는다). 준비를 마쳤다고 알릴 때 렌더러까지 했는지 함께 말한다.
- 렌더러를 쓸 수 없으면(인터넷이 막힌 ChatGPT, 준비 실패) 쪽은 `b.page(n)`으로만 나누고 `python3 tools/flowfit.py build.py out.hwpx`로 많이 빈 쪽과 꽉 차 넘칠 수 있는 쪽 뒤의 쪽 나눔을 푼다. check_all의 '많이 빔'은 고칠 것이다.

## 문서를 만드는 세 가지 길

1. **파이썬**(쪽 채움까지 가장 정밀): 같은 갈래의 견본을 복사해 내용만 바꾼다.
   `samples/make_memo.py`(기관 내부 보고서), `make_report_box.py`·`make_report_band.py`(표지 없는 개조식 보고서), `make_official.py`(공문 기안문), `make_diagrams.py`(과제 색 도식 모음: 시청 사업 계획, 표지 + 6쪽), `make_themes.py`(주제 색 32가지), `make_fonts.py`(글꼴 짝 13가지), `make_plan.py`(공모 계획서), `make_report.py`(결과 보고서), `make_news.py`(소식지), `make_letter.py`(한 쪽 안내문·가정통신문), `make_guide.py`(행사 안내·안내 책자), `make_worksheet.py`(활동지·학습지), `make_formative.py`(형성평가지와 정답 쪽). 활동지·형성평가지는 설계서 견본(`spec_worksheet*.json`: 쓰는 표·사고 도식·생각 틀, `spec_formative*.json`: 과학·긴 지문 국어)이 새 부품을 모두 보여 준다.
2. **JSON 설계서**(코드 없이): [`docs/spec.md`](docs/spec.md) 꼴로 쓰고 `python3 tools/build.py spec.json out.hwpx --check`.
3. **MCP 도구**: `python3 tools/mcp_server.py`를 MCP 서버로 등록하면 도구 12개(`get_guide`, `list_parts`, `read_source`, `build_document`, `check_document`, `image_prompts`, `fetch_images`, `render_pages`, `map_form`, `fill_form`, `fix_text`, `like_reference`)를 부른다([`docs/ai-platforms.md`](docs/ai-platforms.md)).

## 작업 순서와 지킬 것

[`SKILL.md`](SKILL.md)가 원본이다(상황별 절차, 갈래별 견본, 작업 순서, 점검, 지킬 것). 이 파일은 셸 AI가 처음 볼 요약이고, 둘이 다르면 SKILL.md를 따른다. 새로 만들 때 쓰는 부품·색·글꼴·그림·쪽 채움은 [`docs/engine.md`](docs/engine.md).

- 숫자·서지·인명은 받은 자료에 있는 것만 쓰고, 없으면 `b.unsure('○○')`(JSON은 `[[○○]]`)로 빨갛게 남긴다.
- 점검 `python3 tools/check_all.py out.hwpx --no-render`의 '고칠 것'은 0으로, '살펴볼 것'은 판단만 한다.
- 한글에서 열어 쪽수와 쪽 시작을 확인하라고 사용자에게 알린다(렌더러로 본 것은 확인이 아니다).

## 폴더

`engine/`(HWPX 엔진과 부품), `presets/`, `tools/`(쪽 채움, 차례, 렌더러, 그림 자리, 점검, JSON 만들기, MCP 서버), `rules/`, `refs/`, `templates/`, `samples/`, `docs/`.
