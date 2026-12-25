# apps/slides (`@genoffice/slides`)

PowerPoint 프레젠테이션(.pptx) 에디터다. 파일을 바이트 그대로 열어 Konva 캔버스에 높은 충실도로 그리고, 고친 요소만 패치해 저장한다. AI는 슬라이드를 만들고 고치는 도구를 가장 많이 가진 에디터다.

## 맡은 범위

- 렌더러(`src/renderer/`): 캔버스(`SlideCanvas.tsx`, `NodeBody.tsx`, `konva-adapter.ts`), 편집 동작(`*-actions.ts`), 발표 화면, 내보내기 렌더링(`export-*.ts`), 리본과 패널(`components/`).
- 메인 프로세스(`src/main/`): 세션과 실행 취소 이력(`session-state.ts`), 문서 변경의 단일 통로와 IPC(`slides-main.ts`), 글꼴 탐색과 사용자 글꼴 설치(`fonts.ts`, `font-store.ts`), PDF 내보내기와 인쇄, 발표자 화면(`presenter-show.ts`), 생성된 쪽 임시 파일 정리(`generated-page-temp.ts`).
- 슬라이드의 AI: 패널과 skill(`src/renderer/ai/AiPanel.tsx`, `slides-skill.ts`), 편집 대기 카드, 레이아웃 스크립트 해석기(`layout-script-interpreter.ts`), 슬라이드 품질 검사(`slide-qc.ts`, AI 턴 직후 정적 품질 점검 `slides-static-qc.ts`), PowerPoint 호환 댓글 답글 스레드(`comment-reply-tool.ts`, 표준 `<p:cm>` + `↳ [#{parentIdx}] ` 표식, `CommentsPane` 중첩 스레드·인라인 답글), 검토 메모 일괄 첨부(`memo-attach.ts`), 발표자 노트 분리 옵션(`speaker-notes-option.ts`, 기본 꺼짐), 가림 처리(`redact.ts`, `redact-guard.ts`), 모델 프롬프트(`ai/prompts/*.md`). 첨부 칸에는 로컬 파일, "Google 드라이브에서 첨부", "이음오피스 문서에서 첨부"(`DocAttachButton`, 결정 0035)가 있고, 열린 문서 고르기는 `window.aiOfficeDocs`가 있을 때만 나온다. 자체 입력란은 스킬과 `@` 문서 목록(결정 0051)을 함께 여는 `useComposerPickers`를 쓰고, `docMention`(`docMentionActions`)으로 같은 첨부 길에 붙인다. 받는 형식 목록은 `packages/file-parse`의 `attachable.ts` 한 곳을 따르고(`slides:files-*`), 첨부는 드라이브 첨부와 같은 길로 첨부 칸에 든다.
- 영구 버전 타임라인(`src/renderer/timeline/slides-timeline-adapter.ts`, 열기 암호 덱 `OpenResult.encrypted === true`는 디스크 IPC를 호출하지 않고 탭 세션 메모리에만 유지)과 AI 없이 동작하는 스타일 미세 조정 패널(`src/renderer/tweaks/slides-tweaks.ts`·`SlidesTweaksPanel.tsx`, 현재 슬라이드/전체 덱 범위 전환, `applyTxn` 단일 실행 취소, AI 끄기 상태에서도 사용 가능).
- AI IPC(`src/main/ai-ipc.ts`): 단독 실행용 공용 핸들러 `registerAiIpc`(`ai:read-url` 포함), 슬라이드에만 있는 핸들러 `registerSlidesOnlyAiIpc`, 그 규칙(`ai-stream.ts`).
- 같은 덱 나누기(결정 0228): 같은 경로의 두 번째 화면은 그 세션에 붙는다(`openAndBuild`). 제목 없는 덱은 경로가 없으므로 껍데기가 `shareSlidesSession`으로 두 번째 화면에 첫 화면의 세션을 넘기고, `slides:new-blank`가 새 덱 대신 그 세션을 준다.

