# -*- coding: utf-8 -*-
"""한글(hwpx) 문서를 직접 짜는 작은 생성기.

- 머리 정보(header.xml)는 한글에서 저장된 파일을 바탕으로 하고, 필요한 글자·문단·테두리 모양을 덧붙인다.
- 본문은 문단·표·그림을 XML로 이어 붙인다.
- 줄 안 표기(마크업)
    **굵게**            굵게
    {c:RRGGBB:글자}     색 글자
    {b:RRGGBB:글자}     굵은 색 글자
    {s:RRGGBB:글자}     작은 색 글자(본문보다 1pt 작게)
    {h:RRGGBB:글자}     바탕색 + 굵게,  {m:RRGGBB:글자} 형광펜
    {n:RRGGBB:글자}     밑줄만(지문의 ㉠ 어구),  {u:RRGGBB:글자}     굵게 + 색 밑줄,  {d:RRGGBB:글자} 굵은 색 글자 + 강조점,  {g:RRGGBB:글자} 고딕 굵은 색 글자(로고)
    «이름»              색 이름표(흰 글자). 색은 register_badges()로 정한다
    ‹이름›              옅은 이름표
    ⟦이름⟧ ⟪이름⟫       글자 높이 그림 / 큰 그림. register_icons()로 등록한다. 등록하지 않으면 글자로 둔다
    ▸⇥                 글머리표 + 내어쓰기 탭(문단 모양에 tab=1일 때 둘째 줄 시작점 맞춤)
    ⇢                  오른쪽 탭 + 점선 채움(차례의 쪽 번호 앞)
    ↵                  강제 줄 바꿈,  U+00A0 묶음 빈칸
"""
import os, re, io, zipfile, shutil, copy, time
import hashlib as _hashlib
from xml.sax.saxutils import escape
from PIL import Image

MM = 283.465


def mm(v):
    return int(round(v * MM))


LANGS = ['hangul', 'latin', 'hanja', 'japanese', 'other', 'symbol', 'user']
FONT = {'돋움': 0, '바탕': 1, '고딕': 2, '헤드': 3}
# 글꼴이 없는 곳(한컴독스 웹·맥·모바일, 글꼴을 지운 컴퓨터)에서 대신 쓸 글꼴. 함초롬바탕·함초롬돋움은 한글 2018~2024, 한컴독스
# 설치형·웹·모바일 어디에나 있는 한컴 기본 글꼴이라 대체 글꼴은 이 둘로만 둔다. 명조 계열은 함초롬바탕, 나머지는 함초롬돋움.
_SERIF = ('명조', '바탕', '궁서', '신명조', '견명조', '백제', '솔잎', '훈민정음')
FONT_FALLBACK = {}


def fallback_font(face):
    """글꼴 이름으로 대체 글꼴을 고른다: 명조·바탕 계열은 함초롬바탕, 그 밖은 함초롬돋움."""
    if face in FONT_FALLBACK:
        return FONT_FALLBACK[face]
    return '함초롬바탕' if any(k in face for k in _SERIF) else '함초롬돋움'


# 윈도용 한글(한컴오피스)을 깔면 함께 깔리는 글꼴. 한글 2022에서 같은 글을 찍어 대신 그려지지 않음을 확인했고(2026. 12.),
# 한컴오피스가 함께 까는 글꼴 목록과도 맞춰 보았다. 한글 2024(마지막 연식판)와 한컴독스 설치형도 같은 글꼴 묶음을 쓴다.
# 한컴독스 웹·맥·모바일에서는 일부가 다른 글꼴로 바뀔 수 있어 그런 곳에 낼 문서는 fonts='basic'(함초롬)을 쓴다.
HANGUL_FONTS = {'함초롬바탕', '함초롬돋움', '한컴 윤고딕 230', '한컴 윤고딕 240', '한컴 윤고딕 250', '한컴 윤고딕 720', '한컴 윤고딕 740', '한컴 윤고딕 760',
                '한컴 고딕', '한컴산뜻돋움', '한컴 말랑말랑 Regular', '한컴 말랑말랑 Bold', '한컴 윤체 L', '한컴 윤체 M', '한컴 윤체 B',
                '한컴 백제 M', '한컴 백제 B', '한컴 소망 M', '한컴 소망 B', '한컴 솔잎 M', '한컴 솔잎 B', '한컴 쿨재즈 M', '한컴 쿨재즈 B',
                '한컴 바겐세일 M', '한컴 바겐세일 B', '한컴 훈민정음 가로쓰기',
                'HY헤드라인M', 'HY견고딕', 'HY중고딕', 'HY그래픽', 'HY신명조', 'HY견명조', 'HY엽서L', 'HY엽서M', 'HY얕은샘물M', 'HY동녘B', 'HY동녘M',
                'HY나무B', 'HY나무M', 'HY수평선B', 'HY크리스탈M', 'HY바다M', 'HY둥근고딕', 'HY목각파임B', 'HY궁서B', 'HY태백B', 'HY백송B', 'HY산B',
                'HY강B', 'HY강M', 'HY울릉도B', 'HY울릉도M',
                '휴먼명조', '휴먼고딕', '휴먼옛체', '휴먼매직체', '휴먼아미체', '휴먼가는샘체', '휴먼굵은팸체', '휴먼둥근헤드라인', '휴먼엑스포',
                '양재튼튼체B', '양재참숯체B', '양재소슬체S', '양재매화체S', '양재붓꽃체L', '양재다운명조M', '양재본목각체M', '양재샤넬체M', '양재인장체M',
                '맑은 고딕', '바탕', '돋움', '굴림', '궁서'}

BADGE = {}       # 색 이름표 «이름»의 바탕색, ‹이름›의 글자색. register_badges()로 문서마다 정한다
LIGHT = {}       # 옅은 이름표 ‹이름›의 바탕색
BADGE_DEFAULT = ['#103058', '#E8EDF5']      # 등록하지 않은 이름표의 색(짙은 색, 옅은 색)
# 굵게 쓸 때 바꿔 쓰는 짝 글꼴, 그리고 이미 굵어서 '굵게'를 더하지 않는 글꼴
BOLD_SIBLING = {'한컴 윤고딕 230': '한컴 윤고딕 250', '한컴 윤고딕 240': '한컴 윤고딕 250', '한컴 말랑말랑 Regular': '한컴 말랑말랑 Bold', '한컴 윤체 L': '한컴 윤체 B',
                '한컴 백제 M': '한컴 백제 B', '한컴 소망 M': '한컴 소망 B', '한컴 솔잎 M': '한컴 솔잎 B', 'HY울릉도M': 'HY울릉도B', 'HY강M': 'HY강B', 'HY중고딕': 'HY견고딕',
                'HY신명조': 'HY견명조', '휴먼명조': 'HY견명조'}
FONT_HEAVY = {'한컴 윤고딕 250', '한컴 말랑말랑 Bold', '한컴 윤체 B', '한컴 백제 B', '한컴 소망 B', '한컴 솔잎 B', 'HY울릉도B', 'HY강B', 'HY견고딕', 'HY견명조',
              'HY헤드라인M', '휴먼둥근헤드라인', '휴먼엑스포', 'HY목각파임B', 'HY산B', 'HY태백B', 'HY백송B', 'HY궁서B', '양재튼튼체B', '양재참숯체B', '경기천년제목 Bold'}
ICONS = {}       # 줄 안 그림 표지: 이름 → 그림 파일. register_icons()로 문서마다 등록한다
ICON_SCALE = {}  # 그림 표지의 높이 배율(글자 높이 기준, 기본 0.98)


def register_icons(mapping, scale=None):
    """⟦이름⟧, ⟪이름⟫, «이름» 표기를 그림으로 바꿀 파일을 등록한다. scale={'이름': 1.25}로 높이 배율을 따로 줄 수 있다."""
    ICONS.update(mapping)
    ICON_SCALE.update(scale or {})


def register_badges(colors, light=None):
    """이름표 색을 정한다. colors={'과제 1': '#17396B'}, light={'과제 1': '#E8EDF5'}(옅은 이름표의 바탕)."""
    BADGE.update(colors)
    LIGHT.update(light or {})



def _jpeg_drop_meta(data, keep_app1=None):
    """JPEG에서 사진 정보 덩이(APP1 Exif·XMP, APP13 IPTC)만 떼어 낸다. 그림 자료는 다시 압축하지 않는다.
    keep_app1: 대신 넣을 APP1 내용(방향 정보만 남길 때). 짜임이 낯설면 None."""
    if data[:2] != b'\xff\xd8':
        return None
    out, i, n, put = [b'\xff\xd8'], 2, len(data), False
    while i + 4 <= n:
        if data[i] != 0xFF:
            return None
        m = data[i + 1]
        if m == 0xFF:
            i += 1
            continue
        if m == 0xDA or m == 0xD9:          # 그림 자료 시작: 나머지는 그대로
            if keep_app1 and not put:
                out.append(b'\xff\xe1' + (len(keep_app1) + 2).to_bytes(2, 'big') + keep_app1)
            out.append(data[i:])
            return b''.join(out)
        if 0xD0 <= m <= 0xD7 or m == 0x01:
            out.append(data[i:i + 2])
            i += 2
            continue
        size = int.from_bytes(data[i + 2:i + 4], 'big')
        seg = data[i:i + 2 + size]
        body = seg[4:]
        meta = (m == 0xE1 and (body.startswith(b'Exif') or body.startswith(b'http://ns.adobe.com/xap'))) or m == 0xED
        if not meta:
            out.append(seg)
        i += 2 + size
    return None


def _png_drop_meta(data):
    """PNG에서 사진 정보 덩이(eXIf, 글 덩이의 Exif·XMP)만 떼어 낸다."""
    if data[:8] != b'\x89PNG\r\n\x1a\n':
        return None
    out, i = [data[:8]], 8
    while i + 8 <= len(data):
        ln = int.from_bytes(data[i:i + 4], 'big')
        typ = data[i + 4:i + 8]
        chunk = data[i:i + 12 + ln]
        body = data[i + 8:i + 8 + ln]
        drop = typ == b'eXIf' or (typ in (b'tEXt', b'zTXt', b'iTXt') and (body.startswith(b'Raw profile type exif') or body.startswith(b'XML:com.adobe.xmp')))
        if not drop:
            out.append(chunk)
        i += 12 + ln
        if typ == b'IEND':
            break
    return b''.join(out)


