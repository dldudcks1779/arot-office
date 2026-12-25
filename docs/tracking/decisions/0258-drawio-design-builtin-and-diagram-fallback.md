# 0258. drawio-design을 다이어그램 편집기 기본 스킬로 싣고, 기존 diagram 스킬을 대체용으로 물린다

- 날짜: 2026-12-21
- 상태: 확정(저장소 주인 요청)
- 관련 결정: 0103(다이어그램 편집기), 0122(쓰는 곳), 0132(편집기별 기본 스킬), 0232(내장 공용 Python), 0233(한글 고수 기본 스킬과 대체용)

## 맥락

- 저장소 주인이 `MitchStares/drawio-design`(MIT, `diagram-design` 2.6 포팅)을 다이어그램 편집기의 기본 스킬로 활용하자고 했다.
- `drawio-design`은 52가지 시각 유형 레퍼런스, 의미 패턴, 4px 격자·복잡도 예산·단일 강조색 스타일 가이드, 순수 Python 표준 라이브러리 기반 도구(`ddio.py`, `check_drawio.py`, `*_extract.py` 등)를 갖췄다.
- 기존 `diagram` 기본 스킬(결정 0132)은 짧은 단일 가이드다.

## 결정

1. **`drawio-design`을 기본 스킬로 싣는다.**
   - `MitchStares/drawio-design` 커밋 `980162d60d5d87c0b67308e0fabfcd3ff7f24b1e`의 `skills/drawio-design/`(약 1.92MB, 164개 파일: `SKILL.md`, `assets/`, `references/`, `scripts/`, `examples/src/`)와 저장소 루트의 `LICENSE`, `LICENSE.original`을 `apps/shell/resources/builtin-skills/drawio-design/`에 둔다.
   - 설치본 크기를 줄이기 위해 미리 만들어진 `examples/*.drawio`(150개, 약 5.3MB)는 뺀다. `examples/src/`의 Python 생성 스크립트는 모두 남긴다.
   - `SKILL.md` 앞머리의 `description`을 작은따옴표로 감싸고 `metadata.ieum-editors: diagram`을 더했다. 앞머리 바로 뒤에 `## In IeumOffice` 절을 넣어 내장 Python 사용, 프로젝트 폴더 출력, `ieumoffice convert`·`check_drawio.py --no-export` 안내를 적었다.
   - `ieumoffice-basic.md`를 더해 `builtin-skills.json`의 `basicBody`로 등록한다. 일반 AI 창에서는 스크립트를 돌리지 못하므로 `read_diagram`·`apply_diagram_ops`·`read_skill_file`로 같은 편집 디자인 규칙(4px 격자, 52종 유형 안내, 복잡도 예산, 단일 강조색 기본 팔레트, 필수 점검 절)을 적용한다.
2. **내장 Python 의존 조건(`requires`)은 걸지 않는다.**
   - 스크립트는 모두 Python 표준 라이브러리만 쓰며, 일반 AI 창의 안내(`ieumoffice-basic.md`)는 Python 없이 편집기 도구로 돈다. 내장 Python이 없는 빌드에서도 기본 스킬로 동작한다.
3. **기존 `diagram` 스킬은 대체용으로 물린다(`fallbackFor: "drawio-design"`).**
   - 폴더와 시험은 그대로 둔다. `drawio-design`이 켜져 있는 동안 목록에서 빠지고, 사용자가 설정 → 스킬에서 `drawio-design`을 끄거나 숨기면 기존 `diagram` 스킬이 돌아온다.
4. **출처와 설명 문구.**
   - `builtin-skills.json`과 `NOTICE`에 저장소 주소, 커밋 해시, MIT 라이선스(Mitchell Stares, Cathryn Lavery), 제외 파일, 수정 내용을 적는다.
   - `packages/ui/src/strings-builtin-skills.ts`에 22개 언어 설명을 모두 넣는다.

## 버린 대안

- **`examples/*.drawio`까지 모두 싣기.** 설치본이 약 5.3MB 더 커지고, `examples/src/*.py`와 `references/type-*.md`만으로 에이전트 창에서 같은 예시를 참고할 수 있다.
- **기존 `diagram` 스킬을 지우기.** 사용자가 `drawio-design`을 끄거나 숨겼을 때 돌아갈 가벼운 기본 스킬을 잃는다.
- **일반 AI 창에서 임의의 `ddio.py` Python 스크립트를 실행하기.** 보안 정책과 결정 0234(AI는 자료만 넘기고 고정 명령만 실행)에 어긋난다.

## 결과

- 다이어그램 편집기 AI 창과 에이전트 창에서 `drawio-design`이 기본 스킬로 보인다.
- 일반 AI 창에는 `basicReady: true`로 표시되어 "스크립트는 에이전트 창에서만" 안내가 붙지 않는다.
- 일반 AI 창에서 `ddio.py`·`check_drawio.py`를 앱이 고정 명령으로 돌릴 수 있게 하는 도구는 이번 범위에 넣지 않았다(필요하면 별도 결정으로 설계한다).
- 시험: `apps/diagram/tests/builtin-skill.test.ts`, `apps/shell/tests/user-skills-drawio-design-builtin.test.ts`, `packages/ui/tests/builtin-skills-strings.test.ts`.
