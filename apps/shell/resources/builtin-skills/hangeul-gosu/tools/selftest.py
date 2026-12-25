# -*- coding: utf-8 -*-
"""자체 시험: 견본을 새로 만들고 점검 도구가 제 일을 하는지 본다. 고친 뒤나 새 환경에서 한 번 돌린다.
    python3 tools/selftest.py [--render]
--render: 렌더러가 준비되어 있으면 쪽수, 쪽 채움, 차례 쪽 번호까지 시험한다(몇 분 걸린다)."""
import sys, os, re, json, glob, tempfile, shutil
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
T = lambda *a: os.path.join(ROOT, 'tools', *a)
S = lambda *a: os.path.join(ROOT, 'samples', *a)
tmp = tempfile.mkdtemp(prefix='gosu_selftest_')
res = []


def run(*cmd, env=None):
    r = utf8io.run([sys.executable] + list(cmd), env=dict(os.environ, **(env or {})))
    return (r.stdout + r.stderr).strip(), r.returncode


def last_num(out, key):
    m = re.search(re.escape(key) + r'\s*(\d+)', out.split('\n')[-1] if out else '')
    return int(m.group(1)) if m else None


def check(name, ok, detail=''):
    res.append(ok)
    print(f'  {"통과" if ok else "실패"}  {name}' + (f'  ({detail})' if detail and not ok else ''))


print('1. 견본 만들기')
o, rc = run(S('make_samples.py'), tmp)
files = [os.path.join(tmp, f'sample_{p}.hwpx') for p in ('formal', 'refined', 'casual')]
check('프리셋 견본 3종', rc == 0 and all(os.path.exists(f) for f in files), o[-300:])
for name, script, out in (('쪽 구성 견본', 'make_paged.py', 'paged.hwpx'), ('결과 보고서 견본(요약·실적·사전사후·리커트·검증 표·예산)', 'make_report.py', 'report.hwpx'),
                          ('연구학교 계획서 견본(근거 상자·SWOT·체계도·순환도·추진 일정)', 'make_plan.py', 'plan.hwpx'),
                          ('소식지 견본(두 단·단 나누기·하이퍼링크)', 'make_news.py', 'news.hwpx'),
                          ('가정통신문 견본', 'make_letter.py', 'letter.hwpx'), ('기능 시험 문서(각주·겹선·캡션·제목 줄 반복)', 'make_feature_test.py', 'feature.hwpx'),
                          ('행사 안내 견본(표지·제호·삽화·연표·회신서)', 'make_guide.py', 'guide.hwpx'),
                          ('양식 견본', 'make_form.py', 'form.hwpx'), ('공문 견본', 'make_official.py', 'official.hwpx'), ('높이 맞춤용 문서', 'make_calibration.py', 'calib.hwpx'),
                          ('이음새 맞춤용 문서', 'make_junctions.py', 'junc.hwpx'),
                          ('기관 보고서 견본(결재란·도넛·과제 기둥)', 'make_memo.py', 'memo.hwpx'),
                          ('과제 색 도식 견본(겹친 원·조각 고리·방사형 화살표·원형 SWOT·벌집·강조 열 표)', 'make_diagrams.py', 'diagrams.hwpx'),
                          ('주제 색 견본(32가지)', 'make_themes.py', 'themes.hwpx'), ('글꼴 짝 견본(13가지)', 'make_fonts.py', 'fonts.hwpx')):
    o, rc = run(S(script), os.path.join(tmp, out), env={'GOSU_IMAGES': os.path.join(tmp, 'no_images')})      # 견본 그림 없이 만들어 그림 자리 기능을 시험한다
    check(name, rc == 0 and os.path.exists(os.path.join(tmp, out)), o[-300:])
    files.append(os.path.join(tmp, out))

parts = []
for preset in ('formal', 'refined', 'casual'):
    out = os.path.join(tmp, f'parts_{preset}.hwpx')
    o, rc = run(S('make_parts.py'), preset, out)
    check(f'부품 견본 {preset}', rc == 0 and os.path.exists(out), o[-300:])
    parts.append(out)

# 한글 판·환경: 글꼴 짝은 모두 한글에 딸려 오는 글꼴이고, 대체 글꼴은 함초롬뿐이며, 문서 정보가 채워진다
sys.path.insert(0, os.path.join(ROOT, 'engine'))
import zipfile as _zf
from gosu import FONT_SETS, Book as _Book
from hwpx import HANGUL_FONTS
check('글꼴 짝 13가지가 모두 한글에 딸려 오는 글꼴', len(FONT_SETS) >= 13 and all(f in HANGUL_FONTS for v in FONT_SETS.values() for f in v),
      str([f for v in FONT_SETS.values() for f in v if f not in HANGUL_FONTS]))
_hdr = _zf.ZipFile(os.path.join(tmp, 'fonts.hwpx')).read('Contents/header.xml').decode('utf8')
_subs = set(re.findall(r'<hh:substFont face="([^"]+)"', _hdr))
check('대체 글꼴은 함초롬바탕·함초롬돋움뿐(한컴독스 웹·맥·모바일)', bool(_subs) and _subs <= {'함초롬바탕', '함초롬돋움'}, str(_subs))
_hpf = _zf.ZipFile(os.path.join(tmp, 'letter.hwpx')).read('Contents/content.hpf').decode('utf8')
check('문서 정보(제목·주제·핵심어) 채움', bool(re.search(r'name="subject" content="text">[^<]+<', _hpf)) and bool(re.search(r'name="keyword" content="text">[^<]+<', _hpf))
      and '<opf:title>문서</opf:title>' not in _hpf, _hpf[-400:])
_own = {k for k in _Book.__dict__ if not k.startswith('_')}      # Book이 부품 이름을 가리면 그 부품이 조용히 사라진다(예: info)
_wrapped = {'donuts', 'linechart', 'acronym', 'cycle', 'likert', 'prepost', 'swot', 'system'}      # 캡션을 붙이려고 일부러 감싼 것
_clash = sorted({k for base in _Book.__mro__[1:] for k in base.__dict__ if not k.startswith('_')} & _own - _wrapped)
check('Book 메서드가 부품 이름을 가리지 않음', not _clash, str(_clash))
_ck = _Book('refined', theme='cool-persimmon'); _ck.color_keys({'실습': 0, '고용': 1})
check('색 열쇠: 이름의 낱말로 색을 고르고, 맞는 낱말이 없으면 회청색', _ck._kcol('실습 수당', 3) == _ck.series(0) and _ck._kcol('고용 인건비', 0) == _ck.series(1)
      and _ck._kcol('준비', 0) not in [_ck.series(i) for i in range(4)])
_np = _ck.D.p('청년은 월 100만 원의 수당을 받고 1,068백만 원을 쓴다')
check('수와 띄어 쓴 단위는 묶음 빈칸(월 100만 원)', _np.count('<hp:nbSpace/>') >= 3, _np[-300:])
_cc = _Book('refined'); _cc.colchart(['2025', '2026', '2027'], [[1, 2, 3], [2, 3, 4]], names=['가', '나'], suffix='%')
_cc.colchart(['가', '나', '다'], [[40.1, 38.2, 36.0]], kind='line', ymin=30, unit='천 명'); _cc.funnel([('신청', 300), ('선발', 120), ('정착', 56)], kind='bars', unit='명')
_cp = os.path.join(tmp, 'charts.hwpx'); _cc.save(_cp)
o, rc = run(T('lint_hwpx.py'), _cp); check('한글 도형 그래프(묶은 막대·꺾은선·단계 막대) 구조', o.endswith('OK'), o[-300:])
# 도형 안 글 넘침: 긴 이름을 줘도 엔진이 줄이고 나눠 도형 안에 넣고(점검 통과), 좁은 알약에 억지로 넣은 글은 점검이 잡는다
_lf = _Book('refined')
_lf.venn([('학생 자율성과 선택권', '읽을 책을 스스로 고르는 경험'), ('교사 지원과 관계', '친구와 함께 책 이야기'), ('지속 가능한 유능감', '끝까지 해낸 경험')],
         center='내적 동기와 읽기 습관', dia=40.0)
