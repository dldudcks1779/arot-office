# -*- coding: utf-8 -*-
"""윈도 기본 코드 페이지(cp949)에서도 도구가 멈추거나 한글이 깨지지 않게 주고받는 글을 UTF-8로 맞춘다.

    import utf8io; utf8io.stdio()          # 화면 출력(stdout·stderr)을 UTF-8로
    r = utf8io.run([sys.executable, ...])  # subprocess.run(..., capture_output=True, text=True)와 같되 UTF-8로 주고받는다

PYTHONUTF8=1을 따로 켜지 않아도 된다. 리눅스·맥은 원래 UTF-8이라 달라지는 것이 없다."""
import os, sys, subprocess

# 불러낸 파이썬 도구도 UTF-8로 쓰고 읽게 한다(부모가 UTF-8로 읽으니 양쪽이 같아야 한다)
ENV = {'PYTHONIOENCODING': 'utf-8', 'PYTHONUTF8': '1'}


def stdio(stdin=False):
    """화면 출력을 UTF-8로 바꾼다. 쓸 수 없는 글자는 ?로 바꿔 멈추지 않는다. stdin=True면 입력도 UTF-8로 읽는다."""
    for s, err in ((sys.stdout, 'replace'), (sys.stderr, 'backslashreplace')) + (((sys.stdin, 'replace'),) if stdin else ()):
        if hasattr(s, 'reconfigure'):
            try:
                s.reconfigure(encoding='utf-8', errors=err)
            except Exception:
                pass


def env_for(base=None):
    """불러낼 프로그램에 줄 환경 변수: base(없으면 지금 환경)에 UTF-8 설정을 더한다."""
    return dict(os.environ if base is None else base, **ENV)


def run(cmd, env=None, **kw):
    """출력을 받아 오는 subprocess.run. 주고받는 글은 UTF-8, 못 읽는 바이트는 �로 바꾼다."""
    kw.setdefault('capture_output', True)
    return subprocess.run(cmd, encoding='utf-8', errors='replace', env=env_for(env), **kw)
