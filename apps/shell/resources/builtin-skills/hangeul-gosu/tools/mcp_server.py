# -*- coding: utf-8 -*-
"""한글 고수 MCP 서버(표준 입출력). Claude Desktop, Claude Code, Gemini CLI, Cursor, ChatGPT 데스크톱처럼 MCP를 받는
도구에서 '한글 문서 만들기·점검'을 도구로 부르게 한다. 바깥 꾸러미 없이 파이썬만으로 돈다(JSON-RPC 2.0, 줄 단위).

    python3 tools/mcp_server.py            # 클라이언트 설정에 이 명령을 적는다(docs/ai-platforms.md)

도구
- get_guide(name)                         : 작업 순서와 규칙 문서(skill, engine, content, design, writing, layout, official, spec, parts)
- list_parts()                            : 쓸 수 있는 부품과 인자
- build_document(spec, out_path, check)   : JSON 설계서(docs/spec.md) → HWPX. check=true면 점검 결과도
- check_document(path)                    : 전달 전 점검(tools/check_all.py --no-render)
- image_prompts(path)                     : 그림 자리마다 생성 도구에 줄 주문 글(문서 그림 방향 포함)
- fetch_images(path, slots, urls)         : 내려받기 주소나 파일을 자리에 넣기(빈 쪽 거르기, 여백 자르기)
- render_pages(path, out_dir)             : 쪽 그림(PNG). 렌더러(tools/setup_renderer.sh, 윈도는 setup_renderer.py)가 있어야 한다
- map_form(path)                          : 받은 양식에서 채울 자리 찾기(data 뼈대)
- fill_form(path, out_path, data)         : 받은 양식에 글만 넣기(서식 그대로, 표 줄 늘리기, 안내문 지우기)
- fix_text(path, out_path, pairs)         : 있는 문서의 글 몇 곳만 고치기(글자 모양 그대로) + 바뀐 곳 목록
- like_reference(ref, content, out_path)  : 예시 문서 모양 그대로 새 문서(show=true면 예시의 문단 종류만)
"""
import sys, os, json, traceback
import utf8io      # 윈도 기본 코드 페이지(cp949)에서도 다른 도구와 UTF-8로 주고받게
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
PY = sys.executable

GUIDES = {'skill': 'SKILL.md', 'content': 'rules/content.md', 'design': 'rules/design.md', 'writing': 'rules/writing.md',
          'layout': 'rules/layout.md', 'official': 'rules/official-doc.md', 'spec': 'docs/spec.md', 'parts': 'docs/parts.md',
          'images': 'refs/external-tools.md', 'engine': 'docs/engine.md'}