def drop_meta(data, keep_orientation=False):
    """그림 파일(bytes)에서 사진 정보(위치·기기·날짜)를 다시 압축하지 않고 지운다. 지울 것이 없거나 모르는 짜임이면 None."""
    if data[:2] == b'\xff\xd8':
        keep = None
        if keep_orientation:
            try:
                im = Image.open(io.BytesIO(data))
                o = im.getexif().get(0x0112, 1)
                if o not in (1, None):
                    ex = Image.Exif()
                    ex[0x0112] = o
                    keep = ex.tobytes()
            except Exception:
                pass
        out = _jpeg_drop_meta(data, keep)
    elif data[:8] == b'\x89PNG\r\n\x1a\n':
        out = _png_drop_meta(data)
    else:
        return None
    return out if out is not None and out != data else None


def put_image(src, dst):
    """그림을 문서에 넣을 때 사진 정보(EXIF: 위치·기기·날짜)를 지운다. 읽는 사람에게 보이지 않는 정보라 지워도 잃는 것이 없다.
    휴대전화 세로 사진처럼 방향 정보가 있으면 그림을 실제로 돌려 다시 저장하고, 아니면 다시 압축하지 않고 정보 덩이만 뗀다."""
    try:
        data = open(src, 'rb').read()
        im = Image.open(io.BytesIO(data))
        if im.format == 'JPEG' and im.getexif().get(0x0112, 1) not in (1, None):
            from PIL import ImageOps
            icc = im.info.get('icc_profile')
            out = ImageOps.exif_transpose(im)
            if out.mode not in ('RGB', 'L', 'CMYK'):
                out = out.convert('RGB')
            out.save(dst, 'JPEG', quality=95, **({'icc_profile': icc} if icc else {}))
            return
        clean = drop_meta(data)
        if clean:
            open(dst, 'wb').write(clean)
            return
    except Exception:
        pass
    shutil.copy(src, dst)

