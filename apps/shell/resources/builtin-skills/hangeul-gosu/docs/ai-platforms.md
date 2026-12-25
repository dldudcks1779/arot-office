# 여러 AI에서 쓰기

한글 고수는 공개 표준인 Agent Skills 꼴(`SKILL.md`가 든 폴더)이라, 스킬을 읽는 AI라면 같은 폴더를 그대로 씁니다. 엔진은 순수 파이썬이라 어디서 만들어도 같은 한글 파일이 나옵니다.

## 가장 쉬운 길

| 쓰는 곳 | 설치 | 부탁하는 법 |
|---|---|---|
| Claude 앱(claude.ai, 데스크톱, 모바일) | [`hangeul-gosu.skill` 받기](https://github.com/yoorrard/hangeul-gosu/releases/latest/download/hangeul-gosu.skill) → 설정의 스킬 메뉴에서 올리기 | "이 자료로 사업 계획서를 한글 파일로 만들어 줘" |
| Claude Code | `/plugin marketplace add yoorrard/hangeul-gosu` → `/plugin install hangeul-gosu@hangeul-gosu`, 또는 아래 한 줄 설치 | 같음(스킬이 저절로 켜짐) |
| ChatGPT | [`hangeul-gosu-offline.zip` 받기](https://github.com/yoorrard/hangeul-gosu/releases/latest/download/hangeul-gosu-offline.zip) → 스킬 메뉴의 '내 컴퓨터에서 올리기'로 올리기 | 같음. 스킬 메뉴가 없으면 [대화에 zip 올리기](#chatgpt) |
| Codex(CLI, 앱, IDE) | 아래 한 줄 설치, 또는 `git clone https://github.com/yoorrard/hangeul-gosu ~/.agents/skills/hangeul-gosu` | 같음, 또는 `$hangeul-gosu`로 불러 씀 |
| Gemini CLI | `gemini skills install https://github.com/yoorrard/hangeul-gosu`, MCP 도구까지 쓰려면 `gemini extensions install https://github.com/yoorrard/hangeul-gosu` | 같음 |
| Cursor, GitHub Copilot, 그 밖의 에이전트 | `npx skills add yoorrard/hangeul-gosu`(설치된 에이전트를 찾아 넣음) 또는 저장소를 열기(`AGENTS.md`를 읽음) | 같음 |
| Gemini 앱처럼 파이썬을 못 돌리는 대화형 AI | 설치 없음 | [JSON 설계서](spec.md)를 받아 내 컴퓨터에서 만들기 |

**한 줄 설치**(내 컴퓨터의 Claude Code·Codex·Gemini CLI에 한 번에 넣고, 필요한 파이썬 꾸러미도 깝니다)

```bash
# 맥·리눅스
curl -fsSL https://raw.githubusercontent.com/yoorrard/hangeul-gosu/main/install.sh | bash
```

```powershell
# 윈도(PowerShell)
irm https://raw.githubusercontent.com/yoorrard/hangeul-gosu/main/install.ps1 | iex
```

저장소를 이미 받았다면 그 폴더에서 `python3 install.py`만 실행해도 됩니다. `python3 install.py --check`는 무엇이 갖춰졌고 무엇을 하면 되는지 보여 줍니다. 윈도에서 파이썬이 없으면 한 줄 설치가 winget으로 설치할지 묻습니다. `--list`로 넣을 곳을 먼저 보고, `--only claude`처럼 한 곳만 고르고, `--link`로 복사 대신 링크를 걸 수 있습니다. 넣는 곳은 `~/.claude/skills/hangeul-gosu`(Claude Code)와 `~/.agents/skills/hangeul-gosu`(Codex, Gemini CLI 등 공개 표준 폴더)입니다.

| 쓰는 곳 | 쪽을 아래까지 자동으로 채우기(렌더러) |
|---|---|
| Claude Code, Codex, Gemini CLI, Cursor(내 컴퓨터) | `bash tools/setup_renderer.sh`(윈도는 `python tools/setup_renderer.py`)를 한 번 실행하면 됨 |
| Claude 앱 | 셸이 있는 환경이면 됨 |
| ChatGPT | 안 됨: 한글에서 쪽 끝을 보고 "2쪽이 넘쳐"처럼 다시 부탁 |

## Claude

- **Claude 앱**: `hangeul-gosu.skill`을 설정의 스킬 메뉴에서 올립니다(조직 설정에 따라 메뉴 위치나 사용 여부가 다를 수 있습니다). 부탁하면 `SKILL.md`의 작업 순서를 따릅니다. 이미지 생성 커넥터(Canva 등)가 연결되어 있으면 삽화 자리까지 채웁니다.
- **Claude Code**: 플러그인으로 `/plugin marketplace add yoorrard/hangeul-gosu` 다음 `/plugin install hangeul-gosu@hangeul-gosu`. 또는 한 줄 설치를 쓰거나, `git clone https://github.com/yoorrard/hangeul-gosu ~/.claude/skills/hangeul-gosu` 뒤 `pip install -r ~/.claude/skills/hangeul-gosu/requirements.txt`. 한 프로젝트에서만 쓰려면 그 프로젝트의 `.claude/skills/hangeul-gosu`에 둡니다.
- **MCP로**(Claude Desktop의 `claude_desktop_config.json`, Claude Code의 `claude mcp add`):

```json
{ "mcpServers": { "hangeul-gosu": { "command": "python3", "args": ["/경로/hangeul-gosu/tools/mcp_server.py"] } } }
```

MCP 도구는 8개다.

| 도구 | 하는 일 |
|---|---|
| `get_guide` | 작업 순서와 규칙 문서(skill, content, design, writing, layout, official, spec, parts, images) |
| `list_parts` | 부품과 인자 목록 |
| `read_source` | 받은 자료 읽기(hwp·hwpx·pdf·docx·xlsx·pptx·csv·md·html·rtf·그림·zip). 엑셀은 보이는 수치 그대로 표로 |
| `build_document` | JSON 설계서 → HWPX, 바로 점검 |
| `check_document` | 전달 전 점검 |
| `image_prompts` | 빈 삽화 자리의 주문 글과 비율 |
| `fetch_images` | 내려받기 주소나 파일을 그림 자리에 넣기 |
| `render_pages` | 쪽 그림(PNG, 렌더러가 있을 때) |

## ChatGPT

### 스킬로 올리기

ChatGPT도 같은 꼴의 스킬을 읽습니다. 스킬 메뉴에서 만들기 → 내 컴퓨터에서 올리기를 고르고 `hangeul-gosu-offline.zip`을 올립니다. 이 묶음에는 인터넷이 막힌 코드 실행 환경에서도 설치되는 꾸러미(wheel)가 들어 있습니다. 요금제나 작업 공간 설정에 따라 스킬 메뉴가 없거나 관리자가 올리기를 막아 둘 수 있습니다.

### 대화에 올리기(스킬 메뉴가 없을 때)

1. [`hangeul-gosu-offline.zip`](https://github.com/yoorrard/hangeul-gosu/releases/latest/download/hangeul-gosu-offline.zip)을 받습니다(직접 만들려면 `python3 tools/make_bundle.py`).
2. 대화에 zip을 올리고 [`chatgpt-instructions.md`](chatgpt-instructions.md)의 지침을 붙여 넣은 뒤 부탁합니다. 자주 쓰면 **맞춤 GPT**를 만들어 zip을 '지식'에 올리고, 지침을 '지침'에 붙이고, '코드 인터프리터'를 켭니다.
3. ChatGPT가 만든 `.hwpx`를 내려받아 한글에서 엽니다.

## Codex

- **스킬로**: 한 줄 설치를 쓰거나 `git clone https://github.com/yoorrard/hangeul-gosu ~/.agents/skills/hangeul-gosu`. Codex를 다시 실행하면 `/skills` 목록에 보이고, `$hangeul-gosu`로 직접 부를 수도 있습니다. 한 저장소에서만 쓰려면 그 저장소의 `.agents/skills/hangeul-gosu`에 둡니다.
- **저장소로**: 이 저장소를 Codex에 연결하면 `AGENTS.md`를 읽고 그대로 작업합니다.

## Gemini

- **Gemini CLI**: `gemini skills install https://github.com/yoorrard/hangeul-gosu`(사용자 범위에 설치, 한 작업 폴더에만 두려면 `--scope workspace`). `/skills`로 켜졌는지 봅니다. 저장소 폴더에서 `gemini`를 실행해도 `GEMINI.md`(안에서 `AGENTS.md`를 부른다)를 읽습니다. MCP 설정은 `GEMINI.md`에 있습니다.
- **Gemini 앱**: 파이썬 꾸러미를 설치해 돌리기 어렵습니다. [`spec.md`](spec.md)를 대화에 붙이고 "이 꼴로 ○○ 계획서의 JSON 설계서를 써 줘"라고 부탁한 뒤, 받은 JSON을 내 컴퓨터에서 `python3 tools/build.py spec.json out.hwpx --check`로 만듭니다.

## Cursor, GitHub Copilot, 그 밖의 에이전트

- `npx skills add yoorrard/hangeul-gosu`: 내 컴퓨터에 설치된 에이전트를 찾아 각자의 스킬 폴더에 넣어 주는 공개 도구입니다.
- 저장소를 열면 `AGENTS.md`를 읽습니다. MCP로 쓰려면 `.cursor/mcp.json`(Cursor)이나 VS Code의 MCP 설정에 위 Claude Desktop과 같은 꼴로 적습니다.

## 그 밖의 AI

어떤 AI든 [`spec.md`](spec.md)와 [`parts.md`](parts.md)를 주고 JSON 설계서를 받으면 됩니다. 만들기와 점검은 내 컴퓨터에서 합니다.

```bash
pip install -r requirements.txt
python3 tools/build.py spec.json out.hwpx --check
```

## 어디서든 같은 것

- 숫자·서지는 받은 자료의 것만 쓰고, 없으면 빨간 `[확인]` 표시로 남깁니다.
- 점검(`tools/check_all.py`)에서 '고칠 것'이 0이 될 때까지 고칩니다.
- 마지막 확인은 한글에서 합니다.