## 맡지 않는 것 (경계)

- pptx의 해석·모델·연산·렌더 모델은 이 모듈의 범위가 아니다. `packages/pptx-engine`, `packages/pptx-ops`, `packages/pptx-render`가 한다. 가림 표식을 파일에 쓰고 읽는 것도 엔진이 한다(`<a:extLst>`). 이 모듈의 `redact.ts`는 파일을 건드리지 않는다.
- 배포되는 앱에서 공용 `ai:*` 채널(`ai:stream`, `ai:get-settings`, `ai:web-search` 등)은 `apps/docs/src/main/docs-main.ts`의 `registerAiIpc`가 응답한다. 이 모듈의 `registerAiIpc`는 shell 안에서는 호출되지 않고 단독 실행에서만 돈다.
- 제공자 선택과 구독 프로그램 실행은 `packages/ai-provider`, 이미지 생성·미디어 분석의 경로 결정은 `packages/ai-search`, 보내기 규칙과 연결 카드·알림은 `packages/ui`의 범위다.
- 탭, 창, 구독 프로그램의 잔여 프로세스 정리는 `apps/shell`의 범위다.

## 항상 지켜야 하는 것

- 문서를 바꾸는 모든 것은 연산 실행기를 지나고, 실제로 적용되는 트랜잭션은 `journaledTxn` 하나를 통한다. IPC 핸들러에서 `runTxn`을 직접 불러 문서를 바꾸지 않는다. 직접 호출이 허용되는 것은 검증용 `dryRun`과 끌기 도중의 미리 보기 프레임뿐이다(중간 프레임을 기록하면 기록이 넘치므로 확정된 결과만 남긴다). 이 통로를 우회한 변경은 연산 기록에 남지 않아 같은 문서를 보는 다른 화면이 따라오지 못한다.
- 슬라이드 내용은 테마가 다시 칠하지 않는다. 슬라이드 요소의 색, 내보내기·인쇄 결과, 차트 색상표, WordArt 프리셋은 문서 데이터이고 크롬 토큰을 참조하지 않는다. 캔버스에 그리는 편집용 표시의 색은 `src/renderer/canvas-colors.ts`의 `CANVAS_COLORS` 표에 두고 그리기 호출에 색을 직접 적지 않는다. 지금 표에 있는 가림 틀은 축소판에도 그려지므로 두 테마에서 같은 색이다.
- AI가 낸 레이아웃 스크립트는 `eval`·`Function`·VM·워커로 실행하지 않는다. Acorn으로 파싱해 제한된 AST 해석기로만 돌린다. 식별자는 해석기가 만든 범위에서만 풀리고, 호출은 해석기가 만든 함수와 명시된 내장만 허용하며, 단계 수·호출 깊이·정규식 단계에 상한이 있다. 편집은 버퍼에 쌓였다가 수동 편집과 같은 통로로 적용되고, 오류가 나면 버퍼를 전부 버린다. 해석기가 네트워크·IPC·DOM에 닿을 길을 만들지 않는다.
- **생성은 막힌 연결에서 그 자리 멈춘다.** `generate_deck`·`regenerate_slide`의 안쪽 모델 호출이 `rate-limit`·`signed-out`·`credits` 같은 멈춤 종류(`generation-stop.ts`의 `GENERATION_STOP_KINDS`, PDF 작업의 `JOB_STOP_KINDS`와 같은 규칙 + `free-limit`)를 받으면 남은 쪽·재시도 회차를 보내지 않고, 이미 내려온 쪽만 남긴 채 모델에게 같은 도구를 다시 부르지 말라고 알린다. 같은 실행 안에서 다시 부르면 모델을 부르지 않고 거절한다(`DeckAccess.generationStopped`·`markGenerationStopped`, 패널이 실행 시작마다 지운다).
- 가려진 내용은 지워지지 않는다. 가려진 run은 실제 글자를 담은 채 남고 모델에게 직렬화될 때만 `{{label}}`로 나간다. 모델이 표식을 쪼개거나 지어낼 수 있으므로 모델의 편집은 덱에 들어가기 전에 검사한다. 가려진 그림·영상·음성은 모델에게 참조 자체를 주지 않는다(연결된 미디어의 주소는 재사용 가능한 서명 URL일 수 있다).
- 문서 옆에 쓰는 파일의 이름을 바꾸지 않는다. 생성된 초안 옆의 스타일 기록은 같은 이름의 `.styleskill.json`이다. 생성된 쪽의 표식 `cloudpptx:`와 임시 폴더 이름(`genoffice-cloud-pages`, `genoffice-local-pages`)은 "생성된 쪽"을 뜻하는 내부 이름이라 그대로 둔다.
- shell 안에서도 필요한 슬라이드 전용 AI 채널은 `registerSlidesOnlyAiIpc`에 둔다(`slides:ai-tool-capabilities`, `ai:generate-image`, `ai:analyze-media`, `ai:insert-image-url`, `ai:save-sidecar` 등). `registerAiIpc`에 두면 배포 앱에서 "핸들러 없음" 오류가 난다. 반대로 문서 에디터가 이미 등록하는 공용 채널을 여기서 또 등록하면 예외가 난다.
- 요청은 다른 제공자로 넘어가지 않는다. 단독 실행의 `ai:stream`은 `resolveStreamTarget`으로 대상을 정하고, 실행할 수 없는 선택은 원인을 담아 거절한다. 이 규칙은 문서 에디터의 것과 같은 답을 내야 한다.
- 덱 만들기의 한 번짜리 호출(`AiPanel.tsx`의 `runLlmAttempt`: 스타일, 개요, 쪽, 쪽 다시 만들기)은 패널의 전송부를 거치지 않으므로 `deck-context-gate.ts`로 같은 문맥 80% 확인을 한다(결정 0067). 같은 창(`localContextLimit`)과 같은 대화 상자(`aiContextConfirmText`)를 쓰고, 루프의 중단 신호 하나(한 실행)에 한 번만 묻는다. 거절하면 모델을 부르지 않고 그 실행의 이후 덱 호출도 묻지 않고 거절한다. 이 호출에 중단 신호를 빼먹으면 재시도마다 다시 묻는다.
- 모델에게 주는 도구는 실제 경로가 있는 것만이다. 렌더러는 메인의 가용성 보고(`slides:ai-tool-capabilities`)가 답하기 전에는 이미지 생성·미디어 분석 도구를 내놓지 않는다(`toolGatesOf`).
- 구독 IPC는 `ensureSubscriptionIpc`로만 등록하고 `initSubscriptionChildTracking`은 부르지 않는다. 단독 실행 진입은 `will-quit`와 `process.on('exit')`에서 `shutdownSubscriptionChildren`을 부른다.
- 지금은 글꼴을 내려받는 기능이 없다. 글꼴 목록은 PC에 설치된 것과 앱에 든 것이고, "글꼴 파일 설치"는 사용자가 가진 파일을 앱의 글꼴 폴더(`<userData>/fonts`)로 복사한다. 시스템에는 설치하지 않는다. 디자인 템플릿 글꼴 폴더는 읽기만 한다.
- 디자인 템플릿의 동작 지시는 `prompts/system.md`에 넣지 않는다. 템플릿을 고른 문서에만 붙는 문맥 블록(`slides-skill.ts`, "The user chose a design template …")에 둔다. 템플릿을 고르지 않은 요청은 템플릿이 생기기 전과 같은 글을 보내야 한다.
- 템플릿에 `pageGuide`가 있으면 쪽 요청(새로 만들기, 덧붙이기, 한 장 다시 만들기, 그 템플릿에서 저장한 스타일)의 배치 칸에 그대로 붙는다(`pageLayoutBlock`). 대화 AI는 스타일 글을 보지 못하므로, 그런 템플릿에서는 `<design-template>` 블록에 색·글꼴 줄과 손으로 고칠 때 지킬 것을 함께 적는다(`handEditNote`). 이것이 없으면 대화 AI가 표를 앱 기본색의 새 표로 바꿔 넣는다.
- 쪽 작성기의 시스템 프롬프트는 `buildPageSystemPrompt`(`src/renderer/ai/page-system-prompt.ts`)가 만든다. 템플릿이 없는 요청의 글은 `tests/fixtures/page-system-prompt.baseline.json`과 바이트까지 같아야 한다(`tests/page-system-prompt.test.ts`). 템플릿 장치 예외(`TEMPLATE_DEVICES_EXEMPTION`)와 표 요소 사용법(`TEMPLATE_TABLE_FORMAT`)은 내장 템플릿이나 거기서 저장한 스타일일 때만 끝에 붙인다. 테스트를 통과시키려고 이 고정 자료를 고치지 않는다.
- **설정 → 일반의 "AI 슬라이드 글꼴"(결정 0115)은 템플릿이 없을 때만 쓴다.** 값은 `app-settings.json`의 `slidesAiFonts`이고 뒷단이 생성할 때마다 읽는다(`src/main/ai-default-fonts.ts`, 채널 `slides:ai-default-fonts`). 덱 전체를 새로 만들 때는 쓰고, 덧붙이기와 쪽 다시 만들기는 덱에 글이 없거나 덱의 글이 모두 그 두 글꼴일 때만 쓴다(`src/renderer/ai/default-fonts.ts`의 `deckTakesDefaultFonts`). 모델에게는 스타일 요청과 쪽 요청의 끝에 붙여 알리고, 쪽 작성기의 시스템 프롬프트에는 넣지 않는다. 쪽을 만들 때 글꼴 없는 글자는 뒷단이 크기로 채운다(28pt 이상 제목 글꼴). 글꼴을 적은 글자는 건드리지 않는다.
- 문서마다 고른 템플릿은 `.pptx` 안이나 곁에 쓰지 않는다. `<userData>/slides-template-selections.json` 한 파일에 정규 경로를 키로 두고(`src/main/template-selection-store.ts`, 최대 2,000개, 오래 안 쓴 것부터 버림), 채널 `slides:ai-template-selection-get`·`-set`은 `registerSlidesOnlyAiIpc`에 있다. 문서는 인자가 아니라 호출한 창의 세션으로 정한다. 첫 저장, 다른 이름으로 저장, 외부 도구의 저장은 기록을 새 경로로 따라가게 하고, 앱 안의 이름 바꾸기·옮기기는 기록을 옮긴다(shell의 `tests/slides-template-selection-move.test.ts`).
- 열기 암호가 걸린 덱(결정 0041)은 `preparePptxOpen`이 암호를 받아 풀고, 세션에 `password`를 남긴다. 덱을 디스크에 쓰는 모든 길(저장, 다른 이름으로 저장, MCP 저장, 30초 복구 사본)은 `writeDeckFile`·`deckFileBytes`를 지나 같은 암호로 잠긴다. `savePptxToFile`을 직접 부르는 새 저장 길을 만들지 않는다. 화면 없는 내보내기에서는 묻지 않고 열지 않는다.
- AI로 만든 덱은 어디에도 저장하지 않는다(결정 0061). 제목 없는 덱은 저장 안 됨으로 남고 만든 이름이 첫 저장의 처음 이름(`firstSaveName`)이 되며, 사용자 파일에 덧붙이면 그 파일을 그대로 가리킨다(`nameGeneratedDeck`). 제목 없는 덱의 첫 저장은 언제나 저장 창을 띄운다. 기본 폴더에 조용히 저장하는 길을 다시 만들지 않는다. MCP 저장(`saveSessionDeckTo`)은 경로를 받으므로 묻지 않는다.
- 복구 사본은 공용 저장소(`createRecoveryStore`, `slides-autosave`)로만 쓰고 지운다. 제목 없는 덱의 사본도 앱 데이터 폴더의 제목 없는 칸에 두고, 문서 폴더에는 아무것도 만들지 않는다(이전 버전이 문서 폴더에 남긴 초안은 건드리지 않는다). 사본을 쓰기 전에 `beginWrite`로 표를 받고 나서 직렬화한다. 암호 없는 덱은 `writeCopyStreamed`로 사본 폴더의 임시 파일에 바로 흘려 쓰고(`writeDeckFile`), 암호 덱만 메모리에서 잠근 바이트를 `writeCopy`로 넘긴다. 30초마다 덱 전체를 메모리에 모으는 길로 되돌리지 않는다(8GB PC의 메모리). 저장은 `'saved'`, "저장 안 함"과 MCP의 저장 없이 닫기(`discardSlidesRecovery`)는 `'dontSave'`, 깨끗한 닫기(`releaseSlidesRecovery`)는 `'closedClean'`으로 지운다. 앱이 끝나는 중에는 저장소가 깨끗한 닫기의 지우기를 거절하므로 그 길을 우회하지 않는다. 사본이 있는 파일을 열 때는 `resolveRecoveryOnOpen`이 먼저 묻고, 시작 목록에서 정한 문서는 묻지 않는다. 실패 뒤 건너뛰기(`autosaveBackoff`)는 그대로 둔다.
- 다른 이름으로 저장 창은 PowerPoint(.pptx), PDF, PNG 그림(슬라이드마다 한 장)을 이 순서로 보여 주고, 제안 이름에는 확장자를 붙이지 않는다(`save-as-formats.ts`). PDF·PNG를 고르면 덱은 쓰지 않고 `{ ok: false, exportAs, path }`를 돌려주며, 렌더러가 내보내기 명령의 `exportPdf`·`exportImages`로 사본만 쓴다(숨긴 슬라이드는 빼고, PDF는 다 쓴 뒤 연다). 덱의 경로, 저장 안 된 상태, 복구 사본은 그대로다. PNG는 입력한 이름 하나가 `numberedExportPaths`로 `deck.png`(한 장) 또는 `deck-01.png`…가 되고, 그 탭의 저장 창이 돌려준 이름만 한 번 받아 준다(`SaveAsImageTargets`, `ExportImagesOp.saveAsTarget`). 제목 없는 덱의 첫 저장(`slides:save`)은 `.pptx`만 보여 준다.
- 견본 표지 그리기 채널 `slides:template-cover-render`(`src/main/template-cover.ts`)는 `registerSlidesIpc`에서 등록한다(shell 안에서도 불린다). 카탈로그 id와 `'ko'`·`'en'`만 받는다. 결과를 캐시하고, 열린 문서를 건드리지 않는다.
- **AI 끄기(설정 › 편집기와 AI, 결정 0143).** preload는 선택의 읽기·구독(`get`, `onChange`)만 내보내고 바꾸기·모두 멈추기는 내보내지 않는다. 화면은 `aiVisible(useAppChoice(window.aiOfficeEditorChoice))`로 AI 창·리본(홈 탭 포함)의 AI 입구와 AI 생성을 그리지 않는다. 뒷단 `src/main/ai-ipc.ts`는 `aiRunRefusal`로 화면의 실행을 거절하고 도는 실행을 `registerAiJob`으로 올린다. 그림 생성·미디어 분석은 `src/main/screen-media-call.ts`가 같은 일을 한다.