_lf.cycle([('계획 세우기와 준비', '설명'), ('실행과 관찰 기록', '설명'), ('평가와 되돌아보기', '설명'), ('공유와 일반화', '설명')], center='운영↵순환')
_lf.hexagons([('직무 기술과 자격', '설명'), ('협업과 의사소통', '설명'), ('지역 산업 이해', '설명'), ('자기 관리', '설명')], center='청년 역량 모형')
_lf.voices([('smile', '4학년 학생 대표', '친구가 추천한 책은 끝까지 읽게 돼요. 아침에 못 읽은 쪽은 쉬는 시간과 점심시간에 이어서 읽어요.'), ('user-round', '학부모', '집에서도 아이가 고른 책을 함께 읽습니다.')])
_lp = os.path.join(tmp, 'longnames.hwpx'); _lf.save(_lp)
o, rc = run(T('lint_hwpx.py'), _lp); check('긴 이름도 도형 안에(벤 이름표·순환 원·벌집·말풍선)', o.endswith('OK'), o[-400:])
_bad = _Book('refined'); _bad.add(_bad.D.p_obj(_bad.G.group(30, 10, [_bad.G.el('rect', 15.2, 7.4, text=_bad.D.p('내적 동기와 읽기 습관', size=10, bold=True), round_=50,
                                                                              margin=(0.4, 0.4, 0, 0), at=(0, 0), level=1, valign='CENTER')])))
_bp = os.path.join(tmp, 'pill.hwpx'); _bad.save(_bp)
o, rc = run(T('lint_fit.py'), _bp); check('점검: 좁은 알약 밖으로 넘칠 글을 잡음', '넘칠 수 있는 도형 글 1' in o, o[-300:])

print('2. 만든 문서가 점검을 통과하는가')
for f in parts + [os.path.join(tmp, x) for x in ('guide.hwpx', 'letter.hwpx', 'report.hwpx', 'plan.hwpx', 'news.hwpx')]:
    b = os.path.basename(f)
    o, rc = run(T('check_design.py'), f); check(f'디자인(그림 비율·해상도·칸 바탕) {b}', rc == 0 and last_num(o, '고칠 것') == 0, o[-300:])
o, rc = run(T('lint_hwpx.py'), os.path.join(tmp, 'guide.hwpx')); check('구조 guide.hwpx', o.endswith('OK'), o[-200:])
for f in files + parts:      # 시작하는 칸이 없는 표 줄이 있으면 렌더러는 그려도 한글은 파일을 열지 못한다(모든 견본에서 본다)
    o, rc = run(T('lint_hwpx.py'), f); m_ = re.search(r'칸 없는 표 줄 (\d+)', o); k_ = re.search(r'여백보다 좁은 칸 (\d+)', o); g_ = re.search(r'겹친 글 도형 (\d+)', o)
    t_ = re.search(r'위쪽에 붙은 도형 글 (\d+)', o)
    check(f'한글이 여는 표 구조·표 너비·도형 글 겹침·도형 글 가운데 {os.path.basename(f)}', bool(m_ and k_ and g_ and t_) and m_.group(1) == '0' and k_.group(1) == '0' and g_.group(1) == '0' and t_.group(1) == '0', o[-300:])
o, rc = run(T('check_print.py'), os.path.join(tmp, 'guide.hwpx')); check('대비 guide.hwpx(그림 바탕 위 글 포함)', last_num(o, '대비 고칠 것') == 0, o[-300:])
for f in files[:8]:
    b = os.path.basename(f)
    o, rc = run(T('lint_hwpx.py'), f); check(f'구조 {b}', o.endswith('OK'), o[-200:])
    o, rc = run(T('lint_lines.py'), f, '4.0'); check(f'표 선 {b}', last_num(o, 'near-miss') == 0, o[-200:])
    o, rc = run(T('lint_style.py'), f, '--kind', 'letter' if 'letter' in b else 'plan'); check(f'문장 {b}', last_num(o, '반드시 고침') == 0, o[-300:])
    o, rc = run(T('check_print.py'), f); check(f'대비 {b}', last_num(o, '대비 고칠 것') == 0, o[-300:])

print('3. 심어 둔 오류를 잡는가')
o, rc = run(T('lint_style.py'), S('seeded_errors.txt'), T('style_rules.json'), S('seeded_terms.json'))
check('문장: 반드시 고침 11, 살펴봄 4, 용어 흔들림 1', (last_num(o, '반드시 고침'), last_num(o, '살펴봄'), last_num(o, '용어 흔들림')) == (11, 4, 1), o.split('\n')[-1])
o, rc = run(T('check_numbers.py'), S('seeded_numbers.txt'))
check('수치: 다시 볼 수치 3, 채우지 않은 자리 2', (last_num(o, '다시 볼 수치'), last_num(o, '채우지 않은 자리')) == (3, 2), o.split('\n')[-1])
o, rc = run(T('check_official.py'), S('seeded_official.txt'), '--letter')
check('공문서 표기: 항목 1, 날짜 4, 시간 1, 금액·붙임·끝 3',
      (last_num(o, '항목 기호'), last_num(o, '날짜'), last_num(o, '시간'), last_num(o, '금액·붙임·끝')) == (1, 4, 1, 3), o.split('\n')[-1])
p = os.path.join(tmp, 'priv.txt')
open(p, 'w', encoding='utf8').write('담당 010-1234-5678\n3학년 2반 5번 김한글 학생\n번호 900101-1234567\n전 학년 24학급 학생\n')
o, rc = run(T('check_privacy.py'), p)
check('개인정보: 반드시 지움 1, 살펴봄 2', (last_num(o, '반드시 지움'), last_num(o, '살펴봄')) == (1, 2) and rc == 1, o.split('\n')[-1])

print('3-2. 그림 자리(외부 그림 연결)')
gd = os.path.join(tmp, 'guide.hwpx')
o, rc = run(T('images.py'), 'list', gd); check('그림 자리 목록: 빈 자리 5개', '빈 자리 5개' in o, o[:200])
imgdir = os.path.join(tmp, 'ext_images'); os.makedirs(imgdir, exist_ok=True)
from PIL import Image as _I
src = os.path.join(tmp, 'gen.png'); _I.new('RGB', (1500, 900), '#DDE8E1').save(src)
gd2 = os.path.join(tmp, 'guide2.hwpx')
o, rc = run(S('make_guide.py'), gd2, env={'GOSU_IMAGES': imgdir})
o, rc = run(T('images.py'), 'place', gd2, 'festival-head', src)
o, rc = run(S('make_guide.py'), gd2, env={'GOSU_IMAGES': imgdir})
o, rc = run(T('images.py'), 'list', gd2); check('받은 그림을 자리에 넣고 다시 지으면 빈 자리 4개', '빈 자리 4개' in o, o[:200])
o, rc = run(T('images.py'), 'check', gd2); check('넣은 그림의 해상도·잘림 확인', '○ festival-head' in o, o[-300:])
pl = os.path.join(tmp, 'plan.hwpx')
o, rc = run(T('images.py'), 'prompts', pl, '--json')
try:
    pj = json.loads(o)
    ok = len(pj['items']) >= 3 and all(it['aspect'] and 'Avoid:' in it['prompt'] and 'school uniforms' in it['prompt'] and '읽기 습관' in it['prompt'] for it in pj['items'])
except Exception:
    ok = False
check('주문 글: 삽화 자리마다 문서 그림 방향·사복·피할 것·Canva 비율이 들어감', ok, o[:300])
rp = os.path.join(tmp, 'report.hwpx')
o, rc = run(T('images.py'), 'prompts', rp, '--json')
check('실적 사진 자리(kind=photo)는 주문 글을 만들지 않음', '"photo_slots"' in o and 'rep-open1' in json.loads(o)['photo_slots'] and
      all(not it['name'].startswith('rep-open') for it in json.loads(o)['items']), o[:300])
blank = os.path.join(tmp, 'p0.png'); _I.new('RGB', (1200, 800), '#FFFFFF').save(blank)
pages = []
for k, c in enumerate(('#2C4A6E', '#6B8FB0')):
    f_ = os.path.join(tmp, f'p{k + 1}.png'); im_ = _I.new('RGB', (1200, 800), '#FFFFFF')
    from PIL import ImageDraw as _D
    _D.Draw(im_).rectangle((60, 40, 1140, 760), fill=c); _D.Draw(im_).ellipse((400, 200, 800, 600), fill='#F2B01E'); im_.save(f_); pages.append(f_)
