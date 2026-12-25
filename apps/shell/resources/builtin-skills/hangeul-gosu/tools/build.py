# -*- coding: utf-8 -*-
"""JSON 문서 설계서 → HWPX. 파이썬을 쓰지 않는 AI나 사람도 같은 엔진으로 문서를 만들게 한다.

    python3 tools/build.py spec.json out.hwpx            # 만들기
    python3 tools/build.py spec.json out.hwpx --check    # 만들고 바로 점검(tools/check_all.py --no-render)
    python3 tools/build.py spec.json out.hwpx --fit      # 렌더러로 쪽을 채우고 꼬리 줄을 정리한 뒤 실제 쪽수를 알린다(tools/autofit.py와 같은 일)
    python3 tools/build.py spec.json out.hwpx --fit --check --json-result out.result.json   # 결과를 JSON 파일로도(앱이 읽는 꼴)
    python3 tools/build.py --parts                        # 쓸 수 있는 부품과 인자 목록(docs/parts.md와 같다)

설계서 꼴(자세한 것은 docs/spec.md)
{
  "preset": "formal",                       # formal | refined | casual
  "running_head": "2027 ○○ 운영 계획서",
  "page_number": true,
  "images": "images",                        # 그림 자리 폴더(설계서 파일 기준 상대 경로)
  "art_direction": {"topic": "…", "audience": "…", "setting": "…", "mood": "…"},
  "blocks": [
    ["cover", {"title": "제목", "subtitle": "부제", "org": "기관", "date": "2026. 12."}],
    ["toc"],
    ["page", 1],
    ["chapter", "Ⅰ", "연구의 개요"],
    ["section", 1, "연구의 필요성"],
    ["para", "줄글. 확인 못 한 숫자는 [[확인: 출처]]처럼 적으면 빨간 표시가 된다."],
    {"type": "table", "cols": [40, 100, 40], "header": ["항목", "내용", "금액"], "rows": [["도서", "보충", "3,000"]], "unit": "천 원"}
  ]
}
- 블록은 ["부품 이름", 위치 인자…, {이름 인자}] 또는 {"type": "부품 이름", 이름 인자…} 꼴이다. 부품은 gosu.Book의 메서드다.
- 대신할 그림은 ["scene", "books"] · ["spot", "아이콘"]처럼, 그림 자리는 ["자리 이름", ["scene", "books"], "주문 글"]처럼 적는다.
- "[[확인]]", "[[확인: 발행 정보]]", "[[○○]]"는 빨간 확인 표시가 된다(숫자를 지어내지 않는다).

--fit: 렌더러(tools/render.py, GOSU_RENDER_CMD 또는 크롬)로 그려 보며 쪽마다 줄 간격을 바꿔 쪽을 채우고(쪽마다 ["page", n]이 있어야 한다),
  한두 글자 꼬리 줄의 자간을 좁힌다. 상태는 <출력>.fit.json, <출력>.tight.json에 남는다. 렌더러가 없거나 실패하면 채움 없이 만들고 알린 뒤 0으로 끝난다.
--json-result 경로: 결과를 JSON으로 적는다(만들지 못했을 때도).
  {"ok": true, "out": "…hwpx", "pages": 9, "pages_from": "renderer"|"estimate"|null, "fitted": true,
   "check": {"must_fix": 0, "to_review": 2} 또는 null(--check가 없을 때), "messages": ["사람이 볼 알림", …]}
종료 코드: 만들지 못하면 1, --check면 점검의 종료 코드(고칠 것이 있으면 1), 그 밖은 0.
"""
import sys, os, json, re, inspect
import utf8io      # 윈도 기본 코드 페이지(cp949)에서도 다른 도구와 UTF-8로 주고받게
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, 'engine'))

SKIP = {'add', 'save', 'unsure', 'hue', 'ico', 'slot', 'pp_body', 'pp_bul', 'pp_cell_bul'}
ART_KEYS = {'art', 'scene', 'fallback'}


def _book_cls():
    from gosu import Book
    return Book


def parts():
    """부품 목록: (이름, 인자, 첫 줄 설명)."""
    Book = _book_cls()
    out = []
    for name, fn in inspect.getmembers(Book, predicate=inspect.isfunction):
        if name.startswith('_') or name in SKIP:
            continue
        sig = str(inspect.signature(fn)).replace('(self, ', '(').replace('(self)', '()')
        doc = (inspect.getdoc(fn) or '').split('\n')[0]
        out.append((name, sig, doc))
    return out


def _mark(s):
    """[[확인]] · [[확인: …]] · [[○○]] → 빨간 확인 표시."""
    def rep(m):
        t = m.group(1).strip()
        if t.startswith('○'):
            return '{c:C00000:' + t + '}'
        mm = re.match(r'^확인\s*[:：]\s*(.+)$', t)
        if mm:
            t = mm.group(1).strip() + ' 확인'
        return '{c:C00000:[' + t + ']}'
    return re.sub(r'\[\[(.+?)\]\]', rep, s)


