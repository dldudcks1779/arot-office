# -*- coding: utf-8 -*-
"""전달 전 점검을 한 번에 돌린다. 도구마다의 자세한 결과는 <파일>.check.txt에 남기고, 화면에는 요약표를 보여 준다.

    python3 tools/check_all.py out/plan.hwpx [doc.json] [--no-render]

doc.json(문서 설정, 없어도 된다. 양식은 templates/doc.json)
  max_pages   쪽수 제한(표지 포함). 렌더러가 있으면 쪽수를 세어 견준다
  terms       용어 묶음 파일(json)        locked   확정 문구 파일(txt)        rules  문장 규칙 파일(기본 tools/style_rules.json)
  required    문서에 꼭 있어야 하는 제목·낱말 목록
  criteria    심사 기준 대응: [{"name": "기준 이름", "find": ["찾을 말", ...]}]. 찾을 말이 모두 문서에 있어야 '있음'
  fonts       허용 글꼴 목록              min_pt   가장 작은 글자 크기(기본 7.5)
  letter      true면 공문 꼴 문서(금액·붙임·끝 표시도 본다)
  kind        "letter"면 가정통신문·안내문(계획서 말뭉치에서 나온 문장 규칙을 건너뛴다)
  경로는 doc.json이 있는 폴더를 기준으로 적는다.

결과는 세 가지로 나뉜다: 고칠 것(0이어야 전달), 살펴볼 것(하나씩 판단), 알림(사람이 채우거나 확인할 것).
렌더러가 없으면 쪽수와 꼬리 줄은 건너뛴다. 어느 경우든 마지막 확인은 한글에서 한다(refs/hangul-check.md)."""
import sys, os, re, json, glob
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게
HERE = os.path.dirname(os.path.abspath(__file__))
_kv = sys.argv[sys.argv.index('--kind') + 1] if '--kind' in sys.argv else None
args = [a for a in sys.argv[1:] if not a.startswith('--') and a != _kv]
if not args: sys.exit(__doc__)
src = os.path.abspath(args[0])
if not os.path.exists(src): sys.exit(f'파일이 없습니다: {src}')
cfg, base = {}, os.getcwd()
if len(args) > 1:
    cfg = json.load(open(args[1], encoding='utf8')); base = os.path.dirname(os.path.abspath(args[1]))
if _kv:
    cfg['kind'] = _kv
elif 'kind' not in cfg and not cfg.get('letter'):      # 정하지 않았으면 문서 말투로 가린다(캐주얼형은 가정통신문·안내문 규칙)
    try:
        if json.load(open(src + '.images.json', encoding='utf8')).get('look') == 'casual':
            cfg['kind'] = 'letter'
    except Exception:
        pass
P = lambda k: os.path.join(base, cfg[k]) if cfg.get(k) else None
log, rows = [], []


def run(tool, *a):
    r = utf8io.run([sys.executable, os.path.join(HERE, tool)] + [x for x in a if x is not None])
    out = (r.stdout + r.stderr).strip()
    log.append(f'##### {tool} {" ".join(os.path.basename(str(x)) for x in a if x)}\n{out}\n')
    return out, r.returncode


def num(out, key):
    m = re.search(re.escape(key) + r'\s*(\d+)', out.split('\n')[-1] if out else '')
    return int(m.group(1)) if m else 0


def add(name, fix=0, warn=0, note=''):
    rows.append((name, fix, warn, note))


text, _ = run('dumptext.py', src)
log.pop()
flat = re.sub(r'\s', '', text)

# 1. 구조
o, rc = run('lint_hwpx.py', src)
add('구조(표 안의 표, 좁은 칸, 넓은 그림)', fix=0 if o.endswith('OK') else 1, note='' if o.endswith('OK') else '자세한 것은 기록 파일')
# 2. 표 선
o, rc = run('lint_lines.py', src, '4.0')
add('표 세로선 어긋남(0.3~4mm)', fix=num(o, 'near-miss'))
# 3. 문장·용어
o, rc = run('lint_style.py', src, P('rules') or os.path.join(HERE, 'style_rules.json'), P('terms') or os.path.join(HERE, 'no_terms.json'),
            '--kind', 'letter' if (cfg.get('letter') or cfg.get('kind') == 'letter') else 'plan')