class Doc:
    def __init__(self, template_dir, base_font='고딕', base_size=10.0):
        self.tdir = template_dir
        self.header = open(os.path.join(template_dir, 'Contents/header.xml'), encoding='utf-8').read()
        self.cp_xml, self.pp_xml, self.bf_xml = [], [], []
        self.cp_ids, self.pp_ids, self.bf_ids = {}, {}, {}
        self.next_cp = max(int(x) for x in re.findall(r'<hh:charPr id="(\d+)"', self.header)) + 1
        self.next_pp = max(int(x) for x in re.findall(r'<hh:paraPr id="(\d+)"', self.header)) + 1
        self.next_bf = max(int(x) for x in re.findall(r'<hh:borderFill id="(\d+)"', self.header)) + 1
        self.images = []
        self.pid = 5000
        self.oid = 9000
        self.body = []
        self.tight = {}
        self.pidmap = {}
        self.pp_keep = {}
        self.base_spacing = -3
        if os.environ.get('HWPX_TIGHT') and os.path.exists(os.environ['HWPX_TIGHT']):      # 문단 글의 지문(md5) → 자간 조정(꼬리 줄 정리 결과)
            import json as _j
            self.tight = dict(_j.load(open(os.environ['HWPX_TIGHT'], encoding='utf8')))
        self.base_font = base_font
        self.fonts = {}      # 서식 파일에 없는 글꼴: 이름 → (번호, 대체 글꼴)
        self.base_size = base_size
        self.tab_xml, self.tab_ids = [], {}
        self.next_tab = max(int(x) for x in re.findall(r'<hh:tabPr id="(\d+)"', self.header)) + 1
        self.bf_none = self.bf()

    # ------------------------------------------------------------------ 글꼴
    def font_id(self, face, fallback=None):
        """글꼴 이름으로 글꼴을 쓴다. 서식 파일에 없는 글꼴은 여기서 등록한다.
        fallback: 그 글꼴이 없는 곳에서 대신 쓸 글꼴(대체 글꼴). 정하지 않으면 fallback_font()가 함초롬바탕이나 함초롬돋움을 고른다."""
        if face in self.fonts:
            return self.fonts[face][0]
        fid = 4 + len(self.fonts)
        self.fonts[face] = (fid, fallback or fallback_font(face))
        return fid

    # ------------------------------------------------------------------ 서식
    def cp(self, size=None, color='#222222', bold=False, shade=None, font=None, ratio=100, spacing=0, border=None, underline=False, sym='NONE'):
        size = self.base_size if size is None else size
        size = round(size * getattr(self, 'fscale', 1.0), 1)   # 쪽별 글자 크기 배율
        font = self.base_font if font is None else font
        if font == '헤드':          # 제목용: 맑은 고딕 굵게
            font, bold = '고딕', True
        if bold and font in BOLD_SIBLING:      # 굵은 글은 같은 집안의 굵은 글꼴로(덧칠한 굵기보다 획이 고르다)
            font = BOLD_SIBLING[font]
        if bold and font in FONT_HEAVY:        # 이미 굵게 만든 글꼴에는 굵기를 덧칠하지 않는다
            bold = False
        spacing = max(spacing + getattr(self, 'base_spacing', 0), -15)   # 문서 전체 자간(살짝 좁게)
        ratio = int(round(ratio * getattr(self, 'rscale', 1.0) * getattr(self, 'rstress', 1.0)))            # 쪽별 장평(좁은 쪽은 글자 크기 대신 장평으로 맞춘다)
        key = (size, color, bold, shade, font, ratio, spacing, border, underline, sym)
        if key in self.cp_ids:
            return self.cp_ids[key]
        i = self.next_cp
        self.next_cp += 1
        fid = FONT[font] if font in FONT else self.font_id(font)
        f = ' '.join(f'{l}="{fid}"' for l in LANGS)
        r = ' '.join(f'{l}="{ratio}"' for l in LANGS)
        sp = ' '.join(f'{l}="{spacing}"' for l in LANGS)
        z = ' '.join(f'{l}="100"' for l in LANGS)
        o = ' '.join(f'{l}="0"' for l in LANGS)
        bfid = border if border is not None else 2
        x = (f'<hh:charPr id="{i}" height="{int(round(size * 100))}" textColor="{color}" shadeColor="{shade or "none"}" '
             f'useFontSpace="0" useKerning="0" symMark="{sym}" borderFillIDRef="{bfid}">'
             f'<hh:fontRef {f}/><hh:ratio {r}/><hh:spacing {sp}/><hh:relSz {z}/><hh:offset {o}/>'
             + ('<hh:bold/>' if bold else '')
             + (f'<hh:underline type="BOTTOM" shape="SOLID" color="{underline if isinstance(underline, str) else color}"/>' if underline
                else '<hh:underline type="NONE" shape="SOLID" color="#000000"/>') +
             '<hh:strikeout shape="NONE" color="#000000"/>'
             '<hh:outline type="NONE"/><hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/></hh:charPr>')
        self.cp_xml.append(x)
        self.cp_ids[key] = i
        return i

    def tabstop(self, pos_mm, type='LEFT', leader='NONE'):
        """지정 위치(mm, 문단 왼쪽 기준)에 탭 하나를 둔 탭 정의. 반환값을 pp(tab=)에 넘긴다.
        type: LEFT | RIGHT | CENTER | DECIMAL. leader: NONE | DASH(점선 채움, 차례에 쓴다) | DOT | SOLID."""
        key = (round(pos_mm, 2), type, leader)
        if key in self.tab_ids:
            return self.tab_ids[key]
        i = self.next_tab
        self.next_tab += 1
        v = mm(pos_mm)
        self.tab_xml.append(
            f'<hh:tabPr id="{i}" autoTabLeft="0" autoTabRight="0"><hp:switch>'
            f'<hp:case hp:required-namespace="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar">'
            f'<hh:tabItem pos="{v}" type="{type}" leader="{leader}" unit="HWPUNIT"/></hp:case>'
            f'<hp:default><hh:tabItem pos="{v * 2}" type="{type}" leader="{leader}"/></hp:default></hp:switch></hh:tabPr>')
        self.tab_ids[key] = i
        return i

    def pp(self, align='JUSTIFY', line=150, left=0.0, indent=0.0, prev=0.0, nxt=0.0, tab=0, keep_word=None,
           border=None, line_type='PERCENT', keep_next=False):
        """left/indent/prev/nxt 단위는 mm. indent<0 이면 내어쓰기.
        keep_word: True=어절 단위 줄나눔, False=글자 단위(한글 기본). None이면 문서 설정(wrap_char)을 따른다:
        글자 단위 문서에서는 가운데·오른쪽 정렬(제목·이름표)만 어절 단위로 두고, 왼쪽 정렬 문장은 양쪽 정렬로 바꾼다."""
        wc = getattr(self, 'wrap_char', False)
        if keep_word is None:
            keep_word = (not wc) or align in ('CENTER', 'RIGHT')
        if wc and not keep_word and align == 'LEFT':
            align = 'JUSTIFY'
        ls = getattr(self, 'lscale', 1.0)      # 쪽 채움: 글자 크기는 두고 줄 간격으로 맞춘다
        if line_type == 'PERCENT' and ls != 1.0 and line > 104:
            line = int(round(min(max(line * ls, 112), 195)))
        key = (align, line, left, indent, prev, nxt, tab, keep_word, border, line_type, keep_next)
        if key in self.pp_ids:
            return self.pp_ids[key]
        i = self.next_pp
        self.next_pp += 1
        self.pp_keep[i] = keep_word
        # 한글의 내어쓰기: 첫 줄은 left, 둘째 줄부터 left+|intent|. 그래서 left를 첫 줄 위치로 바꿔 적는다.
        L, I_, P, N = mm(left + indent if indent < 0 else left), mm(indent), mm(prev), mm(nxt)
        brk = 'BREAK_WORD' if keep_word else 'KEEP_WORD'  # 한글: 한글 단위 BREAK_WORD=어절, KEEP_WORD=글자
        lv = line if line_type == 'PERCENT' else int(round(line * 100))

        def margin(k):
            return (f'<hh:margin><hc:intent value="{I_ * k}" unit="HWPUNIT"/><hc:left value="{L * k}" unit="HWPUNIT"/>'
                    f'<hc:right value="0" unit="HWPUNIT"/><hc:prev value="{P * k}" unit="HWPUNIT"/>'
                    f'<hc:next value="{N * k}" unit="HWPUNIT"/></hh:margin>'
                    f'<hh:lineSpacing type="{line_type}" value="{lv if line_type == "PERCENT" else lv * k}" unit="HWPUNIT"/>')
        bfid = border if border is not None else 2
        x = (f'<hh:paraPr id="{i}" tabPrIDRef="{tab}" condense="0" fontLineHeight="0" snapToGrid="0" '
             f'suppressLineNumbers="0" checked="0" textDir="LTR"><hh:align horizontal="{align}" vertical="BASELINE"/>'
             f'<hh:heading type="NONE" idRef="0" level="0"/>'
             f'<hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="{brk}" widowOrphan="0" '
             f'keepWithNext="{1 if keep_next else 0}" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/>'
             f'<hh:autoSpacing eAsianEng="0" eAsianNum="0"/>'
             f'<hp:switch><hp:case hp:required-namespace="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar">{margin(1)}</hp:case>'
             f'<hp:default>{margin(2)}</hp:default></hp:switch>'
             f'<hh:border borderFillIDRef="{bfid}" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" '
             f'connect="0" ignoreMargin="0"/></hh:paraPr>')
        self.pp_xml.append(x)
        self.pp_ids[key] = i
        return i

    def img_item(self, path):
        """그림 파일을 문서에 싣고 그 이름(image1, image2, …)을 돌려준다. 같은 파일은 한 번만 싣는다."""
        found = [it for it, pth, _ in self.images if pth == path]
        if found:
            return found[0]
        item = f'image{len(self.images) + 1}'
        self.images.append((item, path, os.path.splitext(path)[1].lower().lstrip('.')))
        return item

    def bf(self, fill=None, l=None, r=None, t=None, b=None, all=None, img=None, img_mode='TOTAL', grad=None, diag=None):
        """테두리: (종류, 굵기mm, 색) 튜플. 종류 SOLID/DASH/DOT/DOUBLE_SLIM/NONE.
        fill: 바탕색. img: 바탕 그림 파일(칸 크기에 맞춰 늘인다. img_mode='TILE'이면 바둑판). grad: (색1, 색2, 각도) 그러데이션."""
        if all is not None:
            l = r = t = b = all

        def norm(x):
            return x if x else ('NONE', 0.1, '#000000')
        sides = tuple(norm(x) for x in (l, r, t, b))
        key = (fill, sides) if not (img or grad or diag) else (fill, sides, img, img_mode, grad, diag)
        if key in self.bf_ids:
            return self.bf_ids[key]
        i = self.next_bf
        self.next_bf += 1
        names = ['leftBorder', 'rightBorder', 'topBorder', 'bottomBorder']
        bx = ''.join(f'<hh:{n} type="{s[0]}" width="{s[1]} mm" color="{s[2]}"/>' for n, s in zip(names, sides))
        if img:
            fx = (f'<hc:fillBrush><hc:imgBrush mode="{img_mode}"><hc:img binaryItemIDRef="{self.img_item(img)}" bright="0" contrast="0" '
                  f'effect="REAL_PIC" alpha="0"/></hc:imgBrush></hc:fillBrush>')
        elif grad:
            fx = (f'<hc:fillBrush><hc:gradation type="LINEAR" angle="{grad[2] if len(grad) > 2 else 0}" centerX="0" centerY="0" step="255" colorNum="2" '
                  f'stepCenter="50" alpha="0"><hc:color value="{grad[0]}"/><hc:color value="{grad[1]}"/></hc:gradation></hc:fillBrush>')
        else:
            fx = (f'<hc:fillBrush><hc:winBrush faceColor="{fill}" hatchColor="#999999" alpha="0"/></hc:fillBrush>'
                  if fill else '')
        sl = 'CENTER' if diag == '/' else 'NONE'
        bsl = 'CENTER' if diag == chr(92) else 'NONE'      # chr(92) = 역빗금(파이썬 3.11 이하는 f-string 안에 역빗금을 못 쓴다)
        x = (f'<hh:borderFill id="{i}" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0">'
             f'<hh:slash type="{sl}" Crooked="0" isCounter="0"/>'
             f'<hh:backSlash type="{bsl}" Crooked="0" isCounter="0"/>'
             f'{bx}<hh:diagonal type="SOLID" width="{sides[3][1] if diag else 0.1} mm" color="{sides[3][2] if diag else "#000000"}"/>{fx}</hh:borderFill>')
        self.bf_xml.append(x)
        self.bf_ids[key] = i
        return i

    # ------------------------------------------------------------------ 글자
    def _next_pid(self):
        self.pid += 1
        return self.pid

    def _next_oid(self):
        self.oid += 1
        return self.oid

    def runs(self, text, size=None, color='#222222', bold=False, font=None, spacing=0, ratio=100):
        """마크업을 run XML 목록으로."""
        size = self.base_size if size is None else size
        out = []
        if text.startswith('▸⇥'):
            # 글머리 기호는 작게: 기호 폭이 내어쓰기 폭보다 좁아야 한글의 자동 탭이 내어쓰기 위치에 멈춘다.
            # 글머리표: 내용에는 늘 '▸⇥'로 적고, 보이는 모양·색·크기는 문서 설정(bullet_glyph, bullet_color, bullet_scale)이 정한다
            out.append((getattr(self, 'bullet_glyph', '▸'), self.cp(round(size * getattr(self, 'bullet_scale', 0.7), 1), getattr(self, 'bullet_color', '#5A6A85'),
                                                                  False, None, '돋움', ratio, 0)))
            text = text[1:]
        pat = re.compile(r'(\*\*.+?\*\*|\{[cbshmudgn]:[0-9A-Fa-f]{6}:.+?\}|«[^»]+»|‹[^›]+›|⟦[^⟧]+⟧|⟪[^⟫]+⟫|⇥|⇢)')
        LB = '↵'      # 문단 안 줄 나눔(구절 단위로 줄을 정할 때)
        pos = 0
        for m in pat.finditer(text):
            if m.start() > pos:
                out.append((text[pos:m.start()], self.cp(size, color, bold, None, font, ratio, spacing)))
            tok = m.group(0)
            if tok.startswith('**'):
                out.append((tok[2:-2], self.cp(size, color, True, None, font, ratio, spacing)))
            elif tok.startswith('{'):
                kind, col, body = tok[1], '#' + tok[3:9], tok[10:-1]
                if kind == 'c':
                    out.append((body, self.cp(size, col, bold, None, font, ratio, spacing)))
                elif kind == 'b':
                    out.append((body, self.cp(size, col, True, None, font, ratio, spacing)))
                elif kind == 'h':
                    out.append((body, self.cp(size, '#1A1A1A', True, col, font, ratio, spacing)))
                elif kind == 'm':   # 형광펜(굵게 없음: 줄바꿈이 바뀌지 않음)
                    out.append((body, self.cp(size, color, bold, col, font, ratio, spacing)))
                elif kind == 'g':   # 제목 글꼴(고딕) 굵은 색 글자: 프로그램 이름·로고
                    out.append((body, self.cp(size, col, True, None, '헤드', ratio, spacing)))
                elif kind == 'n':   # 밑줄만(굵게 없음): 시험지 지문의 ㉠ 어구
                    out.append((body, self.cp(size, color, bold, None, font, ratio, spacing, underline=col)))
                elif kind == 'u':   # 굵게 + 색 밑줄(글자는 본문 색)
                    out.append((body, self.cp(size, color, True, None, font, ratio, spacing, underline=col)))
                elif kind == 'd':   # 굵은 색 글자 + 강조점(글자 위 점)
                    out.append((body, self.cp(size, col, True, None, font, ratio, spacing, sym='DOT_ABOVE')))
                else:
                    out.append((body, self.cp(size - 1, col, bold, None, font, ratio, spacing)))
            elif tok[0] in '⟪⟦' and tok[1:-1] not in ICONS:      # 등록하지 않은 이름은 글자로 둔다
                out.append((tok[1:-1], self.cp(size, color, True, None, font, ratio, spacing)))
            elif tok.startswith('⟪'):      # 큰 그림 표지: 높이 4.0mm(Doc.big_icon으로 바꿈)
                key = tok[1:-1]
                from PIL import Image as _I
                _w, _h = _I.open(ICONS[key]).size
                hmm = getattr(self, 'big_icon', 4.0)
                out.append(('\x00PIC', self.pic(ICONS[key], hmm * _w / _h, hmm)))
            elif tok[0] in '«‹' and tok[1:-1] in ICONS:      # 그림을 등록한 이름표는 그림으로
                key = tok[1:-1]
                from PIL import Image as _I
                _w, _h = _I.open(ICONS[key]).size
                hmm = size * 0.3528 * ICON_SCALE.get(key, 1.0)
                out.append(('\x00PIC', self.pic(ICONS[key], hmm * _w / _h, hmm)))
            elif tok.startswith('«'):
                key = tok[1:-1]
                col = BADGE.get(key, BADGE_DEFAULT[0])
                out.append((' ' + key + ' ', self.cp(size - 0.5, '#FFFFFF', True, col, font, ratio, 0)))
            elif tok.startswith('‹'):
                key = tok[1:-1]
                out.append((' ' + key + ' ', self.cp(size - 0.5, BADGE.get(key, BADGE_DEFAULT[0]), True,
                                                              LIGHT.get(key, BADGE_DEFAULT[1]), font, ratio, 0)))
            elif tok == '⇥':
                out.append(('\t', self.cp(size, color, bold, None, font, ratio, spacing)))
            elif tok == '⇢':
                out.append(('\x00RTAB', self.cp(size, color, bold, None, font, ratio, spacing)))
            elif tok.startswith('⟦'):
                key = tok[1:-1]
                hmm = size * 0.3528 * ICON_SCALE.get(key, 0.98)
                path = ICONS[key]
                from PIL import Image as _I
                _w, _h = _I.open(path).size
                out.append(('\x00PIC', self.pic(path, hmm * _w / _h, hmm)))
                # 아이콘 뒤 가는 빈칸: 닫는 괄호·가운뎃점·쉼표 앞에는 두지 않는다(그 자리에서 줄이 갈라져 ')'만 다음 줄로 가는 일을 막음)
                if text[m.end():m.end() + 1] not in (')', '·', ',', '.', ']', '⟦', ''):
                    out.append((' ', self.cp(max(size - 4, 2), color, bold, None, font, ratio, 0)))
            pos = m.end()
        if pos < len(text):
            out.append((text[pos:], self.cp(size, color, bold, None, font, ratio, spacing)))
        xml = []
        for t, c in out:
            if t == '\x00PIC':
                xml.append(f'<hp:run charPrIDRef="{self.cp(size, color, bold, None, font)}">{c}<hp:t/></hp:run>')
            elif t == '\t':
                xml.append(f'<hp:run charPrIDRef="{c}"><hp:t><hp:tab width="0" leader="0" type="1"/></hp:t></hp:run>')
            elif t == '\x00RTAB':      # 오른쪽 탭 + 점선 채움(차례의 쪽 번호 앞)
                xml.append(f'<hp:run charPrIDRef="{c}"><hp:t><hp:tab width="0" leader="3" type="2"/></hp:t></hp:run>')
            else:
                # U+00A0 = 묶음 빈칸(줄 끝에서 앞뒤 낱말이 갈라지지 않음)
                xml.append(f'<hp:run charPrIDRef="{c}"><hp:t>{escape(t).replace(chr(160), "<hp:nbSpace/>").replace(LB, "<hp:lineBreak/>")}</hp:t></hp:run>')
        if not xml:
            xml.append(f'<hp:run charPrIDRef="{self.cp(size, color, bold, None, font)}"><hp:t/></hp:run>')
        return ''.join(xml)

    # ------------------------------------------------------------------ 구절 단위 줄 나눔(좁은 칸)
    # rhwp 조판에서 잰 글자 너비(em)보다 조금 넓게 잡은 값(한글은 숫자·기호·빈칸이 2~5% 넓다)
    _CW = {' ': 0.5, chr(160): 0.5, '.': 0.27, ',': 0.27, ':': 0.27, ';': 0.27, "'": 0.27, '(': 0.33, ')': 0.33, '[': 0.33, ']': 0.33, '·': 0.3,
           '~': 0.7, '-': 0.42, '/': 0.42, '%': 0.85, '+': 0.62, '=': 0.62, '<': 0.62, '>': 0.62, '&': 0.72, '*': 0.5, '"': 0.36,
           '「': 0.6, '」': 0.6, '『': 0.6, '』': 0.6, '‘': 0.3, '’': 0.3, '“': 0.4, '”': 0.4}

    def est_mm(self, s_, size, ratio=100):
        """마크업이 든 글 한 토막의 너비 어림(mm)."""
        t = re.sub(r'\{[a-z]:[0-9A-Fa-f]{6}:', '', s_).replace('}', '').replace('**', '')
        em, big, i = 0.0, 0, 0
        while i < len(t):
            c = t[i]
            if c == '⟦' and '⟧' in t[i:]:
                i = t.index('⟧', i) + 1; em += 1.2; continue
            if c == '⟪' and '⟫' in t[i:]:
                i = t.index('⟫', i) + 1; big += 1; continue
            if c in '«‹' and (('»' in t[i:]) or ('›' in t[i:])):
                j = min(x for x in (t.find('»', i), t.find('›', i)) if x >= 0)
                inner = t[i + 1:j]; i = j + 1
                em += 1.0 if inner in ICONS else (0.95 * sum(0.97 if ord(x) > 0x2E7F else 0.56 for x in inner) + 0.95)
                continue
            if c in ('⇥', '▸', '⇢'):
                i += 1; continue
            o = ord(c)
            if c in self._CW: em += self._CW[c]
            elif o > 0x2E7F or 0x2460 <= o <= 0x24FF or c in '→←↔↑↓○●■□▶◆※❑❍':
                em += 0.97
            elif c.isdigit(): em += 0.56
            elif c.isupper(): em += 0.66
            else: em += 0.54
            i += 1
        return em * size * getattr(self, 'fscale', 1.0) * 0.3528 * ratio / 100.0 * getattr(self, '_mfac', 1.0) + big * getattr(self, 'big_icon', 4.0) * 1.03

    def _pw(self, body, cap, size, ratio, balance=False):
        """구절 자리에서 나눈 줄 목록. 나눌 필요가 없으면 [body], 한 토막이 칸보다 길면 None.
        나눌 수 있는 자리: 띄어쓰기, 그리고 여는 괄호 앞(낱말에 붙은 괄호 풀이를 다음 줄로 넘길 수 있다).
        balance=True(가운데 맞춘 글): 줄 길이를 고르게. False(왼쪽 맞춘 글): 앞줄을 85% 넘게 채우고 마지막 줄만 짧게
        (고르게 나누면 왼쪽 맞춘 넓은 칸에서 줄마다 오른쪽이 비어 '일찍 꺾인' 글로 보인다)."""
        toks, glue = [], []      # glue[i]: 앞 토막과 띄어쓰기 없이 붙어 있음
        for k, part in enumerate(body.split(' ')):
            sub = re.split(r'(?<=[가-힣0-9A-Za-z」])(?=\()', part)
            for q, x in enumerate(sub):
                if x == '': continue
                toks.append(x); glue.append(q > 0)
        n = len(toks)
        w = [self.est_mm(t, size, ratio) for t in toks]
        sp = self.est_mm(' ', size, ratio)
        gap = lambda j: 0.0 if glue[j] else sp
        if sum(w) + sum(gap(j) for j in range(1, n)) <= cap:
            return [body]
        if max(w) > cap:
            return None
        core = lambda t: len(re.sub(r'[^0-9A-Za-z가-힣○]', '', re.sub(r'\{[a-z]:[0-9A-Fa-f]{6}:', '', t)))
        join = lambda a, b: ''.join((('' if (glue[k] or k == a) else ' ') + toks[k]) for k in range(a, b + 1))
        depth, d_ = [], 0      # 토막 뒤에서 나누면 괄호 안인가
        for t in toks:
            d_ += t.count('(') - t.count(')'); depth.append(d_ > 0)
        INF = 1e9
        best = [(INF, None)] * (n + 1); best[n] = (0.0, None)
        for i in range(n - 1, -1, -1):
            lw = 0.0
            for j in range(i, n):
                lw += w[j] + (gap(j) if j > i else 0.0)
                if lw > cap: break
                fill = lw / cap
                if j == n - 1:
                    c = 0.0 if fill >= 0.2 else (0.2 - fill) * 3      # 마지막 줄은 다섯 분의 1만 차면 된다(앞줄을 덜 비운다)
                    if core(join(i, n - 1)) <= 4 and i > 0: c += 6.0
                else:
                    c = (1 - fill) ** 2 if balance else (max(0.0, 0.86 - fill) ** 2) * 4.0
                    if depth[j]: c += 0.5
                    if glue[j + 1]: c -= 0.03      # 여는 괄호 앞: 낱말 사이를 가르는 것보다 낫다
                    # 쉼표·쌍점·닫는 괄호 뒤는 구절이 끝나는 자리: 줄이 절반 넘게 찼으면 여기서 나누는 쪽을 고른다
                    if toks[j].endswith((',', ':', ')')) and fill >= 0.5: c -= 0.12
                    # '…하게 / 한다'처럼 서술어의 끝 낱말만 다음 줄로 보내지 않는다
                    nx = re.sub(r'[^가-힣]', '', toks[j + 1])
                    if 1 <= len(nx) <= 2 and nx.endswith(('다', '함', '됨', '임', '음')): c += 0.2
                tot = 10.0 + c + best[j + 1][0]
                if tot < best[i][0]: best[i] = (tot, j)
        out, i = [], 0
        while i < n:
            j = best[i][1]
            if j is None: return None
            out.append(join(i, j)); i = j + 1
        return out

    def phrase_wrap(self, text, width_mm, size, ratio=100, hang=None, squeeze=False, balance=False, font=None):
        keep = getattr(self, '_mfac', 1.0)
        # 글꼴마다 글자 폭이 다르다: 한컴 윤고딕은 함초롬보다 한글 낱자가 좁다(한글과 렌더러 모두 약 0.88em). 어림을 그만큼 줄여
        # 넓은 칸에서 줄이 일찍 꺾이지 않게 한다. 줄마다 칸 너비의 95% 안에 드는 여유는 그대로 둔다.
        fn = font or getattr(self, 'base_font', '') or ''
        self._mfac = 0.93 if '윤고딕' in str(fn) else 1.0
        try:
            return self._phrase_wrap(text, width_mm, size, ratio, hang, squeeze, balance)
        finally:
            self._mfac = keep

    def _phrase_wrap(self, text, width_mm, size, ratio=100, hang=None, squeeze=False, balance=False):
        """어절 단위 칸의 글을 구절(띄어쓰기) 자리에서 직접 나눈다(↵). (글, 장평)을 돌려준다.
        줄마다 칸 너비의 95% 안에 들게 하고(한글과 렌더러의 글자 폭 차이에도 칸을 넘지 않게), 왼쪽 맞춘 글은 앞줄을 넉넉히 채우고
        가운데 맞춘 글(balance=True)은 줄 길이를 고르게 고른다. 여유를 두느라 줄이 늘거나, 마지막 줄이 한두 낱말로 남거나,
        괄호 안에서 줄이 갈리거나, 한 토막이 칸보다 길면 장평을 97→94→91→88%로 좁혀 푼다(사람이 한글에서 하는 방식).
        한글과 rhwp의 줄나눔 차이에 기대지 않으므로 어디서 열어도 같은 자리에서 줄이 바뀐다."""
        if '↵' in text or not text or ' ' not in text:
            return text, ratio
        if '⇥' in text:      # 말머리(▸, 이름표) 뒤 내어쓰기 문단: 말머리 너비만큼 줄 너비가 준다
            k_ = text.index('⇥') + 1
            head, body = text[:k_], text[k_:]
            if hang is None:
                hang = size * getattr(self, 'fscale', 1.0) * 0.3528 * 1.04
        else:
            head, body, hang = '', text, 0.0
        if ' ' not in body:
            return text, ratio
        full = width_mm - hang
        core = lambda t: len(re.sub(r'[^0-9A-Za-z가-힣○]', '', re.sub(r'\{[a-z]:[0-9A-Fa-f]{6}:', '', t)))

        def bad(ln):
            b = 0
            if len(ln) > 1 and core(ln[-1]) <= 4: b += 2      # 꼬리 줄
            d_ = 0
            for x in ln[:-1]:
                d_ += x.count('(') - x.count(')')
                if d_ > 0:
                    b += 1; break      # 괄호 안에서 줄이 갈림
            return b
        nat = self._pw(body, full * 0.995, size, ratio, balance)
        if nat is not None and len(nat) == 1 and self.est_mm(body, size, ratio) <= full * 0.95:
            return text, ratio
        cands = []
        for k in (1.0, 0.97, 0.94, 0.91, 0.88):
            ln = self._pw(body, full * 0.95, size, ratio * k, balance)
            if ln is not None:
                cands.append((len(ln), bad(ln), k, ln))
        if not cands:
            return text, ratio
        # squeeze=True: 장평을 88%까지 좁혀 줄 수를 가장 적게(한 줄에 거의 들어가는 글을 한 줄로)
        target = len(nat) if (nat is not None and not squeeze) else min(c[0] for c in cands)
        ok = [c for c in cands if c[0] <= target and c[1] == 0]
        if ok:
            best = ok[0]
        else:
            ok = [c for c in cands if c[0] <= target]
            best = min(ok, key=lambda c: (c[1], -c[2])) if ok else min(cands, key=lambda c: (c[0], c[1], -c[2]))
        return head + '↵'.join(best[3]), int(round(ratio * best[2]))

    @staticmethod
    def glue_tail(text):
        """어절 단위 문단의 꼬리 보호: 마지막 낱말이 네 글자 이하이면 앞 낱말과 묶음 빈칸으로 붙인다.
        줄이 바뀌더라도 한두 글자 낱말 하나만 다음 줄로 넘어가지 않고 두 낱말이 함께 넘어간다."""
        if '↵' in text or text.count(' ') < 2:
            return text
        core = lambda t: re.sub(r'[^0-9A-Za-z가-힣○]', '', re.sub(r'\{[a-z]:[0-9A-Fa-f]{6}:', '', t))
        for _ in range(2):
            i = text.rfind(' ')
            if i <= 0 or '⇥' in text[i:]:
                break
            if 1 <= len(core(text[i:])) <= 4:
                text = text[:i] + chr(160) + text[i + 1:]
            else:
                break
        return text

    def p(self, text='', pp=None, page_break=False, extra_runs='', after_runs='', **kw):
        pp = pp if pp is not None else self.pp()
        pid = self._next_pid()
        if self.pp_keep.get(pp, False) and getattr(self, 'tail_glue', True):
            text = self.glue_tail(text)
        # 인용 표시 '(저자, 2026c)'는 쉼표 뒤를 묶음 빈칸으로: 연도만 다음 줄로 넘어가지 않게
        text = re.sub(r'(\([^()\n]{1,26}),\s(\d{4}[a-c]?\))', lambda m: m.group(1) + ',' + chr(160) + m.group(2), text)
        # 수와 띄어 쓴 단위('월 100만 원', '1,068백만 원')는 묶음 빈칸으로: 수와 단위가 다른 줄로 갈리지 않게
        text = re.sub(r'(\d[\d,.]*(?:만|천|억|백만|천만)?) (원|명|곳|개|개월|시간|호|회|쪽|점|권|건|학급|차시)',
                      lambda m: m.group(1) + chr(160) + m.group(2), text)
        text = re.sub(r'(?<![가-힣])(월|주|연|총|약|매월|매주) (\d)', lambda m: m.group(1) + chr(160) + m.group(2), text)      # '월 100만 원', '주 1회'
        # 날짜 '2026. 12. 31.', '2. 23.(화)'는 묶음 빈칸으로: 날짜가 두 줄로 갈리지 않게('2.'만 줄 끝에 남지 않게)
        text = re.sub(r'(\d\.) (?=\d{1,2}\.(?:[\s(~)]|$|\d))', lambda m: m.group(1) + chr(160), text)
        key = _hashlib.md5(re.sub(r'\{([a-z]):[0-9A-Fa-f]{6}:', r'{\1:', re.sub(r'\s', '', text)).encode('utf8')).hexdigest()[:12]      # 줄 안 표기의 색 번호는 빼고 잰다(주제 색을 바꿔도 조정이 남게)
        self.pidmap[pid] = key      # 문단 번호 → 글 지문(내용이 바뀌어도 조정이 다른 문단으로 옮겨 가지 않게)
        if key in self.tight:   # 한두 글자만 넘어가는 문단: 자간을 살짝 줄임
            kw['spacing'] = kw.get('spacing', 0) + max(-5, int(round(self.tight[key])))      # 자간은 -5%까지만(그 이상 눌리면 글자가 붙어 보인다)
        body = extra_runs + self.runs(text, **kw) + after_runs      # after_runs: 글 뒤에 붙는 것(각주 등)
        return (f'<hp:p id="{pid}" paraPrIDRef="{pp}" styleIDRef="0" pageBreak="{1 if page_break else 0}" '
                f'columnBreak="0" merged="0">{body}</hp:p>')

    def footnote(self, text, size=None):
        """각주를 다는 run XML. d.p('본문', after_runs=d.footnote('각주 글'))처럼 문단 끝에 붙인다."""
        self._fn = getattr(self, '_fn', 0) + 1
        size = size or max(self.base_size - 1.5, 7.5)
        body = self.runs(' ' + text, size=size)
        return (f'<hp:run charPrIDRef="{self.cp(self.base_size)}"><hp:ctrl><hp:footNote number="{self._fn}" suffixChar="41" instId="{self._next_oid()}">'
                f'<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="TOP" linkListIDRef="0" linkListNextIDRef="0" '
                f'textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">'
                f'<hp:p id="{self._next_pid()}" paraPrIDRef="{self.pp(align="LEFT", line=130)}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">'
                f'<hp:run charPrIDRef="{self.cp(size)}"><hp:ctrl><hp:autoNum num="{self._fn}" numType="FOOTNOTE">'
                f'<hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/></hp:autoNum></hp:ctrl></hp:run>'
                f'{body}</hp:p></hp:subList></hp:footNote></hp:ctrl></hp:run>')

    def colpr(self, n=1, gap_mm=6.0, line=None, balance=False):
        """다단 설정 run XML. n=1이면 한 단으로 돌아간다. line=(종류, 굵기mm, 색)이면 단 사이에 선을 긋는다."""
        ln = (f'<hp:colLine type="{line[0]}" width="{line[1]} mm" color="{line[2]}"/>' if (line and n > 1) else '')
        return (f'<hp:run charPrIDRef="{self.cp(1.0)}"><hp:ctrl><hp:colPr id="" type="{"BALANCED_NEWSPAPER" if (n > 1 and balance) else "NEWSPAPER"}" layout="LEFT" colCount="{n}" sameSz="1" '
                f'sameGap="{mm(gap_mm) if n > 1 else 0}">{ln}</hp:colPr></hp:ctrl></hp:run>')

    def link_runs(self, text, url, size=None, color='#1F4E9E', underline=True):
        """하이퍼링크 run XML(한글의 '하이퍼링크' 필드). 글을 누르면 url이 열린다."""
        fid = self._next_oid() + 900000
        esc = escape(url)
        cmd = escape(url.replace('\\', '\\\\').replace(':', '\\:').replace(';', '\\;')) + ';1;0;0;'      # 한글 하이퍼링크 명령 문자열: 역빗금·쌍점·쌍반점을 역빗금으로 지운다
        begin = (f'<hp:run charPrIDRef="{self.cp(size)}"><hp:ctrl><hp:fieldBegin id="{fid}" type="HYPERLINK" name="" editable="0" dirty="1" zorder="-1" fieldid="{fid}">'
                 f'<hp:parameters cnt="6" name=""><hp:integerParam name="Prop">0</hp:integerParam><hp:stringParam name="Command">{cmd}</hp:stringParam>'
                 f'<hp:stringParam name="Path">{esc}</hp:stringParam><hp:stringParam name="Category">HWPHYPERLINK_TYPE_URL</hp:stringParam>'
                 f'<hp:stringParam name="TargetType">HWPHYPERLINK_TARGET_BOOKMARK</hp:stringParam><hp:stringParam name="DocOpenType">HWPHYPERLINK_JUMP_CURRENTTAB</hp:stringParam>'
                 f'</hp:parameters></hp:fieldBegin></hp:ctrl></hp:run>')
        body = f'<hp:run charPrIDRef="{self.cp(size, color, underline=underline)}"><hp:t>{escape(text)}</hp:t></hp:run>'
        end = f'<hp:run charPrIDRef="{self.cp(size)}"><hp:ctrl><hp:fieldEnd beginIDRef="{fid}" fieldid="{fid}"/></hp:ctrl><hp:t/></hp:run>'
        return begin + body + end

    def p_obj(self, obj_xml, pp=None, page_break=False, before='', after=''):
        """표·그림 같은 개체를 담은 문단."""
        pp = pp if pp is not None else self.pp(align='LEFT', line=100)
        c = self.cp(1.0)
        return (f'<hp:p id="{self._next_pid()}" paraPrIDRef="{pp}" styleIDRef="0" pageBreak="{1 if page_break else 0}" '
                f'columnBreak="0" merged="0">{before}<hp:run charPrIDRef="{c}">{obj_xml}<hp:t/></hp:run>{after}</hp:p>')

    # ------------------------------------------------------------------ 글상자(한글 도형)
    def rect_text(self, w_mm, h_mm, paras_xml, fill='#FFFFFF', grad=None, line=('SOLID', 0.3, '#000000'), round_=0,
                  margin=(1.0, 1.0, 0.5, 0.5), valign='CENTER', shadow=None):
        """글자처럼 취급하는 사각형 글상자. 요소 순서와 속성은 한글이 저장한 hwpx를 그대로 따른다.
        round_: 모서리 둥글기(0~50). grad=(색1, 색2, 각도). line=(SOLID|DOUBLE_SLIM|DASH|NONE, mm, 색)."""
        W_, H_ = mm(w_mm), mm(h_mm)
        oid = self._next_oid()
        st, lw, lc = line
        if grad:
            fx = (f'<hc:fillBrush><hc:gradation type="LINEAR" angle="{grad[2]}" centerX="0" centerY="0" step="255" colorNum="2" stepCenter="50" alpha="0">'
                  f'<hc:color value="{grad[0]}"/><hc:color value="{grad[1]}"/></hc:gradation></hc:fillBrush>')
        elif fill:
            fx = f'<hc:fillBrush><hc:winBrush faceColor="{fill}" hatchColor="#999999" alpha="0"/></hc:fillBrush>'
        else:
            fx = ''
        sh = (f'<hp:shadow type="{shadow[0]}" color="{shadow[1]}" offsetX="{shadow[2]}" offsetY="{shadow[2]}" alpha="0"/>' if shadow
              else '<hp:shadow type="NONE" color="#B2B2B2" offsetX="0" offsetY="0" alpha="0"/>')
        return (f'<hp:rect id="{oid}" zOrder="{oid}" numberingType="PICTURE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" '
                f'href="" groupLevel="0" instid="{oid}" ratio="{round_}">'
                f'<hp:offset x="0" y="0"/><hp:orgSz width="{W_}" height="{H_}"/><hp:curSz width="{W_}" height="{H_}"/><hp:flip horizontal="0" vertical="0"/>'
                f'<hp:rotationInfo angle="0" centerX="{W_ // 2}" centerY="{H_ // 2}" rotateimage="1"/>'
                f'<hp:renderingInfo><hc:transMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:scaMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/>'
                f'<hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/></hp:renderingInfo>'
                f'<hp:lineShape color="{lc}" width="{mm(lw)}" style="{st}" endCap="FLAT" headStyle="NORMAL" tailStyle="NORMAL" headfill="1" tailfill="1" '
                f'headSz="SMALL_SMALL" tailSz="SMALL_SMALL" outlineStyle="NORMAL" alpha="0"/>'
                f'{fx}{sh}'
                f'<hp:drawText lastWidth="{W_}" name="" editable="0"><hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="{valign}" '
                f'linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">{paras_xml}</hp:subList>'
                f'<hp:textMargin left="{mm(margin[0])}" right="{mm(margin[1])}" top="{mm(margin[2])}" bottom="{mm(margin[3])}"/></hp:drawText>'
                f'<hc:pt0 x="0" y="0"/><hc:pt1 x="{W_}" y="0"/><hc:pt2 x="{W_}" y="{H_}"/><hc:pt3 x="0" y="{H_}"/>'
                f'<hp:sz width="{W_}" widthRelTo="ABSOLUTE" height="{H_}" heightRelTo="ABSOLUTE" protect="0"/>'
                f'<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="0" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="PARA" '
                f'vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>'
                f'<hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:shapeComment>사각형입니다.</hp:shapeComment></hp:rect>')

    # ------------------------------------------------------------------ 그림
    @staticmethod
    def float_pos(float_):
        """떠 있는 개체의 자리 XML. float_ = {'x': mm, 'y': mm, 'rel': 'PAPER'|'PAGE'|'PARA', 'wrap': 'BEHIND_TEXT'|'IN_FRONT_OF_TEXT'|'TOP_AND_BOTTOM'}"""
        rel = float_.get('rel', 'PAPER')
        hrel = float_.get('hrel', 'COLUMN' if rel == 'PARA' else rel)
        flow = 1 if rel == 'PARA' else 0
        return (f'<hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="{flow}" allowOverlap="{0 if flow else 1}" holdAnchorAndSO="0" vertRelTo="{rel}" horzRelTo="{hrel}" '
                f'vertAlign="TOP" horzAlign="{float_.get("align", "LEFT")}" vertOffset="{mm(float_.get("y", 0))}" horzOffset="{mm(float_.get("x", 0))}"/>')

    def pic(self, path, w_mm, h_mm=None, treat_as_char=True, float_=None, alt='그림입니다.'):
        """그림. float_를 주면 글자처럼 취급하지 않고 그 자리에 띄운다(표지 바탕, 쪽 장식): {'x': 0, 'y': 0, 'rel': 'PAPER', 'wrap': 'BEHIND_TEXT'}"""
        if os.path.exists(path):
            im = Image.open(path)
            pw, ph = im.size
            try:
                if im.getexif().get(0x0112, 1) in (5, 6, 7, 8):      # 휴대전화 세로 사진: 저장할 때 돌려 넣으므로 가로세로를 바꿔 잰다
                    pw, ph = ph, pw
            except Exception:
                pass
        else:
            assert h_mm is not None, path
            pw, ph = int(w_mm * 16), int(h_mm * 16)
        if h_mm is None:
            h_mm = w_mm * ph / pw
        item = self.img_item(path)
        W, H = mm(w_mm), mm(h_mm)
        wrap = float_.get('wrap', 'BEHIND_TEXT') if float_ else 'TOP_AND_BOTTOM'
        om = [mm(v) for v in (float_.get('margin', (0, 0, 0, 0)) if float_ else (0, 0, 0, 0))]
        pos = self.float_pos(float_) if float_ else (
            f'<hp:pos treatAsChar="{1 if treat_as_char else 0}" affectLSpacing="0" flowWithText="1" allowOverlap="0" '
            f'holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>')
        dw, dh = pw * 75, ph * 75
        oid = self._next_oid()
        return (f'<hp:pic id="{oid}" zOrder="{oid}" numberingType="PICTURE" textWrap="{wrap}" textFlow="BOTH_SIDES" '
                f'lock="0" dropcapstyle="None" href="" groupLevel="0" instid="{oid + 500000}" reverse="0">'
                f'<hp:offset x="0" y="0"/><hp:orgSz width="{W}" height="{H}"/><hp:curSz width="{W}" height="{H}"/>'
                f'<hp:flip horizontal="0" vertical="0"/><hp:rotationInfo angle="0" centerX="{W // 2}" centerY="{H // 2}" rotateimage="1"/>'
                f'<hp:renderingInfo><hc:transMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/>'
                f'<hc:scaMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/>'
                f'</hp:renderingInfo><hc:img binaryItemIDRef="{item}" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/>'
                f'<hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="{W}" y="0"/><hc:pt2 x="{W}" y="{H}"/><hc:pt3 x="0" y="{H}"/></hp:imgRect>'
                f'<hp:imgClip left="0" right="{dw}" top="0" bottom="{dh}"/><hp:inMargin left="0" right="0" top="0" bottom="0"/>'
                f'<hp:imgDim dimwidth="{dw}" dimheight="{dh}"/><hp:effects/>'
                f'<hp:sz width="{W}" widthRelTo="ABSOLUTE" height="{H}" heightRelTo="ABSOLUTE" protect="0"/>'
                f'{pos}'
                f'<hp:outMargin left="{om[0]}" right="{om[1]}" top="{om[2]}" bottom="{om[3]}"/><hp:shapeComment>{escape(alt)}</hp:shapeComment></hp:pic>')

    # ------------------------------------------------------------------ 표
    GRID = ('SOLID', 0.15, '#000000')

    def table(self, cols, rows, heights=None, margin=(1.8, 1.8, 1.0, 1.0), out_margin=0.0, repeat_header=False,
              page_break='CELL', grid=None, caption=None, caption_side='TOP', flow=False):
        """flow=True: 글자처럼 취급하지 않는 표(쪽을 넘으면 칸 단위로 나뉜다. 제목 줄 반복은 이때만 듣는다).
        cols: 열 너비(mm). rows: 행 목록, 행은 Cell 목록(병합으로 가려진 자리는 넣지 않음).
        grid=True: 테두리·바탕이 있는 모든 칸의 구분선을 검은 실선으로 통일(테두리 없는 자리 칸은 그대로).
        self.defer가 참이면 XML 대신 TableSpec(나중에 여러 표를 한 표로 합칠 재료)을 돌려준다."""
        if grid is None:
            grid = getattr(self, 'grid_mode', True)
        if getattr(self, 'defer', False):
            return TableSpec(list(cols), rows, list(heights or [5.0] * len(rows)), margin, grid)
        return self._table_xml(cols, rows, heights, margin, out_margin, repeat_header, page_break, grid, caption, caption_side, flow)

    def render(self, t):
        """TableSpec이면 XML로, 이미 XML이면 그대로."""
        if isinstance(t, TableSpec):
            return self._table_xml(t.cols, t.rows, t.heights, t.margin, 0.0, False, 'CELL', t.grid)
        return t

    def _freeze(self, t):
        """표의 일괄 선 규칙(grid)을 칸마다의 테두리로 굳히고 칸 여백을 칸에 적는다(합칠 준비)."""
        rev = {v: k[0] for k, v in self.bf_ids.items()}
        ncol, nrow = len(t.cols), len(t.rows)
        occ = [[False] * ncol for _ in range(nrow)]
        K = '#000000'
        for ri, row in enumerate(t.rows):
            ci = 0
            for cell in row:
                while ci < ncol and occ[ri][ci]:
                    ci += 1
                cs, rs = cell.cs, cell.rs
                for rr in range(ri, min(ri + rs, nrow)):
                    for cc in range(ci, min(ci + cs, ncol)):
                        occ[rr][cc] = True
                cell._ci = ci
                if cell.margin is None:
                    cell.margin = t.margin
                if cell.bfid is not None and not getattr(cell, 'nogrid', False) and t.grid:
                    top, bot, left, right = ri == 0, ri + rs >= nrow, ci == 0, ci + cs >= ncol
                    if t.grid is True:
                        TH = ('SOLID', 0.4, K)
                        b_ = dict(l=self.GRID, r=self.GRID, t=TH if top else self.GRID, b=TH if bot else self.GRID)
                    elif t.grid == 'open':
                        b_ = dict(t=('SOLID', 0.25, K) if top else ('SOLID', 0.12, K), b=('SOLID', 0.25, K) if bot else ('SOLID', 0.12, K),
                                  l=None if left else ('DOT', 0.12, K), r=None if right else ('DOT', 0.12, K))
                    else:   # frame: 묶은 표 안에서는 덩어리 사이도 가는 선
                        b_ = dict(t=('SOLID', 0.12, K), b=('SOLID', 0.12, K), l=('SOLID', 0.12, K), r=('SOLID', 0.12, K))
                    cell.bfid = self.bf(fill=rev.get(cell.bfid), **b_)
                cell.nogrid = True
                ci += cs
        t.grid = False
        return t

    def stack(self, specs):
        """너비가 같은 표 여러 개를 위아래로 이어 한 표로 만든다. 열 경계는 모두 합쳐 쓰고 칸은 열 합치기로 맞춘다(표 안의 표 없이 한 틀로 묶기)."""
        specs = [self._freeze(t) for t in specs]
        Wt = round(sum(specs[0].cols), 2)
        bnd = set()
        xs_all = []
        for t in specs:
            if abs(sum(t.cols) - Wt) > 0.06:
                raise ValueError(f'묶을 표의 너비가 다름: {sum(t.cols)} / {Wt}')
            xs, x = [0.0], 0.0
            for c in t.cols:
                x += c
                xs.append(round(x, 2))
            xs[-1] = Wt
            xs_all.append(xs)
            bnd.update(xs)
        uni = []
        for x in sorted(bnd):          # 0.35mm 안쪽으로 붙은 경계는 하나로
            if uni and x - uni[-1] < 0.35:
                continue
            uni.append(x)
        if Wt - uni[-1] > 0.001:
            uni[-1] = Wt
        idx = lambda x: min(range(len(uni)), key=lambda i: abs(uni[i] - x))
        cols = [round(uni[i + 1] - uni[i], 2) for i in range(len(uni) - 1)]
        rows, heights = [], []
        for t, xs in zip(specs, xs_all):
            for row in t.rows:
                for cell in row:
                    a, b = idx(xs[cell._ci]), idx(xs[cell._ci + cell.cs])
                    cell.cs = max(b - a, 1)
                rows.append(row)
            heights += list(t.heights)
        return TableSpec(cols, rows, heights, (0, 0, 0, 0), False)

    def with_left(self, t, w, cell):
        """표 왼쪽에 모든 행을 합친 이름 칸(세로 이름표)을 붙인다."""
        t = self._freeze(t)
        cell.rs = len(t.rows)
        if cell.margin is None:
            cell.margin = (0.3, 0.3, 0.3, 0.3)
        cell.nogrid = True
        rows = [[cell] + t.rows[0]] + t.rows[1:]
        return TableSpec([w] + t.cols, rows, t.heights, (0, 0, 0, 0), False)

    def _table_xml(self, cols, rows, heights=None, margin=(1.8, 1.8, 1.0, 1.0), out_margin=0.0, repeat_header=False,
                   page_break='CELL', grid=None, caption=None, caption_side='TOP', flow=False):
        # 제목 줄 반복: 머리 행 칸에 header="1"을 준다(표가 쪽을 넘으면 한글이 머리 행을 다시 그린다). 숫자를 주면 그만큼의 행이 머리다
        self._hdr_row = int(repeat_header) if not isinstance(repeat_header, bool) else (1 if repeat_header else 0)
        empty = [k for k, r in enumerate(rows) if not r]
        if empty:      # 시작하는 칸이 없는 줄(<hp:tr></hp:tr>)이 있으면 한글이 '파일을 읽거나 저장하는데 오류'로 열지 못한다
            raise ValueError(f'표의 {[k + 1 for k in empty]}번째 줄에서 시작하는 칸이 없습니다. 위 칸의 줄 합치기(rs)를 줄이거나 줄 수를 줄이세요(한글이 이 파일을 열지 못함)')
        bad = [k for k, c in enumerate(cols) if c <= 0.5]
        if bad:
            raise ValueError(f'표 열 너비가 0이거나 음수입니다(열 {bad}, 너비 {[round(cols[k], 1) for k in bad]}mm). 쪽이나 단이 좁으면 부품의 고정 너비를 줄이세요')
        cap = ''
        if caption:      # 표 캡션 개체(한글의 '캡션 넣기'와 같은 구조). caption은 문단 XML
            cap = (f'<hp:caption side="{caption_side}" fullSz="0" width="{mm(30)}" gap="{mm(1.5)}" lastWidth="{mm(sum(cols))}">'
                   f'<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="TOP" linkListIDRef="0" linkListNextIDRef="0" '
                   f'textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">{caption}</hp:subList></hp:caption>')
        rev = {v: k[0] for k, v in self.bf_ids.items()}
        ncol = len(cols)
        nrow = len(rows)
        heights = heights or [5.0] * nrow
        occ = [[False] * ncol for _ in range(nrow)]
        trs = []
        for ri, row in enumerate(rows):
            ci = 0
            tcs = []
            for cell in row:
                while ci < ncol and occ[ri][ci]:
                    ci += 1
                if ci >= ncol:
                    raise ValueError(f'표 칸 넘침: 행 {ri}')
                cs, rs = cell.cs, cell.rs
                for rr in range(ri, min(ri + rs, nrow)):
                    for cc in range(ci, min(ci + cs, ncol)):
                        occ[rr][cc] = True
                if grid is True and cell.bfid is not None and not getattr(cell, 'nogrid', False):
                    # 일반 표: 모든 칸 구분선 검은 실선, 표의 맨 위·맨 아래 선만 굵게
                    TH = ('SOLID', 0.4, '#000000')
                    cell.bfid = self.bf(fill=rev.get(cell.bfid), l=self.GRID, r=self.GRID,
                                        t=TH if ri == 0 else self.GRID, b=TH if ri + rs >= nrow else self.GRID)
                if grid in ('open', 'frame') and cell.bfid is not None and not getattr(cell, 'nogrid', False):
                    # 선을 줄인 표. open=가로선만(안쪽 세로선은 점선), frame=바깥 테두리+가로선
                    top, bot, left, right = ri == 0, ri + rs >= nrow, ci == 0, ci + cs >= ncol
                    K = '#000000'
                    if grid == 'open':
                        t = ('SOLID', 0.25, K) if top else ('SOLID', 0.12, K)
                        b = ('SOLID', 0.25, K) if bot else ('SOLID', 0.12, K)
                        l = None if left else ('DOT', 0.12, K)
                        r = None if right else ('DOT', 0.12, K)
                    else:
                        t = ('SOLID', 0.3, K) if top else ('SOLID', 0.12, K)
                        b = ('SOLID', 0.3, K) if bot else ('SOLID', 0.12, K)
                        l = ('SOLID', 0.3, K) if left else ('SOLID', 0.12, K)
                        r = ('SOLID', 0.3, K) if right else ('SOLID', 0.12, K)
                    cell.bfid = self.bf(fill=rev.get(cell.bfid), t=t, b=b, l=l, r=r)
                w = sum(cols[ci:ci + cs])
                h = sum(heights[ri:ri + rs])
                tcs.append(self._tc(cell, ci, ri, w, h, margin))
                ci += cs
            trs.append('<hp:tr>' + ''.join(tcs) + '</hp:tr>')
        holes = [(r, c) for r in range(nrow) for c in range(ncol) if not occ[r][c]]
        if holes:      # 빈 칸: 한글이 표를 깨뜨려 보이거나 열지 못한다
            raise ValueError(f'표에 채우지 않은 칸이 있습니다(행, 열): {holes[:6]}. 행마다 칸 수와 합치기(cs, rs)를 확인하세요')
        W = mm(sum(cols))
        H = mm(sum(heights))
        oid = self._next_oid()
        om = mm(out_margin)
        return (f'<hp:tbl id="{oid}" zOrder="{oid}" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" '
                f'lock="0" dropcapstyle="None" pageBreak="{page_break}" repeatHeader="{1 if repeat_header else 0}" '
                f'rowCnt="{nrow}" colCnt="{ncol}" cellSpacing="0" borderFillIDRef="{self.bf_none}" noAdjust="0">'
                f'<hp:sz width="{W}" widthRelTo="ABSOLUTE" height="{H}" heightRelTo="ABSOLUTE" protect="0"/>'
                f'<hp:pos treatAsChar="{0 if flow else 1}" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" '
                f'vertRelTo="PARA" horzRelTo="PARA" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>'
                f'<hp:outMargin left="{om}" right="{om}" top="{om}" bottom="{om}"/>' + cap +
                f'<hp:inMargin left="{mm(margin[0])}" right="{mm(margin[1])}" top="{mm(margin[2])}" bottom="{mm(margin[3])}"/>'
                + ''.join(trs) + '</hp:tbl>')

    def _tc(self, cell, ci, ri, w, h, margin):
        m = cell.margin or margin
        if m[0] + m[1] > w - 1.0:      # 좁은 칸(기둥 사이 틈 등): 좌우 여백이 칸보다 넓으면 한글·렌더러가 칸을 넓혀 표가 오른쪽 끝선을 넘는다
            k = max(0.0, w - 1.0) / (m[0] + m[1]) if (m[0] + m[1]) else 0.0
            m = (round(m[0] * k, 2), round(m[1] * k, 2), m[2], m[3])
        ls = getattr(self, 'lscale', 1.0)
        if ls != 1.0 and (m[2] or m[3]):
            m = (m[0], m[1], round(m[2] * ls, 2), round(m[3] * ls, 2))
        inner = self.cell_content(cell, w - m[0] - m[1])
        bfid = cell.bfid if cell.bfid is not None else self.bf_none
        hdr = 1 if ri < getattr(self, '_hdr_row', 0) else 0
        return (f'<hp:tc name="" header="{hdr}" hasMargin="1" protect="0" editable="0" dirty="0" borderFillIDRef="{bfid}">'
                f'<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="{cell.va}" linkListIDRef="0" '
                f'linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">{inner}</hp:subList>'
                f'<hp:cellAddr colAddr="{ci}" rowAddr="{ri}"/><hp:cellSpan colSpan="{cell.cs}" rowSpan="{cell.rs}"/>'
                f'<hp:cellSz width="{mm(w)}" height="{mm(h)}"/>'
                f'<hp:cellMargin left="{mm(m[0])}" right="{mm(m[1])}" top="{mm(m[2])}" bottom="{mm(m[3])}"/></hp:tc>')

    def cell_content(self, cell, inner_w):
        c = cell.content
        if isinstance(c, str):
            paras = c.split('\n') if c != '' else ['']
            plan_ = []
            for t in paras:
                pp = cell.pp
                if pp is None:
                    # 넓은 칸(문장 줄이 긴 칸)의 문장은 글자 단위 줄나눔 + 양쪽 정렬, 좁은 칸은 어절 단위 + 왼쪽 정렬
                    # 글자 단위는 문장(…다.)에만 쓴다. 쉼표로 이은 개조식 구절은 넓은 칸이라도 어절 단위(꼬리 보호가 걸림)
                    prose = cell.char or bool(re.search(r'[가-힣]다[\.(]', t))
                    wide = (not cell.word) and prose and (cell.char or inner_w >= getattr(self, 'wrap_wide', 1e9)) and cell.align in ('LEFT', 'JUSTIFY')
                    pp = self.pp(align='JUSTIFY' if wide else ('LEFT' if cell.align == 'JUSTIFY' else cell.align), line=cell.line, keep_word=False if wide else (True if cell.word else None))
                if cell.bullet and t.startswith('▸'):
                    pp = cell.bullet
                rt, t0, wrapped = cell.ratio, t, False
                if getattr(self, 'phrase', True) and not cell.nowrap and self.pp_keep.get(pp, False):
                    t, rt = self.phrase_wrap(t, inner_w, cell.size or self.base_size, cell.ratio or 100, squeeze=cell.squeeze, balance=cell.align == 'CENTER',
                                             font=cell.font if cell.font is not None else getattr(self, 'cell_font', None))
                    wrapped = True
                plan_.append([t, rt, pp, t0, wrapped])
            # 한 칸 안의 문단은 장평을 하나로: 어느 문단이 좁혀졌으면 나머지도 같은 장평으로 다시 나눈다(줄마다 글자 폭이 달라 보이지 않게)
            rs_ = [x[1] for x in plan_ if x[4] and x[1]]
            if len(rs_) > 1 and min(rs_) != max(rs_):
                rmin = min(rs_)
                for x in plan_:
                    if x[4] and x[1] != rmin:
                        t2, r2 = self.phrase_wrap(x[3], inner_w, cell.size or self.base_size, rmin, squeeze=cell.squeeze, balance=cell.align == 'CENTER',
                                                  font=cell.font if cell.font is not None else getattr(self, 'cell_font', None))
                        if r2 == rmin:
                            x[0], x[1] = t2, r2
            out = [self.p(x[0], pp=x[2], size=cell.size, color=cell.color, bold=cell.bold, font=cell.font if cell.font is not None else getattr(self, 'cell_font', None), spacing=cell.spacing, ratio=x[1]) for x in plan_]
            return ''.join(out)
        if isinstance(c, list):  # 이미 만든 문단 XML 목록
            return ''.join(c)
        raise TypeError(type(c))

    # ------------------------------------------------------------------ 조립
    def add(self, xml):
        self.body.append(xml)

    def save(self, out_path, sec_head_xml):
        import json as _j
        _j.dump(self.pidmap, open(out_path + '.pidmap.json', 'w', encoding='utf8'))
        work = out_path + '.dir'
        if os.path.exists(work):
            shutil.rmtree(work)
        shutil.copytree(self.tdir, work)
        bd = os.path.join(work, 'BinData')
        if os.path.exists(bd):
            shutil.rmtree(bd)
        os.makedirs(bd)
        h = self.header
        # 목록에 덧붙이기
        def append(tag, items, cnt_tag):
            nonlocal h
            close = f'</hh:{tag}>'
            i = h.find(close)
            h = h[:i] + ''.join(items) + h[i:]
            n = len(re.findall(f'<hh:{cnt_tag} id=', h))
            h = re.sub(f'<hh:{tag} itemCnt="\\d+"', f'<hh:{tag} itemCnt="{n}"', h, count=1)
        if self.fonts:      # 더한 글꼴을 언어별 글꼴 목록 일곱 곳에 모두 넣는다
            fx = ''.join(f'<hh:font id="{fid}" face="{escape(face)}" type="TTF" isEmbedded="0">'
                         f'<hh:substFont face="{escape(fb)}" type="TTF" isEmbedded="0" binaryItemIDRef=""/></hh:font>'
                         for face, (fid, fb) in sorted(self.fonts.items(), key=lambda kv: kv[1][0]))
            h = re.sub(r'<hh:fontface lang="(\w+)" fontCnt="\d+">',
                       lambda m: f'<hh:fontface lang="{m.group(1)}" fontCnt="{4 + len(self.fonts)}">', h)
            h = h.replace('</hh:fontface>', fx + '</hh:fontface>')
        append('tabProperties', self.tab_xml, 'tabPr')
        append('charProperties', self.cp_xml, 'charPr')
        append('paraProperties', self.pp_xml, 'paraPr')
        append('borderFills', self.bf_xml, 'borderFill')
        open(os.path.join(work, 'Contents/header.xml'), 'w', encoding='utf-8').write(h)
        # 그림
        items = []
        for item, path, ext in self.images:
            put_image(path, os.path.join(bd, f'{item}.{ext}'))
            items.append(f'<opf:item id="{item}" href="BinData/{item}.{ext}" media-type="image/{"jpeg" if ext in ("jpg", "jpeg") else ext}" isEmbeded="1"/>')
        hpf_path = os.path.join(work, 'Contents/content.hpf')
        hpf = open(hpf_path, encoding='utf-8').read()
        hpf = re.sub(r'<opf:item id="image\d+"[^>]*/>', '', hpf)
        hpf = hpf.replace('<opf:item id="settings" href="settings.xml" media-type="application/xml"/>',
                          '<opf:item id="settings" href="settings.xml" media-type="application/xml"/>' + ''.join(items))
        hpf = re.sub(r'<opf:title>.*?</opf:title>', '<opf:title>' + escape(getattr(self, 'title', '문서')) + '</opf:title>', hpf)
        # 문서 정보(파일 > 문서 정보): 주제·핵심어·설명·지은이·만든 날. 한컴 문서 찾기와 문서 데이터화에서 이 값을 읽는다.
        # 지은이는 정해 줄 때만 적는다(개인정보). 날짜는 저장한 때(세계 표준시).
        meta = dict(getattr(self, 'meta', None) or {})
        now = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
        for name, val in (('subject', meta.get('subject', '')), ('description', meta.get('description', '')), ('keyword', meta.get('keyword', '')),
                          ('creator', meta.get('creator', '')), ('CreatedDate', now), ('ModifiedDate', now)):
            hpf = re.sub(r'<opf:meta name="%s" content="text"(?:/>|>.*?</opf:meta>)' % name,
                         lambda m, n=name, v=val: f'<opf:meta name="{n}" content="text">{escape(str(v))}</opf:meta>' if v else f'<opf:meta name="{n}" content="text"/>', hpf)
        open(hpf_path, 'w', encoding='utf-8').write(hpf)
        # 본문
        sec = open(os.path.join(self.tdir, 'Contents/section0.xml'), encoding='utf-8').read()
        head_end = sec.find('>', sec.find('<hs:sec')) + 1
        sec_open = sec[:head_end]
        xml = sec_open + sec_head_xml + ''.join(self.body) + '</hs:sec>'
        open(os.path.join(work, 'Contents/section0.xml'), 'w', encoding='utf-8').write(xml)
        # 미리보기 글
        import html as _html
        txt = _html.unescape(re.sub(r'<[^>]+>', '', ''.join(self.body)))[:1000]
        os.makedirs(os.path.join(work, 'Preview'), exist_ok=True)      # 빈 폴더는 저장소·압축에서 빠지므로 여기서 만든다
        open(os.path.join(work, 'Preview/PrvText.txt'), 'w', encoding='utf-8').write(txt)
        # 묶기: mimetype 먼저, 무압축
        if os.path.exists(out_path):
            os.remove(out_path)
        with zipfile.ZipFile(out_path, 'w') as z:
            z.write(os.path.join(work, 'mimetype'), 'mimetype', compress_type=zipfile.ZIP_STORED)
            for root, _, files in os.walk(work):
                for f in files:
                    full = os.path.join(root, f)
                    arc = os.path.relpath(full, work)
                    if arc == 'mimetype':
                        continue
                    if arc.startswith('Preview/PrvImage'):
                        continue
                    z.write(full, arc, compress_type=zipfile.ZIP_DEFLATED)
        shutil.rmtree(work)
        return out_path