_BASE = [os.getcwd()]


def _data(ref):
    """{"$data": "통계.xlsx", "sheet": "월별", "range": "A1:C13", "get": "nums", "col": "2026"} → 파일에서 바로 읽은 값.
    get: rows(머리줄 포함 전체), body(머리줄 뺀 행), header, labels(첫 열), col(열 글자), nums(열 수치), pairs([이름, 수치]), total(합계)."""
    sys.path.insert(0, HERE)
    from extract import data
    path = ref['$data'] if os.path.isabs(ref['$data']) else os.path.join(_BASE[0], ref['$data'])
    d = data(path, ref.get('sheet'), ref.get('range'), ref.get('raw', False))
    if ref.get('skip'):
        d = d.where(lambda r: r[0] not in ref['skip'])
    get, col = ref.get('get', 'rows'), ref.get('col', 1)
    out = {'rows': lambda: d.rows, 'body': lambda: d.body, 'header': lambda: d.header, 'labels': lambda: d.labels,
           'col': lambda: d.col(col), 'nums': lambda: d.nums(col), 'pairs': lambda: [tuple(p) for p in d.pairs(col)],
           'total': lambda: d.total(col)}
    if get not in out:
        raise ValueError(f'$data의 get은 {", ".join(out)} 가운데 하나입니다: {get}')
    return out[get]()


def _conv(x, key=None):
    """JSON 값을 엔진이 받는 꼴로: 문자열의 확인 표시, 대신할 그림·그림 자리의 리스트 → 튜플, $data → 파일에서 읽은 값."""
    if isinstance(x, str):
        return _mark(x)
    if isinstance(x, dict) and '$data' in x:
        return _data(x)
    if isinstance(x, dict):
        return {k: _conv(v, k) for k, v in x.items()}
    if isinstance(x, list):
        y = [_conv(v) for v in x]
        if len(y) == 2 and y[0] in ('scene', 'spot') and isinstance(y[1], str):
            return tuple(y)      # 대신할 그림
        if key in ART_KEYS:
            return tuple(y)      # 그림 자리 (이름, 대신할 그림[, 주문 글])
        return y
    return x


def build(spec, out, base=None):
    Book = _book_cls()
    base = base or os.getcwd()
    _BASE[0] = base
    kw = {k: spec[k] for k in ('preset', 'running_head', 'page_number', 'overrides', 'tabs', 'fonts') if k in spec}
    if spec.get('margins'):
        kw['margins'] = tuple(spec['margins'])
    if spec.get('theme'):
        kw['theme'] = spec['theme'] if isinstance(spec['theme'], str) else tuple(spec['theme'])
    if spec.get('images'):
        kw['images'] = os.path.join(base, spec['images'])
    for k in ('fit_state', 'tight_state', 'toc_state'):
        if spec.get(k):
            kw[k] = os.path.join(base, spec[k])
    b = Book(**kw)
    if spec.get('art_direction'):
        b.art_direction(**spec['art_direction'])
    names = {n for n, _, _ in parts()}
    for i, blk in enumerate(spec.get('blocks', [])):
        if isinstance(blk, dict):
            blk = dict(blk)
            name = blk.pop('type', None)
            args, kwargs = [], blk
        elif isinstance(blk, list) and blk:
            name, rest = blk[0], blk[1:]
            kwargs = rest.pop() if (rest and isinstance(rest[-1], dict)) else {}
            args = rest
        else:
            raise ValueError(f'블록 {i}: 꼴을 알 수 없습니다: {blk!r}')
        if name not in names:
            raise ValueError(f'블록 {i}: 없는 부품 "{name}". 쓸 수 있는 부품: python3 tools/build.py --parts')
        try:
            getattr(b, name)(*[_conv(a) for a in args], **{k: _conv(v, k) for k, v in kwargs.items()})
        except TypeError as e:
            sig = dict((n, s) for n, s, _ in parts())[name]
            raise ValueError(f'블록 {i} "{name}": 인자가 맞지 않습니다({e}). 꼴: {name}{sig}') from None
        except Exception as e:
            sig = dict((n, s) for n, s, _ in parts())[name]
            raise ValueError(f'블록 {i} "{name}": {type(e).__name__}: {e}. 꼴: {name}{sig}(칸 수가 머리줄과 같은지, 목록 꼴이 맞는지 보세요)') from None
    b.save(out)
    return out


def _est_pages(out):
    """렌더러 없이 어림한 쪽수(estimate.py)."""
    try:
        sys.path.insert(0, HERE)
        import estimate
        return len(estimate.estimate(out)[1])
    except Exception:
        return None


