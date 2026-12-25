# -*- coding: utf-8 -*-
"""rhwp(공개 HWP/HWPX 렌더러, @rhwp/core, MIT)로 쪽수와 쪽 그림(SVG, PNG=1이면 PNG도)을 만든다.
python3 render.py file.hwpx outdir
준비: tools/rhwp_www 폴더에 @rhwp/core의 rhwp.js와 rhwp_bg.wasm, 그리고 화면용 글꼴 woff를 넣는다(refs/external-tools.md).
준비는 bash tools/setup_renderer.sh(윈도는 python tools/setup_renderer.py). 환경 변수: RHWP_WWW(기본 tools/rhwp_www), SCALE(쪽 그림 배율, 기본 1), CHROME(크롬 실행 파일. 없으면 playwright의 chromium). 한글과 줄 높이가 조금 다르므로 마지막 확인은 한글에서 한다.
GOSU_RENDER_CMD: 크롬 대신 쪽 그림을 그리는 다른 명령(JSON 배열, 예: ["node", "render.mjs"], 또는 {"cmd": [...], "env": {"이름": "값"}}). 셸 없이 <명령> <hwpx> <outdir>로 부르고,
그 명령은 'pages N'을 찍고 outdir에 r00.svg, r01.svg …를 쓴다. PNG=1이면 PNG는 여기서 resvg-py로 만든다(크롬·playwright가 필요 없다)."""
import sys, os, json, asyncio, shutil, subprocess, time
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게


def _external(raw, src, out, www):
    """GOSU_RENDER_CMD의 명령으로 쪽 그림(SVG)을 만들고, PNG=1이면 resvg-py로 PNG를 만든다. 실패하면 알릴 말을, 되면 None을 돌려준다."""
    import re
    try:
        val = json.loads(raw)
    except ValueError:
        val = None
    env = None
    if isinstance(val, dict):      # {"cmd": [...], "env": {...}}: 그 명령에만 환경 변수를 더한다(예: ELECTRON_RUN_AS_NODE=1)
        cmd, extra = val.get('cmd'), val.get('env', {})
        if not (set(val) <= {'cmd', 'env'} and isinstance(extra, dict) and all(isinstance(k, str) and k and isinstance(v, str) for k, v in extra.items())):
            cmd = None
        else:
            env = dict(os.environ, **extra)
    else:
        cmd = val
    if not (isinstance(cmd, list) and cmd and all(isinstance(x, str) and x for x in cmd)):
        return ('GOSU_RENDER_CMD는 명령과 인자를 담은 JSON 배열(예: ["node", "render.mjs"])이거나 '
                f'{{"cmd": [...], "env": {{"이름": "값"}}}} 꼴이어야 합니다. 지금 값: {raw[:200]}')
    os.makedirs(out, exist_ok=True)
    pat = re.compile(r'r\d{2,}\.(svg|png)$')
    for f in os.listdir(out):      # 지난번 쪽 그림이 남아 있으면 그리지 못한 것을 알아채지 못한다
        if pat.match(f): os.remove(os.path.join(out, f))
    try:
        r = subprocess.run(cmd + [os.path.abspath(src), os.path.abspath(out)], capture_output=True, timeout=600, env=env)      # 셸 없이: 빈칸이 든 경로도 그대로 넘어간다
    except (OSError, subprocess.TimeoutExpired) as e:
        return f'GOSU_RENDER_CMD의 명령을 실행하지 못했습니다({e.__class__.__name__}: {e}). 명령: {cmd}'
    o, er = r.stdout.decode('utf8', 'replace'), r.stderr.decode('utf8', 'replace')
    svgs = sorted(f for f in os.listdir(out) if f.endswith('.svg') and pat.match(f))
    if r.returncode or not svgs:
        return (f'GOSU_RENDER_CMD의 명령이 쪽 그림을 만들지 못했습니다(종료 코드 {r.returncode}, 쪽 그림 {len(svgs)}개). 명령: {cmd}\n'
                + (o + er).strip()[-600:])
    m = next((re.match(r'pages (\d+)$', ln.strip()) for ln in o.splitlines() if ln.strip().startswith('pages ')), None)      # 빈 줄은 넘긴다(Windows의 Electron은 먼저 빈 줄을 찍는다)
    print('pages', m.group(1) if m else len(svgs))
    if not os.environ.get('PNG'):
        return None
    # 쪽 그림(PNG): 크롬 대신 resvg로 그린다. 글꼴은 이 컴퓨터에 깔린 것을 쓴다. 렌더러가 적어 둔 대신할 글꼴(맑은 고딕, Apple SD Gothic Neo,
    # Noto Sans KR 등) 가운데 있는 것으로 그려지고, 크롬 쪽처럼 한컴 전용 글꼴을 굵기별 화면 글꼴로 잇지는 않는다(제목 글꼴이 덜 굵어 보일 수 있다).
    # 글자 자리는 렌더러가 정해 두었으므로 줄 나눔·쪽 나눔은 같다. RHWP_WWW 폴더의 ttf·otf는 함께 불러온다(woff·woff2는 resvg가 읽지 못한다).
    try:
        import resvg_py
    except ImportError:
        return 'PNG를 만들려면 resvg-py가 필요합니다: pip install -r requirements.txt'
    fonts = [os.path.join(www, f) for f in sorted(os.listdir(www)) if f.lower().endswith(('.ttf', '.otf', '.ttc'))] if os.path.isdir(www) else []
    for f in svgs:
        try:
            png = resvg_py.svg_to_bytes(svg_string=open(os.path.join(out, f), encoding='utf8').read(), background='#ffffff',
                                        zoom=float(os.environ.get('SCALE', '1')), font_files=fonts or None)
        except ValueError as e:
            return f'{f}을 PNG로 바꾸지 못했습니다: {e}'
        open(os.path.join(out, f[:-4] + '.png'), 'wb').write(bytes(png))
    return None


