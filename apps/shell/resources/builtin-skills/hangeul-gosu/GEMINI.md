# GEMINI.md: 한글 고수(hangeul-gosu)

Gemini CLI가 이 저장소에서 일할 때 읽는 파일이다. 작업 지침은 AGENTS.md와 같다.

@./AGENTS.md

## Gemini CLI에서 MCP 도구로 쓰기

`~/.gemini/settings.json`(또는 이 폴더의 `.gemini/settings.json`)에 적는다.

```json
{
  "mcpServers": {
    "hangeul-gosu": { "command": "python3", "args": ["tools/mcp_server.py"], "cwd": "<이 저장소 경로>" }
  }
}
```

그다음 "사업 운영 계획서를 한글 파일로 만들어 줘"처럼 부탁하면 `get_guide` → `build_document` → `check_document` 차례로 도구를 쓴다. 받은 양식은 `map_form` → `fill_form`, 있는 문서 고치기는 `fix_text`, 예시 문서 모양 따르기는 `like_reference`.