def _fit(spec_path, out, res):
    """렌더러로 쪽을 채운다(tools/autofit.py의 AutoFit, --tails와 같다). 렌더러가 실패하면 채움 없이 다시 만들어 둔다."""
    sys.path.insert(0, HERE)
    from autofit import AutoFit, NoRender, BuildFailed
    f = AutoFit([os.path.join(HERE, 'build.py'), os.path.abspath(spec_path)], out, tails=True)
    try:
        f.run(need_marks=False)
        res.update(fitted=True, pages=f.pages, pages_from='renderer')
        res['messages'] += f.notes
        print(f'쪽 채움 끝: 렌더러 기준 {f.pages}쪽. 상태: {f.FIT}, {f.TIGHT} | 한글에서 쪽수와 쪽 시작을 확인하세요.')
        return True
    except NoRender as e:
        msg = '렌더러가 쪽 그림을 만들지 못해 쪽 채움을 건너뜁니다. 문서는 채움 없이 만들었습니다.'
        print(msg, out)
        print('  렌더러 준비는 refs/external-tools.md(bash tools/setup_renderer.sh, 윈도는 python tools/setup_renderer.py, 또는 GOSU_RENDER_CMD). 쪽 끝은 한글에서 확인하세요.')
        if str(e): print('  ' + str(e).replace('\n', '\n  '))
        res['messages'] += f.notes + [msg + (' ' + str(e).strip()[-300:] if str(e).strip() else '')]
    except BuildFailed as e:      # 처음 만들 때는 됐으므로 드물다: 채움 없이 다시 만들어 둔다
        msg = '쪽 채움 중에 문서를 만들지 못해 채움 없이 만들었습니다: ' + str(e).strip()[-300:]
        print(msg)
        res['messages'] += f.notes + [msg]
    finally:
        f.clean()
    build(json.load(open(spec_path, encoding='utf8')), out, base=os.path.dirname(os.path.abspath(spec_path)))      # 지난 상태 파일이 섞이지 않게 채움 없이 다시 만든다
    return False


def main():
    a = sys.argv[1:]
    if not a or a[0] in ('-h', '--help'):
        sys.exit(__doc__)
    if a[0] == '--parts':
        for n, s, d in parts():
            print(f'{n}{s}\n    {d}')
        return
    jr = None
    if '--json-result' in a:
        k = a.index('--json-result')
        if k + 1 >= len(a):
            sys.exit('--json-result 뒤에 결과를 적을 파일 경로를 주세요.')
        jr = a[k + 1]; a = a[:k] + a[k + 2:]
    res = {'ok': False, 'out': None, 'pages': None, 'pages_from': None, 'fitted': False, 'check': None, 'messages': []}

    def done(code=0, err=None):
        if err:
            res['messages'].append(err)
        if jr:
            json.dump(res, open(jr, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
        sys.exit(err if err else code)

    if len(a) < 2:
        done(err='쓰는 법: python3 tools/build.py 설계서.json 나올파일.hwpx [--fit] [--check] [--json-result 결과.json]')
    spec_path, out = a[0], a[1]
    res['out'] = os.path.abspath(out)
    try:
        spec = json.load(open(spec_path, encoding='utf8'))
    except ValueError as e:
        done(err=f'설계서 JSON 꼴이 틀렸습니다: {e}(쉼표, 따옴표, 괄호를 보세요)')
    except OSError as e:
        done(err=f'설계서를 읽지 못했습니다: {e}')
    presets = sorted(f[:-5] for f in os.listdir(os.path.join(os.path.dirname(HERE), 'presets')) if f.endswith('.json'))
    if spec.get('preset') and spec['preset'] not in presets:
        done(err=f'없는 프리셋 "{spec["preset"]}". 쓸 수 있는 것: {", ".join(presets)}')
    try:
        build(spec, out, base=os.path.dirname(os.path.abspath(spec_path)))
    except ValueError as e:
        done(err=str(e))
    print('saved', out)
    res['ok'] = True
    if os.environ.get('GOSU_RSTRESS'):      # 쪽 채움 도구(autofit.py)가 되풀이해 부를 때는 어림을 건너뛴다
        return
    fitted = '--fit' in a and _fit(spec_path, out, res)
    if not fitted:
        est = utf8io.run([sys.executable, os.path.join(HERE, 'estimate.py'), out])
        if est.stdout.strip():
            print(est.stdout.strip())
        if jr:
            res.update(pages=_est_pages(out), pages_from='estimate')
    if '--check' in a:
        kind = spec.get('kind') or ('letter' if spec.get('preset') == 'casual' else 'plan')
        r = utf8io.run([sys.executable, os.path.join(HERE, 'check_all.py'), out] + ([] if fitted else ['--no-render']) + ['--kind', kind])
        print(r.stdout[-1500:])
        m = re.search(r'고칠 것 (\d+) · 살펴볼 것 (\d+)', r.stdout)
        res['check'] = {'must_fix': int(m.group(1)), 'to_review': int(m.group(2))} if m else None
        if not m:
            res['messages'].append('점검 결과를 읽지 못했습니다: ' + (r.stdout + r.stderr).strip()[-300:])
        done(r.returncode)
    done(0)


if __name__ == '__main__':
    utf8io.stdio()
    main()
