# -*- coding: utf-8 -*-
"""배포 묶음 만들기.

    python3 tools/make_bundle.py            # dist/hangeul-gosu.skill(Claude 스킬), dist/hangeul-gosu-offline.zip(인터넷 없는 환경용)

- hangeul-gosu.skill: 저장소 파일만(git에 올라간 것). Claude의 스킬 설정에 올린다.
- hangeul-gosu-offline.zip: 저장소 파일 + wheels/(resvg-py, qrcode, olefile, pypdf, xlrd, python-hwpx의 리눅스 x86_64용 wheel).
  ChatGPT 코드 실행처럼 인터넷이 막힌 곳에서 pip install --no-index --find-links wheels resvg-py qrcode olefile pypdf xlrd python-hwpx 로 설치한다.
  wheel을 받으려면 이 명령을 돌리는 곳에서 pip가 꾸러미 저장소에 닿아야 한다.
"""
import os, sys, zipfile, tempfile, shutil
import utf8io      # 윈도 기본 코드 페이지(cp949)에서도 다른 도구와 UTF-8로 주고받게
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, 'dist')
SKIP = ('docs/images/', '.github/', 'samples/images/', '.claude-plugin/')
# README 그림, 저장소 설정, 견본 그림은 묶음에 넣지 않는다(스킬 크기를 줄인다. 견본은 그림 없이도 내장 삽화로 만들어진다).
# Claude Code 플러그인 설정(.claude-plugin)은 저장소에서만 쓴다. 묶음에 있으면 Claude 앱이 스킬로 받지 않는다.


def files():
    try:
        out = utf8io.run(['git', '-C', ROOT, 'ls-files'], check=True).stdout.split('\n')
        return [f for f in out if f and os.path.isfile(os.path.join(ROOT, f)) and not f.startswith(SKIP)]
    except Exception:
        res = []
        for d, ds, fs in os.walk(ROOT):
            ds[:] = [x for x in ds if x not in ('.git', 'dist', 'out', '__pycache__', 'images', 'rhwp_www', 'node_modules', '.venv') and not x.endswith('.render')]
            res += [os.path.relpath(os.path.join(d, f), ROOT).replace(os.sep, '/') for f in fs if not f.endswith('.pyc')]
        return [f for f in res if not f.startswith(SKIP) and not f.startswith('.git/')]   # git이 없는 복사본(설치한 스킬 폴더)에서도 같은 것을 뺀다


def zipit(path, extra=()):
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        for f in files():
            z.write(os.path.join(ROOT, f), os.path.join('hangeul-gosu', f))
        for src, arc in extra:
            z.write(src, os.path.join('hangeul-gosu', arc))
    return path


def main():
    os.makedirs(DIST, exist_ok=True)
    print('스킬:', zipit(os.path.join(DIST, 'hangeul-gosu.skill')))
    tmp = tempfile.mkdtemp(prefix='gosu-wheels-')
    r = utf8io.run([sys.executable, '-m', 'pip', 'download', 'resvg-py', 'qrcode', 'olefile', 'pypdf', 'xlrd', 'python-hwpx', '--no-deps', '-d', tmp, '--platform', 'manylinux2014_x86_64',
                        '--python-version', '311', '--only-binary=:all:'])
    whl = [f for f in os.listdir(tmp) if f.endswith('.whl')]
    if r.returncode or not whl:
        sys.exit('wheel을 받지 못했습니다(꾸러미 저장소에 닿는지 확인):\n' + r.stderr[-400:])
    note = os.path.join(tmp, 'WHEELS.txt')
    open(note, 'w', encoding='utf8').write('이 폴더의 wheel은 PyPI에서 받은 그대로다.\n'
                                           '- resvg-py: https://pypi.org/project/resvg-py/ (MIT. 안에 든 resvg: https://github.com/linebender/resvg)\n'
                                           '- qrcode: https://pypi.org/project/qrcode/ (BSD)\n'
                                           '- olefile: https://pypi.org/project/olefile/ (BSD), pypdf: https://pypi.org/project/pypdf/ (BSD), xlrd: https://pypi.org/project/xlrd/ (BSD)\n'
                                           '- python-hwpx: https://pypi.org/project/python-hwpx/ (Apache-2.0, HWP 양식을 HWPX로 바꿀 때)\n'
                                           '설치: pip install --no-index --find-links wheels resvg-py qrcode olefile pypdf xlrd python-hwpx\n')
    extra = [(os.path.join(tmp, f), os.path.join('wheels', f)) for f in whl] + [(note, 'wheels/WHEELS.txt')]
    print('오프라인 묶음:', zipit(os.path.join(DIST, 'hangeul-gosu-offline.zip'), extra), '·', ', '.join(whl))
    shutil.rmtree(tmp, ignore_errors=True)


if __name__ == '__main__':
    utf8io.stdio()
    main()
