# -*- coding: utf-8 -*-
"""HWP(5.0) 파일을 HWPX로 바꾼다. 받은 양식·예시가 .hwp일 때 채우기(fill_form.py)·따라 쓰기(like.py) 전에 쓴다.

    python3 tools/hwp2hwpx.py 양식.hwp [양식.hwpx]

- python-hwpx(Apache-2.0)의 HWP 5.0 읽기를 쓴다(pip install python-hwpx, requirements.txt에 있다). 꾸러미 이름이 이 스킬의
  engine/hwpx.py와 같아서 이 도구는 엔진 폴더를 경로에 넣지 않고 따로 돈다.
- 배포용·암호 문서는 못 바꾼다. 바꾼 파일도 한글에서 한 번 열어 모양이 같은지 본다.
- 바꾸지 못하면 한글에서 '다른 이름으로 저장 → HWPX'로 저장해 달라고 한다. 그 전에 양식을 버리고 새로 짜지 않는다.
"""
import sys, os
import utf8io      # 윈도 기본 코드 페이지(cp949)에서도 다른 도구와 UTF-8로 주고받게


def convert(src, dst=None):
    dst = dst or os.path.splitext(src)[0] + '.hwpx'
    here = os.path.dirname(os.path.abspath(__file__))
    code = ('import sys\n'
            'sys.path = [p for p in sys.path if not p.rstrip("/").endswith(("engine", "tools")) and p not in ("", ".")]\n'
            'from hwpx.document import HwpxDocument\n'
            'd = HwpxDocument.open(sys.argv[1]); d.save(sys.argv[2])\n')
    r = utf8io.run([sys.executable, '-c', code, os.path.abspath(src), os.path.abspath(dst)], cwd='/')
    if r.returncode or not os.path.exists(dst):
        err = (r.stderr or r.stdout).strip().splitlines()[-1:] or ['']
        hint = ('python-hwpx가 없습니다: pip install python-hwpx(인터넷이 없으면 오프라인 묶음 폴더에서 pip install --no-index --find-links wheels python-hwpx)' if 'No module named' in err[0] else err[0][:200])
        raise RuntimeError(f'HWP를 HWPX로 바꾸지 못했습니다({hint}). 한글에서 HWPX로 저장해 달라고 하고, 그 전에 양식을 버리고 새로 짜지 않습니다.')
    return dst


def ensure_hwpx(path, workdir=None):
    """.hwp면 HWPX로 바꾼 경로를, 아니면 그대로 돌려준다."""
    if path.lower().endswith('.hwp'):
        out = os.path.join(workdir or os.path.dirname(os.path.abspath(path)), os.path.splitext(os.path.basename(path))[0] + '.hwpx')
        return convert(path, out)
    return path


if __name__ == '__main__':
    utf8io.stdio()
    if len(sys.argv) < 2: sys.exit(__doc__)
    try:
        print('바꿈 →', convert(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None))
    except RuntimeError as e:
        sys.exit(str(e))