## 이 모듈의 방식

- 메인 코드는 shell 번들에 들어간다(`../../../slides/src/main/slides-main`을 상대 경로로 import한다). `src/main`을 고친 뒤에는 shell을 다시 빌드한다.
- 쓸 만한 답을 내지 못한 실행의 사후 기록(`ai:log-run-failure` → `userData/ai-run-failures.jsonl`, 2MB에서 한 세대 회전)은 `registerAiIpc`에 있어 단독 실행에서만 남는다. shell 안에서는 이 채널에 핸들러가 없다.
- 패널은 공용 부품으로 조립한다. 보내기는 `useAiSendGate`, 연결 상태와 막힌 실행 판정은 `src/renderer/ai/subscription.ts`, 문장은 `aiRunErrorText`를 쓴다. 메인의 핸들러는 먼저 로드된 모듈이 등록하므로 렌더러 쪽 호출은 모두 실패를 견딘다(없으면 상태는 `checking`).
- **AI 실행이 덱을 바꾸면 그 답 아래에 공용 변경 카드(`AiChangesCard`) 하나가 붙는다.** 옛 "롤백" 단추를 대신한다. 되돌리기는 그대로 메인 프로세스의 AI 되돌림 지점(실행 한 번 = 기록 묶음 하나, 최근 20개)이다. 지점이 고리에서 밀려나면 카드는 `expired`, 남아 있지만 지금 쓸 수 없으면(마스터 보기) `refused`다(`slides:ai-snapshot-alive`로 가린다). 앞선 실행을 되돌리면 뒤 실행도 함께 되돌아가므로 뒤에 적용된 실행이 있는 카드는 그렇게 알리고, 되돌린 뒤 그 카드들도 `reverted`가 된다. 몇 곳은 실행 전후 덱의 지문을 비교해 센다(`ai/run-changes.ts`, 요소는 `durableId`, 쪽은 `partPath`, 바뀐·더한·지운 요소와 지운 쪽). 바뀌거나 더한 요소는 편집 캔버스의 따로 된 층(`AiChangedMarks`, 포인터를 받지 않는다)에 공용 색 토큰(`canvas-colors.ts`의 `aiChangedMarkColors`)으로 칠하고, 바뀐 쪽의 미리보기 칸 모서리에 점(`.thumb-ai-changed`)을 찍는다. 화면에만 있다. 미리보기 그림, 내보내기, 인쇄, 발표 화면, 모델에게 보내는 쪽 그림은 덱으로 그리므로 표시가 들어가지 않는다. 표시는 다음 실행이 시작될 때, "표시 지우기", 되돌리기, 새 대화, 다른 파일에서 지워진다.
- **AI 그림 넣기는 `image_search` → `insert_web_image`, `generate_image` → `insert_web_image` 두 걸음이다.** 채팅에 붙인 그림은 `insert_web_image`의 `url=attachment://<파일 이름>`으로 넣고, 이름은 패널의 목록(`resolveAttachmentImage`)에서만 바이트로 풀린다. 지시문은 그 대화의 그림 이름을 `attachedImageNote`로 적어 준다(`imageAttachmentNames`). 있던 그림을 바꾸는 것은 `replace_image`/`generate_image`의 편집 흐름이고, 새 그림 넣기는 그 경로를 건드리지 않는다.
- 프롬프트 파일(`src/renderer/ai/prompts/*.md`)은 Prettier 대상이 아니다. Prettier가 강조 표식과 목록 들여쓰기를 바꾸면 모델이 읽는 글이 달라진다. 이 파일들을 포매터에 넣지 않는다.
- 메인 프로세스의 Node `fetch`는 시스템 프록시를 쓰지 않아 `applyMainProcessProxy`가 환경 변수나 시스템 설정의 프록시를 전역 디스패처에 건다. 이 프록시는 구독 프로그램에는 전달되지 않는다(그쪽은 물려받은 환경 변수만 본다).
- 메모(클래식 검토 댓글)는 `slides:get-comments`(현재 페이지)와 `slides:get-all-comments`(전 덱, 읽기 전용)로 읽는다. 메모 창은 현재 페이지/모든 페이지 두 보기를 쓰고(순수 함수는 `comments-view.ts`), AI는 `read_comments` 도구와 덱 문맥의 메모 힌트로 읽는다. 메모는 가리기 표식 대상이 아니며, 저장은 기존 댓글 경로 그대로다.
- 문자열은 `src/renderer/i18n/`의 언어별 조각(`ai/`, `app/`, `panes/`, `ribbon/`)이고 `zh.ts`가 키 집합을 정한다. 22개 언어 모두에 넣는다. 구독 연결 문장은 `@genoffice/ui`의 것을 쓴다.
- 렌더러에서 문서의 템플릿 선택과 덧붙인 요청은 `src/renderer/ai/template-selection-state.ts` 하나가 쥔다. 기억된 키가 더 이상 풀리지 않으면(지운 저장 스타일 등) 선택 없음으로 읽는다. 템플릿 자료는 `@genoffice/pipelines/slides/templates`에서 가져온다(렌더러에서 써도 되는 하위 경로).
- AI 창의 **템플릿**과 빈 덱의 **전체 템플릿 보기**는 같은 갤러리를 연다. 미리보기 후보는 갤러리 안에 두고, 확정한 선택만 문서별 상태에 쓴다. 창이 열려 있는 동안 검색창의 글 편집과 뒤쪽 덱의 단축키·메뉴 동작을 구분한다. 견본은 등록된 템플릿의 표지·본문·표 또는 도식을 로컬 렌더링한다. 캐시 키는 템플릿·언어·역할이며, 실패한 요청은 다시 시도할 수 있다. 기존 표지 채널은 같은 캐시를 사용한다.
- 템플릿 글꼴: `src/main/template-fonts.ts`가 `templateFontsDir`로 공용 폴더를 찾고, `fonts.ts`가 그 폴더를 사용자 글꼴 저장소 다음의 두 번째 읽기 전용 개인 글꼴로 색인한다. 같은 패밀리가 PC에 설치되어 있으면 그것이 먼저다. 캔버스, PDF 내보내기, 인쇄가 이 글꼴로 그린다. 발표 화면의 청중 창은 따로 된 문서라서 그리기 전에 개인 글꼴을 따로 등록한다. 폴더 열기 채널 `slides:open-template-fonts-folder`는 shell이 부르는 `registerSlidesIpc`에 있고, 정확히 그 폴더만 연다.
- 서식 복사(`format-brush.ts`, `clipboard-actions.ts`)는 기존 연산(`editFill`·`editStroke`·`setEffects`·`setElementFont`·`setElementParagraphFormat`)만 부르고, 여러 호출을 `history-batch.ts`의 `batched`로 실행 취소 한 번에 묶는다. 글을 다시 쓰는 `editText`로 서식을 칠하지 않는다(줄바꿈에 삼킨 공백과 링크를 잃는다). 편집 중 선택한 글자가 있으면 그 글자의 서식을 집고, 붓이 켜진 채 마우스로 고른 글자에 칠한다.
- F4 반복은 `repeat-action.ts`에 등록한 동작만 다시 한다. 새 편집 동작이 반복할 만하면 실행할 때 `rememberRepeat`로 "지금 선택에 다시 적용하는" 함수를 남긴다. 여러 IPC를 부르는 반복은 `batched`로 묶는다.
- 대/소문자 바꾸기(`text-case.ts`)는 상자의 글을 `srcPara`·`srcRun`과 글자만 담은 문단으로 돌려보내 run 서식을 그대로 둔다. 변환은 글자 수를 바꾸지 않는다(ß처럼 길이가 바뀌는 글자는 그대로 둔다). 화면의 글리프 글자는 `cap` 적용 뒤라 대문자로 보일 수 있다.
- 선택 창(`components/SelectionPane.tsx`)은 `getShapeKeys`로 숨긴 요소까지 나열한다. 숨기기·보이기(`setElementHidden`)는 슬라이드를 다시 읽어 그 슬라이드의 요소 id가 모두 바뀌므로, 화면은 선택을 풀고 애니메이션 목록을 다시 읽는다(결정 0094).
- 도형 병합(`merge-shapes.ts`)은 화면 좌표의 윤곽을 `polygon-clipping`으로 합치고, 저장은 `addElement`·`setShapeGeometry`·서식 연산·`deleteElements`를 `batched`로 묶어 부른다. 윤곽을 모르는 도형(화면이 사각형으로 근사하는 프리셋, 선·그림·표·차트)은 병합하지 않는다.
- 발표자 보기(`components/PresenterView.tsx`)의 오른쪽 칸(다음 슬라이드·노트) 폭은 현재 슬라이드와 그 칸 사이의 손잡이(`.pv-splitter`)로 끌거나, 손잡이에 포커스를 두고 ←/→(Shift는 큰 걸음)·Home·End로 바꾸고, 두 번 누르면 기본 340px로 돌아간다. 폭 계산은 순수 함수 모음 `presenter-layout.ts`에 있고, 고른 폭은 설치마다 localStorage `ai-slides-presenter-side-width`에 남긴다. 그릴 때는 창에 맞춰 줄이되(아래 줄 도구가 겹치지 않게 본 영역에 600px을 남긴다) 고른 값은 지우지 않는다. 다음 슬라이드 미리보기는 칸 높이의 40%까지만 커져서, 칸을 넓힌 만큼이 노트에 간다. 손잡이에 포커스가 있을 때 그 네 키는 쪽 넘기기로 가지 않는다. 마우스로 끌면 포커스를 가져가지 않는다. 끌기 한 번은 `presenter-side-drag.ts`가 맡는다. 실제로 움직였을 때만 놓을 때 저장하고(누르기만 하면 창에 맞춰 줄인 폭으로 고른 값을 덮지 않는다), 끄는 중에 발표자 보기가 닫히면(Esc) 창에 건 처리기와 커서를 거둔다.
- `vitest.config.ts`는 `@genoffice/pptx-*` 패키지를 이 저장소의 소스 경로로 고정한다. 하위 경로 별칭은 패키지 이름 별칭보다 앞에 둔다(문자열 별칭은 접두사 치환이다).
- **고급 인쇄(결정 0141).** 인쇄 창에 공용 쪽 배치 칸과 "고른 슬라이드" 범위를 붙였다. 배치 방식은 인쇄 모양이 전체 슬라이드일 때만 고른다(유인물·노트는 한 장에 한 쪽으로 고정). 쪽 배치에서 아무것도 고르지 않으면 `slides:print`가 전과 같다. 고르면 같은 인쇄 HTML(`slidesPrintHtml`)을 `printToPDF`해 `slides:print-layout-*`로 보낸다.