if os.environ.get('GOSU_RENDER_CMD'):
    if len(sys.argv) < 3: sys.exit(__doc__)
    www = os.environ.get('RHWP_WWW', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'rhwp_www'))
    _msg = _external(os.environ['GOSU_RENDER_CMD'], sys.argv[1], sys.argv[2], www)
    if _msg: sys.exit('쪽 그림을 만들지 못했습니다. ' + _msg)
    sys.exit(0)
from playwright.async_api import async_playwright
src, out = sys.argv[1], sys.argv[2]
www = os.environ.get('RHWP_WWW', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'rhwp_www'))
DOCN = 'doc.hwpx' if os.environ.get('RHWP_PORT', '8765') == '8765' else f"doc-{os.environ['RHWP_PORT']}.hwpx"      # 렌더러를 함께 돌릴 때 서로 다른 파일
shutil.copy(src, os.path.join(www, DOCN))
open(os.path.join(www, 'blank.html'), 'w', encoding='utf8').write('<html><body></body></html>')
os.makedirs(out, exist_ok=True)
PORT = os.environ.get('RHWP_PORT', '8765')      # 렌더러를 여러 개 함께 돌릴 때 서로 다른 번호를 준다
# 윈도: 레지스트리에 적힌 파일 형식(.js가 text/plain인 컴퓨터가 있다)에 휘둘리지 않게 형식을 정해 주고,
# 방화벽 창이 뜨지 않게 이 컴퓨터 안(127.0.0.1)에서만 연다. 맥·리눅스는 전과 같다.
_SERVE_NT = (
    "import sys, http.server\n"
    "class H(http.server.SimpleHTTPRequestHandler):\n"
    "    extensions_map = dict(http.server.SimpleHTTPRequestHandler.extensions_map, **{'.js': 'text/javascript', '.mjs': 'text/javascript', "
    "'.wasm': 'application/wasm', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff'})\n"
    "    def __init__(self, *a, **k): super().__init__(*a, directory=sys.argv[2], **k)\n"
    "    def log_message(self, *a): pass\n"
    "http.server.ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1])), H).serve_forever()\n")
