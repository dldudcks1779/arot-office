# JSON 문서 설계서

파이썬 코드를 쓰지 않고 문서를 만드는 꼴이다. ChatGPT, Gemini 같은 다른 AI에게 이 설계서만 써 달라고 하고, `tools/build.py`나 MCP 도구 `build_document`로 한글 파일을 만든다. 엔진과 결과는 파이썬으로 만든 것과 같다.

```bash
python3 tools/build.py spec.json out.hwpx --check     # 만들고 바로 점검
python3 tools/build.py spec.json out.hwpx --fit --check   # 렌더러로 쪽을 채운 뒤 점검('쪽 채움' 절)
python3 tools/build.py --parts                         # 부품과 인자(docs/parts.md)
```

## 주제 색

`"theme"`은 이름(`navy-amber`, `teal-coral`, `winter`, `autumn`, `forest`, `indigo-vermilion`, `plum-gold`, `slate-lime`)이나 `["#주색", "#강조색"]`이다. 두 색에서 표 머리, 옅은 바탕, 선, 그래프, 장 색인 탭 색을 모두 끌어낸다. `"tabs": false`면 장 색인 탭을 끈다.

## 꼴

```json
{
  "preset": "formal",
  "theme": "navy-amber",
  "running_head": "2027 ○○ 연구학교 운영 계획서",
  "page_number": true,
  "images": "images",
  "art_direction": {"topic": "학급 독서 습관 연구학교", "audience": "교원과 심사위원",
                    "setting": "한국 초등학교 교실과 도서관", "mood": "단정하고 차분한"},
  "blocks": [
    ["cover", {"title": "「함께 읽는 교실」 운영을 통한\n초등학생의 읽기 습관 형성", "subtitle": "운영 계획서",
               "org": "○○초등학교", "date": "2026. 12.",
               "scene": ["cover", ["scene", "books"], "학급 문고 앞에서 아이들이 각자 고른 책을 읽는 아침 장면"]}],
    ["toc"],
    ["page", 1],
    ["chapter", "Ⅰ", "연구의 개요"],
    ["section", 1, "연구의 필요성"],
    ["evidence", [["[[○○]]", "%", "읽은 책을 기록하는 학생"]], {"title": "본교 독서 실태", "source": "본교 학생 설문(2026. 3.)"}],
    ["para", "본교 학생의 월평균 독서량은 학년이 올라갈수록 줄었다."],
    ["outline", [["읽기 환경", ["학년 교육과정에 맞게 학급 문고를 정비한다."]], ["읽기 습관", ["주 3회 아침 20분 함께 읽는다."]]]],
    {"type": "table", "cols": [40, 100, 40], "header": ["항목", "내용", "금액"],
     "rows": [["도서 구입", "학급 문고 보충", "3,000"], ["계", "", "3,000"]],
     "aligns": ["CENTER", "LEFT", "RIGHT"], "unit": "천 원", "total": true, "caption": "<표 Ⅰ-1> 예산"}
  ]
}
```

| 열쇠 | 뜻 |
|---|---|
| `preset` | `formal`(계획서·공문서), `refined`(보고서), `casual`(가정통신문·소식지·행사 안내), `plain`(꾸밈 없이), `report-box`·`report-band`(표지 없는 개조식 보고서, 아래 '개조식 보고서'), `school`(활동지·형성평가지) |
| `running_head` | 쪽 위 머리말 |
| `page_number` | 쪽 번호(기본 true) |
| `images` | 그림 자리 폴더. 설계서 파일 기준 상대 경로 |
| `art_direction` | 문서 전체 그림 방향(외부 이미지 생성 주문 글에 들어간다) |
| `margins` | 쪽 여백 [위, 아래, 왼쪽, 오른쪽] mm(정하지 않으면 프리셋 값) |
| `fonts` | 글꼴 짝 이름(`basic` 등, docs/engine.md) |
| `kind` | 점검 말투: `letter`(안내문·학습지) 또는 `plan`(계획서·보고서) |
| `blocks` | 차례대로 부를 부품 |

## 블록

- `["부품", 위치 인자…, {이름 인자}]` 또는 `{"type": "부품", 이름 인자…}`. 부품은 [`docs/parts.md`](parts.md)에 있다.
- 쪽 구성을 정한 문서는 쪽마다 `["page", n]`을 둔다. 그래야 `--fit`이 쪽마다 채운다('쪽 채움' 절).
- 문자열 안의 줄 안 표기: `**굵게**`, `{c:RRGGBB:색 글자}`, `{b:RRGGBB:굵은 색 글자}`, `▸⇥`(글머리표 + 내어쓰기), `↵`(줄 바꿈).
- 확인 못 한 것: `[[○○]]`, `[[확인]]`, `[[확인: 발행 정보]]` → 빨간 표시. **숫자를 지어내지 않는다.**
- 대신할 그림: `["scene", "books"]`(장면 삽화: school, hills, books, team, growth, notice, desk, city), `["spot", "아이콘 이름"]`(Lucide 아이콘).
- 그림 자리: `["자리 이름", ["scene", "books"], "그 자리에 들어갈 장면 한 문장"]`. 실적 사진 자리는 `{"kind": "photo"}`를 준 `gallery`·`photo_story`로 둔다.