gimg = os.path.join(tmp, 'plan_images')
o0, rc0 = run(S('make_plan.py'), pl, env={'GOSU_IMAGES': gimg})      # 그림 폴더를 시험용 폴더로 바꿔 만든다(images.json의 그림 폴더가 이것이 된다)
o, rc = run(T('images.py'), 'fetch', pl, '--order', 'plan-shelf,plan-swap', blank, *pages)
o2, rc2 = run(S('make_plan.py'), pl, env={'GOSU_IMAGES': gimg})
o3, rc3 = run(T('images.py'), 'list', pl)
check('여러 쪽 내려받기: 빈 쪽을 거르고 차례대로 넣은 뒤 다시 지으면 두 자리가 채워짐', rc == 0 and '■ plan-shelf' in o3 and '■ plan-swap' in o3, (o + o3)[-300:])
o, rc = run(T('check_design.py'), gd2); check('외부 그림을 넣은 문서의 디자인 점검', rc == 0, o[-300:])

print('3-3. 다른 AI에서 쓰는 길(JSON 설계서, MCP 서버)')
sj = os.path.join(tmp, 'spec_letter.hwpx')
o, rc = run(T('build.py'), S('spec_letter.json'), sj, '--check')
check('JSON 설계서로 만들고 점검: 고칠 것 0', rc == 0 and os.path.exists(sj) and '고칠 것 0' in o, o[-300:])
bad = os.path.join(tmp, 'bad_spec.json'); json.dump({'blocks': [['no_such_part', 'x']]}, open(bad, 'w', encoding='utf8'))
o, rc = run(T('build.py'), bad, os.path.join(tmp, 'bad.hwpx')); check('없는 부품은 알기 쉬운 말로 멈춤', rc != 0 and '없는 부품' in o, o[-200:])
_jr = os.path.join(tmp, 'bad.result.json')
o, rc = run(T('build.py'), bad, os.path.join(tmp, 'bad.hwpx'), '--json-result', _jr)
_r = json.load(open(_jr, encoding='utf8')) if os.path.exists(_jr) else {}
check('설계서 결과 JSON: 만들지 못하면 ok=false와 까닭', rc != 0 and _r.get('ok') is False and any('없는 부품' in m for m in _r.get('messages', [])), f'{rc} {_r}')
_sj2, _jr = os.path.join(tmp, 'spec_letter2.hwpx'), os.path.join(tmp, 'spec_letter2.result.json')
o, rc = run(T('build.py'), S('spec_letter.json'), _sj2, '--check', '--json-result', _jr)
_r = json.load(open(_jr, encoding='utf8')) if os.path.exists(_jr) else {}
_zs = lambda f: _zf.ZipFile(f).read('Contents/section0.xml')
check('설계서 결과 JSON(--fit 없이): 채움 없음, 어림 쪽수, 점검 수, 문서는 그대로', rc == 0 and _r.get('ok') is True and _r.get('fitted') is False
      and _r.get('pages_from') == 'estimate' and isinstance(_r.get('pages'), int) and _r.get('check') == {'must_fix': 0, 'to_review': _r['check']['to_review']}
      and _zs(_sj2) == _zs(sj) and not os.path.exists(_sj2 + '.fit.json'), f'{rc} {_r} {o[-200:]}')
msgs = [{'jsonrpc': '2.0', 'id': 1, 'method': 'initialize', 'params': {'protocolVersion': '2025-06-18'}}, {'jsonrpc': '2.0', 'method': 'notifications/initialized'},
        {'jsonrpc': '2.0', 'id': 2, 'method': 'tools/list'},
        {'jsonrpc': '2.0', 'id': 3, 'method': 'tools/call', 'params': {'name': 'build_document', 'arguments': {'spec': json.load(open(S('spec_letter.json'), encoding='utf8')),
                                                                                                               'out_path': os.path.join(tmp, 'mcp', 'letter.hwpx')}}}]
r_ = utf8io.run([sys.executable, T('mcp_server.py')], input='\n'.join(json.dumps(m, ensure_ascii=False) for m in msgs) + '\n', timeout=300)
try:
    ans = {m['id']: m for m in (json.loads(l) for l in r_.stdout.strip().split('\n'))}
    ok = (ans[1]['result']['serverInfo']['name'] == 'hangeul-gosu' and len(ans[2]['result']['tools']) == 12 and not ans[3]['result']['isError']
          and os.path.exists(os.path.join(tmp, 'mcp', 'letter.hwpx')))
except Exception:
    ok = False
check('MCP 서버: 초기화, 도구 12개, build_document로 만들기', ok, (r_.stdout + r_.stderr)[-300:])

o, rc = run(T('extract.py'), os.path.join(tmp, 'plan.hwpx')); check('자료 읽기: hwpx 글 뽑기', '연구의 필요' in o and '한글초등학교' in o, o[:200])
pdf = os.path.join(tmp, 'scan.pdf'); _I.new('RGB', (600, 800), '#FFFFFF').save(pdf)
o, rc = run(T('extract.py'), pdf, '--no-ocr'); check('자료 읽기: 글 없는 PDF(스캔본)를 알림', '글이 없는 PDF' in o, o[:200])

# 여러 형식 읽기: 오피스 파일은 최소 짜임을 손으로 만든다(시험에 python-docx 등이 필요 없게)
import zipfile as _zf
def _ooxml(path, parts):
    with _zf.ZipFile(path, 'w') as z:
        for n, x in parts.items():
            z.writestr(n, x)
_W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
_mc = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"'
fx = os.path.join(tmp, 'fx'); os.makedirs(fx, exist_ok=True)
_ooxml(os.path.join(fx, 'a.docx'), {'word/document.xml': f'<w:document {_W} {_mc}><w:body>'
    '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>운영 결과</w:t></w:r></w:p>'
    '<w:p><w:r><w:t xml:space="preserve">참여 학생 </w:t></w:r><w:r><w:t>380명</w:t></w:r><w:del><w:r><w:delText>지운 글</w:delText></w:r></w:del></w:p>'
    '<w:p><w:r><mc:AlternateContent><mc:Choice><w:t>글상자</w:t></mc:Choice><mc:Fallback><w:t>글상자</w:t></mc:Fallback></mc:AlternateContent></w:r></w:p>'
    '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>구분</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>11월</w:t></w:r></w:p></w:tc></w:tr>'
    '<w:tr><w:tc><w:p><w:r><w:t>대출</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>3,180</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>',
    'word/styles.xml': f'<w:styles {_W}><w:style w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>'})
o, rc = run(T('extract.py'), os.path.join(fx, 'a.docx'))
check('자료 읽기: docx 제목·문단·표', '# 운영 결과' in o and '참여 학생 380명' in o and '▦ 대출 | 3,180' in o, o[:300])
check('자료 읽기: docx 지운 글·대체 내용은 빼고 한 번만', '지운 글' not in o and o.count('글상자') == 1, o[:300])
_S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
_ooxml(os.path.join(fx, 'b.xlsx'), {
    'xl/workbook.xml': f'<workbook {_S}><sheets><sheet name="1학기" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': f'<sst {_S}><si><t>학년</t></si><si><r><t>비율</t></r></si></sst>',
    'xl/styles.xml': f'<styleSheet {_S}><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0"/></numFmts><cellXfs count="5"><xf numFmtId="0"/><xf numFmtId="9"/><xf numFmtId="164"/><xf numFmtId="14"/><xf numFmtId="2"/></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml': f'<worksheet {_S}><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'
        '<row r="2"><c r="A2"><v>3</v></c><c r="B2" s="1"><v>0.384</v></c><c r="C2" s="2"><v>4560</v></c><c r="D2" s="3"><v>46447</v></c><c r="E2" s="4"><v>3.7333333</v></c><c r="F2"><f>B2*2</f></c></row></sheetData></worksheet>'})
o, rc = run(T('extract.py'), os.path.join(fx, 'b.xlsx'))
check('자료 읽기: xlsx 수치를 엑셀 표시대로(%, 쉼표, 날짜, 소수)', '▦ 3 | 38% | 4,560 | 2027. 3. 1. | 3.73' in o and '계산값이 저장되지 않은 수식 1칸' in o, o[:400])
o, rc = run(T('extract.py'), os.path.join(fx, 'b.xlsx'), '--raw', '--json')
try:
    _rows = json.loads(o)['tables'][0]['rows']
except Exception:
    _rows = []
