# -*- coding: utf-8 -*-
"""HWPX 안의 사진에서 사진 정보(EXIF: 위치·기기·찍은 날)를 지운 사본을 만든다. 원본은 고치지 않는다.

    python3 tools/strip_exif.py 문서.hwpx 지운본.hwpx

- 휴대전화 사진을 한글에서 바로 넣으면 찍은 곳(GPS)·기기 정보가 문서 파일 안에 그대로 남는다. tools/check_privacy.py가 찾아 준다.
- 그림 자료는 다시 압축하지 않고 정보 덩이만 뗀다(화질 그대로). 방향 정보는 남겨 문서에서 보이는 모양도 그대로다.
- 엔진(b.photo 등)과 tools/images.py place로 넣은 그림은 넣을 때 이미 지워진다.
"""
import sys, os, io, zipfile
import utf8io      # 윈도 기본 코드 페이지(cp949)에서도 다른 도구와 UTF-8로 주고받게


sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'engine'))


def clean(data):
    from hwpx import drop_meta
    return drop_meta(data, keep_orientation=True)


def main():
    a = sys.argv[1:]
    if len(a) < 2 or a[0] in ('-h', '--help'):
        sys.exit(__doc__)
    src, dst = a[0], a[1]
    if os.path.abspath(src) == os.path.abspath(dst):
        sys.exit('원본과 다른 이름으로 저장하세요')
    zin = zipfile.ZipFile(src)
    n = 0
    with zipfile.ZipFile(dst, 'w') as zout:
        for info in zin.infolist():
            data = zin.read(info.filename)
            if info.filename.startswith('BinData/') and info.filename.lower().endswith(('.jpg', '.jpeg', '.png')):
                try:
                    new = clean(data)
                except Exception:
                    new = None
                if new:
                    data, n = new, n + 1
            ct = zipfile.ZIP_STORED if info.filename == 'mimetype' else zipfile.ZIP_DEFLATED
            zi = zipfile.ZipInfo(info.filename, info.date_time)
            zi.compress_type, zi.external_attr = ct, info.external_attr
            zout.writestr(zi, data)
    print(f'{dst}: 사진 {n}개에서 사진 정보를 지웠습니다')


if __name__ == '__main__':
    utf8io.stdio()
    main()
