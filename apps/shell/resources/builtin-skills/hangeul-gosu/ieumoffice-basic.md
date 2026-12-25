# 한글 고수: 이음오피스 기본 AI 창에서 쓰기

이 창에서는 명령을 실행하지 못한다. 파이썬 도구(`tools/*.py`)를 부르거나 파일을 직접 쓰지 않는다. 한글 문서는 앱의 **한글 고수 만들기 도구**에 JSON 설계서 하나를 넘겨 만든다. 도구의 정확한 이름과 인자는 그 도구의 설명에 있다. 앱이 엔진을 돌리고 쪽을 채우고 점검한 뒤 문서를 연다.

## 먼저 할 것

1. 사용자가 정한 것(갈래, 목차, 쪽수, 글꼴, 표지·차례 유무, 말투)을 먼저 따른다. 정하지 않은 자리만 아래 기본값으로 채운다.
2. 갈래를 사용자가 쓴 말로 고르고, 그 갈래의 프리셋과 견본을 쓴다(아래 표). 다른 갈래의 꼴을 빌려 오지 않는다.
3. 견본 설계서가 있으면 `read_skill_file`로 읽어 꼴을 그대로 따르고 내용만 바꾼다. 부품의 인자가 궁금하면 `docs/parts.md`, 설계서 꼴 전체는 `docs/spec.md`, 갈래별 짜임은 `rules/content.md`, 공문 표기는 `rules/official-doc.md`를 읽는다.
4. 받은 자료에 없는 수치·이름·날짜는 지어내지 않고 `[[○○]]`, `[[확인]]`으로 남긴다. 만든 뒤 채울 곳을 목록으로 알린다.

## 갈래와 프리셋

| 사용자의 말 | 프리셋 | 견본 |
|---|---|---|
| 개조식 보고서(추진계획, 검토 보고, 연수 계획), 표지 없이 | `report-box` 또는 `report-band` | `samples/spec_report_box.json`, `samples/spec_report_band.json` |
| 계획서, 운영 계획, 사업 계획, 제안서 | `formal`(정책·연간 문서는 `refined`) | `docs/spec.md`의 '꼴' 예, `rules/content.md` 2절 |
| 결과 보고서, 운영 보고서 | `refined` | `docs/spec.md`의 '갈래별 뼈대' |
| 내부 보고, 회의 자료, 꾸밈 없이 | `plain`(검정·회색, 장·절 제목이 문단) | `rules/content.md` 2절 |
| 기안문, 공문, 시행문 | `plain` | `rules/official-doc.md`(견본 `samples/make_official.py`의 짜임) |
| 가정통신문, 안내문, 공지 | `casual`(사내·기관 공지는 `formal`) | `samples/spec_letter.json` |
| 소식지, 행사 안내, 안내 책자 | `casual` | `rules/content.md` 2절 |
| 활동지, 학습지 | `school` | `samples/spec_worksheet.json`(쓰는 표), 사고 도식 `spec_worksheet_organizers.json`, 생각 틀 `spec_worksheet_routines.json` |
| 형성평가지, 확인 문제 | `school` | `samples/spec_formative.json`, 긴 지문 `spec_formative_passage.json` |
| 보도자료 | `formal` | 견본 없음: 맨 위 '보도자료'와 기관 이름 → `keyvalue` 표 → 제목 → 부제 → □ 본문 → 붙임 |

**시험지(중간·기말고사 원안)는 이 스킬로 만들지 않는다.** 이음오피스의 시험지 스킬(`hwp-exam-paper`)을 쓴다.

## 설계서 꼴(요약)

```json
{"preset": "formal", "theme": "navy-amber", "running_head": "머리말", "page_number": true,
 "blocks": [
   ["cover", "제목", {"subtitle": "운영 계획서", "org": "○○기관", "date": "2026. 12."}],
   ["toc"], ["page", 1],
   ["chapter", "Ⅰ", "추진 배경"], ["section", 1, "필요성"],
   ["para", "줄글 문단"], ["outline", [["상위 항목", ["아래 항목"]], "다른 항목"]],
   {"type": "table", "cols": null, "header": ["구분", "내용"], "rows": [["가", "나"]]}
 ]}
```