## 쪽 채움(`--fit`)

```bash
python3 tools/build.py spec.json out.hwpx --fit                                       # 쪽을 채우고 꼬리 줄을 정리한다
python3 tools/build.py spec.json out.hwpx --fit --check --json-result out.result.json # 점검까지 하고 결과를 JSON으로도 남긴다
```

- 파이썬 스크립트의 `tools/autofit.py … --tails`와 같은 일을 한다. 설계서로 되풀이해 만들고 렌더러로 그려 보며 쪽마다 줄 간격을 바꿔 계획한 쪽에 내용을 맞추고(장·절 제목이 쪽 아래에 홀로 남거나 한두 줄만 다음 쪽으로 넘어가지 않게), 한두 글자만 넘어간 꼬리 줄의 자간을 좁힌다.
- 렌더러는 `tools/render.py`다(`bash tools/setup_renderer.sh`, 윈도는 `python tools/setup_renderer.py`, 또는 다른 쪽 그리기 명령 `GOSU_RENDER_CMD`, `refs/external-tools.md`). 렌더러가 센 실제 쪽수를 알린다.
- 쪽마다 `["page", n]`이 있어야 쪽을 채운다. 없으면 쪽 채움은 건너뛰고 꼬리 줄만 정리한다.
- 렌더러가 없거나 실패하면 채움 없이 만들고 그렇다고 알린 뒤 0으로 끝난다. 이때 쪽수는 어림(±7%)이다.
- 상태는 `<출력>.fit.json`, `<출력>.tight.json`에 남는다. 렌더러 없이 같은 모양으로 다시 만들려면 설계서에 `"fit_state": "out.hwpx.fit.json"`, `"tight_state": "out.hwpx.tight.json"`을 적는다(설계서 파일 기준 경로).
- `--check`와 함께 주면 채운 뒤 점검한다. 채움이 됐으면 점검도 렌더러로 쪽수·빈 자리·꼬리 줄을 본다.
- 쪽 수에 따라 몇십 초에서 몇 분 걸린다. 끝나면 한글에서 쪽수와 쪽 시작을 확인한다.

### 결과 JSON(`--json-result 경로`)

앱이 화면 글을 읽지 않고 결과를 받도록, 만든 뒤(만들지 못했을 때도) 이 꼴로 적는다.

```json
{"ok": true, "out": "/home/me/out.hwpx", "pages": 9, "pages_from": "renderer", "fitted": true,
 "check": {"must_fix": 0, "to_review": 8}, "messages": []}
```

| 열쇠 | 뜻 |
|---|---|
| `ok` | 문서를 만들었는가. `false`면 까닭이 `messages`에 있다 |
| `out` | 만든 파일의 절대 경로 |
| `pages` | 쪽수. 알 수 없으면 `null` |
| `pages_from` | `"renderer"`(렌더러가 센 쪽수), `"estimate"`(렌더러 없이 어림), `null` |
| `fitted` | 렌더러로 쪽 채움·꼬리 줄 정리를 했는가 |
| `check` | `--check`의 `고칠 것`(`must_fix`)과 `살펴볼 것`(`to_review`). `--check`가 없으면 `null` |
| `messages` | 사람이 볼 알림(한국어): 채움을 건너뛴 까닭, 배율 한계, 풀리지 않은 꼬리 줄 |

종료 코드는 만들지 못하면 1, `--check`가 있으면 점검의 종료 코드(고칠 것이 있으면 1), 그 밖은 0이다. 렌더러가 실패해 채우지 못한 것은 0이다.

## 개조식 보고서

표지 없이 첫 쪽 맨 위에 제목을 두고 Ⅰ Ⅱ Ⅲ 장마다 개조식으로 쓰는 기관 보고서 꼴은 프리셋 두 가지다. 글꼴(휴먼명조·HY헤드라인M), 쪽 여백, 장·절 제목, 글머리표가 함께 바뀐다. 전체 예는 `samples/spec_report_box.json`, `samples/spec_report_band.json`.