add('문장: 반드시 고침', fix=num(o, '반드시 고침'))
add('문장: 살펴봄·긴 문장·끝맺음 섞임', warn=num(o, '살펴봄') + num(o, '긴 문장') + num(o, '끝맺음 섞임'))
add('용어 흔들림' + ('' if cfg.get('terms') else '(용어 묶음 없음)'), warn=num(o, '용어 흔들림'), note='합치기 전에 근거표를 본다')
# 4. 수치
o, rc = run('check_numbers.py', src)
add('수치: 인원·비율·합계', warn=num(o, '다시 볼 수치'))
add('채우지 않은 자리(○○, [확인])', note=f'{num(o, "채우지 않은 자리")}곳: 지어내지 말고 자료를 받아 채운다' if num(o, '채우지 않은 자리') else '')
# 5. 인용
o, rc = run('check_refs.py', src)
if '찾지 못했습니다' in o:
    add('인용과 참고문헌', note='참고문헌 절 없음')
else:
    add('인용과 참고문헌', warn=num(o, '참고문헌에 없는 인용') + num(o, '연도 다름'), note=f'부르지 않은 문헌 {num(o, "부르지 않은 문헌")}, 확인 표시 {num(o, "확인 표시")}')
# 6. 확정 문구
if cfg.get('locked'):
    o, rc = run('check_locked.py', src, P('locked'))
    add('확정 문구', fix=num(o, '바뀐 것'))
# 7. 표기
o, rc = run('check_official.py', src, '--letter' if cfg.get('letter') else None)
add('공문서 표기(항목 기호·날짜·시간' + ('·금액·붙임·끝' if cfg.get('letter') else '') + ')',
    warn=num(o, '항목 기호') + num(o, '날짜') + num(o, '시간') + num(o, '금액·붙임·끝'))
# 8. 인쇄
o, rc = run('check_print.py', src, '--min-pt', str(cfg.get('min_pt', 7.5)), *((['--fonts', ','.join(cfg['fonts'])]) if cfg.get('fonts') else []))
add('인쇄: 글자와 바탕의 대비', fix=num(o, '대비 고칠 것'), warn=num(o, '대비 살펴볼 것'))
add('인쇄: 작은 글자·흑백 겹침·목록 밖 글꼴', warn=(1 if num(o, '작은 글자') else 0) + num(o, '흑백 겹침') + num(o, '목록 밖 글꼴'),
    note=f'작은 글자 {num(o, "작은 글자")}자' if num(o, '작은 글자') else '')
# 9. 개인정보
o, rc = run('check_privacy.py', src)
add('개인정보 흔적', fix=num(o, '반드시 지움'), warn=num(o, '살펴봄'), note=f'그림 {num(o, "그림")}개: 동의·라이선스 확인' if num(o, '그림') else '')
# 9-2. 그림 자리: 비어 있는 실적 사진 자리(학교가 찍은 사진을 넣어야 할 곳)와 비어 있는 삽화 자리
ij = src + '.images.json'
if os.path.exists(ij):
    sl = json.load(open(ij, encoding='utf8')).get('slots', [])
    ph = [s['name'] for s in sl if s.get('kind') == 'photo' and s['status'] != 'filled']
    art_ = [s['name'] for s in sl if s.get('kind') != 'photo' and s['status'] != 'filled']
    add('그림 자리', warn=len(ph), note=(f'사진 자리 {len(ph)}곳 빔(학교 사진을 넣는다)' if ph else '') + (f' · 삽화 자리 {len(art_)}곳은 대신할 그림' if art_ else ''))
    log.append('##### 그림 자리\n' + '\n'.join(f'  {"사진" if s.get("kind") == "photo" else "삽화"} {s["status"]} {s["name"]}' for s in sl) + '\n')
# 10. 꼭 있어야 할 것, 심사 기준
if cfg.get('required'):
    miss = [x for x in cfg['required'] if re.sub(r'\s', '', x) not in flat]
    add('꼭 있어야 할 항목', fix=len(miss), note=('없음: ' + ', '.join(miss)) if miss else f'{len(cfg["required"])}개 모두 있음')
    log.append('##### 꼭 있어야 할 항목\n' + '\n'.join(f'  {"없음" if x in miss else "있음"} {x}' for x in cfg['required']) + '\n')
if cfg.get('criteria'):
    res = []
    for c in cfg['criteria']:
        lack = [w for w in c.get('find', []) if re.sub(r'\s', '', w) not in flat]
        res.append((c['name'], lack))
    bad = [n for n, l in res if l]
    add('심사 기준 대응', warn=len(bad), note=('대응이 빈 기준: ' + ', '.join(bad)) if bad else f'{len(res)}개 기준 모두 대응')
    log.append('##### 심사 기준 대응\n' + '\n'.join(f'  {"빠짐: " + ", ".join(l) if l else "있음"} | {n}' for n, l in res) + '\n')