HOST = '127.0.0.1' if os.name == 'nt' else 'localhost'
if os.name == 'nt':
    srv = subprocess.Popen([sys.executable, '-c', _SERVE_NT, PORT, www], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    import socket
    _t = time.time()
    while time.time() - _t < 15:      # 윈도는 파이썬이 늦게 뜰 때가 있어 열릴 때까지 기다린다
        try:
            socket.create_connection(('127.0.0.1', int(PORT)), timeout=0.5).close()
            break
        except OSError:
            time.sleep(0.2)
else:
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', PORT, '-d', www], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
# 쪽 그림(PNG)의 글꼴: 한글에만 있는 글꼴(한컴 윤고딕, HY헤드라인 등)은 화면에 없어 대신 그려진다. 생김새와 굵기가 가까운 화면 글꼴로 잇는다.
# 렌더러가 글자마다 자리와 폭을 정해 두므로(textLength) 줄 나눔·쪽 나눔은 글꼴과 상관없이 같고, 그림의 글자 모양만 한글에 가까워진다.
# Pretendard(OFL, tools/setup_renderer.sh가 내려받음)가 있으면 굵기별로, 없으면 ng400/ng700(굵기 둘)으로 잇는다.
_PORT = os.environ.get('RHWP_PORT', '8765')
_HAS_PRET = os.path.exists(os.path.join(www, 'pret-Regular.woff2'))
_W = {'L': 'Light', 'R': 'Regular', 'M': 'Medium', 'S': 'SemiBold', 'B': 'Bold', 'X': 'ExtraBold'}
# 글꼴 이름: (보통일 때, 굵게일 때)
_MAP = {'한컴 윤고딕 230': 'RB', '한컴 윤고딕 240': 'MB', '한컴 윤고딕 250': 'BX', '한컴 윤고딕 720': 'LS', '한컴 윤고딕 740': 'RS', '한컴 윤고딕 760': 'MB',
        'HY헤드라인M': 'XX', 'HY견고딕': 'BX', 'HY중고딕': 'MB', '휴먼둥근헤드라인': 'XX', '휴먼엑스포': 'XX', '한컴 말랑말랑 Bold': 'BX', '한컴 말랑말랑 Regular': 'MB',
        '한컴산뜻돋움': 'RB', '한컴 윤체 B': 'BX', '한컴 윤체 L': 'RB', 'HY울릉도B': 'BX', '양재튼튼체B': 'XX', 'HY엽서M': 'MB', '맑은 고딕': 'RB', 'Malgun Gothic': 'RB'}


def _face(fam, wt, key):
    if _HAS_PRET:
        src = f'http://{HOST}:{_PORT}/pret-{_W[key]}.woff2'
    else:
        src = f'http://{HOST}:{_PORT}/' + ('ng700.woff2' if key in 'SBX' else 'ng400.woff2')
    return '@font-face{font-family:"%s";font-weight:%s;src:url(%s)}' % (fam, wt, src)


HEAVY_CSS = ''.join(_face(f, 400, k[0]) + _face(f, 700, k[1]) for f, k in _MAP.items())


async def main():
    async with async_playwright() as p:
        exe = os.environ.get('CHROME') or ('/usr/bin/google-chrome' if os.path.exists('/usr/bin/google-chrome') else None)
        b = await p.chromium.launch(args=['--no-sandbox'], **({'executable_path': exe} if exe else {}))      # 크롬이 없으면 playwright의 chromium을 쓴다
        pg = await b.new_page(viewport={'width': 900, 'height': 1200}, device_scale_factor=float(os.environ.get('SCALE', '1')))      # SCALE=2면 쪽 그림을 두 배로
        pg.on('console', lambda m: print('console:', m.text[:200]) if (m.type == 'error' and 'Failed to load resource' not in m.text and 'Access to font' not in m.text) else None)      # 글꼴 파일이 없다는 알림은 넘긴다
        await pg.goto('http://' + HOST + ':' + PORT + '/index.html')
        await pg.wait_for_function('window.ready === true', timeout=20000)
        res = await pg.evaluate(f'run("{DOCN}")')
        print('pages', res['n'])
        for i, s in enumerate(res['svgs']):
            open(os.path.join(out, f'r{i:02d}.svg'), 'w', encoding='utf8').write(s)
        # svg → png
        for i in (range(res['n']) if os.environ.get('PNG') else []):
            await pg.goto(f'http://{HOST}:{PORT}/blank.html')      # 같은 출처에서 열어야 화면 글꼴(woff)을 불러온다(about:blank에서는 막힌다)
            svg = res['svgs'][i]
            await pg.set_content('<html><head><style>' + HEAVY_CSS + '@font-face{font-family:"함초롬돋움";src:url(http://' + HOST + ':' + PORT + '/hcrdotum-normal.woff)}@font-face{font-family:"HCR Dotum";src:url(http://' + HOST + ':' + PORT + '/hcrdotum-normal.woff)}@font-face{font-family:"HY헤드라인M";src:url(http://' + HOST + ':' + PORT + '/hcrdotum-normal.woff)}@font-face{font-family:"맑은 고딕";src:url(http://' + HOST + ':' + PORT + '/ng400.woff2);font-weight:400}@font-face{font-family:"맑은 고딕";src:url(http://' + HOST + ':' + PORT + '/ng700.woff2);font-weight:700}@font-face{font-family:"Malgun Gothic";src:url(http://' + HOST + ':' + PORT + '/ng400.woff2);font-weight:400}@font-face{font-family:"Malgun Gothic";src:url(http://' + HOST + ':' + PORT + '/ng700.woff2);font-weight:700}body{margin:0;background:#fff}</style></head><body>' + svg + '</body></html>')
            await pg.wait_for_timeout(300)
            el = await pg.query_selector('svg')
            await el.screenshot(path=os.path.join(out, f'r{i:02d}.png'))
        await b.close()
try:
    asyncio.run(main())
finally:
    srv.terminate()