check('자료 읽기: xlsx --json --raw는 저장된 값 그대로', _rows[:2] == [['학년', '비율', '', '', ''], ['3', '0.384', '4560', '46447', '3.7333333']], o[:300])
o, rc = run(T('extract.py'), os.path.join(fx, 'b.xlsx'), '--range', 'B1:C2')
check('자료 읽기: 필요한 범위만(--range)', '(행 2, 열 2)' in o and '▦ 38% | 4,560' in o and '학년' not in o, o[:300])
sys.path.insert(0, os.path.join(ROOT, 'tools'))
from extract import table as _table
check('자료 읽기: 파이썬 table()로 행 받기', _table(os.path.join(fx, 'b.xlsx'), rng='A2:C2') == [['3', '38%', '4,560']], str(_table(os.path.join(fx, 'b.xlsx'))))
from extract import data as _data, num as _num
open(os.path.join(fx, 'm.csv'), 'w', encoding='utf8').write('월,2026학년도\n3월,230\n4월,290\n합계,520\n')
_d = _data(os.path.join(fx, 'm.csv')).where(lambda r: r[0] != '합계')
check('자료 쓰기: 수치 뽑기·합계·변화(data)', _d.labels == ['3월', '4월'] and _d.nums('2026') == [230.0, 290.0] and _d.total(1) == 520 and round(_d.change(1)[1], 1) == 26.1
      and _num('4,560') == 4560 and _num('38%') == 38 and _num('-') is None, str(_d.rows))
_sp = os.path.join(fx, 'spec_data.json')
json.dump({'preset': 'refined', 'blocks': [['section', 1, '자료로 만들기'],
    ['table', None, {'$data': 'm.csv', 'get': 'header'}, {'$data': 'm.csv', 'get': 'body', 'skip': ['합계']}, {'unit': '권'}],
    ['linechart', {'$data': 'm.csv', 'get': 'labels', 'skip': ['합계']}, [{'$data': 'm.csv', 'get': 'nums', 'col': '2026학년도', 'skip': ['합계']}]],
    ['bars', {'$data': 'm.csv', 'get': 'pairs', 'col': 1, 'skip': ['합계']}, {'unit': '권'}]]}, open(_sp, 'w', encoding='utf8'), ensure_ascii=False)
o, rc = run(T('build.py'), _sp, os.path.join(fx, 'data.hwpx'))
o2, _ = run(T('dumptext.py'), os.path.join(fx, 'data.hwpx'))
check('자료 쓰기: JSON 설계서의 $data로 표·그래프·막대', rc == 0 and '▦ 4월 | 290' in o2 and '합계' not in o2 and '290권' in o2, (o + o2)[-400:])
_P = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
_ooxml(os.path.join(fx, 'c.pptx'), {
    'ppt/presentation.xml': f'<p:presentation {_P}><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst></p:presentation>',
    'ppt/_rels/presentation.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Type="x" Target="slides/slide1.xml"/></Relationships>',
    'ppt/slides/slide1.xml': f'<p:sld {_P}><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>연구 개요</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>'})
o, rc = run(T('extract.py'), os.path.join(fx, 'c.pptx'))
check('자료 읽기: pptx 슬라이드 글', '슬라이드 1' in o and '연구 개요' in o, o[:200])
open(os.path.join(fx, 'd.csv'), 'wb').write('학년,학생 수\n3학년,95\n'.encode('cp949'))
o, rc = run(T('extract.py'), os.path.join(fx, 'd.csv'))
check('자료 읽기: 한국어 엑셀 csv(CP949)', '▦ 3학년 | 95' in o, o[:200])
open(os.path.join(fx, 'e.html'), 'w', encoding='utf8').write('<html><head><title>안내</title><script>var x</script></head><body><h2>행사</h2><table><tr><td>장소</td><td>강당</td></tr></table></body></html>')
o, rc = run(T('extract.py'), os.path.join(fx, 'e.html'))
check('자료 읽기: html 제목·표, 스크립트 뺌', '## 행사' in o and '▦ 장소 | 강당' in o and 'var x' not in o, o[:200])
open(os.path.join(fx, 'f.rtf'), 'wb').write(b"{\\rtf1\\ansi\\ansicpg949{\\fonttbl{\\f0 Batang;}}\\f0 \\'c7\\'d1\\'b1\\'db \\u54620?\\u44544?\\par}")
o, rc = run(T('extract.py'), os.path.join(fx, 'f.rtf'))
check('자료 읽기: rtf 한국어(CP949·유니코드)', o.strip() == '한글 한글', repr(o[:100]))
_gz = os.path.join(fx, 'g.zip')
with _zf.ZipFile(_gz, 'w') as z:
    z.writestr('AAAAAAAAA.md', '# 첨부 글')
_b = open(_gz, 'rb').read().replace(b'AAAAAAAAA.md', '공문 첨부.md'.encode('cp949'))      # 윈도 압축처럼 이름을 CP949로
open(_gz, 'wb').write(_b)
o, rc = run(T('extract.py'), _gz)
check('자료 읽기: 압축 안 파일과 한국어 이름', '# 첨부 글' in o, o[:200])
_gj = os.path.join(fx, 'h.jpg'); _ex = _I.Exif(); _ex[0x8825] = {1: 'N', 2: (37.0, 18.0, 0.0), 3: 'E', 4: (126.0, 50.0, 0.0)}
_I.new('RGB', (64, 48), '#88AA99').save(_gj, exif=_ex.tobytes())
o, rc = run(T('extract.py'), _gj, '--no-ocr')
check('자료 읽기: 그림 크기와 찍은 곳 정보', '찍은 곳(GPS) 정보가 남아 있음' in o and '64×48' in o, o[:300])
open(os.path.join(fx, 'x.cell'), 'wb').write(b'\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1' + bytes(504))
o, rc = run(T('extract.py'), os.path.join(fx, 'x.cell'))
check('자료 읽기: 한셀 파일은 xlsx로 저장하라고 안내', 'xlsx' in o and '한셀' in o, o[:200])

# 사진 정보 지우기: 엔진으로 넣은 사진, HWPX 안의 사진
sys.path.insert(0, os.path.join(ROOT, 'engine'))
from gosu import Book as _Book
_bk = _Book('formal'); _bk.photo(_gj, 40); _ph = os.path.join(tmp, 'photo.hwpx'); _bk.save(_ph)
o, rc = run(T('check_privacy.py'), _ph)
check('사진 정보: 엔진으로 넣으면 찍은 곳 정보가 지워짐', '찍은 곳(GPS)' not in o, o[-300:])
_raw = os.path.join(tmp, 'photo_raw.hwpx')
with _zf.ZipFile(_ph) as zi, _zf.ZipFile(_raw, 'w') as zo:
    for it in zi.infolist():
        data = open(_gj, 'rb').read() if it.filename.startswith('BinData/') else zi.read(it.filename)      # 한글에서 사진을 그대로 넣은 것처럼
        zo.writestr(it, data)
o, rc = run(T('check_privacy.py'), _raw)
check('사진 정보: 한글에서 넣은 사진의 찍은 곳 정보를 살펴볼 것으로', '찍은 곳(GPS) 정보가 남은 사진' in o and rc == 0, o[-300:])
_clean = os.path.join(tmp, 'photo_clean.hwpx')
o, rc = run(T('strip_exif.py'), _raw, _clean)
o2, rc2 = run(T('check_privacy.py'), _clean)
check('사진 정보: strip_exif로 지운 사본(화질 그대로)', '개에서 사진 정보를 지웠습니다' in o and not o.startswith('0') and '찍은 곳(GPS)' not in o2 and _zf.ZipFile(_clean).namelist()[0] == 'mimetype', o + o2[-200:])

