# -*- coding: utf-8 -*-
"""개인정보 흔적 찾기. 무늬로 찾는 것이라 놓치는 것도, 잘못 잡는 것도 있다. 마지막 판단은 사람이 한다.
python3 tools/check_privacy.py file.hwpx|file.txt

찾는 것: 주민등록번호 꼴, 휴대전화·전화번호, 전자우편, 학년·반(번호)과 함께 적힌 이름, 생년월일, 도로명 주소 꼴.
HWPX이면 문서에 든 그림 파일 수와 찍은 곳(GPS) 정보가 남은 사진도 알려 준다(사진 속 얼굴·이름표, 촬영·게시 동의, 삽화·아이콘의 라이선스는 templates/asset-ledger.md에 적어 확인한다)."""
import sys, re, os, zipfile
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게
src = sys.argv[1]
here = os.path.dirname(os.path.abspath(__file__))
if not os.path.exists(src): sys.exit(f'파일이 없습니다: {src}')
text = utf8io.run([sys.executable, os.path.join(here, 'dumptext.py'), src]).stdout if src.endswith('.hwpx') \
    else open(src, encoding='utf8').read()
PAT = [
    ('주민등록번호 꼴', r'(?<!\d)\d{6}\s?-\s?[1-4]\d{6}(?!\d)', True),
    ('휴대전화', r'(?<!\d)01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}(?!\d)', False),
    ('전화번호', r'(?<!\d)0(?:2|[3-6]\d)[-\s.)]\s?\d{3,4}[-\s.]\d{4}(?!\d)', False),
    ('전자우편', r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', False),
    ('학년·반과 함께 적힌 이름', r'\d\s?학년\s?\d{1,2}\s?반\s?(?:\d{1,2}\s?번\s?)?[가-힣]{2,4}(?=[\s,)(]|$)|(?<![가-힣])[김이박최정강조윤장임한오서신권황안송류전홍고문양손배백허유남심노하곽성차주우구민진지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용][가-힣]{2}\s?\(\s?\d\s?-\s?\d{1,2}\s?\)', False),
    ('생년월일', r'(?:19|20)\d{2}\.\s?\d{1,2}\.\s?\d{1,2}\.?\s?생|(?:19|20)\d{2}년\s?\d{1,2}월\s?\d{1,2}일\s?생', False),
    ('도로명 주소 꼴', r'[가-힣]{1,8}(?:로|길)\s?\d{1,4}(?:-\d{1,4})?(?:번길\s?\d{1,4})?\s?(?:,\s?)?\d{0,4}\s?(?:동|호)', False),
]
NOT_NAME = re.compile(r'학생|담임|교사|학급|전체|대상|모두|이상|이하|까지|부터|운영|수업')
nfix = nwarn = 0
for name, p, must in PAT:
    hits = []
    for l in text.split('\n'):
        for m in re.finditer(p, l):
            if name.startswith('학년') and NOT_NAME.search(m.group(0)): continue
            hits.append(f'{m.group(0)} | …{l.strip()[max(0, m.start() - 14):m.end() + 10]}…')
    if hits:
        print(f'== {name} {len(hits)}곳 ' + ('(반드시 지움)' if must else '(살펴봄)') + ' ==')
        for h in hits[:12]: print('  ' + h)
        if len(hits) > 12: print(f'  … 그 밖에 {len(hits) - 12}곳')
        if must: nfix += len(hits)
        else: nwarn += len(hits)
def gps_images(path):
    """HWPX 안의 사진 가운데 위치 정보(EXIF GPS)가 남은 것의 이름."""
    try:
        from PIL import Image
    except ImportError:
        return []
    import io
    out = []
    z = zipfile.ZipFile(path)
    for n in z.namelist():
        if not n.startswith('BinData/') or not n.lower().endswith(('.jpg', '.jpeg', '.png', '.tif', '.tiff', '.webp')):
            continue
        try:
            ex = Image.open(io.BytesIO(z.read(n))).getexif()
            g = ex.get_ifd(0x8825) if ex else {}
            if g and any(k in g for k in (1, 2, 3, 4)):
                out.append(n.split('/')[-1])
        except Exception:
            pass
    return out


npic = 0
if src.endswith('.hwpx'):
    def _is_picture(z, n):      # 작은 아이콘·도형 그림은 세지 않고 사진·삽화로 보이는 것만 센다
        try:
            from PIL import Image
            import io
            im = Image.open(io.BytesIO(z.read(n)))
            return im.format == 'JPEG' or im.width * im.height >= 300 * 300
        except Exception:
            return True
    _z = zipfile.ZipFile(src)
    npic = len([n for n in _z.namelist() if n.startswith('BinData/') and not n.endswith('/') and _is_picture(_z, n)])
    if npic: print(f'== 문서에 든 사진·삽화 {npic}개: 얼굴·이름표가 보이는 사진, 동의 여부, 삽화·아이콘의 출처와 라이선스를 확인 ==')
    gps = gps_images(src)
    if gps:
        print(f'== 찍은 곳(GPS) 정보가 남은 사진 {len(gps)}개 (살펴봄): {", ".join(gps[:8])} ==')
        print(f'  문서에는 보이지 않지만 파일을 받은 사람이 찍은 곳을 알 수 있다. 지우려면: python3 tools/strip_exif.py {src} 사본.hwpx')
        nwarn += len(gps)
print(f'\n반드시 지움 {nfix} · 살펴봄 {nwarn} · 그림 {npic}')
sys.exit(1 if nfix else 0)