## 테스트

- 실행: `npm run test -w @genoffice/slides`(또는 이 폴더에서 `npx vitest run`), `npm run typecheck -w @genoffice/slides`. Windows에서 전부 통과한다.
- 열기·저장 경로를 바꾸면 손대지 않은 내용이 바이트 그대로 남는지 왕복 테스트를 붙인다.
- 해석기를 바꾸면 탈출 시도를 테스트한다. 생성자·프로토타입 체인으로 호스트 함수에 닿으려는 스크립트, 계산된 속성 이름, 끝나지 않는 루프, 재앙적 정규식이 모두 상한 안에서 거절되어야 한다.
- 가림을 바꾸면 쪼개진 표식, 지어낸 표식, 가려진 미디어의 주소가 모델용 직렬화에 남지 않는지 테스트한다.
- AI 배선(`tests/ai-stream.test.ts`, `tests/ai-subscription.test.ts`): 연결 없는 요청의 거절과 원인 필드, 가용성 보고가 오기 전의 도구 목록. `claude-code`·`codex`로 가는 테스트는 `AiStreamRun`의 `stream` 주입 지점이나 mock을 써서 실제 프로그램이 뜨지 않게 한다.
- 캔버스 그리기와 글꼴 측정의 실제 결과는 단위 테스트로 다 확인되지 않는다. 빌드한 앱에서 확인한다.