print('4. 확정 문구, 전후 목록, 인용, 양식 채우기')
rep = os.path.join(tmp, 'report.hwpx')
txt, _ = run(T('dumptext.py'), rep)
para = next(l for l in txt.split('\n') if l.startswith('3~6학년에게 3월과 12월에'))
lock = os.path.join(tmp, 'locked.txt'); open(lock, 'w', encoding='utf8').write(para + '\n')
o, rc = run(T('check_locked.py'), rep, lock); check('확정 문구가 그대로면 통과', rc == 0, o[-200:])
alt = os.path.join(tmp, 'altered.txt'); open(alt, 'w', encoding='utf8').write(txt.replace('같은 다섯 문항(5점 척도)을 물었다', '같은 다섯 질문(5점 척도)을 물었다'))
o, rc = run(T('check_locked.py'), alt, lock); check('확정 문구가 바뀌면 잡음', rc == 1 and '바뀐 것 1' in o, o[-200:])
base = os.path.join(tmp, 'base.txt'); open(base, 'w', encoding='utf8').write(txt)
o, rc = run(T('difftext.py'), base, alt); check('전후 목록: 바뀐 문단 1', '바뀐 문단 1 · 새 문단 0 · 없어진 문단 0' in o, o[:200])
o, rc = run(T('check_refs.py'), rep); check('인용: 참고문헌 2건, 확인 표시 0(견본에는 확인 표시를 남기지 않는다)', '참고문헌 2건' in o and last_num(o, '확인 표시') == 0, o[-200:])
o, rc = run(T('fill_form.py'), os.path.join(tmp, 'form.hwpx'), os.path.join(tmp, 'form_filled.hwpx'), S('form_data.json'))
check('양식 채우기: 못 찾음 0', rc == 0 and '못 찾음 0종' in o, o[-200:])
o, rc = run(T('lint_hwpx.py'), os.path.join(tmp, 'form_filled.hwpx')); check('채운 양식의 구조', o.endswith('OK'), o[-200:])
ft, _ = run(T('dumptext.py'), os.path.join(tmp, 'form_filled.hwpx'))
check('양식 채우기: 제목 아래 두 문단, 예산표 줄 늘리기(빈 줄 2 → 3)·합계, 색 글씨 안내문 지움',
      '3월에 학급 문고를 정비한다.' in ft and '4월부터 아침 함께 읽기를' in ft and '운영비 | 협의회 다과 | 240,000' in ft and '2,000,000' in ft and '※ 운영 계획을' not in ft, ft[-600:])
import zipfile as _zf
_sx = _zf.ZipFile(os.path.join(tmp, 'form_filled.hwpx')).read('Contents/section0.xml').decode()
_i = _sx.index('행정실')
check('글 바꾸기: 글자 모양이 다른 조각을 지킴(굵은 조각 + 보통 조각)', _sx.count('<hp:run', _sx.rfind('<hp:p ', 0, _i), _sx.index('</hp:p>', _i)) >= 2 and '000-0000)' in _sx, _sx[_i - 200:_i + 200])
o, rc = run(T('fill_form.py'), os.path.join(tmp, 'form.hwpx'), '--map')
check('양식 자리 찾기: 이름 칸·빈 줄 표·합계·제목 문단·안내문', all(k in o for k in ('학교명 → cells', '항목|산출 근거|금액(원) → rows', '합계 → total', '1. 운영 계획 → after', 'drop_guides')), o[:600])
fx = os.path.join(tmp, 'fixed.hwpx')
o, rc = run(T('fill_form.py'), os.path.join(tmp, 'form_filled.hwpx'), fx, '--replace', '정착하도록', '자리 잡도록')
o2, _ = run(T('difftext.py'), os.path.join(tmp, 'form_filled.hwpx'), fx)
check('있는 문서 고치기(--replace): 바뀐 문단 1', rc == 0 and '바뀐 문단 1 · 새 문단 0 · 없어진 문단 0' in o2, o2[:300])
ref = os.path.join(tmp, 'memo.hwpx') if os.path.exists(os.path.join(tmp, 'memo.hwpx')) else rep
cf = os.path.join(tmp, 'like.txt')
open(cf, 'w', encoding='utf8').write('# 시험 결과 보고\nⅠ. 개요\n□ (목적) 시험\nㅇ 세부 내용\n| 구분 | 인원 |\n| 1학년 | 20 |\n| 계 | 20 |\n')
lk = os.path.join(tmp, 'like.hwpx')
o, rc = run(T('like.py'), rep, cf, lk)
o3, _ = run(T('lint_hwpx.py'), lk)
lt, _ = run(T('dumptext.py'), lk)
check('예시 문서 모양 따르기(like.py): 새 글만 남고 구조 OK', rc == 0 and o3.endswith('OK') and '(목적) 시험' in lt and '독서' not in lt, (o + o3 + lt)[-500:])
# HWP 양식: python-hwpx가 있으면 HWP로 저장한 양식을 그대로 채운다
_hw = utf8io.run([sys.executable, '-c', 'import sys; sys.path=[p for p in sys.path if p not in ("", ".")]; from hwpx.document import HwpxDocument as D; d=D.open(sys.argv[1]); d.save(sys.argv[2])',
                 os.path.join(tmp, 'form.hwpx'), os.path.join(tmp, 'form5.hwp')], cwd='/')
if _hw.returncode == 0 and os.path.exists(os.path.join(tmp, 'form5.hwp')):
    o, rc = run(T('fill_form.py'), os.path.join(tmp, 'form5.hwp'), os.path.join(tmp, 'form5_filled.hwp'), S('form_data.json'))
    ft5, _ = run(T('dumptext.py'), os.path.join(tmp, 'form5_filled.hwpx'))
    check('HWP 양식도 그대로 채움(HWPX로 바꿔 채우고 HWPX로 저장)', rc == 0 and '3월에 학급 문고를 정비한다.' in ft5, (o + ft5)[-400:])
else:
    print('  건너뜀  HWP 양식 채우기(python-hwpx 없음)')
# 렌더러 없이 쪽 채우기: 장마다 나눈 쪽이 많이 비면 이어 쓴다
fb = os.path.join(tmp, 'flow_build.py')
open(fb, 'w', encoding='utf8').write(
    "import sys; sys.path.insert(0, %r)\nfrom gosu import Book\nb = Book(preset='casual')\n"
    "for n in range(1, 5):\n    b.page(n); b.chapter(str(n), f'장 {n}')\n    b.bullets([f'안내 항목 {i}: 방학 동안 지킬 약속을 적은 줄입니다.' for i in range(6)])\n"
    "    b.table([40, 140], ['구분', '내용'], [[f'항목 {i}', '운영 일정과 장소'] for i in range(4)])\nb.save(sys.argv[1])\n" % os.path.join(ROOT, 'engine'))
o, rc = run(T('flowfit.py'), fb, os.path.join(tmp, 'flow.hwpx'))
o2, _ = run(T('estimate.py'), os.path.join(tmp, 'flow.hwpx'))
check('렌더러 없이 쪽 채우기(flowfit): 많이 빈 쪽이 남지 않음', rc == 0 and '이어 쓴 쪽' in o and '많이 빔' not in o2 and '아래가 빔' not in o2, (o + o2)[-400:])
# 3.6.1에서 고친 것이 되돌아오지 않게: 묶음 빈칸 뒤 글도 쪽 어림에 넣는다, 차례 없는 표지, 장 한 줄 요약은 한 번만, 절 번호 칸 대비
sys.path.insert(0, os.path.join(ROOT, 'engine')); sys.path.insert(0, os.path.join(ROOT, 'tools'))
from gosu import Book as _B361
import estimate as _est361, zipfile as _zf361
_long = '축제는 옛도심 골목 1.2km 구간에서 열리고 거리 공연과 야간 장터, 골목 조명 전시, 시민 참여 무대가 함께 열린다. ' * 3
_hs = []
for _txt in ('2027. 5. 14.(금)부터 ' + _long, '오는 금요일부터 ' + _long):      # 앞 문단은 날짜를 묶음 빈칸으로 묶는다
    _b = _B361(preset='formal'); _b.page(1); _b.para(_txt); _f = os.path.join(tmp, f'est{len(_hs)}.hwpx'); _b.save(_f)
    _hs.append(_est361.estimate(_f)[1][0])
check('쪽 어림: 묶음 빈칸(날짜) 뒤 글까지 센다', _hs[0] > _hs[1] * 0.9, str(_hs))
_h2 = []
for _txt in ('가' * 28, '가' * 28 + '↵' + '나' * 28):      # 줄 바꿈은 줄 하나로만 센다(두 번 세지 않는다)
    _b = _B361(preset='formal'); _b.page(1); _b.para(_txt); _f = os.path.join(tmp, f'lb{len(_h2)}.hwpx'); _b.save(_f)
    _h2.append(_est361.estimate(_f)[1][0])