TOOLS = [
    {'name': 'get_guide', 'description': '한글 고수의 작업 순서와 규칙 문서를 읽는다. 처음에 skill(상황별 절차)을 읽고, 새로 만들 때만 engine·spec·content를 더 읽는다.',
     'inputSchema': {'type': 'object', 'properties': {'name': {'type': 'string', 'enum': list(GUIDES)}}, 'required': ['name']}},
    {'name': 'list_parts', 'description': '문서 부품(표지, 표, 체계도, 추진 일정, 그래프 등)과 인자 목록.', 'inputSchema': {'type': 'object', 'properties': {}}},
    {'name': 'build_document', 'description': 'JSON 문서 설계서로 한글(HWPX) 파일을 만든다. 설계서 꼴은 get_guide("spec"). 숫자는 받은 자료의 것만, 확인 못 한 것은 [[확인]].',
     'inputSchema': {'type': 'object', 'properties': {'spec': {'type': 'object'}, 'out_path': {'type': 'string', 'description': '저장할 .hwpx의 절대 경로'},
                                                     'check': {'type': 'boolean', 'default': True}}, 'required': ['spec', 'out_path']}},
    {'name': 'check_document', 'description': '한글 파일을 전달 전에 점검한다(표 선, 꼬리 줄, 문장, 수치, 인용, 대비, 개인정보, 그림 자리).',
     'inputSchema': {'type': 'object', 'properties': {'path': {'type': 'string'}}, 'required': ['path']}},
    {'name': 'image_prompts', 'description': '문서의 빈 삽화 자리마다 이미지 생성 도구에 줄 주문 글과 비율(Canva 비율 이름 포함). 실적 사진 자리는 빼고 알려 준다.',
     'inputSchema': {'type': 'object', 'properties': {'path': {'type': 'string'}}, 'required': ['path']}},
    {'name': 'fetch_images', 'description': '내려받기 주소나 파일을 그림 자리에 넣는다. slots와 urls를 같은 차례로 준다(한 디자인의 여러 쪽이면 빈 쪽을 거른다). 넣은 뒤 build_document로 다시 만든다.',
     'inputSchema': {'type': 'object', 'properties': {'path': {'type': 'string'}, 'slots': {'type': 'array', 'items': {'type': 'string'}},
                                                     'urls': {'type': 'array', 'items': {'type': 'string'}}}, 'required': ['path', 'slots', 'urls']}},
    {'name': 'read_source', 'description': '받은 자료를 읽는다: 한글(hwp·hwpx), PDF, 워드·엑셀·파워포인트(docx·xlsx·pptx, 옛 형식은 리브레오피스가 있을 때), csv, md, txt, html, rtf, 그림(크기·찍은 날, 글자 인식은 tesseract가 있을 때), zip. 엑셀은 화면에 보이는 수치 그대로 표로 준다(json=true면 행·열, range로 필요한 범위만). 값을 한글 표로 새로 만들고, 시트를 통째로 옮기지 않는다.',
     'inputSchema': {'type': 'object', 'properties': {'path': {'type': 'string'}, 'json': {'type': 'boolean'}, 'sheet': {'type': 'string'}, 'range': {'type': 'string', 'description': '엑셀 칸 범위, 예: B2:F14'}, 'raw': {'type': 'boolean'}}, 'required': ['path']}},
    {'name': 'map_form', 'description': '사용자가 준 한글 양식(HWPX)에서 채울 자리(이름 칸, 빈 줄이 있는 표, 합계 줄, 제목 문단, 색 글씨 안내문, ○○ 표시)를 찾아 fill_form에 줄 data 뼈대를 돌려준다. 양식이 있으면 새로 만들지 말고 이것과 fill_form을 쓴다.',
     'inputSchema': {'type': 'object', 'properties': {'path': {'type': 'string'}}, 'required': ['path']}},
    {'name': 'fill_form', 'description': '받은 양식에 글만 넣는다. 양식의 글꼴·표·여백·머리말은 그대로. data 키: cells(이름 칸 오른쪽), below(아래 칸), after(제목 문단 아래), rows(머리 줄 "월|활동 내용" → 줄 목록, 모자라면 줄을 늘림), total(합계 줄), replace, drop_guides(색 글씨 안내문 지우기).',
     'inputSchema': {'type': 'object', 'properties': {'path': {'type': 'string'}, 'out_path': {'type': 'string'}, 'data': {'type': 'object'}}, 'required': ['path', 'out_path', 'data']}},
    {'name': 'fix_text', 'description': '있는 문서의 글 몇 곳만 고친다(오탈자, 문구 교체). 글자 모양은 그 자리 그대로이고 다른 곳은 건드리지 않는다. pairs는 [["전", "후"], …]. 바뀐 곳 목록을 함께 돌려준다.',
     'inputSchema': {'type': 'object', 'properties': {'path': {'type': 'string'}, 'out_path': {'type': 'string'}, 'pairs': {'type': 'array', 'items': {'type': 'array', 'items': {'type': 'string'}}}}, 'required': ['path', 'out_path', 'pairs']}},
    {'name': 'like_reference', 'description': '사용자가 준 예시 문서(HWPX) 모양 그대로 새 문서를 쓴다(글꼴·크기·기호·표 모양·여백·머리말). content는 한 줄 한 문단: "# 제목", "> 날짜·부서 줄", "Ⅰ. …", "□ …", "ㅇ …", "- …", "| 표 | 칸 |", "붙임 …". show=true면 예시의 문단 종류와 글꼴만 보여 준다.',
     'inputSchema': {'type': 'object', 'properties': {'ref': {'type': 'string'}, 'content': {'type': 'string'}, 'out_path': {'type': 'string'}, 'show': {'type': 'boolean'}}, 'required': ['ref']}},
    {'name': 'render_pages', 'description': '쪽 그림(PNG)을 만든다. 렌더러가 준비되어 있어야 한다. 마지막 확인은 한글에서 한다.',
     'inputSchema': {'type': 'object', 'properties': {'path': {'type': 'string'}, 'out_dir': {'type': 'string'}}, 'required': ['path', 'out_dir']}},
]


def _run(*args, env=None):
    r = utf8io.run([PY] + list(args), cwd=ROOT, env=dict(os.environ, **(env or {})))
    return (r.stdout + ('\n' + r.stderr if r.returncode else '')).strip(), r.returncode