# 11. 쪽수·꼬리 줄(렌더러)
www = os.environ.get('RHWP_WWW', os.path.join(HERE, 'rhwp_www'))
if '--no-render' in sys.argv or not (os.environ.get('GOSU_RENDER_CMD') or os.path.exists(os.path.join(www, 'rhwp.js'))):      # GOSU_RENDER_CMD: 다른 쪽 그리기 명령
    o, rc = run('estimate.py', src)
    nb = o.count('넘칠 수 있음') + o.count('아래가 빔')
    nf = o.count('많이 빔')
    add('쪽 어림(렌더러 없이 ±7%)', fix=nf, warn=nb, note=(o.split(': ', 1)[-1].split('  →')[0][:60] if o.strip() else '') + ' · 한글에서 확인'
        + (' · 많이 빈 쪽: 장마다 쪽을 나누지 말고 이어 쓰거나, 받은 자료 안에서 그 쪽 내용을 더한다' if nf else '')
        + ('' if '--no-render' in sys.argv else ' · 렌더러가 아직 없음: 인터넷이 있으면 ' + ('python "' + os.path.join(HERE, 'setup_renderer.py') if os.name == 'nt' else 'bash "' + os.path.join(HERE, 'setup_renderer.sh')) + '"로 준비해 쪽을 재서 채운다'))
else:
    d = src + '.render'
    for f in glob.glob(os.path.join(d, 'r*.svg')): os.remove(f)
    o, rc = run('render.py', src, d)
    m = re.search(r'pages (\d+)', o)
    if not m:
        add('쪽수·꼬리 줄', note='렌더러가 쪽을 만들지 못함: 한글에서 확인')
    else:
        n = int(m.group(1)); mx = cfg.get('max_pages')
        add('쪽수(렌더러 기준)', fix=1 if (mx and n > mx) else 0, note=f'{n}쪽' + (f' / 제한 {mx}쪽' if mx else '') + ' · 한글에서 다시 확인')
        try:      # 쪽 아래 빈 자리: 마지막 쪽·표지·차례가 아닌데 4분의 1 넘게 빈 쪽은 쪽 나눔을 빼거나 내용을 더한다
            sys.path.insert(0, HERE); import pagetext
            pg, full = pagetext.page_infos(src, d)
            info = json.load(open(src + '.heads.json', encoding='utf8')) if os.path.exists(src + '.heads.json') else {}
            skip = {0} if info.get('cover') else set()
            if info.get('toc'): skip.add(1 if info.get('cover') else 0)
            fill = [(i + 1, p_['bottom'] / full) for i, p_ in enumerate(pg[:-1]) if i not in skip and full]
            if info.get('loose'):      # 활동마다 새 쪽에서 시작하는 학습지(step_head·key_title): 쪽 아래는 쓰는 자리라 알리지 않는다(estimate.py와 같다)
                add('쪽 아래 빈 자리', note='활동마다 새 쪽(학습지): 쪽 아래는 쓰는 자리')
                fill = None
            if fill is not None:
                low = [f'{i}쪽 {r:.0%}' for i, r in fill if r < 0.75]
                mid = [f'{i}쪽 {r:.0%}' for i, r in fill if 0.75 <= r < 0.88]
                add('쪽 아래 빈 자리', fix=len(low), warn=len(mid), note=', '.join(low + mid) + (' · 장마다 쪽을 나누지 말고 이어 쓰거나 내용을 더한다' if low else ''))
        except Exception as e:
            add('쪽 아래 빈 자리', note=f'재지 못함({e.__class__.__name__})')
        o, rc = run('tails.py', d, '3')
        add('꼬리 줄(한두 글자만 넘어간 줄)', warn=num(o, 'tails'), note='표 머리 칸은 잘못 잡힐 수 있음' if num(o, 'tails') else '')

open(src + '.check.txt', 'w', encoding='utf8').write('\n'.join(log))
w = max(len(r[0]) for r in rows)
print(f'점검: {os.path.basename(src)}' + (f' (설정 {os.path.basename(args[1])})' if len(args) > 1 else ''))
print('-' * 78)
for name, fix, warn, note in rows:
    state = f'고칠 것 {fix}' if fix else (f'살펴볼 것 {warn}' if warn else '통과')
    print(f'  {state:<12} {name}' + (f'  [{note}]' if note else ''))
print('-' * 78)
tf, tw = sum(r[1] for r in rows), sum(r[2] for r in rows)
print(f'고칠 것 {tf} · 살펴볼 것 {tw} | 자세한 결과: {src}.check.txt')
print('도구가 못 보는 것은 rules/checklist.md로 눈으로 보고, 마지막에 한글에서 쪽수·쪽 시작·줄 나눔을 확인한다.')
sys.exit(1 if tf else 0)
