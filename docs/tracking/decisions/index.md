# 결정 기록

| 번호                                                          | 결정                                                                                                              | 날짜       |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------- |
| [0001](0001-subscription-as-brain-only.md)                    | 구독 프로그램은 한 차례의 답만 내고, 문서는 앱이 고친다                                                           | 2026-10-13 |
| [0002](0002-never-switch-to-paid-automatically.md)            | 요금이 나가는 연결로 스스로 가지 않고, 막히면 버튼으로 넘어간다                                                   | 2026-10-13 |
| [0003](0003-keep-internal-names.md)                           | 코드 내부 이름은 원본 그대로 두고, 밖에 등록되는 이름만 바꾼다                                                    | 2026-10-13 |
| [0004](0004-automatic-calls-off-by-default.md)                | 터미널·MCP 요청의 구독 사용은 기본 꺼짐, 켜도 제한을 둔다(대체됨 → 0011)                                          | 2026-10-13 |
| [0005](0005-claude-structured-turn-without-cli-schema.md)     | Claude의 도구 호출은 지시문으로 받은 구조화 응답으로 받고, 프로그램의 스키마 옵션은 쓰지 않는다                   | 2026-10-13 |
| [0006](0006-no-codex-image-via-login-file.md)                 | Codex 구독 이미지 생성은 로그인 파일을 건드리지 않는 방법으로만 넣는다                                            | 2026-10-13 |
| [0007](0007-key-providers-under-advanced.md)                  | 키 제공자는 지우지 않고 고급 구역으로 옮긴다                                                                      | 2026-10-13 |
| [0008](0008-remove-font-downloads.md)                         | 글꼴 내려받기를 없애고 파일 설치만 남긴다                                                                         | 2026-10-13 |
| [0009](0009-free-ai-connections.md)                           | 구독이 없는 사람을 위해 무료 연결(OpenRouter·Gemini)을 고급 밖에 둔다                                             | 2026-10-14 |
| [0010](0010-subscription-for-page-reading-and-translation.md) | 구독으로 PDF 페이지 그림 읽기와 문서 전체 번역을 한다. 터미널·MCP도 같다                                          | 2026-10-14 |
| [0011](0011-no-hourly-cap-on-automatic-calls.md)              | 자동 호출의 시간당 한도를 모든 자동 호출에서 없앤다(0004를 대체)                                                  | 2026-10-14 |
| [0012](0012-document-job-rules.md)                            | 문서 작업은 명시적 행동으로만 시작하고, 대화와 따로 돌며, 스스로 이어 가지 않는다                                 | 2026-10-14 |
| [0013](0013-bundle-template-fonts.md)                         | 디자인 템플릿 글꼴을 설치 파일에 한 번만 넣는다                                                                   | 2026-10-14 |
| [0014](0014-own-xmind-engine.md)                              | 마인드맵 파일은 직접 만든 엔진으로 열고 저장하고, 편집 화면의 결과를 원본 나무에 맞춘다                           | 2026-10-14 |
| [0015](0015-map-themes-as-format-tables.md)                   | 지도 테마는 파일 형식의 속성표로 적고 그 표로 다시 알아본다. 지도의 색은 문서 내용이다                            | 2026-10-14 |
| [0016](0016-redaction-on-cross-file-reads.md)                 | 가리기는 앱 안의 모든 다른 파일로 읽기에 적용하고, 처리하지 못하면 읽지 않는다                                    | 2026-10-14 |
| [0017](0017-generation-as-hand-off.md)                        | 새 문서 만들기는 만들 문서 쪽 편집기의 AI에 넘기고, "만들기"를 누를 때 한 번만 시작한다                           | 2026-10-14 |
| [0018](0018-provenance-outside-documents.md)                  | 출처 기록은 문서 밖, 앱 데이터 폴더의 `document-links.json`에 둔다                                                | 2026-10-14 |
| [0019](0019-no-xmind-association-at-install.md)               | 설치할 때 `.xmind`의 기본 프로그램을 가져오지 않는다                                                              | 2026-10-14 |
| [0020](0020-ask-scope-held-in-main.md)                        | 홈의 묻기를 별표 그룹 하나로 좁히는 일은 뒷단이 지킨다                                                            | 2026-10-14 |
| [0021](0021-hwp-editor-on-rhwp.md)                            | 한글 편집 화면은 rhwp를 앱 안에 넣어 쓰고, 이 프로그램은 열기와 저장만 맡는다                                     | 2026-10-14 |
| [0022](0022-hwp-ai-through-studio-plugin.md)                  | 한글 문서의 AI 편집은 편집기 안에 넣은 자체 플러그인으로 하고, 개체를 잃는 변경은 하지 않는다                     | 2026-10-14 |
| [0023](0023-hwp-read-outside-editor.md)                       | 편집기 밖에서 한글 문서는 같은 엔진으로 읽기만 한다(명령어는 0079로 고친다)                                       | 2026-10-14 |
| [0024](0024-hwp-restore-section-tails.md)                     | 한글 문서를 저장할 때 엔진이 빠뜨린 바탕쪽과 메모를 원본에서 다시 붙인다                                          | 2026-10-14 |
| [0025](0025-hwp-no-save-with-tracked-changes.md)              | 변경 내용 추적이 든 한글 문서는 저장하지 않는다 (0027로 대체)                                                     | 2026-10-14 |
| [0026](0026-hwp-fix-tab-widths-and-field-kinds.md)            | 한글 문서를 저장할 때 새 탭의 폭과 필드의 종류를 바로잡는다                                                       | 2026-10-14 |
| [0027](0027-hwp-open-tracked-changes-as-current.md)           | 변경 내용 추적이 든 한글 문서는 지금의 내용으로 열고, 저장하면 추적 기록 없이 저장한다                            | 2026-10-14 |
| [0028](0028-hwp-restore-equation-captions.md)                 | 한글 문서를 저장할 때 엔진이 빠뜨린 수식의 캡션을 원본에서 다시 붙인다                                            | 2026-10-14 |
| [0029](0029-login-in-the-browser-window-hidden.md)            | 구독 로그인은 창을 숨기고 브라우저에서 하며, 코드가 필요할 때만 창을 보인다                                       | 2026-10-15 |
| [0030](0030-pdf-tools-hub.md)                                 | PDF 도구는 홈의 카드와 별도 창으로 모으고, 일반 사용자의 말로 이름을 짓는다                                       | 2026-10-15 |
| [0031](0031-unsigned-mac-beta.md)                             | macOS판은 Apple 개발자 서명 없이 Apple Silicon용 베타로 낸다                                                      | 2026-10-15 |
| [0032](0032-agent-mode-in-project-folder.md)                  | 프로젝트 폴더에서 구독 프로그램을 도구를 켠 채 돌리는 에이전트 모드를 더한다                                      | 2026-10-15 |
| [0033](0033-google-drive-connection.md)                       | 앱이 스스로 Google 앱이 되어 드라이브 전체에 연결한다                                                             | 2026-10-15 |
| [0034](0034-odt-through-word-editor.md)                       | ODT는 워드 편집기에서 다리 docx로 고치고, 고친 부분만 원본 ODT에 되돌려 쓴다                                      | 2026-10-16 |
| [0035](0035-attach-from-open-documents.md)                    | AI 창에서 열려 있는 이음오피스 문서를 첨부하고, 첨부 형식 목록은 한 곳에 둔다                                     | 2026-10-17 |
| [0036](0036-feedback-through-a-survey.md)                     | 의견은 앱 밖 Google 설문으로 받고, 앱은 아무것도 보내지 않는다                                                    | 2026-10-18 |
| [0037](0037-split-view.md)                                    | 화면은 두 칸까지 나누고, AI 창은 초점을 따라가는 하나만 보여 준다                                                 | 2026-10-18 |
| [0038](0038-filee-as-reference-only.md)                       | Filee는 앱에 붙이지 않고 참고 자료로만 둔다                                                                       | 2026-10-18 |
| [0039](0039-slide-comments-ai-read.md)                        | 슬라이드 메모(댓글)를 메모 창에서 모두 보고, 앱 AI·MCP·터미널·첨부가 읽는다                                       | 2026-10-19 |
| [0040](0040-web-reading-by-address.md)                        | AI 창이 링크의 본문을 읽는다 — 공개 페이지는 그대로, 비공개 GitHub은 설정의 토큰으로                              | 2026-10-19 |
| [0041](0041-open-password-workbooks-and-decks.md)             | 열기 암호가 걸린 엑셀·파워포인트 파일은 암호를 받아 열고, 같은 암호로 다시 잠가 저장한다                          | 2026-10-19 |
| [0042](0042-no-derivation-framework.md)                       | 문서 만들기의 변환 짝을 하나의 틀로 묶지 않는다                                                                   | 2026-10-20 |
| [0043](0043-pdf-reading-assist.md)                            | PDF 읽기 도우미: AI 결과는 보관소에 두고, 파일에는 사람이 고를 때만 쓴다                                          | 2026-10-20 |
| [0044](0044-update-notes-in-the-window.md)                    | 업데이트 창에 릴리스 본문을 안전한 텍스트로 보여 준다                                                             | 2026-10-19 |
| [0045](0045-map-type-sizes-step-down.md)                      | 지도 글자를 줄이고, 세 단계 아래부터는 그릴 때만 한 단계씩 작아지게 한다                                          | 2026-10-21 |
| [0047](0047-connect-guide-and-update-button.md)               | AI 연결은 먼저 묻고 한 길만 보여 주며, 오래된 프로그램은 앱이 공식 업데이트를 띄운다                              | 2026-10-21 |
| [0048](0048-user-skills.md)                                   | 사용자가 스킬을 등록하고 모든 AI 창에서 부른다. 일반 AI 창에서는 앱이 스킬 글을 넣는다                            | 2026-10-21 |
| [0049](0049-agent-web-and-skill-list.md)                      | 에이전트 창의 웹 사용을 각 회사 앱의 기본값에 맞추고, 두 프로그램에 같은 스킬 목록을 준다                         | 2026-10-21 |
| [0050](0050-patched-rhwp-engine.md)                           | 한글 엔진은 rhwp 0.8.7에 조판 패치를 얹어 이 저장소에서 빌드한 것을 쓴다                                          | 2026-10-21 |
| [0051](0051-mention-documents-in-ai-input.md)                 | AI 창 입력란에서 `@`로 열린 문서와 최근 문서를 붙이고, 1단계는 저장된 파일만 읽는다                               | 2026-10-22 |
| [0052](0052-trademark-and-license-notices.md)                 | 다른 회사의 로고와 닮은 그림을 쓰지 않고, 고지는 사용자가 실제로 보는 곳에 둔다                                   | 2026-10-22 |
| [0053](0053-skills-shown-by-name.md)                          | 스킬은 이름으로 보이고, 새 스킬은 만들 때 영어 이름을 정한다                                                      | 2026-10-22 |
| [0054](0054-hwp-typing-cost.md)                               | 한글 편집기의 입력 비용은 편집기와 엔진에서 줄이고, 저장 상태는 변경 알림으로 받는다                              | 2026-10-23 |
| [0055](0055-hwp-styles.md)                                    | 한글 문서의 AI가 스타일을 만들고 고치고 글자 스타일을 걸며, 엔진의 스타일 지우기를 바로잡는다                     | 2026-10-22 |
| [0056](0056-windows-build-on-actions.md)                      | Windows 설치 파일을 GitHub Actions에서 만들고 출처 증명을 붙인다. 서명은 하지 않는다                              | 2026-10-22 |
| [0057](0057-translated-pdf-layout.md)                         | 번역 PDF는 자리가 모자라면 원문을 두고, 그림 속 글은 제자리에서 번역하며, 대역 PDF를 낸다                         | 2026-10-23 |
| [0058](0058-pdf2docx-fixes-in-this-repo.md)                   | PDF 원문 분석기의 결함을 이 저장소에서 고치고, 원본과 다른 점을 목록으로 지킨다                                   | 2026-10-23 |
| [0059](0059-login-window-guide.md)                            | 보이는 로그인 창은 앱의 안내를 먼저 보이고, 끝나지 않은 로그인은 창을 남긴다                                      | 2026-10-23 |
| [0060](0060-hwp-tab-follows-hancom-keys.md)                   | 한글 탭의 단축키는 한컴 한글 2024를 따르고, rhwp가 브라우저를 피해 옮겨 둔 키는 뺀다                              | 2026-10-22 |
| [0061](0061-crash-recovery-and-session-restore.md)            | 저장하지 않은 내용은 앱 데이터 폴더의 복구 사본으로 지키고, 갑자기 꺼졌을 때만 탭을 되살린다                      | 2026-10-23 |
| [0062](0062-outbound-tools-switch-and-address-check.md)       | AI의 인터넷 도구를 끌 수 있게 하고, 대화에 없던 주소는 가져오기 전에 묻는다                                       | 2026-10-22 |
| [0063](0063-sealed-api-keys.md)                               | 설정 파일의 키를 Windows·Linux에서 OS 암호화로 저장하고, 명령어는 앱에게 풀어 받는다                              | 2026-10-22 |
| [0064](0064-project-skills-need-a-yes.md)                     | 에이전트 모드에서 프로젝트 폴더의 스킬은 사람이 그 폴더에서 켠 동안만 쓴다                                        | 2026-10-22 |
| [0065](0065-intel-mac-beta.md)                                | Intel Mac용도 Apple Silicon과 같은 서명 없는 베타로 함께 낸다                                                     | 2026-10-24 |
| [0066](0066-epub-editor.md)                                   | EPUB은 새 편집기에서 열어 고친 문단만 원본에 다시 쓰고, 번역은 PDF 번역 장치로 새 책을 만든다                     | 2026-10-24 |
| [0067](0067-local-ai-connection.md)                           | 로컬 AI는 기존 custom 제공자에 kind를 더하고, 모델을 고르지 않은 채 문맥·도구를 확인해 쓴다                       | 2026-10-25 |
| [0068](0068-hwp-format-copy.md)                               | 한글 모양 복사는 앱 모듈에서 한컴 대화상자로 채우고, 양식 칸 이름은 복사하지 않는다                               | 2026-10-25 |
| [0069](0069-autosave-in-pdf-and-hwp.md)                       | PDF와 한글도 화면의 자동 저장 토글을 따르고, PDF는 첫 수동 저장을 기다리지 않는다                                 | 2026-10-26 |
| [0070](0070-hwp-form-answers-and-check-boxes.md)              | 한글 양식의 답은 검은 정자로 쓰고, 체크 상자는 글머리표·글자 모두 제자리에서 ☑로 바꾼다                           | 2026-10-26 |
| [0071](0071-update-install-fallback.md)                       | 업데이트 설치는 앱이 끝난 뒤 시작하고, 설치되지 않았으면 다음 실행에서 창으로 다시 띄운다                         | 2026-10-26 |
| [0072](0072-hwp-memos.md)                                     | 한글 메모는 엔진 패치로 읽고 쓰되, 앱은 패널·평문만 맡는다                                                        | 2026-10-26 |
| [0073](0073-login-window-before-the-browser.md)               | 로그인이 끝나지 않으면 코드를 붙여 넣는 창을 먼저 내놓고, 로그인하지 않은 카드에도 그 길을 둔다                   | 2026-10-27 |
| [0074](0074-ai-adds-new-pictures.md)                          | AI는 새 그림을 넣을 수 있고, 문서에 있던 그림은 건드리지 않는다                                                   | 2026-10-27 |
| [0075](0075-xmind-picture-entries.md)                         | 마인드맵 AI의 그림은 파일 안 `resources/` 항목으로 넣고, 그때만 manifest에 적는다                                 | 2026-10-27 |
| [0076](0076-codex-cli-image-generation.md)                    | Codex 구독 이미지 생성은 채팅과 분리한 `codex exec` 한 번으로 넣는다(대체됨 → 0145)                               | 2026-10-27 |
| [0077](0077-update-in-installer-window.md)                    | 업데이트는 설치 진행 창으로 하고, 끝나면 앱과 문서를 다시 연다                                                    | 2026-10-27 |
| [0078](0078-save-dir-when-documents-is-blocked.md)            | 문서 폴더를 쓸 수 없으면 홈 폴더 아래로 내려가고 한 번 알린다                                                     | 2026-10-27 |
| [0079](0079-hwp-edit-from-command-line.md)                    | 터미널 명령어로 한글 문서를 만들고 고친다. 연산은 편집기 AI의 도구를 그대로 쓴다                                  | 2026-10-27 |
| [0080](0080-ai-pictures-everywhere.md)                        | AI 그림 넣기는 여섯 편집기에서 같고, 있던 그림은 건드리지 않는다                                                  | 2026-10-28 |
| [0081](0081-chatgpt-direct-connection.md)                     | ChatGPT는 앱이 직접 로그인해 요금제로 연결하고, Codex 프로그램은 그 안의 다른 길로 남긴다                         | 2026-10-28 |
| [0082](0082-claude-structured-output-tool.md)                 | Claude의 문서 편집 차례는 응답 형식을 프로그램에 맡기고, 그 도구 하나만 허용한다                                  | 2026-10-28 |
| [0083](0083-command-line-archive.md)                          | 데스크톱 앱 없이 도는 명령줄 묶음을 따로 내고, Node는 설치 스크립트가 받는다                                      | 2026-10-27 |
| [0084](0084-hwp-document-info-and-quick-correct.md)           | 한글 탭에 한컴식 문서 정보(글자 수·문단·원고지)와 빠른 교정(곡선따옴표)을 넣는다                                  | 2026-10-29 |
| [0085](0085-drive-file-scope-and-training-check.md)           | 드라이브는 Google 선택 창에서 고른 파일만 열고, AI에 넘기기 전에 학습 설정을 확인받는다                           | 2026-10-29 |
| [0086](0086-hwp-table-border-fill.md)                         | 표의 테두리·배경은 칸 안에서도 표/셀 속성에서 바꾸고, 표 배경은 같은 채움이던 칸만 따라간다                       | 2026-10-28 |
| [0087](0087-key-provider-live-models.md)                      | API 키 제공자의 모델 목록은 그 회사에 물어 채우고, 추천 목록 뒤에 새 모델을 붙인다                                | 2026-10-29 |
| [0088](0088-project-folder-context.md)                        | AI 맥락의 단위를 프로젝트 폴더로 넓히고, 지침·기억·대화를 그 폴더 안에 쌓는다                                     | 2026-10-29 |
| [0089](0089-hwp-new-document-save-format.md)                  | 새 한글 문서의 첫 저장은 설정에서 고른 HWP·HWPX 형식을 먼저 제안하고, 연 문서는 그대로 둔다                       | 2026-10-29 |
| [0090](0090-epub-book-preview.md)                             | EPUB 미리보기는 단말기처럼 쪽을 넘기는 화면이고, 그 설정은 미리보기에만 쓴다                                      | 2026-10-29 |
| [0091](0091-read-large-documents-text-parts.md)               | 사진이 많아 큰 zip 문서는 글 파트만 읽고, 그 형식과 PDF에는 AI 읽기 크기 상한을 두지 않는다                       | 2026-10-30 |
| [0092](0092-docx-pdf-fidelity-fixes.md)                       | 워드 → PDF 결함 넷을 이 저장소에서 고치고, 엔진의 원본과 다른 점을 목록으로 지킨다                                | 2026-10-31 |
| [0093](0093-mindmap-picture-drop-and-remove.md)               | 마인드맵 그림은 사람이 끌어 놓아 넣고, 사람이 고른 토픽에서만 지운다                                              | 2026-10-31 |
| [0094](0094-slides-engine-highlight-spacing-visibility.md)    | 슬라이드 엔진에 강조 색·문자 간격과 도형 숨기기·이름을 더하고, 도형 병합 라이브러리를 들인다                      | 2026-10-31 |
| [0095](0095-skills-shared-agents-folder.md)                   | 스킬은 공용 폴더 `~/.agents`에 설치하고, 도구 폴더에 남은 예전 사본은 지우지 않고 계속 맞춘다                     | 2026-11-01 |
| [0096](0096-subscription-effort.md)                           | 모델의 생각 깊이를 모델 선택기에서 고르고, 프로그램이나 회사가 그 모델에 알려 준 단계만 넘긴다                    | 2026-11-01 |
| [0097](0097-mac-self-update-without-squirrel.md)              | Mac판은 Apple 개발자 서명 없이, 받은 zip으로 스스로를 바꿔 끼워 업데이트한다                                      | 2026-11-01 |
| [0099](0099-mindmap-link-preview.md)                          | 마인드맵 링크 미리보기는 사람이 고를 때 한 번 받아 지도 파일 안의 그림으로 둔다                                   | 2026-11-02 |
| [0100](0100-user-mcp-servers.md)                              | 사람이 고른 MCP 서버를 앱이 클라이언트로 붙이고, 도구마다 허락을 받아 AI 창과 에이전트 창에 내놓는다              | 2026-11-02 |
| [0101](0101-mindmap-text-format.md)                           | 마인드맵 글자 서식은 토픽 전체와 글자 일부에 걸고, 사람이 바꾼 토픽에서만 파일에 쓴다                             | 2026-11-02 |
| [0102](0102-mindmap-line-format.md)                           | 마인드맵의 선은 파일 형식에 자리가 있는 값만 고르게 하고, 사람이 바꾼 것에서만 파일에 쓴다                        | 2026-11-02 |
| [0103](0103-diagram-editor.md)                                | 다이어그램은 draw.io 본체를 PC 안에서만 띄우고, AI와 바깥 연결은 글 표와 한 모듈의 연산으로 다룬다                | 2026-11-03 |
| [0104](0104-translation-style-rules.md)                       | 번역 지시문에 문체 규칙을 두고, 한국어는 문장 끝을 원문 성격에 맞춘다                                             | 2026-11-03 |
| [0105](0105-sentence-pairs.md)                                | PDF 번역은 문장 경계를 함께 보관하고, 나란히 보기는 문장끼리 잇는다                                               | 2026-11-03 |
| [0106](0106-hwp-ai-document-settings.md)                      | 한글 편집기의 AI가 각주·미주 모양, 쪽 설정, 번호 매기기를 바꾸고 다른 문서의 서식을 읽어 따라 한다                | 2026-11-03 |
| [0107](0107-hwp-engine-on-rhwp-devel.md)                      | 한글 엔진과 편집기를 배포 전 rhwp `devel` 커밋에 맞추고 우리 패치를 그 위로 옮긴다(고정점은 → 0116)               | 2026-11-04 |
| [0108](0108-easy-explanation.md)                              | 번역에 두 번째 방식 "쉬운 풀이"를 두고, 워드와 한글에는 오른쪽 클릭 "쉬운 말로 풀기"를 둔다                       | 2026-11-03 |
| [0110](0110-save-as-all-formats.md)                           | "다른 이름으로 저장"에서 편집기가 내보낼 수 있는 형식을 모두 고르고, 내보내기 형식은 사본만 쓴다                  | 2026-11-05 |
| [0111](0111-xls-import-print-settings.md)                     | 옛 형식 `.xls`를 열 때 셀 서식과 인쇄 설정을 함께 옮긴다                                                          | 2026-11-05 |
| [0112](0112-hancom-styles-alternate-content.md)               | 한셀 `styles.xml`의 호환 블록을 그대로 두고 한 항목으로 센다(원본보다 먼저)                                       | 2026-11-06 |
| [0113](0113-resource-question-follows-the-pc.md)              | 자원 경고는 문서마다 그만 물을 수 있고, 메모리 기준은 PC의 메모리를 따른다                                        | 2026-11-07 |
| [0114](0114-subscription-off-in-app.md)                       | 구독 프로그램은 이 앱에서만 끌 수 있고, 끈 프로그램은 상태 확인부터 띄우지 않는다                                 | 2026-11-07 |
| [0115](0115-slides-ai-default-fonts.md)                       | AI로 만드는 슬라이드의 기본 글꼴(고딕·명조·제목만 명조)을 사용자가 설정에서 고른다                                | 2026-11-08 |
| [0116](0116-hwp-engine-on-rhwp-0-9-0.md)                      | 한글 엔진·편집기를 rhwp v0.9.0에 맞추고, PDF 변환 메뉴의 "HWP로 변환"으로 PDF를 한글 문서로 바꾼다                | 2026-11-08 |
| [0117](0117-chatgpt-one-account.md)                           | ChatGPT 직접 연결과 Codex를 화면에서 ChatGPT 하나로 보이고, 길은 앱이 정한다                                      | 2026-11-09 |
| [0118](0118-template-skill-in-current-document.md)            | 내용이 있는 문서에서 양식 스킬을 부르면 지금 문서와 새 문서 중 어디서 할지 묻는다                                 | 2026-11-10 |
| [0119](0119-ods-open-and-export.md)                           | ODS는 불러오기부터 넣고, 내보내기는 전체 변환으로 따로 낸다                                                       | 2026-11-09 |
| [0120](0120-skills-receive-and-hand-on.md)                    | 스킬을 끌어 놓기·글 붙여넣기로 받고, 여러 개를 zip 하나로 건네며, 살펴볼 줄은 보이기만 한다                       | 2026-11-10 |
| [0121](0121-docx-to-hwp-export.md)                            | 워드 문서를 다른 이름으로 저장·내보내기에서 .hwp·.hwpx 사본으로 쓴다                                              | 2026-11-10 |
| [0122](0122-skill-editor-scope.md)                            | 스킬마다 쓰는 편집기를 정하고, 편집기 AI 창은 그 편집기의 스킬만 보인다                                           | 2026-11-10 |
| [0123](0123-reviewed-skill-collection.md)                     | 검토한 스킬 모음을 사람이 열 때만 둘러보고, 좋아요는 계정 없이 앱에서 누른다                                      | 2026-11-10 |
| [0124](0124-hwp-engine-batch-lays-out-once.md)                | 한글 엔진의 일괄 처리가 문단 모양·스타일·개체 편집도 끝에서 한 번 배치하고, 변환은 한 구역에 쓴다                 | 2026-11-10 |
| [0125](0125-sheets-quick-access-alt-digits.md)                | 엑셀 편집기의 빠른 실행 도구 모음을 고를 수 있게 하고, Alt+숫자로 그 순서의 단추를 실행한다                       | 2026-11-10 |
| [0126](0126-calamine-ahead-of-upstream.md)                    | 옛 .xls 한글이 깨지지 않게 calamine을 원본보다 먼저 0.38로 올린다                                                 | 2026-11-10 |
| [0127](0127-skills-first-user-findings.md)                    | 스킬을 바꿔 설치해도 설정이 남고, 미리보기에서 내용을 읽으며, 스킬 없는 zip에는 알림을 띄운다                     | 2026-11-10 |
| [0128](0128-skill-titles-in-any-language.md)                  | 내 스킬은 어떤 언어로든 제목을 붙이고, 남의 이름을 차지하기 전에 묻는다                                           | 2026-11-10 |
| [0129](0129-skill-version-history.md)                         | 내 스킬의 이전 판을 앱 폴더에 남기고, 고르면 바이트 그대로 되돌린다                                               | 2026-11-11 |
| [0130](0130-turkish-ui-language.md)                           | 화면 언어에 튀르키예어를 더한다(22개). 사전 조각·도움말·언어 수 검사를 함께 맞춘다                                | 2026-11-10 |
| [0131](0131-document-skills-for-the-agent-window.md)          | 공개 문서 스킬 넷(docx·pptx·xlsx·pdf)을 원본 그대로 싣고, 에이전트 창에서만 쓴다                                  | 2026-11-11 |
| [0132](0132-own-skills-for-four-editors.md)                   | 한글·마인드맵·다이어그램·HTML 편집기의 문서 작성 스킬 넷을 직접 써서 싣는다                                       | 2026-11-11 |
| [0133](0133-sheets-structural-ops-in-runs.md)                 | 엑셀 저장이 같은 종류의 구조 변경을 한 번에 쓰고, 한 번에 보낼 수 있는 개수를 늘린다                              | 2026-11-11 |
| [0135](0135-markdown-to-hwp.md)                               | 마크다운은 워드 문서를 거쳐 한글 문서가 되고, 그때 표는 한글 문서의 모양을 받는다                                 | 2026-11-11 |
| [0136](0136-editor-skills-first-for-new-work.md)              | 새 문서를 통째로 만드는 요청에서는 그 편집기의 스킬을 먼저 읽게 한다                                              | 2026-11-12 |
| [0137](0137-hwp-ai-document-looks.md)                         | 한글 AI가 양식 없이 쓴 문서에 꼴을 주고, 꼴을 짓는 기본 도구를 갖는다                                             | 2026-11-11 |
| [0138](0138-daily-model-relist-and-free-model-move.md)        | 켜 둔 앱은 하루 지난 모델 목록을 다시 묻고, 무료 연결은 사라진 모델에서 시험된 다음 모델로 옮긴다                 | 2026-11-12 |
| [0139](0139-legacy-doc-ppt-open-as-copy.md)                   | 옛 워드·파워포인트 파일은 묻지 않고 바꾼 사본으로 연다                                                            | 2026-11-13 |
| [0141](0141-advanced-print-layout.md)                         | 고급 인쇄는 앱이 인쇄할 PDF를 만들어 쪽을 다시 놓고, 쪽 그림으로 프린터에 보낸다                                  | 2026-11-14 |
| [0142](0142-isolate-html-conversion-window.md)                | HTML을 Word로 바꾸는 숨은 창은 따로 떼어 둔 세션에서, 허락한 것만 불러온다                                        | 2026-11-13 |
| [0143](0143-editor-choice-and-ai-off.md)                      | 쓸 편집기와 AI 사용 여부를 사용자가 고르고, 끈 것은 화면에서 뺀다(1단계, 디스크에서 지우기는 2단계)               | 2026-11-14 |
| [0144](0144-hwp-print-draws-screen-fonts.md)                  | 한글의 화면은 문서의 글꼴로, 인쇄와 PDF는 화면이 보여 주는 글꼴과 줄 나눔으로 그린다                              | 2026-11-14 |
| [0145](0145-codex-image-app-server-thread.md)                 | Codex 그림은 app-server의 일회용 스레드로 만들고 응답의 `result`로 받는다                                         | 2026-11-15 |
| [0146](0146-hwp-save-writes-fresh-preview.md)                 | 한글 문서를 저장할 때 미리보기 글과 첫 쪽 그림을 지금 문서로 다시 쓴다                                            | 2026-11-15 |
| [0147](0147-home-entry-reads-settings.md)                     | 홈 왼쪽 아래 칸은 "설정"을 크게 적고, 아래 줄에 AI 상태를 이름 없이 보인다. 이름은 풍선 도움말로                  | 2026-11-15 |
| [0148](0148-openrouter-free-picker-lists-new-free-models.md)  | OpenRouter 무료 연결의 선택기는 시험된 모델 뒤에 OpenRouter가 새로 내놓은 무료 모델도 보인다                      | 2026-11-15 |
| [0149](0149-settings-in-app-menu-and-comma-key.md)            | 설정과 업데이트 확인을 Mac 앱 이름 메뉴에 두고, ⌘,·Ctrl+,로 설정을 연다(워드 탭 빼고)                             | 2026-11-15 |
| [0150](0150-map-edit-from-command-line.md)                    | 터미널 명령어로 마인드맵을 읽고 고치고 만든다. 고치기는 앱 편집과 같은 길을 탄다                                  | 2026-11-15 |
| [0151](0151-one-ai-changes-card-and-marks.md)                 | AI가 문서를 고친 차례는 모든 편집기에서 같은 카드와 같은 노란 표시로 알린다                                       | 2026-11-16 |
| [0152](0152-hwp-ai-exam-paper.md)                             | 한글 편집기의 AI가 시험지를 학교 원안지 꼴(B4 2단, 단 사이 선, 머리 표)로 쓴다                                    | 2026-11-16 |
| [0153](0153-hwp-object-drag-follows-hancom.md)                | 한글 탭에서 그림·도형을 끌고 고르는 방식(비율, 개체 키, Alt+클릭)은 한컴을 따른다                                 | 2026-11-16 |
| [0155](0155-hwp-nested-table-editing.md)                      | 한글 편집기에서 표 안의 표와 글상자 안의 표를 바깥 표처럼 고친다(엔진 패치 0055)                                  | 2026-11-17 |
| [0156](0156-rust-parse-sidecar-and-hwp5-wasm.md)              | 첨부·색인 텍스트 추출은 독립 Rust 사이드카로, HWP 5 컨테이너 보정은 Rust WASM으로 옮긴다                          | 2026-11-20 |
| [0157](0157-rust-quicklook-thumbnails.md)                     | 빠른 미리보기 썸네일 추출은 HWP 5 WASM과 Rust 스트리밍 사이드카로 옮기고, stdin EOF 시 진행 작업도 즉시 취소한다  | 2026-11-20 |
| [0158](0158-rust-print-layout-wasm.md)                        | 고급 인쇄 배치의 PDF 재배치·회색조 PDF·PNG 인코딩을 사전 빌드 Rust WASM으로 옮긴다                                | 2026-11-20 |
| [0159](0159-rust-legacy-doc-ppt-extraction.md)                | 옛 바이너리 Office(`.doc`·`.ppt`) 첨부·색인 텍스트 추출을 `ieum-parse-sidecar`로 옮긴다                           | 2026-11-21 |
| [0160](0160-pdfium-file-parse.md)                             | 첨부·색인용 PDF 텍스트 추출 기본 경로를 번들된 PDFium WASM으로 전환한다                                           | 2026-11-21 |
| [0161](0161-unified-connectors-and-obsidian-vault.md)         | 설정 ▸ 연동 상단에 6개 연결 서비스를 통합하고, Obsidian 볼트는 내장 로컬 커넥터로 구현한다                        | 2026-11-21 |
| [0162](0162-hwp-engine-on-rhwp-0-9-1.md)                      | 한글 엔진과 편집기를 rhwp v0.9.1 배포판에 맞추고 상위에 들어간 패치(0023·0044·0049, 글꼴 별칭)를 뺀다             | 2026-11-23 |
| [0163](0163-print-upgrade-destination-preview-overlays.md)    | 인쇄 출력 대상(프린터·PDF·그림) 통합, 10개 편집기 온디맨드 라이브 미리보기, 워터마크·머리글/바닥글·한글 범위 확장 | 2026-11-23 |
| [0164](0164-a2ui-question-card.md)                            | AI 질문 카드(`ask_questions`)를 A2UI v1.0 메시지로 주고받고, HTML·슬라이드의 옛 질문 도구를 없앤다                | 2026-11-24 |
| [0165](0165-pdf-tools-v2-and-drop-input.md)                   | PDF 도구 창을 24개 직접 도구·UX 고도화로 넓히고, 끌어다 놓기는 preload webUtils.getPathForFile로만 허가한다       | 2026-11-24 |
| [0166](0166-faster-install-and-update.md)                     | Windows 업데이트는 바뀐 부분만 받고, draw.io 묶음은 asar 하나로, CLI의 jsdom 사본은 실행 파일만 싣는다            | 2026-11-26 |
| [0167](0167-mac-linux-out-of-beta.md)                         | Mac과 Linux 배포판에서 베타 표시를 뗀다                                                                           | 2026-11-26 |
| [0168](0168-files-panel-beside-editors.md)                    | 편집기 탭 옆에 파일 목록 칸을 두고, 칸은 문서를 덮지 않고 옆으로 민다                                             | 2026-11-26 |
| [0169](0169-hwp-ruler-paragraph-marks.md)                     | 한글 눈금자에 한컴식 문단 마커 넷과 이름을 두고, AI가 둘째 줄 시작 위치를 맞추고 점검한다                         | 2026-11-26 |
| [0170](0170-antigravity-acp-subscription.md)                  | Google Antigravity 구독을 공식 ACP 클라이언트(`agy acp`)로 기본 AI 창과 에이전트 모드에 연동한다                  | 2026-11-26 |
| [0171](0171-pdf-auto-ocr-no-cap.md)                           | 스캔 PDF 자동 OCR의 40페이지 상한을 없애고, 보고 있는 쪽부터 낮은 우선순위로 끝까지 인식한다                      | 2026-11-26 |
| [0172](0172-hwp-workpane.md)                                  | 한글 왼쪽 작업창(개요·찾기), 문서 안 표시(`doc-marks`), 개요 수준 연결·편집과 다범위 찾기·바꾸기를 둔다           | 2026-11-27 |
| [0173](0173-file-panel-quick-look.md)                         | 편집기 탭 옆 파일 목록 칸에서 스페이스바로 기존 미리보기 창을 칸 옆 문서 위에 띄운다                              | 2026-11-27 |
| [0174](0174-hwp-toc-index-submission.md)                      | 한글 차례(점선 탭·표·캡션), 다단 색인, 낡은 것 알림, 제출본 저장과 캡션 읽기 엔진 패치 0059를 둔다                | 2026-11-27 |
| [0175](0175-hwp-bibliography.md)                              | 한글 참고문헌 모음, 네 가지 인용 꼴, 본문 인용·목록·점검, 낡은 것 알림과 확인 필수 AI 문헌 찾기를 둔다            | 2026-11-27 |
| [0176](0176-hwp-macros.md)                                    | 한글 키 매크로·제한된 동기 스크립트 해석기·호환 객체(`HAction`·`HParameterSet`)·로컬 저장소와 AI 초안을 둔다      | 2026-11-27 |
| [0177](0177-hwpx-reused-deflate-without-gzip-trailer.md)      | HWP → HWPX 저장에서 다시 쓰는 그림 압축의 gzip 꼬리를 빼고(엔진 0062), zip 관문은 정확히 그 꼬리만 받는다         | 2026-11-28 |
| [0178](0178-slide-template-gallery.md)                        | 편집기 너비의 갤러리에서 슬라이드 AI 디자인 72종의 견본을 비교하고 적용한다                                       | 2026-11-29 |
| [0179](0179-mcp-skills-on-the-existing-endpoint.md)           | 기존 MCP 주소에서 스킬과 도구를 함께 제공하고, 새 로컬 HTTP의 PPTX 작업은 번호로 이어 간다                        | 2026-11-29 |
| [0180](0180-mobile-scope-and-design-system.md)                | 모바일판은 PC 기능 맞추기를 기본으로 1판·2판으로 나누고, AI는 기본 꺼짐, 겉모습은 하나인 디자인 시스템을 쓴다     | 2026-11-24 |
| [0181](0181-mobile-v1-track-slots-and-format-gate.md)         | 모바일 1판 바탕 공사: 편집기 등록표와 트랙 자리를 나누고, 열 수 있는 형식은 등록표가 정해 Rust가 지킨다           | 2026-11-26 |
| [0182](0182-mobile-v1-design-system-tokens-and-components.md) | 모바일 1판 디자인 시스템: 토큰 층·공용 부품(`ds/`)·검사를 세우고, 주 동작 색·보기 도구·넓은 창 폭을 정한다        | 2026-11-26 |
| [0183](0183-mobile-v1-sheets-editor.md)                       | 모바일 1판 엑셀: 엔진을 별도 정적 라이브러리로 빌드해 패닉을 격리하고, PC 화면·목록 검증 저장을 재사용한다        | 2026-11-26 |
| [0184](0184-mobile-v1-pdf-editor.md)                          | 모바일 1판 PDF 편집기: PC 저장 코드를 대역으로 재사용하고, 앱 글꼴 셋·펜 자동 구분·1판 편집 범위를 둔다           | 2026-11-26 |
| [0185](0185-mobile-v1-pdf-tools-and-shared-ops.md)            | 모바일 1판 PDF 도구: 이음오피스 파일만 `@genoffice/pdf-ops`로 빼고 원본 공유는 거울 함수·기준선 시험으로 지킨다   | 2026-11-26 |
| [0186](0186-mobile-v1-html-and-markdown.md)                   | 모바일 1판 HTML·마크다운: 세션 무변경 내보내기, 스크립트 없는 HTML 변환, 바이트 보존과 마크다운 AI 숨김 규칙      | 2026-11-26 |
| [0187](0187-mobile-v1-epub-and-pptx-readers.md)               | 모바일 1판 EPUB·PPT 읽기: EPUB 쪽 넘기기·`blob:` 격리, PPT Konva 재사용·추정 치수·Rust 읽던 자리, 1판 AI 없음     | 2026-11-26 |
| [0188](0188-mobile-v1-home-files-and-settings.md)             | 모바일 1판 홈·파일·설정: 꺼진 편집기 열기 확인, 사본으로 편집, 폴더·최근 삭제 구분과 파일 경로 기반 안전 쓰기     | 2026-11-26 |
| [0189](0189-mobile-v1-ai-relay-and-tools.md)                  | 모바일 1판 AI: PC 프로토콜과 Rust 봉인 중계, 키 없는 검색·모바일 공개 주소 판정, 즉시 적용 카드와 가리기 경계     | 2026-11-26 |
| [0190](0190-skip-address-check-setting.md)                    | 처음 보는 주소를 묻지 않고 가져오는 설정을 둔다(기본은 묻기)                                                      | 2026-11-30 |
| [0191](0191-hwp-save-check-compares-two-copies.md)            | `.hwp` 저장 검사의 쪽 수가 화면과 다르면 HWP·HWPX 두 사본을 견줘 저장한다                                         |
| [0192](0192-antigravity-chat-only.md)                         | Antigravity는 사람이 시작한 에이전트 실행에만 쓰고, 글만 받아 오는 한 번짜리 호출은 막는다                        | 2026-12-01 |
| [0193](0193-mobile-v2-base-floating-row-and-test-app.md)      | 모바일 2판 바탕: 떠 있는 줄·숨김 규칙, 넓은 창 폭, 지금 화면 우선, 2판 가지와 시험 앱(0182의 2·3번을 고침)        | 2026-12-01 |
| [0194](0194-mobile-v2-track-owner-decisions.md)               | 모바일 2판 갈래: 스캔 ML Kit, PPT 노트의 좁은 엔진 수정, 엑셀 차트 보기 2단계, ChatGPT 바로 연결 제외             | 2026-12-01 |
| [0195](0195-edited-hwp-layout-matches-reopened.md)            | 편집한 한글 문서는 저장해 다시 연 문서와 같은 규칙으로 조판한다                                                   | 2026-12-03 |
| [0196](0196-mac-developer-id.md)                              | Mac판은 Developer ID로 서명하고 공증한다(0031의 서명 부분을 대신, 업데이트는 0097 그대로)                         | 2026-12-03 |
| [0197](0197-mobile-backup-exclusion-vault-recovery.md)        | 모바일: Android 앱 데이터를 백업에서 빼고, 풀 수 없게 된 AI 금고 칸은 스스로 지운 뒤 한 번 알린다                 | 2026-12-03 |
| [0198](0198-mobile-read-only-ai-and-pdf-export.md)            | 모바일: 받은 파일 AI 편집, 워드·PPT·EPUB·마인드맵 읽기 AI, PDF 내보내기 한 흐름(0180을 고침)                      | 2026-12-03 |
| [0199](0199-design-diversity-original-slides.md)              | Design Diversity 스타일 견본을 원본 팩 슬라이드로 바꾸고 50종으로 줄인다(0178을 고침)                             | 2026-12-04 |
| [0200](0200-middle-button-autoscroll.md)                      | 가운데 버튼 자동 스크롤을 문서 편집기 모두에 같게 둔다(PDF는 누른 채 끌기를 지킨다)                               | 2026-12-04 |
| [0201](0201-docx-redaction-in-cross-file-reads.md)            | 첨부·묻기·색인·만들기에서 워드의 가리기를 적용한다                                                                | 2026-12-04 |
| [0202](0202-docs-ai-rewrite-guards.md)                        | 워드 AI 다시 쓰기에서 책갈피와 여러 문단 메모의 양 끝을 승계한다                                                  | 2026-12-04 |
| [0203](0203-hwp-memo-edit-lock.md)                            | 한글 메모 창이 앵커를 읽기 전에 편집을 잠그고 HWPX 저장 중 본문 입력을 받는다                                     | 2026-12-04 |
| [0204](0204-confirm-hidden-mindmap-link-changes.md)           | 마인드맵의 숨은 링크를 바꾸거나 지우기 전에 묻는다                                                                | 2026-12-04 |
| [0205](0205-xlsx-save-keeps-existing-file.md)                 | 엑셀 저장에서 rename이 거절되면 기존 파일을 보존하고 쓰기 실패 시 복구한다                                        | 2026-12-04 |
| [0206](0206-streamed-defined-name-dependencies.md)            | 나눠 불러오는 엑셀의 수식 묶음에서 이름 정의가 참조하는 칸도 읽는다                                               | 2026-12-04 |
| [0207](0207-hwp-numbering-restart-export.md)                  | 문단 번호의 1수준 재시작을 HWP·HWPX의 번호 정의와 문단 참조로 저장한다                                            | 2026-12-04 |
| [0208](0208-mobile-hwp-and-saf-recovery.md)                   | 모바일 한글 AI 입력 잠금과 저장 중단 복구                                                                         | 2026-12-04 |
| [0211](0211-mobile-first-run-access-guide.md)                 | 모바일 첫 실행과 도움말에서 접근 범위를 안내하고 첫 실행에서 폴더를 연결할 수 있게 한다                           | 2026-12-04 |
| [0212](0212-mobile-startup-splash.md)                         | 모바일 시작 화면을 띄우고 설정과 최근 문서를 읽은 뒤 첫 홈을 그린다                                               | 2026-12-04 |
| [0213](0213-mobile-markdown-document-mode.md)                 | 모바일 마크다운 보기는 문서 모드를 켜서 인용·할 일·링크·취소선·가로줄을 그린다                                    | 2026-12-04 |
| [0214](0214-user-mcp-url-secrets-and-plain-http.md)           | 사용자 MCP 주소 쿼리의 열쇠를 봉인하고 평문 연결을 확인한 주소에 묶는다                                           | 2026-12-05 |
| [0215](0215-agent-protected-project-data.md)                  | 에이전트 세션의 프로젝트 데이터를 보호하고 승인할 때 열린 문서를 확인한다                                         | 2026-12-05 |
| [0216](0216-codex-chat-requires-permission-profile.md)        | 기본 AI의 Codex는 Windows에서 MXC로 띄워 권한 프로필을 확인한 뒤 입력을 보낸다(MXC 없는 Windows는 예전대로)       | 2026-12-05 |
| [0217](0217-drive-materials-ai-send-guard.md)                 | 만들기 자료의 드라이브 출처를 새 탭에서 기억하고 무료 AI 전송을 거절한다                                          | 2026-12-05 |
| [0218](0218-mobile-onboarding-device-documents.md)            | 모바일 첫 실행을 다섯 장 소개로 바꾸고, Android에서 기기 문서 찾기(모든 파일 접근)를 선택 권한으로 둔다           | 2026-12-05 |
| [0219](0219-school-documents-and-worksheet-skills.md)         | 학교 공문서·형성평가지 기본 스킬을 더하고, 공문 표기 점검에 요일·금액·예산표·붙임·○○ 규칙을 더한다                | 2026-12-04 |
| [0220](0220-sheets-native-interactive-dashboard.md)           | 엑셀 시트 네이티브 차트 클릭 필터·통합 슬라이서와 `_ieum_*` 정의된 이름 영속화, 정체 자동 마무리·삭제 보호를 둔다 | 2026-12-06 |
| [0221](0221-hwp-tab-paragraph-lines-scope.md)                 | 탭 문단의 줄 정보는 `.hwpx` 본문·표 칸에도 남기고, 머리말·글상자 같은 글로는 넓히지 않는다                        | 2026-12-05 |
| [0222](0222-slide-presentation-type-scale.md)                 | AI가 만드는 슬라이드의 글자 크기를 발표용으로 키운다(본문 20pt 이상, 어떤 글도 14pt 이상)                         | 2026-12-05 |
| [0223](0223-hwp-unstored-band-zone-start.md)                  | 줄 정보 없이 다시 연 머리 띠 아래 단 구역은 한글처럼 놓고, `.hwpx` 저장 규칙은 그대로 둔다                        | 2026-12-06 |
| [0224](0224-mobile-logo-indigo-and-one-shape.md)              | 모바일 강조색을 로고 인디고로 바꾸고, 첫 실행·홈·편집기의 모양(고른 것·아래 막대·입구)을 한 가지로 맞춘다         | 2026-12-06 |
| [0225](0225-desktop-logo-indigo-and-content-file-icons.md)    | PC의 강조색을 로고 인디고 하나로 맞추고, 파일 아이콘에 문서를 줄여 그린 그림을 넣는다                             | 2026-12-06 |
| [0226](0226-mobile-pptx-ink.md)                               | 모바일 PPT 슬라이드 위 펜 메모는 PC와 같은 `aislides-ink` PNG로 저장하고 엔진 수정 없이 편집 막대에 통합한다      | 2026-12-06 |
| [0227](0227-mobile-doc-search.md)                             | 모바일 14종 문서 폴더 키워드 문장 검색·온디맨드 압축 색인(백업 제외·AI 격리)·10종 편집기 위치 이동                | 2026-12-06 |
| [0228](0228-live-split-one-document.md)                       | 같은 문서를 나누면 사본 둘이 아니라 한 문서를 두 칸에서 고친다(창 나누기, 한글부터)                               | 2026-12-07 |
| [0229](0229-mobile-pdf-annotate-ux.md)                        | 모바일 PDF 주석은 끌면 바로 칠하고(펜 4칸), 도구 설정은 아래 막대와 작은 창에서, 도구가 문서를 움직이지 않게 한다 | 2026-12-07 |
| [0230](0230-mobile-store-update-notice.md)                    | 모바일 새 버전 알림은 설치한 스토어(Google Play 앱 내 업데이트, App Store 공개 조회)에 묻고 홈에서 한 번 알린다   | 2026-12-08 |
| [0231](0231-pc-mobile-app-store-notice.md)                    | PC 앱의 모바일 앱 안내는 앱 안에 넣어 보낸 홈 카드·설정 정보 줄로, App Store가 파는 곳(한국)에서만 보인다         | 2026-12-08 |
| [0232](0232-bundled-shared-python.md)                         | 설치본에 공용 Python 하나를 싣고, 에이전트 창에서는 그것을 먼저 쓴다(0131의 Python 규칙을 바꿈)                   | 2026-12-08 |
| [0233](0233-hangeul-gosu-builtin-and-hwp-skill-tidy.md)       | 한글 고수를 기본 스킬로 싣고, 겹치는 한글 스킬은 내장 Python이 없을 때의 대체용으로 물린다                        | 2026-12-08 |
| [0234](0234-basic-window-gosu-build-and-page-render.md)       | 일반 AI 창에서 앱이 한글 고수로 새 문서를 만들고(고정 명령), 쪽 그리기는 앱이 Node 모드로 맡는다                  | 2026-12-08 |
| [0235](0235-mobile-received-documents-in-recent.md)           | 모바일에서 다른 앱이 넘긴 문서는 앱 안 사본으로 두고 최근 목록에 남긴다                                           | 2026-12-08 |
| [0236](0236-worksheet-frames-quiz-layout.md)                  | 한글 고수 활동지에 생각 틀·사고 도식을 넣고, 형성평가지는 문제지 조판을 따른다                                    | 2026-12-09 |
| [0238](0238-file-icons-color-block.md)                        | 파일 아이콘을 흰 쪽 + 아래쪽 형식 색 판 + 흰 기호로 바꾸고, 모바일도 같은 그림을 쓴다(0225의 아이콘 부분을 바꿈)  | 2026-12-11 |
| [0239](0239-free-partner-provider.md)                         | 로그인 없는 Solar Free(Upstage 제공)를 사람이 켜야 쓰는 제공자로 더하고, 토큰은 뒷단에만 둔다                     | 2026-12-11 |
| [0240](0240-hwp-form-review.md)                               | 한글 양식을 작성 직전과 비교하고, PC에서 빈칸을 한 곳씩 보완한다                                                  | 2026-12-13 |
| [0241](0241-html-infographics.md)                             | HTML AI가 인포그래픽 12종을 고르고, 앱이 근거를 원문과 대조해 정적 그림으로 넣는다                                | 2026-12-16 |
| [0243](0243-pdf-pii-mask.md)                                  | PDF 도구에 "개인정보 가리기"를 더해 찾기→검토→지운 PDF·가명 글을 만들고, 잔여 메타데이터까지 지운다               | 2026-12-18 |
| [0244](0244-mobile-settings-pages.md)                         | 모바일 설정을 짧은 첫 화면과 안쪽 화면으로 나누고, 지우기 전에 묻는다(0239의 설정 안 동의 칸 자리를 바꿈)         | 2026-12-19 |
| [0245](0245-image-editor.md)                                  | 사진·그림 편집기는 Rust 엔진을 새로 짜고, 사람과 AI가 같은 편집 명령을 쓴다                                       | 2026-12-19 |
| [0246](0246-mobile-ai-panel.md)                               | 모바일 AI 창은 하는 일과 답을 바로 보이고, 고친 곳을 하나씩 보이며, 대화를 기기 안에만 남긴다                     | 2026-12-19 |
| [0247](0247-video-editor.md)                                  | 영상 편집기를 모듈로 들이되 설치본에서는 꺼 두고, 오래 시험한 뒤 배포한다                                         | 2026-12-19 |
| [0248](0248-antigravity-images.md)                            | 사람이 요청한 그림 한 장은 Antigravity 구독으로도 만든다                                                          | 2026-12-19 |
| [0249](0249-image-editor-trial.md)                            | 이미지 편집기는 설치본에서 꺼 두고, 더 시험한 뒤에 배포한다                                                       | 2026-12-19 |
| [0250](0250-captions-from-speech.md)                          | 영상의 말은 PC 안에서 받아 적고, 모델은 Cohere Transcribe 2 Nano를 쓴다                                           | 2026-12-19 |
| [0251](0251-cover-faces.md)                                   | 사진의 얼굴은 PC 안에서 찾아 가리고, 모델은 YuNet을 쓴다                                                          | 2026-12-19 |
| [0252](0252-hangul-width-of-the-real-font.md)                 | 폭을 모르는 글꼴의 한글은 PC에 있는 그 글꼴의 폭으로 조판하고, 없으면 1em으로 둔다                                | 2026-12-20 |
| [0253](0253-doc-tracked-deletions-left-out.md)                | 옛 워드 문서(.doc)는 변경 추적으로 지운 글을 빼고 연다                                                            | 2026-12-20 |
| [0254](0254-video-editor-add-on.md)                           | 이미지 편집기는 앱에 넣고, 영상 편집기는 원하는 사람만 설정에서 추가한다                                          | 2026-12-20 |
| [0255](0255-html-slide-editing.md)                            | HTML 슬라이드는 장 단위로 고치고, 원문은 고친 곳만 바꾼다                                                         | 2026-12-21 |
| [0256](0256-pc-notice-both-stores.md)                         | PC 앱의 모바일 안내에 Google Play를 더하고, 앱을 받을 수 있는 나라에서 모두 보인다                                | 2026-12-20 |
| [0257](0257-video-sounds.md)                                  | 영상 편집기의 효과음은 앱에 넣고, 음악은 처음 쓸 때 받으며, 넣으면 저절로 맞춘다                                  | 2026-12-21 |
| [0258](0258-drawio-design-builtin-and-diagram-fallback.md)    | drawio-design을 다이어그램 편집기 기본 스킬로 싣고, 기존 diagram 스킬을 대체용으로 물린다                         | 2026-12-21 |
| [0259](0259-mobile-pdf-ink.md)                                | 모바일 PDF를 필기 도구로 만들고, 필기는 표준 PDF 주석에 우리 키를 더해 저장한다                                   | 2026-12-21 |
| [0260](0260-recorder-of-its-own.md)                           | 녹음은 앱과 따로 도는 프로그램이 맡고, 앱이 꺼져도 이어진다                                                       | 2026-12-21 |
| [0261](0261-voice-note-file-and-models.md)                    | 녹음 노트는 `.voicenote` 파일 하나이고, 글로 옮기기는 기기 안에서 한다                                            | 2026-12-21 |
| [0262](0262-mobile-scan-bundles-and-book-camera.md)           | 스캔을 묶음으로 기기에 남기고, 책 모드는 앱의 카메라 화면과 기기 안 처리 엔진 하나로 한다                         | 2026-12-22 |
| [0263](0263-edited-hangul-pages-refilled.md)                  | 고친 한글 문서의 쪽은 한글이 적어 둔 줄 높이로 다시 채운다                                                        | 2026-12-22 |
| [0264](0264-mobile-pdf-page-panel.md)                         | 모바일 PDF의 쪽 미리보기는 넓은 창에서 문서 옆 패널, 좁은 창에서 시트이고 저장 전 내용도 보인다                   | 2026-12-23 |
| [0265](0265-image-editor-released.md)                         | 이미지 편집기를 0.14.4부터 배포한다                                                                               | 2026-12-23 |
| [0266](0266-hwp-engine-on-rhwp-0-9-3.md)                      | 한글 엔진과 편집기를 rhwp v0.9.3 배포판에 맞추고, 상위에 들어간 패치를 뺀다                                       | 2026-12-24 |
| [0267](0267-copilot-subscription-trial.md)                    | GitHub Copilot 구독을 시험 연결로 붙이고, `자동`은 고르지 않는다                                                  | 2026-12-25 |
| [0268](0268-voice-note-pad-and-tables.md)                     | 녹음하면서 적는 노트는 문단 하나가 메모 하나이고, 녹취록 표(엑셀·CSV)는 앱이 만든다                               | 2026-12-25 |
| [0269](0269-epub-pictures.md)                                 | EPUB 편집기의 AI가 삽화를 만들어 책에 넣고, 엔진의 저장이 새 그림을 더한다                                        | 2026-12-25 |