class TableSpec:
    """아직 XML로 만들지 않은 표(열 너비, 행, 높이, 기본 칸 여백, 선 규칙)."""
    def __init__(self, cols, rows, heights, margin, grid):
        self.cols, self.rows, self.heights, self.margin, self.grid = cols, rows, heights, margin, grid


class Cell:
    def __init__(self, content='', cs=1, rs=1, bfid=None, va='CENTER', align='LEFT', size=None, color='#222222',
                 bold=False, font=None, margin=None, pp=None, bullet=None, line=140, spacing=0, word=False, ratio=100, char=False, nowrap=False, squeeze=False):
        self.nowrap = nowrap      # True: 구절 단위 줄 나눔을 하지 않는다
        self.squeeze = squeeze    # True: 장평을 좁혀 줄 수를 가장 적게
        self.word, self.ratio, self.char = word, ratio, char      # word: 어절 단위 줄나눔(이름·제목 칸), char: 좁은 칸이어도 글자 단위(문장 칸), ratio: 장평(%)
        self.content, self.cs, self.rs, self.bfid, self.va = content, cs, rs, bfid, va
        self.align, self.size, self.color, self.bold, self.font = align, size, color, bold, font
        self.margin, self.pp, self.bullet, self.line, self.spacing = margin, pp, bullet, line, spacing