check('쪽 어림: 줄 바꿈 문단을 두 번 세지 않는다', _h2[1] < _h2[0] * 2.3, str(_h2))
_b = _B361(preset='formal'); _b.cover('2027 사업 계획서', org='한글시'); _b.page(1); _b.chapter('Ⅰ', '개요', lede='세사업을한업체에이어붙인다'); _b.section('1', '추진 방향')
_b.para('본문'); _f = os.path.join(tmp, 'cover361.hwpx'); _b.save(_f)
_x = _zf361.ZipFile(_f).read('Contents/section0.xml').decode('utf8')
check('차례 없는 표지를 표지로 본다(많이 빔으로 치지 않음)', _est361.estimate(_f)[2][0] == '표지', str(_est361.estimate(_f)[2]))
check('장 한 줄 요약은 한 번만 찍힌다(격식형 띠 장 제목)', _x.count('세사업을한업체에이어붙인다') == 1)
o, rc = run(T('check_print.py'), _f)
check('격식형 절 번호 칸: 흰 글자 대비 고칠 것 0', '대비 고칠 것 0' in o, o[-300:])
cfg = os.path.join(tmp, 'doc.json')
json.dump({'max_pages': 10, 'locked': 'locked.txt', 'required': ['운영 개요', '참고문헌'], 'criteria': [{'name': '결과 분석', 'find': ['운영 결과', '결론과 다음 해 계획']},
                                                                                              {'name': '없는 기준', 'find': ['국제 교류']}]},
          open(cfg, 'w', encoding='utf8'), ensure_ascii=False)
o, rc = run(T('check_all.py'), rep, cfg, '--no-render')
check('한 번에 점검: 고칠 것 0, 빠진 심사 기준 1', '고칠 것 0' in o and '대응이 빈 기준: 없는 기준' in o, o[-400:])

print('4-2. 다른 쪽 그리기 명령(GOSU_RENDER_CMD)')
_fake = os.path.join(tmp, 'fake_render.py')      # 크롬 없이 쪽 그림(SVG)만 내는 명령의 흉내: 'pages N'을 찍고 r00.svg …를 쓴다
open(_fake, 'w', encoding='utf8').write(
    'import sys, os\nos.makedirs(sys.argv[2], exist_ok=True)\n'
    'for i in range(2):\n'
    '    open(os.path.join(sys.argv[2], "r%02d.svg" % i), "w", encoding="utf8").write(\'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="283">'
    '<rect x="20" y="20" width="160" height="40" fill="#2C4A6E"/></svg>\')\n'
    'print("pages", 2)\n')
_cmd = json.dumps([sys.executable, _fake])
_rd = os.path.join(tmp, 'ext r')      # 빈칸이 든 경로도 셸 없이 넘긴다
o, rc = run(T('render.py'), files[0], _rd, env={'GOSU_RENDER_CMD': _cmd, 'PNG': '1'})
check('다른 명령으로 쪽 그림: pages 2, r00.svg·r01.svg와 PNG', rc == 0 and 'pages 2' in o and all(os.path.exists(os.path.join(_rd, f'r0{i}.{e}')) for i in (0, 1) for e in ('svg', 'png')),
      f'{rc} {o[-300:]}')
o, rc = run(T('render.py'), files[0], os.path.join(tmp, 'ext_bad'), env={'GOSU_RENDER_CMD': '[나쁜 JSON'})
check('GOSU_RENDER_CMD가 JSON 배열이 아니면 알리고 멈춤', rc != 0 and 'GOSU_RENDER_CMD' in o and 'Traceback' not in o, f'{rc} {o[-300:]}')
_envchk = os.path.join(tmp, 'env_render.py')      # 객체 꼴: env가 그 명령에 닿는지 본다. 앞에 빈 줄을 찍는다(Windows의 Electron처럼)
open(_envchk, 'w', encoding='utf8').write(
    'import sys, os\nos.makedirs(sys.argv[2], exist_ok=True)\n'
    'if os.environ.get("GOSU_T_ENV") != "ok": sys.exit(5)\n'
    'open(os.path.join(sys.argv[2], "r00.svg"), "w", encoding="utf8").write(\'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>\')\n'
    'sys.stdout.write("\\r\\n\\npages 1\\r\\n")\n')
o, rc = run(T('render.py'), files[0], os.path.join(tmp, 'ext_env'), env={'GOSU_RENDER_CMD': json.dumps({'cmd': [sys.executable, _envchk], 'env': {'GOSU_T_ENV': 'ok'}})})
check('객체 꼴 {"cmd", "env"}: env가 그 명령에 닿고, 빈 줄 뒤의 pages 1을 읽음', rc == 0 and 'pages 1' in o, f'{rc} {o[-300:]}')
o, rc = run(T('render.py'), files[0], os.path.join(tmp, 'ext_noenv'), env={'GOSU_RENDER_CMD': json.dumps([sys.executable, _envchk])})
check('env를 주지 않으면 그 명령에 닿지 않음(배열 꼴)', rc != 0 and '쪽 그림을 만들지 못했습니다' in o, f'{rc} {o[-300:]}')
for _why, _bad in (('cmd가 빔', {'cmd': []}), ('env 값이 문자열이 아님', {'cmd': [sys.executable, _envchk], 'env': {'GOSU_T_ENV': 1}}),
                   ('cmd 없음', {'env': {'A': 'b'}}), ('cmd가 배열이 아님', {'cmd': 'python', 'env': {}})):
    o, rc = run(T('render.py'), files[0], os.path.join(tmp, 'ext_badobj'), env={'GOSU_RENDER_CMD': json.dumps(_bad)})
    check(f'나쁜 객체 꼴({_why})이면 알리고 멈춤', rc != 0 and '쪽 그림을 만들지 못했습니다' in o and 'Traceback' not in o, f'{rc} {o[-300:]}')
_failcmd = json.dumps([sys.executable, '-c', 'import sys; sys.exit(3)'])
o, rc = run(T('render.py'), files[0], os.path.join(tmp, 'ext_fail'), env={'GOSU_RENDER_CMD': _failcmd})
check('다른 명령이 실패하면 알리고 멈춤', rc != 0 and '쪽 그림' in o and 'Traceback' not in o, f'{rc} {o[-300:]}')
_af = os.path.join(tmp, 'nofit', 'paged.hwpx')
o, rc = run(T('autofit.py'), S('make_paged.py'), _af, '--tails', env={'GOSU_RENDER_CMD': _failcmd})
check('렌더러가 실패해도 쪽 채움만 건너뛰고 문서는 만듦(autofit)', rc == 0 and os.path.exists(_af) and '쪽 채움을 건너' in o and 'Traceback' not in o, f'{rc} {o[-300:]}')
_sf, _jr = os.path.join(tmp, 'nofit', 'spec.hwpx'), os.path.join(tmp, 'nofit', 'spec.result.json')
o, rc = run(T('build.py'), S('spec_letter.json'), _sf, '--fit', '--json-result', _jr, env={'GOSU_RENDER_CMD': _failcmd})
_r = json.load(open(_jr, encoding='utf8')) if os.path.exists(_jr) else {}
check('설계서 --fit: 렌더러가 실패해도 문서는 채움 없이 만들고 0으로 끝남(fitted=false)', rc == 0 and os.path.exists(_sf) and _r.get('fitted') is False
      and _r.get('pages_from') == 'estimate' and any('쪽 채움을 건너' in m for m in _r.get('messages', [])) and 'Traceback' not in o
      and _zs(_sf) == _zs(sj) and not glob.glob(os.path.join(tmp, 'nofit', 'spec_*')), f'{rc} {_r} {o[-300:]}')
_np_spec = os.path.join(tmp, 'nopage_spec.json')      # 쪽 표지 없는 설계서: 쪽 채움은 건너뛰고 꼬리 줄만 본다(가짜 렌더러의 쪽 그림에는 글이 없다)
json.dump({'preset': 'refined', 'blocks': [['chapter', '01', '시험 장'], ['para', '쪽 표지가 없는 설계서도 그려 보고 쪽수를 알린다.']]}, open(_np_spec, 'w', encoding='utf8'), ensure_ascii=False)
_sf, _jr = os.path.join(tmp, 'fakefit', 'spec.hwpx'), os.path.join(tmp, 'fakefit', 'spec.result.json')
os.makedirs(os.path.dirname(_sf), exist_ok=True)
o, rc = run(T('build.py'), _np_spec, _sf, '--fit', '--json-result', _jr, env={'GOSU_RENDER_CMD': _cmd})
_r = json.load(open(_jr, encoding='utf8')) if os.path.exists(_jr) else {}
check('설계서 --fit: 렌더러 쪽수(pages 2, renderer)를 알리고, 쪽 표지가 없으면 쪽 채움만 건너뜀', rc == 0 and _r.get('fitted') is True and _r.get('pages') == 2
      and _r.get('pages_from') == 'renderer' and any('쪽 표지' in m for m in _r.get('messages', [])) and not glob.glob(os.path.join(tmp, 'fakefit', 'spec_*')),
      f'{rc} {_r} {o[-300:]}')