```json
{"preset": "report-box", "blocks": [
  ["rule_title", "2027년 무인 반납함 확대 추진계획", {"em": ["무인 반납함"]}],
  ["lead_box", "시범 운영 실적을 바탕으로 반납 거점을 10곳으로 넓히고자 함"],
  ["chapter", "Ⅰ", "추진 근거"], ["outline", ["「도서관법」 제28조"]], ["note", "참고 사항"]]}

{"preset": "report-band", "blocks": [
  ["band_title", "2027 학교도서관 독서교육 운영 연수", {"org": "○○중학교 도서관운영부"}],
  ["chapter", "Ⅰ", "목\u3000\u3000\u3000적"], ["outline", ["독서교육의 방향 이해"]],
  ["section", 1, "운영의 기본 방향"], ["outline", ["근거: …"], {"marks": ["ㅇ"], "indent": 3.0}]]}
```

## 엑셀·csv 값을 바로 쓰기(`$data`)

인자 자리에 `{"$data": 파일, …}`를 두면 만드는 순간 파일에서 값을 읽어 넣는다. 수치를 설계서에 옮겨 적지 않으므로 옮겨 적다 틀리는 일이 없다. 파일 경로는 설계서 파일 기준.

| 키 | 뜻 |
|---|---|
| `"$data"` | 엑셀·csv 파일(xlsx, xls, ods, csv, tsv) |
| `"sheet"`, `"range"` | 시트 이름(또는 번호), 범위(`"A1:C13"`). 범위의 첫 줄이 머리줄 |
| `"get"` | `rows`(머리줄 포함 전체), `body`(머리줄 뺀 행), `header`, `labels`(첫 열), `col`(열의 글자), `nums`(열의 수치), `pairs`([이름, 수치] 짝), `total`(합계) |
| `"col"` | `col`·`nums`·`pairs`·`total`이 볼 열: 머리줄 이름이나 번호(0부터) |
| `"skip"` | 뺄 행의 첫 칸 글자 목록(예: `["합계"]`) |

```json
["table", null, {"$data": "대출.xlsx", "sheet": "월별", "range": "A1:C13", "get": "header"},
          {"$data": "대출.xlsx", "sheet": "월별", "range": "A1:C13", "get": "body"}, {"unit": "권"}],
["linechart", {"$data": "대출.xlsx", "sheet": "월별", "range": "A1:C13", "get": "labels"},
              [{"$data": "대출.xlsx", "sheet": "월별", "range": "A1:C13", "get": "nums", "col": "2026학년도"}], {"names": ["2026학년도"]}],
["bars", {"$data": "대출.xlsx", "sheet": "학년별", "get": "pairs", "col": "대출", "skip": ["합계"]}, {"unit": "권"}]
```

`table`의 첫 인자(칸 너비)를 `null`로 두면 글 길이로 너비를 나누고, 수치만 있는 열은 가운데에 맞춘다. 표로 옮길지, 그래프로 그릴지, 핵심 숫자만 문장에 쓸지는 자료가 말하려는 것에 맞춘다(`rules/content.md` '엑셀·csv 자료 쓰기'). 문장에 넣을 계산(증가율 등)이 필요하면 파이썬(`from extract import data`)으로 만드는 쪽이 낫다.

## 갈래별 뼈대

갈래마다 들어가야 할 것과 쓸 부품은 [`rules/content.md`](../rules/content.md) 2절에 표로 있다. 계획서는 대개 이 차례다.

```text
cover → toc → page 1: chapter Ⅰ(evidence, para, table, callout, outline) → page 2: chapter Ⅱ(outline, acronym, table, compare)
→ page 3: chapter Ⅲ(table corner/unit, likert, swot) → page 4~5: chapter Ⅳ(system, keyvalue, flow, timeline, org, table)
→ page 6~7: chapter Ⅴ(task, outline, table, cycle, steps, gantt) → page 8: chapter Ⅵ·Ⅶ(table, icon_cards, table total, references)
```

활동지(학습지)와 형성평가지는 `"preset": "school"`로 짠다(견본 `samples/spec_worksheet.json`·`spec_worksheet_organizers.json`·`spec_worksheet_routines.json`, `spec_formative.json`·`spec_formative_passage.json`, 부품은 [`docs/parts.md`](parts.md) '학습지'와 '쓰는 표·생각 틀·사고 도식').

```text
활동지: sheet_card → goal → instruction 1(또는 step_head) → (poem, passage, tag_box) → 지시문 다음에 쓰는 표·생각 틀·사고 도식
        (ask_table, work_table, thinking_frame, venn_blank, flow_blank, cause_effect, concept_frame, claim_frame, viewpoints …)
        → instruction 2 → … → self_check(scale="stars")      # 활동은 이어 쓴다
형성평가지: sheet_card(badge="형성평가") → line(안내) → columns 2 → passage(title="[1~4] …", sections) → question(choices, bogi) …
          → question(단답형·서술형, conditions) … → line(수고했습니다.) → key_title(새 쪽, 한 단) → answer_grid → answer_key …
```