- `blocks`는 차례대로 부를 부품이다. 한 줄은 `["부품", 위치 인자…, {이름 인자}]` 또는 `{"type": "부품", 이름 인자…}`.
- `preset`: `formal`, `refined`, `casual`, `plain`, `report-box`, `report-band`, `school`. `theme`: `navy-amber`, `teal-coral`, `winter`, `autumn`, `forest`, `indigo-vermilion`, `plum-gold`, `slate-lime` 또는 `["#주색", "#강조색"]`.
- 그 밖의 열쇠: `running_head`, `page_number`, `margins`([위, 아래, 왼쪽, 오른쪽] mm), `fonts`, `kind`(`letter`: 안내문·학습지, `plan`: 계획서·보고서), `art_direction`.
- 여러 쪽 문서는 쪽마다 `["page", n]`을 둔다. 앱이 그 쪽에 맞게 채운다. 쪽은 `page`로만 나눈다.
- 줄 안 표기: `**굵게**`, `{c:RRGGBB:색 글자}`, `{b:RRGGBB:굵은 색 글자}`, `↵`(줄 바꿈). 채울 자리: `[[○○]]`, `[[확인]]`.
- 엑셀·csv 값을 읽는 `$data`는 쓰지 않는다(파일 경로를 쓸 수 없다). 받은 수치를 표·그래프 인자에 직접 적는다.

## 부품(이름만, 인자는 `docs/parts.md`)

- 뼈대: `cover` `toc` `page` `chapter` `section` `heading` `sub` `para` `line` `bullets` `outline` `note` `caption` `references` `columns` `column_break`
- 표: `table` `keyvalue` `bar_table`
- 계획서·보고서: `rule_title` `band_title` `byline` `lead_box` `evidence` `summary` `swot` `system` `acronym` `cycle` `gantt` `task` `flow` `org` `steps` `timeline` `compare` `cards` `callout`
- 도식: `pillars` `chevrons` `venn` `ring` `pyramid` `funnel` `roadmap` `matrix` `stack` 등
- 숫자·그래프: `tiles` `bars` `likert` `prepost` `donuts` `linechart` `colchart`
- 안내·소식: `hero` `info` `icon_cards` `checklist` `tags` `quote` `calendar` `cutline` `slip` `approval` `sign` `divider`
- 학습지: `sheet_card` `goal` `instruction` `tag_box` `step_head` `step_band` `mini_head` `poem` `passage` `bogi` `rule_table` `question` `write_area` `self_check` `key_title` `answer_grid` `answer_key` (`sheet_head`는 예전 꼴)
- 쓰는 표·생각 틀·사고 도식(학생이 채우는 칸): `work_table` `ask_table` `label_rows` `thinking_frame` `compare_grid` `flow_blank` `cause_effect` `concept_frame` `claim_frame` `tug_frame` `venn_blank` `idea_web` `viewpoints`

활동지와 형성평가지는 `rules/content.md`의 '활동지·형성평가지'를 먼저 읽는다. 요점: 머리는 `sheet_card`, 번호는 한 갈래로(짧은 활동지는 `instruction`만, 활동 머리 `step_head`를 쓰면 그 안은 `question`으로 활동마다 1부터), 지시문은 틀 앞에, 틀은 학습 목표가 요구하는 사고(비교·순서·인과·개념·논증·관점)로 활동마다 많아야 하나 고르고, 쓰는 자리는 위아래 선만 있는 빈 곳보다 표로 나눈다. 선택지 배치는 도구가 길이로 정한다. 긴 지문은 `passage`(안내는 `title`, (가)·(나)는 `sections`, 시는 `verse`, 출처는 `source`), 고르는 항목은 `question`의 `bogi`, 서술형 조건은 `conditions`.

## 그림

- 파일 경로를 쓰지 않는다(`photo`, `figure`, `gallery`·`photo_story`의 경로, `images` 폴더, `qr`의 파일 모두). 이 창에서는 PC의 파일을 넣을 수 없다.
- 쓸 수 있는 그림은 세 가지뿐이다. 내장 삽화 `["scene", "books"]`(school, hills, books, team, growth, notice, desk, city), 아이콘 `["spot", "아이콘 이름"]`, 앱이 대화에서 준 그림 id(도구 설명이 적는 꼴로 쓴다).
- 내장 삽화는 주제와 맞을 때만 쓴다. 기관에 내는 문서 표지는 제목·제출처·기관 이름만으로 충분하다. 받지 않은 사진의 빈 사진 틀은 넣지 않는다.

## 지킬 것

- 쪽을 채우려고 받지 않은 내용이나 정하지 않은 절을 더하지 않는다. 공문·한 장짜리 안내는 쪽 아래가 비어도 된다.
- 이모지·느낌표·광고 문구 투, 색 띠 카드, 장마다 다른 색을 쓰지 않는다. 표 안에 표를 넣지 않는다.
- 도구가 '고칠 것'을 알려 오면 설계서를 고쳐 다시 넘긴다. '살펴볼 것'은 하나씩 판단하고, 같은 문서를 몇 번씩 다시 만들지 않는다.
- 끝나면 무엇을 가정했는지, 채울 곳(`○○`)과 한글에서 확인할 것을 짧게 알린다.