def call(name, a):
    if name == 'get_guide':
        p = os.path.join(ROOT, GUIDES[a['name']])
        return open(p, encoding='utf8').read()
    if name == 'list_parts':
        return _run(os.path.join(HERE, 'build.py'), '--parts')[0]
    if name == 'build_document':
        sys.path.insert(0, HERE)
        import build
        if not os.path.isabs(a['out_path']):
            raise ValueError('out_path는 절대 경로로 주세요(예: /home/me/문서/안내.hwpx). 상대 경로는 서버가 어디서 돌고 있는지에 따라 위치가 달라집니다')
        out = a['out_path']
        os.makedirs(os.path.dirname(out), exist_ok=True)
        build.build(a['spec'], out, base=os.path.dirname(out))
        msg = f'saved {out}'
        if a.get('check', True):
            msg += '\n' + _run(os.path.join(HERE, 'check_all.py'), out, '--no-render')[0][-2500:]
        return msg
    if name == 'check_document':
        return _run(os.path.join(HERE, 'check_all.py'), a['path'], '--no-render')[0][-4000:]
    if name == 'image_prompts':
        return _run(os.path.join(HERE, 'images.py'), 'prompts', a['path'], '--json')[0]
    if name == 'fetch_images':
        slots, urls = a['slots'], a['urls']
        if len(slots) == 1:
            return _run(os.path.join(HERE, 'images.py'), 'fetch', a['path'], slots[0], *urls)[0]
        return _run(os.path.join(HERE, 'images.py'), 'fetch', a['path'], '--order', ','.join(slots), *urls)[0]
    if name == 'read_source':
        args = [os.path.join(HERE, 'extract.py'), a['path']] + (['--json'] if a.get('json') else []) + (['--raw'] if a.get('raw') else []) + (['--sheet', a['sheet']] if a.get('sheet') else []) + (['--range', a['range']] if a.get('range') else [])
        o = _run(*args)[0]
        return o if len(o) < 60000 else o[:60000] + f'\n… (글이 길어 앞 60,000자만 보였습니다. 전체 {len(o):,}자: extract.py -o로 파일에 받으세요)'
    if name == 'render_pages':
        o, rc = _run(os.path.join(HERE, 'render.py'), a['path'], a['out_dir'], env={'PNG': '1'})
        pngs = sorted(f for f in os.listdir(a['out_dir']) if f.endswith('.png')) if os.path.isdir(a['out_dir']) else []
        return o + '\n' + '\n'.join(os.path.join(a['out_dir'], f) for f in pngs)
    if name == 'map_form':
        return _run(os.path.join(HERE, 'fill_form.py'), a['path'], '--map', '--json')[0]
    if name == 'fill_form':
        import tempfile
        with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False, encoding='utf8') as f:
            json.dump(a['data'], f, ensure_ascii=False)
        return _run(os.path.join(HERE, 'fill_form.py'), a['path'], a['out_path'], f.name)[0]
    if name == 'fix_text':
        args = [os.path.join(HERE, 'fill_form.py'), a['path'], a['out_path']]
        for old, new in a['pairs']: args += ['--replace', old, new]
        o = _run(*args)[0]
        return o + '\n' + _run(os.path.join(HERE, 'difftext.py'), a['path'], a['out_path'])[0]
    if name == 'like_reference':
        if a.get('show') or not a.get('content'):
            return _run(os.path.join(HERE, 'like.py'), a['ref'], '--show')[0]
        import tempfile
        with tempfile.NamedTemporaryFile('w', suffix='.txt', delete=False, encoding='utf8') as f:
            f.write(a['content'])
        return _run(os.path.join(HERE, 'like.py'), a['ref'], f.name, a['out_path'])[0]
    raise ValueError(f'없는 도구: {name}')


def reply(i, result=None, error=None):
    m = {'jsonrpc': '2.0', 'id': i}
    if error:
        m['error'] = error
    else:
        m['result'] = result
    sys.stdout.write(json.dumps(m, ensure_ascii=False) + '\n')
    sys.stdout.flush()


def main():
    version = open(os.path.join(ROOT, 'VERSION'), encoding='utf8').read().strip() if os.path.exists(os.path.join(ROOT, 'VERSION')) else '0'
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except ValueError:
            reply(None, error={'code': -32700, 'message': 'parse error'})
            continue
        mid, method, params = msg.get('id'), msg.get('method'), msg.get('params') or {}
        if mid is None:      # 알림(notifications/initialized 등)은 답하지 않는다
            continue
        try:
            if method == 'initialize':
                reply(mid, {'protocolVersion': params.get('protocolVersion', '2025-06-18'), 'capabilities': {'tools': {}},
                            'serverInfo': {'name': 'hangeul-gosu', 'version': version},
                            'instructions': '한글(HWPX) 문서를 만들고 점검한다. 먼저 get_guide("skill")과 get_guide("spec")을 읽고, 숫자는 받은 자료의 것만 쓴다.'})
            elif method == 'ping':
                reply(mid, {})
            elif method == 'tools/list':
                reply(mid, {'tools': TOOLS})
            elif method == 'tools/call':
                try:
                    text = call(params['name'], params.get('arguments') or {})
                    reply(mid, {'content': [{'type': 'text', 'text': text}], 'isError': False})
                except Exception as e:
                    reply(mid, {'content': [{'type': 'text', 'text': f'{e.__class__.__name__}: {e}\n' + traceback.format_exc()[-1200:]}], 'isError': True})
            else:
                reply(mid, error={'code': -32601, 'message': f'method not found: {method}'})
        except Exception as e:
            reply(mid, error={'code': -32603, 'message': str(e)})


if __name__ == '__main__':
    utf8io.stdio(stdin=True)
    main()
