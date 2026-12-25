# -*- coding: utf-8 -*-
"""미리 보기 PDF: 한글이 없는 사람(검토자, 휴대전화)에게 보여 줄 PDF를 렌더러로 만든다.

    python3 tools/preview_pdf.py out.hwpx out_미리보기.pdf [--scale 2]

- 렌더러(rhwp)가 그린 쪽 그림을 A4 PDF로 묶는다. 한컴 글꼴이 다른 글꼴로 바뀌어 보이고 글을 고를 수 없는 그림 PDF다.
  **제출용이 아니다.** 제출하는 PDF는 한글에서 '파일 → PDF로 저장하기'로 만든다(글꼴과 쪽 나눔이 그대로다).
- 렌더러가 있어야 한다(bash tools/setup_renderer.sh, 윈도는 python tools/setup_renderer.py).
"""
import sys, os, glob, tempfile, shutil
import utf8io      # 윈도 기본 코드 페이지(cp949)에서도 다른 도구와 UTF-8로 주고받게
HERE = os.path.dirname(os.path.abspath(__file__))


def main():
    a = sys.argv[1:]
    if len(a) < 2:
        sys.exit(__doc__)
    src, out = a[0], a[1]
    scale = a[a.index('--scale') + 1] if '--scale' in a else '2'
    tmp = tempfile.mkdtemp(prefix='gosu-pdf-')
    r = utf8io.run([sys.executable, os.path.join(HERE, 'render.py'), src, tmp],
                   env=dict(os.environ, PNG='1', SCALE=scale))
    pngs = sorted(glob.glob(os.path.join(tmp, 'r*.png')))
    if not pngs:
        sys.exit('쪽 그림을 만들지 못했습니다. 렌더러 준비(bash tools/setup_renderer.sh, 윈도는 python tools/setup_renderer.py)를 확인하세요.\n' + (r.stdout + r.stderr)[-400:])
    from PIL import Image
    ims = [Image.open(p).convert('RGB') for p in pngs]
    dpi = ims[0].width / (210 / 25.4)
    ims[0].save(out, save_all=True, append_images=ims[1:], resolution=dpi, title='미리 보기(제출용 아님): ' + os.path.basename(src))
    shutil.rmtree(tmp, ignore_errors=True)
    print(f'{out}: {len(ims)}쪽 미리 보기 PDF(제출용은 한글에서 PDF로 저장)')


if __name__ == '__main__':
    utf8io.stdio()
    main()