_pp = os.path.join(tmp, 'nofit', 'preview.pdf')
o, rc = run(T('preview_pdf.py'), files[0], _pp, env={'GOSU_RENDER_CMD': _cmd})
check('다른 명령의 쪽 그림으로 미리 보기 PDF', rc == 0 and os.path.exists(_pp), f'{rc} {o[-300:]}')

sys.path.insert(0, T()); import make_bundle as _mb
_bf = _mb.files()
check('배포 묶음: SKILL.md 있음, 플러그인 설정·README 그림 없음(Claude 앱이 받는 꼴)', 'SKILL.md' in _bf and not any(f.startswith(('.claude-plugin/', 'docs/images/')) for f in _bf),
      ', '.join(f for f in _bf if f.startswith(('.claude-plugin/', 'docs/images/')))[:200])

try:
    import cmarkgfm   # 있을 때만: GitHub에서 물결표(~) 두 개가 한 문단에 있으면 그 사이가 취소선이 된다
    _md = [f for f in _bf if f.endswith('.md') and '<del>' in cmarkgfm.github_flavored_markdown_to_html(open(os.path.join(ROOT, f), encoding='utf8').read())]
    check('설명 문서(md): 물결표가 취소선으로 바뀌는 곳 없음(범위는 \\~)', not _md, ', '.join(_md))
except ImportError:
    pass

print('4-3. 학습지(활동지·형성평가지)')
from lxml import etree as _et
_NS = {'hp': 'http://www.hancom.co.kr/hwpml/2011/paragraph', 'hh': 'http://www.hancom.co.kr/hwpml/2011/head', 'hc': 'http://www.hancom.co.kr/hwpml/2011/core'}


def _school(path):
    """(본문 나무, 테두리 번호 → {변: (종류, 굵기), fill: 바탕색})"""
    z = _zf.ZipFile(path)
    sec, hd = _et.fromstring(z.read('Contents/section0.xml')), _et.fromstring(z.read('Contents/header.xml'))
    bfs = {}
    for b in hd.iterfind('.//hh:borderFill', _NS):
        e = {s: (b.find('hh:' + s + 'Border', _NS).get('type'), b.find('hh:' + s + 'Border', _NS).get('width')) for s in ('left', 'right', 'top', 'bottom')}
        w = b.find('.//hc:winBrush', _NS)
        e['fill'] = w.get('faceColor') if w is not None else None
        bfs[b.get('id')] = e
    return sec, bfs


def _areas(sec, bfs):
    """쓰는 자리: 칸이 하나뿐인 열의 빈 표. 모두 바탕 없이 위아래 굵은 선(0.5mm)만 있으면 그 수를, 아니면 -1."""
    n = 0
    for t in sec.iter('{%s}tbl' % _NS['hp']):
        tcs = t.findall('.//hp:tc', _NS)
        if t.get('colCnt') != '1' or any(''.join(x.itertext()).strip() for x in tcs):
            continue
        a, z_ = bfs[tcs[0].get('borderFillIDRef')], bfs[tcs[-1].get('borderFillIDRef')]
        ok = all(bfs[c.get('borderFillIDRef')]['fill'] is None and bfs[c.get('borderFillIDRef')]['left'][0] == 'NONE' and c.get('header') == '0' for c in tcs)
        if not (ok and a['top'] == ('SOLID', '0.5 mm') and z_['bottom'] == ('SOLID', '0.5 mm')):
            return -1
        n += 1
    return n


def _answer_boxes(sec):
    """옅은 답 칸: 두 열 표의 첫 칸이 '답'인 것의 수."""
    n = 0
    for t in sec.iter('{%s}tbl' % _NS['hp']):
        tcs = t.findall('.//hp:tc', _NS)
        if t.get('colCnt') == '2' and tcs and ''.join(tcs[0].itertext()).strip() == '답':
            n += 1
    return n


_sch = {}
for name, script in (('worksheet', 'make_worksheet.py'), ('formative', 'make_formative.py')):
    out = os.path.join(tmp, f'{name}.hwpx')
    o, rc = run(S(script), out)
    check(f'학습지 견본 {script}', rc == 0 and os.path.exists(out), o[-300:])
    if rc:
        continue
    _sch[name] = out
    o, rc = run(T('lint_hwpx.py'), out); check(f'학습지 구조 {name}.hwpx', o.endswith('OK'), o[-300:])
    o, rc = run(T('check_design.py'), out); check(f'학습지 디자인 {name}.hwpx', rc == 0 and last_num(o, '고칠 것') == 0, o[-300:])
    o, rc = run(T('build.py'), S(f'spec_{name}.json'), os.path.join(tmp, f'spec_{name}.hwpx'), '--check')
    check(f'학습지 JSON 설계서 spec_{name}.json: 만들고 점검(고칠 것 0, 쪽 어림이 활동 쪽 아래 빈 곳을 탓하지 않음)', rc == 0 and '고칠 것 0' in o, o[-400:])
if 'formative' in _sch:
    _sec, _bfs = _school(_sch['formative'])
    _ps = [p for p in _sec.iter('{%s}p' % _NS['hp'])]
    _txt = lambda p: ''.join(t.text or '' for t in p.iterfind('hp:run/hp:t', _NS))
    _ch = [p for p in _ps if _txt(p)[:1] and _txt(p)[:1] in '①②③④⑤']
    check('형성평가: 선택지는 한 줄에 하나(문단 25개, 문단 안 줄 바꿈 없음)', len(_ch) == 25 and not any(p.find('.//hp:lineBreak', _NS) is not None for p in _ch), str(len(_ch)))
    _cp = _sec.find('.//hp:colPr[@colCount="2"]', _NS)
    check('형성평가: 두 단, 사이 세로선', _cp is not None and _cp.find('hp:colLine', _NS) is not None)
    check('형성평가: 답 칸 5개가 왼쪽 「답」 칸이 붙은 옅은 답 칸',_answer_boxes(_sec) == 5, str(_answer_boxes(_sec)))
    _kp = [p for p in _ps if p.get('pageBreak') == '1']
    check('형성평가: 정답 및 해설은 새 쪽, 한 단', len(_kp) == 1 and '정답 및 해설' in _txt(_kp[0]) and _kp[0].find('.//hp:colPr[@colCount="1"]', _NS) is not None)
if 'worksheet' in _sch:
    _sec, _bfs = _school(_sch['worksheet'])
    _kp = [p for p in _sec.iter('{%s}p' % _NS['hp']) if p.get('pageBreak') == '1']
    check('활동지(옅은 꼴): 큰 활동을 새 쪽으로 넘기지 않고 이어 쓴다', len(_kp) == 0, str(len(_kp)))
    check('활동지: 쓰는 자리 7개가 위아래 굵은 선 칸', _areas(_sec, _bfs) == 7, str(_areas(_sec, _bfs)))
    _pn = _sec.find('.//hp:pageNum', _NS)
    check('활동지: 머리말과 숫자만 쓴 쪽 번호', _pn is not None and _pn.get('sideChar') == '' and _sec.find('.//hp:header', _NS) is not None)
_sw = os.path.join(tmp, 'spec_worksheet.hwpx')
if os.path.exists(_sw):      # 시 원문의 말줄임표(「새로운 길」)는 고칠 대상이 아니다. 엔진이 적어 둔 인용 줄을 빼고 본다
    o, rc = run(T('lint_style.py'), _sw, T('style_rules.json'), T('no_terms.json'), '--kind', 'letter')
    check('문장 점검: 옮겨 실은 시(원문의 말줄임표)는 빼고 본다', '옮겨 실은 시·지문' in o and '반드시 고침 0' in o, o[-300:])
# 새 견본 설계서: 사고 도식·생각 틀 활동지, 긴 지문 형성평가지
for name in ('worksheet_organizers', 'worksheet_routines', 'formative_passage', 'formative'):
    out = os.path.join(tmp, f'spec_{name}.hwpx')
    o, rc = run(T('build.py'), S(f'spec_{name}.json'), out, '--check')
    check(f'설계서 spec_{name}.json: 만들고 점검(고칠 것 0)', rc == 0 and '고칠 것 0' in o, o[-400:])
    if rc:
        continue
    _sec, _bfs = _school(out)
    _all = ''.join(_sec.itertext())
    if name == 'formative_passage':
        check('긴 지문 형성평가: <보기>·<조건> 상자, 출처 줄, 빠른 정답 표', '<보 기>' in _all and '<조 건>' in _all and '- 윤동주, 「서시」 -' in _all and _answer_boxes(_sec) == 3,
              str(_answer_boxes(_sec)))
    if name == 'formative':
        _ps = list(_sec.iter('{%s}p' % _NS['hp']))
        _txt = lambda p: ''.join(t.text or '' for t in p.iterfind('hp:run/hp:t', _NS))
        _rows = [t for t in _sec.iter('{%s}tbl' % _NS['hp']) if t.get('rowCnt') == '1' and t.get('colCnt') == '5'
                 and ''.join(t.itertext()).startswith('①')]
        check('형성평가: 짧은 선택지는 한 줄에 다섯(표 한 줄), 긴 선택지는 한 줄에 하나(내어쓰기)', len(_rows) >= 2
              and any(_txt(p).startswith('② 공기 중') for p in _ps), str(len(_rows)))
    if name == 'worksheet_routines':
        check('생각 틀 활동지: 틀 이름은 기능 이름(관찰·해석·질문, 전에는·이제는)', '관찰·해석·질문' in _all and '전에는·이제는' in _all)
o, rc = run(T('build.py'), '--parts')
check('부품 목록에 학습지 부품', all(f'\n{n}(' in '\n' + o for n in ('sheet_head', 'goal', 'step_head', 'step_band', 'mini_head', 'tag_box', 'poem', 'rule_table',
                                                                     'write_area', 'question', 'self_check', 'key_title', 'answer_key',
                                                                     'sheet_card', 'instruction', 'bogi', 'passage', 'answer_grid', 'work_table', 'ask_table',
                                                                     'label_rows', 'thinking_frame', 'compare_grid', 'flow_blank', 'cause_effect', 'concept_frame',
                                                                     'claim_frame', 'tug_frame', 'venn_blank', 'idea_web', 'viewpoints')), o[:200])

# 꼬리 줄 점검(tails.py): 표지 없는 한두 쪽 문서는 1쪽도 본다(전에는 1쪽을 늘 표지로 여겨 건너뛰었다). 렌더러 없이 합성한 쪽 그림으로
def _tail_svg(d):
    os.makedirs(d, exist_ok=True)
    t = lambda x, y, ch: f'<text x="{x}" y="{y}" font-size="18">{ch}</text>'
    a = ''.join(t(100 + 18 * i, 200, c) for i, c in enumerate('동주민센터와지하철역열곳으로넓혀반납편의를높이고'))
    b = t(100, 230, '자') + t(136, 230, '함')
    open(os.path.join(d, 'r00.svg'), 'w', encoding='utf8').write('<svg xmlns="http://www.w3.org/2000/svg"><defs></defs>' + a + b + '</svg>')
_tn = os.path.join(tmp, 'tailnc.hwpx'); _tail_svg(_tn + '.render')
o1, _ = run(T('tails.py'), _tn + '.render', '3')
_tc = os.path.join(tmp, 'tailcv.hwpx'); _tail_svg(_tc + '.render')
json.dump({'cover': True}, open(_tc + '.heads.json', 'w', encoding='utf8'))
o2, _ = run(T('tails.py'), _tc + '.render', '3')
check('꼬리 줄: 표지 없는 문서는 1쪽도 보고, 표지는 건너뜀', 'tails 1' in o1 and 'tails 0' in o2, o1[-200:] + ' | ' + o2[-200:])

if '--render' in sys.argv:
    print('5. 렌더러')
    www = os.environ.get('RHWP_WWW', T('rhwp_www'))
    if not (os.environ.get('GOSU_RENDER_CMD') or os.path.exists(os.path.join(www, 'rhwp.js'))):
        check('렌더러 준비(bash tools/setup_renderer.sh)', False, 'rhwp.js 없음')
    else:
        o, rc = run(T('render.py'), files[0], os.path.join(tmp, 'r')); check('견본 그리기', bool(re.search(r'pages \d+', o)), o[-200:])
        o, rc = run(T('autofit.py'), S('make_paged.py'), os.path.join(tmp, 'fit', 'paged.hwpx'), '--tails')
        check('쪽 채움: 2쪽으로 끝남', bool(re.findall(r'쪽수 2\(넓힌 판 2\)', o)) and '?' not in o.split('\n')[-2], o[-300:])
        o, rc = run(T('autofit.py'), S('make_report.py'), os.path.join(tmp, 'fit', 'report.hwpx'))
        o, rc = run(T('toc.py'), S('make_report.py'), os.path.join(tmp, 'fit', 'report.hwpx'))
        check('차례 쪽 번호: 01장 1쪽, 02장 2쪽', bool(re.search(r'01\. 운영 요약\s+1\b', o)) and bool(re.search(r'02\. 운영 실적\s+2\b', o)), o[-400:])
        o, rc = run(T('render.py'), os.path.join(tmp, 'plan.hwpx'), os.path.join(tmp, 'rp')); check('계획서 견본: 표지·차례 + 10쪽 = 12쪽', 'pages 12' in o, o[-200:])
        o, rc = run(T('render.py'), os.path.join(tmp, 'news.hwpx'), os.path.join(tmp, 'rn')); check('소식지 견본: 두 단으로 2쪽(빈 쪽 없음)', 'pages 2' in o, o[-200:])
        o, rc = run(T('autofit.py'), S('make_letter.py'), os.path.join(tmp, 'fit', 'letter.hwpx'))
        check('가정통신문 쪽 채움(늘림 자리): 1쪽으로 끝남', bool(re.findall(r'쪽수 1\(넓힌 판 1\)', o)) and '?' not in o.split('\n')[-2], o[-300:])
        _sf, _jr = os.path.join(tmp, 'fit', 'spec_letter.hwpx'), os.path.join(tmp, 'fit', 'spec_letter.result.json')
        o, rc = run(T('build.py'), S('spec_letter.json'), _sf, '--fit', '--check', '--json-result', _jr)
        _r = json.load(open(_jr, encoding='utf8')) if os.path.exists(_jr) else {}
        _fl = [l for l in o.split('\n') if re.match(r'\[\d+\] 쪽수', l)]
        check('설계서 --fit: 쪽을 채우고 렌더러로 센 쪽수를 알림(점검도 렌더러로)', rc == 0 and _r.get('fitted') is True and _r.get('pages_from') == 'renderer'
              and bool(_fl) and f'쪽수 {_r.get("pages")}(넓힌 판 {_r.get("pages")})' in _fl[-1] and '?' not in _fl[-1]
              and f'{_r.get("pages")}쪽' in o.split('쪽수(렌더러 기준)')[-1][:40] and (_r.get('check') or {}).get('must_fix') == 0, f'{rc} {_r} {o[-400:]}')
        rd = os.path.join(tmp, 'rb')
        o, rc = run(T('render.py'), os.path.join(tmp, 'fit', 'letter.hwpx'), rd, env={'PNG': '1'})
        o, rc = run(T('check_blank.py'), rd); check('빈 자리 점검이 돈다', '빈 자리 점검' in o, o[-200:])
        for name, n in (('worksheet', 3), ('formative', 2)):
            if name in _sch:
                o, rc = run(T('render.py'), _sch[name], os.path.join(tmp, 'r' + name)); check(f'학습지 견본 {name}: {n}쪽', f'pages {n}' in o, o[-200:])
        if 'worksheet' in _sch:      # 렌더러로 점검해도 활동 쪽 아래(쓰는 자리)를 '쪽 아래 빈 자리'로 탓하지 않는다
            o, rc = run(T('check_all.py'), _sch['worksheet'])
            # 옅은 꼴(기본)은 활동을 이어 쓰므로 '활동마다 새 쪽' 안내 대신 쪽 아래 빈 자리가 통과하는지 본다
            check('학습지 렌더러 점검: 활동 쪽 아래 빈 자리를 고칠 것으로 세지 않음', '고칠 것 0' in o and re.search(r'통과\s+쪽 아래 빈 자리', o) is not None, o[-500:])

shutil.rmtree(tmp, ignore_errors=True)
print(f'\n{sum(res)}/{len(res)} 통과' + ('' if all(res) else ' · 실패한 항목을 고친 뒤 다시 돌린다'))
sys.exit(0 if all(res) else 1)
