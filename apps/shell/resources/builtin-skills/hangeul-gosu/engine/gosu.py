# -*- coding: utf-8 -*-
"""한글 고수: 계획서·보고서를 HWPX로 짜는 조판 부품 모음.

Book 한 개가 문서 한 편이다. 내용은 부품(장 제목, 절 제목, 본문, 글머리표, 표, 흐름, 카드, 알림 상자)을 차례로 놓아 만들고,
생김새는 프리셋(presets/*.json)이 정한다. 같은 내용 코드에 프리셋만 바꾸면 격식형·정제형·캐주얼형이 나온다.

    from gosu import Book
    b = Book(preset='formal', running_head='2027 ○○ 운영 계획서')
    b.chapter('Ⅰ', '운영의 개요'); b.section(1, '필요성'); b.para('...'); b.table([30, 150], ['구분', '내용'], [['대상', '...']])
    b.save('out.hwpx')
"""
import os, re, json, tempfile
from xml.sax.saxutils import escape
from hwpx import Doc, Cell, mm, register_icons, register_badges
import shapes as S
from deco import Deco
from blocks import Blocks
from show import Show
from school import School
from thinking import Thinking
from art import Art, tint as _tint2, shade as _shade, deepen as _deepen, ink_on as _ink_on

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def load_preset(name_or_path):
    """프리셋 이름(formal, refined, casual)이나 json 경로를 받아 dict로 돌려준다. 'extends'가 있으면 그 프리셋 위에 덮어쓴다."""
    p = name_or_path if os.path.exists(str(name_or_path)) else os.path.join(ROOT, 'presets', f'{name_or_path}.json')
    t = json.load(open(p, encoding='utf8'))
    if t.get('extends'):
        base = load_preset(t['extends'])
        for k, v in t.items():
            if isinstance(v, dict) and isinstance(base.get(k), dict):
                base[k].update(v)
            else:
                base[k] = v
        t = base
    return t


def _tint(color, t):
    """색을 흰색 쪽으로 t(0~1)만큼 옅게 한다."""
    r, g_, b = (int(color[i:i + 2], 16) for i in (1, 3, 5))
    return '#%02X%02X%02X' % tuple(int(round(v + (255 - v) * t)) for v in (r, g_, b))


def _src(t, head='자료'):
    """'자료: 학교 기록'처럼 앞에 붙여 준 머리말을 떼어 '자료: 자료: …'를 막는다."""
    return re.sub(r'^\s*(%s|출처)\s*[:：]\s*' % head, '', str(t))



# 주제 색. 주색(accent)과 강조색(pop) 두 가지에서 나머지를 끌어낸다. 이름 대신 ('#1D4E89', '#C8651B')처럼 두 색을 줘도 된다.
THEMES = {      # (주색, 강조색, 셋째, 넷째): 과제·영역 색. 엔진이 흰 글자 대비 4.6 이상이 되게 밝기만 내린다(색상·채도는 지킨다)
    # 단정: 계획서·공문·기관 보고서
    'navy-amber': ('#1D4E89', '#C8651B', '#2F8560', '#7B4C9C'),
    'indigo-vermilion': ('#33407A', '#D2462F', '#2B8579', '#B0507A'),
    'slate-lime': ('#334E5C', '#7A9A2E', '#D08A2E', '#4C78B0'),
    'teal-coral': ('#0F6E6E', '#D2593F', '#7C4F9A', '#3F64A8'),
    'monochrome-blue': ('#1E3A68', '#3F6FB0', '#2E8BB8', '#5C7A99'),
    'emerald-gold': ('#0F7A5C', '#C49A2C', '#2B4A7A', '#9C3A4E'),
    # 세련: 결과 보고서·정책 보고서·제안서
    'graphite-mint': ('#3A4048', '#2FA187', '#4E7DB8', '#D29A2A'),
    'nordic-sand': ('#3D5A80', '#B98B54', '#6A8B5B', '#B5614A'),
    'clubroom': ('#2B2F36', '#B8862B', '#8C2F39', '#2F6670'),
    'hidden-gem': ('#3C6E64', '#A65060', '#B98A2E', '#34507A'),
    'plum-gold': ('#5B3A6E', '#C9962B', '#2E7A8A', '#BC5468'),
    # 2026 흐름(팬톤·핀터레스트·페인트 회사들이 꼽은 색)
    'cool-persimmon': ('#2F6DB5', '#E0573A', '#3E9C82', '#6B3A6E'),
    'wasabi-plum': ('#5E2D6B', '#8DB33A', '#3E6E8E', '#D9634A'),
    'mermaid': ('#12807C', '#2A9DBF', '#8A6BC0', '#D9637E'),
    'tangerine-disco': ('#5B3FA0', '#F07C24', '#C2407A', '#1E8C86'),
    'mocha-mousse': ('#8A5A44', '#6E8B6A', '#5D7CA0', '#C06C73'),
    'warm-mahogany': ('#7A2E24', '#C08A3E', '#6C7A3A', '#3C6E72'),
    # 젊은·산뜻: 안내문·소식지·행사·청소년 대상
    'cobalt-tangerine': ('#2A55C8', '#EA7A1E', '#23A08A', '#C2407A'),
    'lavender-lime': ('#7357C4', '#7CA824', '#2B8BC8', '#E2795A'),
    'mint-coral': ('#139A85', '#EE6352', '#D9A21B', '#4A55B5'),
    'berry-sky': ('#B4366E', '#2C86C9', '#E0A21A', '#3D9A54'),
    'citrus-pop': ('#5DA12F', '#F08A1C', '#1F9CC0', '#D23F6A'),
    'peach-fuzz': ('#E07F60', '#44556E', '#7A9A6E', '#9A7CB8'),
    'neo-mint': ('#24375F', '#3CB79A', '#F06B5B', '#7B5CC9'),
    # 따뜻·자연
    'winter': ('#2C5F8A', '#D9822B', '#3C8C83', '#B5507A'),
    'autumn': ('#B04A2C', '#2F6F5E', '#6A7425', '#55679E'),
    'forest': ('#2E7D5B', '#D99A2B', '#3A72AE', '#C25A47'),
    'terracotta-sage': ('#B5573A', '#6E8B6A', '#C9962B', '#4F6E8E'),
    # 한국의 색
    'dancheong': ('#1F7A6E', '#C8452F', '#D2A12E', '#2D4A8A'),
    'obangsaek': ('#1F5AA6', '#C8372D', '#D9A520', '#2B2B2B'),
    'hanji-seal': ('#2E3136', '#B52F2A', '#4F9A8C', '#2F4E7A'),
    'celadon-clay': ('#2F7A6E', '#A65B3A', '#4A6A9A', '#8E6AA8'),
}

FONT_SETS = {      # 글꼴 짝(본문, 제목, 표지·큰 제목, 숫자, 표). 모두 윈도용 한글을 깔면 함께 깔리는 글꼴(한글 2022에서 찍어 확인, 2026. 12.)
    'classic': ('함초롬바탕', '한컴 윤고딕 250', 'HY헤드라인M', 'HY헤드라인M', '한컴 윤고딕 230'),
    'modern': ('한컴 윤고딕 230', '한컴 윤고딕 250', '한컴 윤고딕 250', '한컴 윤고딕 250', '한컴 윤고딕 230'),
    'impact': ('한컴 윤고딕 230', '한컴 윤고딕 760', '한컴 윤고딕 760', '한컴 윤고딕 760', '한컴 윤고딕 230'),
    'friendly': ('한컴산뜻돋움', '한컴 말랑말랑 Bold', '한컴 말랑말랑 Bold', '한컴 말랑말랑 Bold', '한컴산뜻돋움'),
    'humanist': ('한컴 윤체 L', '한컴 윤체 B', '한컴 윤체 B', '한컴 윤체 B', '한컴 윤체 L'),
    'myeongjo': ('휴먼명조', 'HY견명조', 'HY견명조', 'HY견명조', '함초롬바탕'),
    'press': ('HY신명조', 'HY견고딕', 'HY헤드라인M', 'HY헤드라인M', 'HY중고딕'),
    'round': ('한컴산뜻돋움', '휴먼둥근헤드라인', '휴먼둥근헤드라인', '휴먼둥근헤드라인', '한컴산뜻돋움'),
    'poster': ('함초롬돋움', 'HY견고딕', '휴먼엑스포', '휴먼엑스포', '함초롬돋움'),
    'sturdy': ('한컴산뜻돋움', '양재튼튼체B', '양재튼튼체B', '양재튼튼체B', '한컴산뜻돋움'),
    'handwrite': ('한컴산뜻돋움', 'HY엽서M', 'HY엽서M', 'HY엽서M', '한컴산뜻돋움'),
    'heritage': ('함초롬바탕', 'HY견명조', 'HY궁서B', 'HY견명조', '함초롬바탕'),
    'basic': ('함초롬바탕', '함초롬돋움', '함초롬돋움', '함초롬돋움', '함초롬돋움'),
}

FONT_INFO = {      # 이름: (우리말 이름, 어울리는 문서)
    'classic': ('단정 명조 + 고딕 제목', '계획서, 공문, 기관 보고서(격식형 기본)'),
    'modern': ('모던 고딕', '결과·정책 보고서, 제안서(정제형 기본)'),
    'impact': ('굵은 고딕 제목', '발표 자료, 캠페인, 청소년 행사'),
    'friendly': ('부드러운 돋움', '가정통신문, 소식지, 행사 안내(캐주얼형 기본)'),
    'humanist': ('윤체(손맛 있는 고딕)', '문화·예술 사업, 인문 보고서'),
    'myeongjo': ('인문 명조', '연구 보고서, 기념 문집, 인문 자료'),
    'press': ('신문 조판', '보도 자료, 소식지 기사, 정책 브리핑'),
    'round': ('둥근 헤드라인', '어린이 행사, 체험 안내, 동아리'),
    'poster': ('포스터 제목', '행사 포스터형 안내, 캠페인'),
    'sturdy': ('튼튼한 손맛 제목', '체육 행사, 축제, 동아리 모집'),
    'handwrite': ('엽서 손글씨 제목', '편지글, 감사 인사, 학급 소식'),
    'heritage': ('궁서 전통 제목', '전통문화, 한글날, 지역 축제'),
    'basic': ('함초롬 두 가지', '한컴독스 웹·맥·모바일처럼 글꼴이 적을 수 있는 곳'),
}

THEME_INFO = {      # 이름: (무리, 우리말 이름, 어울리는 문서)
    'navy-amber': ('단정', '남색·호박색', '계획서, 공문, 기관 보고서'),
    'indigo-vermilion': ('단정', '쪽빛·주홍', '공모 계획서, 제안서'),
    'slate-lime': ('단정', '청회색·연두', '기술·환경 보고서'),
    'teal-coral': ('단정', '청록·산호', '사업 계획, 연구 보고서'),
    'monochrome-blue': ('단정', '푸른 한 색 계열', '공문, 결재 문서, 색을 아껴야 하는 문서'),
    'emerald-gold': ('단정', '에메랄드·금색', '기념·성과 보고서'),
    'graphite-mint': ('세련', '흑연·민트', '데이터 보고서, IT·디지털'),
    'nordic-sand': ('세련', '북유럽 청색·모래', '정책 보고서, 연구 요약'),
    'clubroom': ('세련', '먹색·금색', '연례 보고서, 표창·기념 자료'),
    'hidden-gem': ('세련', '스모키 비취·로즈우드', '문화·예술, 인문 보고서'),
    'plum-gold': ('세련', '자두색·금색', '행사 기획, 문화 사업'),
    'cool-persimmon': ('2026 흐름', '쿨 블루·감색(퍼시먼)', '홍보 자료, 사업 소개'),
    'wasabi-plum': ('2026 흐름', '와사비·플럼 누아르', '청년·창업, 캠페인'),
    'mermaid': ('2026 흐름', '물빛 청록·진주 보라', '해양·환경, 과학 행사'),
    'tangerine-disco': ('2026 흐름', '귤색·보라', '축제, 공연, 청소년 행사'),
    'mocha-mousse': ('2026 흐름', '모카·세이지', '복지·상담, 가정 안내'),
    'warm-mahogany': ('2026 흐름', '마호가니·올리브', '역사·지역 문화, 인문'),
    'cobalt-tangerine': ('젊은', '코발트·탠저린', '학생 대상 안내, 동아리, 체육'),
    'lavender-lime': ('젊은', '라벤더·라임', '디지털·AI 교육, 캠프'),
    'mint-coral': ('젊은', '민트·코럴', '소식지, 가정통신문, 봄 행사'),
    'berry-sky': ('젊은', '베리·하늘색', '어린이 행사, 체험 안내'),
    'citrus-pop': ('젊은', '라임·오렌지', '운동회, 여름 행사, 캠페인'),
    'peach-fuzz': ('젊은', '피치·남회색', '상담·복지, 부드러운 안내'),
    'neo-mint': ('젊은', '네오 민트·남색', '미래·과학, 메이커'),
    'winter': ('따뜻·자연', '겨울 청색·주황', '겨울 행사, 방학 안내'),
    'autumn': ('따뜻·자연', '가을 적갈색·녹색', '가을 행사, 독서 주간'),
    'forest': ('따뜻·자연', '숲 녹색·황금', '생태·환경, 텃밭'),
    'terracotta-sage': ('따뜻·자연', '테라코타·세이지', '마을·공동체, 생활 안내'),
    'dancheong': ('한국의 색', '단청(녹청·주홍·황·남)', '전통문화, 한글날, 지역 축제'),
    'obangsaek': ('한국의 색', '오방색(청·적·황·흑)', '명절 행사, 국악·전통 체험'),
    'hanji-seal': ('한국의 색', '먹·인주·청자', '서예·인문, 격식 있는 기념 문서'),
    'celadon-clay': ('한국의 색', '청자·흙빛', '공예·미술, 박물관 연계'),
}


def apply_theme(T, theme):
    """프리셋 T에 주제 색을 입힌다. theme: THEMES의 이름이나 (주색, 강조색)."""
    import copy
    T = copy.deepcopy(T)
    cols = [_deepen(c) for c in (THEMES[theme] if isinstance(theme, str) else theme)]      # 흰 글자를 올려도 대비 4.6 이상
    acc, pop = cols[0], cols[1]
    if len(cols) < 4:      # 두 색만 주면 셋째·넷째는 두 색을 섞고 밝기를 바꿔 만든다
        cols = [acc, pop, _shade(_tint2(acc, 0.2), 0.1), _tint2(pop, 0.15)]
    C = T['color']
    C.update(accent=acc, pop=pop, ink=_shade(acc, 0.45), accent2=_tint2(acc, 0.32), line=_tint2(acc, 0.55),
             head_fill=_tint2(acc, 0.84), tint=_tint2(acc, 0.93), plate=_tint2(acc, 0.84))
    if C.get('label_fill'):
        C['label_fill'] = _tint2(acc, 0.86)
    T['pop'] = pop
    T['palette'] = cols[:4]
    T['multi_hue'] = True      # 과제·영역·계열을 팔레트 색으로 나눈다(장 색은 주색 그대로)
    T['flow_shades'] = [_tint2(acc, x) for x in (0.42, 0.3, 0.18, 0.0)] + [_shade(acc, 0.2)]
    T['image_style'] = re.sub(r'[가-힣]+(과|와) [가-힣]+ 두 가지 색', '주제에 맞는 두 가지 색', T.get('image_style', ''))
    return T


class _Plate:
    """Book.plate()의 몸통: 들어갈 때 빈 줄(pad)을 놓고, 나올 때 그 줄에 도식 높이에 맞춘 둥근 판을 띄워 단다."""

    def __init__(self, b, pad, color, k):
        self.b, self.pad, self.color, self.k = b, pad, color, k

    def __enter__(self):
        b = self.b
        b.gap(self.pad)
        self.i = len(b.D.body) - 1      # 판을 달 빈 줄
        self.W0 = b.W
        b.W = round(self.W0 - 2 * self.pad, 2)
        return self

    def __exit__(self, *exc):
        b = self.b
        b.W = self.W0
        if exc[0] is not None:
            return False
        h = 0.0
        for x in b.D.body[self.i + 1:]:      # 판 안에 놓인 것의 높이: 묶음 도형·표의 크기를 더한다
            for m in re.finditer(r'<hp:(?:container|tbl)\b.*?<hp:sz width="\d+" widthRelTo="[A-Z]+" height="(\d+)"', x, flags=re.S):
                h += int(m.group(1)) / 283.465
                break
            else:
                if '<hp:t>' in x:
                    h += 5.0
        if h <= 0:
            return False
        col = self.color or b.C['accent']
        panel = b.G.el('rect', self.W0, round(h + 2 * self.pad + 1.6, 2), fill=_tint2(col, self.k), line=S.NOLINE, round_=5,
                       float_={'x': 0, 'y': 0, 'rel': 'PARA', 'hrel': 'COLUMN', 'wrap': 'BEHIND_TEXT'})
        panel = re.sub(r'zOrder="\d+"', 'zOrder="0"', panel, count=1)      # 판은 도식 아래에 그린다(나중에 만든 개체가 위에 오므로 순서를 맨 아래로)
        x = b.D.body[self.i]
        j = x.index('>', x.index('<hp:p ')) + 1
        b.D.body[self.i] = x[:j] + f'<hp:run charPrIDRef="{b.D.cp(1.0)}">{panel}<hp:t/></hp:run>' + x[j:]
        b.gap(self.pad)
        return False


class Book(Deco, Blocks, Show, School, Thinking):
    def __init__(self, preset='formal', template=None, running_head='', page_number=True, overrides=None, fit_state=None, tight_state=None, toc_state=None,
                 images='images', art_dir=None, theme=None, tabs=None, fonts=None, margins=None):
        """margins: 쪽 여백 (위, 아래, 왼쪽, 오른쪽) mm. 종이 끝에서 본문까지 거리(머리말·꼬리말 자리 포함). 기본은 (20, 20, 15, 15).
        공문(기안문)은 (30, 15, 20, 15). 주면 본문 너비도 그에 맞춘다.
        fonts: 글꼴 짝 이름(FONT_SETS: classic·modern·impact·friendly·humanist·myeongjo·press·round·poster·sturdy·handwrite·heritage·basic)이나
        (본문, 제목, 표지, 숫자, 표) 다섯 글꼴. 정하지 않으면 프리셋의 글꼴. 'basic'은 함초롬바탕·함초롬돋움만 써서 한컴독스(웹)·맥·모바일 뷰어처럼
        글꼴이 적은 곳에서도 모양이 그대로 보인다.
        preset: 프리셋 이름이나 json 경로. overrides: 문서별 조정({'color': {...}, 'size': {...}, 'font': {...}, 'palette': [...]}).
        images: 외부에서 만든 그림을 두는 폴더(그림 자리 b.slot()이 여기서 이름으로 찾는다). art_dir: 만든 그림 재료를 둘 폴더.
        fit_state / tight_state / toc_state: 쪽 채움·꼬리 줄 정리·차례 쪽 번호 결과 파일(<출력>.fit.json, .tight.json, .toc.json).
        한 번 맞춘 문서를 렌더러 없이 같은 모양으로 다시 만들 때 준다.
        (tools/autofit.py가 돌릴 때는 환경 변수 GOSU_FIT, HWPX_TIGHT가 먼저다.)"""
        self.T = load_preset(preset)
        theme = theme or self.T.get('theme')
        if theme:      # 주제 색: 이름(THEMES) 또는 (주색, 강조색). 두 색에서 표 머리·옅은 바탕·선·그래프 색을 모두 끌어낸다
            self.T = apply_theme(self.T, theme)
        for k, v in (overrides or {}).items():      # 문서별 조정: {'color': {'accent': '#...'}, 'size': {...}}
            if isinstance(v, dict) and isinstance(self.T.get(k), dict):
                self.T[k].update(v)
            else:
                self.T[k] = v
        self.tpl = template or os.path.join(ROOT, 'template')
        self.C, self.Z = self.T['color'], self.T['size']
        self.C.setdefault('pop', self.T.get('pop', '#C8651B'))      # 강조색: 핵심 숫자, 비교 계열, 이름표, 장 색인 탭에 쓴다
        self.tabs = self.T.get('tabs', False) if tabs is None else tabs      # 장 색인 탭(쪽 바깥 여백에 장 번호)
        self._tabs_set = tabs is not None      # 프리셋 기본값이면 차례가 있는 긴 문서에만 단다(짧은 문서의 탭은 꾸밈으로 보인다)
        self.look = self.T.get('look', 'formal')      # 디자인 말투: formal | refined | casual (부품이 이걸 보고 생김새를 고른다)
        f = self.T.get('font', {})
        self.F = {'body': f.get('body', '고딕'), 'head': f.get('head', '고딕')}      # 글꼴 구실: 본문, 제목·이름 칸, 표지·큰 제목, 숫자, 표
        self.F.update(display=f.get('display', self.F['head']), num=f.get('num', self.F['head']), table=f.get('table'))
        fonts = fonts or os.environ.get('GOSU_FONTS')
        if fonts:      # 글꼴 짝: FONT_SETS의 이름이나 (본문, 제목, 표지, 숫자, 표). 'basic'은 어디서나 같은 모양(함초롬 두 가지)
            fs_ = FONT_SETS[fonts] if isinstance(fonts, str) else tuple(fonts)
            self.F = dict(zip(('body', 'head', 'display', 'num', 'table'), fs_))
        self.P = list(self.T.get('palette') or [self.C['accent'], self.C['accent2'], '#F2B01E', '#364FC7'])      # 그림·장 색에 쓰는 색 목록
        self.art_dir = art_dir or os.path.join(tempfile.gettempdir(), 'gosu-art')
        self.image_dir, self.slots, self._art, self._chap_i = os.environ.get('GOSU_IMAGES') or images, [], None, 0      # GOSU_IMAGES: 그림 폴더를 바꿔 만들 때
        d = self.D = Doc(self.tpl, base_font=self.F['body'], base_size=self.Z['body'])
        d.cell_font = self.F['table']      # 표 칸 글의 글꼴(정하지 않으면 본문 글꼴)
        d.bullet_glyph, d.bullet_scale = self.T['bullet'], self.T.get('bullet_scale', 0.7)
        d.bullet_color = self.C.get('bullet', self.C['accent2'])
        d.title = running_head or '문서'
        d.wrap_wide = 95      # 안쪽 너비 95mm 이상인 칸의 문장은 글자 단위 줄 나눔 + 양쪽 정렬, 그보다 좁으면 어절 단위 + 왼쪽 정렬
        self.W = float(self.T.get('width', 180.0))      # 본문 너비(mm): 서식 파일의 쪽 여백이 정한다(A4, 좌우 15mm)
        margins = margins or (tuple(self.T['margins']) if self.T.get('margins') else None)      # 프리셋이 쪽 여백을 정할 수 있다(개조식 보고서 꼴, 학습지형 school)
        self.margins = margins
        if margins:
            self.W = round(210.0 - margins[2] - margins[3], 2)
            self.T['width'] = self.W
            self.T['margin_left'] = margins[2]
        self.G = S.Shapes(d)
        self.running_head, self.page_number = running_head, page_number
        self.page_art = []      # 모든 쪽에 깔 장식 그림: [{'path': , 'w': , 'h': , 'x': , 'y': }] (종이 왼쪽 위 기준 mm)
        self._has_cover, self._need_ctrl = False, False
        # 쪽 채움 상태(tools/autofit.py가 만든다): 쪽별 줄 간격 배율 ls, 글자 크기 배율 fs
        self._fit = {'ls': {}, 'fs': {}, 'fx': {}}      # fx: 쪽별 늘림 간격(mm, 무게 1당). 제목 위와 b.flex() 자리에 나눠 넣어 쪽을 채운다
        self._flex = {}      # 쪽별 늘림 자리의 무게 합(자동 쪽 채움이 읽는다)
        fp = os.environ.get('GOSU_FIT') or fit_state      # 쪽 채움 도구가 돌릴 때는 그쪽 상태 파일이 먼저다
        if fp and os.path.exists(fp):
            self._fit.update(json.load(open(fp, encoding='utf8')))
        if not os.environ.get('HWPX_TIGHT') and tight_state and os.path.exists(tight_state):
            d.tight = dict(json.load(open(tight_state, encoding='utf8')))
        d.rstress = float(os.environ.get('GOSU_RSTRESS', '1.0'))      # 점검용: 모든 글자를 이 배율만큼 넓혀 만든다
        self._pb_pending, self._mark_n, self.marks, self._n_added = False, None, {}, 0
        self.heads, self._toc, self._num_after_toc = [], None, False      # 장·절 제목(차례용), 차례 자리
        self._toc_state = toc_state
        self._cur_page, self._fn_pages, self._cap_pages = None, [], {}    # 지금 쪽(page(n)), 각주가 있는 쪽, 쪽별 표 캡션 수

    # 문단 모양은 쓸 때마다 만든다(쪽별 줄 간격 배율이 그때의 값으로 들어간다)
    @property
    def pp_body(self):
        return self.D.pp(align=self._body_align(), line=self.T['line']['body'], keep_word=self.T.get('wrap', 'char') == 'word', indent=self.T.get('indent', 0.0))

    def _body_align(self):
        """좁은 단(100mm 미만)에서 어절 단위로 나누면 양쪽 정렬이 낱말 사이를 크게 벌리므로 왼쪽 정렬로 둔다."""
        return 'LEFT' if (self.W < 100 and self.T.get('wrap', 'char') == 'word') else 'JUSTIFY'

    @property
    def pp_bul(self):
        return self.D.pp(align='LEFT', line=self.T['line']['bullet'], left=3.4, indent=-3.4, tab=1)

    @property
    def pp_cell_bul(self):
        return self.D.pp(align='LEFT', line=self.T['line']['table'], left=3.0, indent=-3.0, tab=1)

    def _fixed(self, fn):
        """제목처럼 쪽 배율과 상관없이 같은 크기여야 하는 것을 만든다."""
        d = self.D
        keep = (getattr(d, 'fscale', 1.0), getattr(d, 'lscale', 1.0))
        d.fscale = d.lscale = 1.0
        try:
            return fn()
        finally:
            d.fscale, d.lscale = keep

    def page(self, n):
        """n쪽을 여기서 시작한다. 쪽 구성을 미리 정한 문서에서 쪽마다 한 번 부른다.
        앞에 내용이 있으면 쪽을 나누고, 그 쪽의 채움 배율을 적용하고, 쪽 표지(첫 글)를 적어 둔다(자동 쪽 채움이 이것으로 쪽을 찾는다)."""
        d = self.D
        d.lscale = float(self._fit.get('ls', {}).get(str(n), 1.0))
        d.fscale = float(self._fit.get('fs', {}).get(str(n), 1.0))
        if self._n_added and str(n) not in self._fit.get('join', []):      # join: 렌더러 없이 쪽을 채울 때(tools/flowfit.py) 앞 쪽에 이어 쓰는 쪽
            self._pb_pending = True
        self._mark_n = self._cur_page = n

    def column_break(self):
        """다단에서 다음 내용을 다음 단(오른쪽 단) 맨 위에서 시작한다. 단마다 들어갈 내용을 정해 두면 한글과 렌더러의 모양이 같아진다."""
        self._cb_pending = True
        self._col_top = True      # 단 맨 위: 제목 위 간격과 늘림 간격을 넣지 않는다

    # ------------------------------------------------------------------ 기본
    def add(self, xml):
        if getattr(self, '_cb_pending', False) and '<hp:p ' in xml:      # column_break()가 예약한 단 나눔
            head = xml[:xml.index('>', xml.index('<hp:p '))]
            if 'columnBreak="1"' not in head:
                xml = xml.replace('columnBreak="0"', 'columnBreak="1"', 1)
            self._cb_pending = False
        if getattr(self, '_colpr_pending', None) and '<hp:p ' in xml:      # columns()가 예약한 단 설정을 이 문단 첫머리에 넣는다
            if '<hp:colPr' not in xml:
                i = xml.index('>', xml.index('<hp:p ')) + 1
                xml = xml[:i] + self._colpr_pending + xml[i:]
            self._colpr_pending = None
        if self._pb_pending and '<hp:p ' in xml:      # page()가 예약한 쪽 나눔을 이 문단에 건다
            if 'pageBreak="1"' not in xml[:xml.index('>', xml.index('<hp:p '))]:
                xml = xml.replace('pageBreak="0"', 'pageBreak="1"', 1)
            if self._need_ctrl:
                i = xml.index('>', xml.index('<hp:p ')) + 1
                xml = xml[:i] + self._ctrl(renumber=True) + xml[i:]
                self._need_ctrl = False
            self._pb_pending = False
            if self.tabs and (self._tabs_set or getattr(self, '_toc', None)) and getattr(self, '_cur_ch', None):      # 장 색인 탭: 쪽의 첫 문단에 종이 기준으로 띄운 도형(장 번호)을 단다
                i = xml.index('>', xml.index('<hp:p ')) + 1
                xml = xml[:i] + self._tab_run() + xml[i:]
        if self._mark_n is not None:
            # 쪽 표지: 그 쪽에 처음 놓인 것 가운데 가장 긴 글 한 토막(도형 안 글은 그리는 차례가 달라 이어 붙이지 않는다)
            body = re.sub(r'<hp:ctrl>.*?</hp:ctrl>', '', xml, flags=re.S)      # 머리말·각주 같은 조판 부호 안의 글은 쪽 표지로 쓰지 않는다
            from xml.sax.saxutils import unescape as _unesc
            ts = [re.sub(r'\s', '', _unesc(x)) for x in re.findall(r'<hp:t>([^<]*)', body)]      # &lt; 같은 문자 참조는 풀어서 쪽 그림의 글과 맞춘다
            ts = [x for x in ts if len(x) >= 3]
            if ts:
                self.marks[str(self._mark_n)] = max(ts, key=len)[:12]
                self._mark_n = None
        self._n_added += 1
        if getattr(self, '_col_top', False):
            self._col_top = False      # 단 맨 위의 첫 내용을 놓았다
        self.D.add(xml)

    def _fx(self, weight=1.0):
        """지금 쪽의 늘림 간격(mm). 부를 때마다 그 쪽의 늘림 자리로 센다."""
        if self._cur_page is None:
            return 0.0
        k = str(self._cur_page)
        self._flex[k] = round(self._flex.get(k, 0.0) + weight, 2)
        return round(float(self._fit.get('fx', {}).get(k, 0.0)) * weight, 2)

    def flex(self, weight=1.0, base=0.0):
        """늘림 자리: 쪽을 채우고 남는 높이를 여기에 나눠 넣는다(자동 쪽 채움이 값을 정한다). 발신 명의나 회신서를 쪽 아래로 밀 때,
        덩어리 사이를 고르게 벌릴 때 쓴다. base: 늘림이 없을 때의 기본 간격(mm)."""
        h = base + self._fx(weight)
        if h > 0.05:
            self.gap(h)

    def gap(self, h=2.0):
        d = self.D
        self.add(d.p('', pp=d.pp(align='LEFT', line=h * 2.835, line_type='FIXED'), size=1))

    def _top(self, page_break=False):
        """지금 놓는 것이 쪽의 맨 위인가. 쪽 맨 위에서는 '문단 위 간격'을 0으로 둔다:
        한글은 쪽 맨 위 문단의 위 간격도 그대로 띄우는데 렌더러는 띄우지 않아, 그대로 두면 한글에서 그만큼 쪽이 길어진다."""
        return bool(page_break or self._pb_pending or self._n_added == 0 or getattr(self, '_col_top', False)
                    or self._n_added == getattr(self, '_head_end', -1))      # 개조식 보고서 머리(제목·요약 상자) 바로 다음: 머리가 아래 간격을 이미 두었다

    def _obj(self, t, prev=0.0, nxt=0.0, align='LEFT', page_break=False, keep_next=False):
        d = self.D
        if self._top(page_break):
            prev = 0.0
        self.add(d.p_obj(d.render(t), pp=d.pp(align=align, line=100, prev=prev, nxt=nxt, keep_next=keep_next), page_break=page_break,
                         before=self._before(page_break)))

    def _ctrl(self, renumber=False):
        """머리말과 쪽 번호를 켜는 조판 부호. 표지가 있으면 표지 다음 쪽 첫 문단에 넣어 그 쪽부터 1쪽으로 센다."""
        d = self.D
        ctrl = ''
        if self.running_head or self.page_art:
            # 쪽 장식: 머리말 안에 종이 기준으로 띄운 그림은 모든 쪽에 되풀이된다(글 뒤)
            art = ''.join(f'<hp:run charPrIDRef="{d.cp(1.0)}">' + d.pic(a['path'], a['w'], a.get('h'), float_={'x': a.get('x', 0) - self.T.get('margin_left', 15.0), 'y': a.get('y', 0) - self.T.get('header_top', 10.0), 'rel': 'PAPER', 'wrap': 'BEHIND_TEXT'},
                                                                       alt='쪽 장식 그림입니다.') + '<hp:t/></hp:run>' for a in self.page_art)
            hp = d.p(self.running_head, pp=d.pp(align=self.T.get('running_head_align', 'RIGHT'), line=120, prev=1.2), size=8, color=self.C['muted'], extra_runs=art)
            ctrl += (f'<hp:ctrl><hp:header id="1" applyPageType="BOTH"><hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="TOP" '
                     f'linkListIDRef="0" linkListNextIDRef="0" textWidth="{mm(self.W)}" textHeight="{mm(10)}" hasTextRef="0" hasNumRef="0">{hp}</hp:subList>'
                     f'</hp:header></hp:ctrl>')
        if self.page_number:
            ctrl += ('<hp:ctrl><hp:newNum num="1" numType="PAGE"/></hp:ctrl>' if renumber else '') + \
                    f'<hp:ctrl><hp:pageNum pos="{self.T.get("page_num_pos", "BOTTOM_CENTER")}" formatType="DIGIT" sideChar="{self.T.get("page_num_side", "-")}"/></hp:ctrl>'
        return f'<hp:run charPrIDRef="{d.cp(1)}">{ctrl}</hp:run>' if ctrl else ''

    def _before(self, page_break):
        if page_break and self._need_ctrl:
            self._need_ctrl = False
            return self._ctrl(renumber=True)
        return ''

    def _b(self, text):
        """내용에 적은 글머리표(▸)를 프리셋의 글머리표로 바꾼다."""
        return text      # 글머리표 모양은 엔진이 그릴 때 바꾼다(내용에는 '▸⇥'로 적는다)

    def _ln(self, w=None, color=None, kind='SOLID'):
        return (kind, self.T['rule']['thin'] if w is None else w, color or self.C['line'])

    # ------------------------------------------------------------------ 표지
    def cover(self, title, subtitle='', org='', date='', tag='', art=None, scene=None, field=None, figures=None, figures_note='', mark=None):
        """표지. 프리셋의 cover: band(색 바탕 제목 칸) | rule(위아래 선) | card(둥근 색 판) | classic(겹선 틀) |
        editorial(왼쪽 정렬 큰 제목 + 색 면 그림) | art(전면 그림 바탕 + 큰 제목).
        art: 표지 그림 종류(art.Art.cover의 kind)나 그림 파일 경로. scene: 표지에 올릴 그림(그림 파일 | (그림 자리, 대신할 그림[, 주문 글]) | 삽화 이름).
        field: 공모 서식의 표지 칸 [('연구 영역', '교육과정'), ('과제 번호', '교-4')]: 왼쪽 위에 작은 표로 둔다.
        figures: 편집형 표지에 크게 싣는 핵심 숫자 [(값, 단위, 이름), …](결과 보고서처럼 숫자가 내용을 말할 때. 그림 대신).
        mark=('JUMP', ['실습', '고용', '정착', '멘토']): 편집형 표지 제목 오른쪽에 사업 로고(낱자마다 과제 색 네모 + 아래 뜻)를 세운다."""
        self._doc_title = getattr(self, '_doc_title', '') or re.sub(r'\s+', ' ', str(title).replace('↵', ' ')).strip()
        d, C, F = self.D, self.C, self.F
        self._has_cover = self._need_ctrl = True
        style = self.T['cover']
        if style in ('art', 'editorial'):
            self._cover_figures, self._cover_fnote, self._cover_mark = figures, figures_note, mark
            return self._cover_art(style, title, subtitle, org, date, tag, art, scene)
        if field:
            ln = self._ln(0.25, C['ink'])
            rows = [[Cell(k, bfid=d.bf(all=ln, fill=C['head_fill']), align='CENTER', va='CENTER', size=9.0, bold=True, color=C['ink'], font=F['head']),
                     Cell(v, bfid=d.bf(all=ln), align='CENTER', va='CENTER', size=9.5, color=C['ink'], font=F['head'])] for k, v in field]
            self._obj(d.table([24, 40], rows, heights=[7.0] * len(rows), grid=False), align='LEFT', prev=0.0, nxt=0.0)
            self.gap(max(10, 38 - 7.4 * len(field)))
        else:
            self.gap(38)
        if tag:
            self.add(d.p(tag, pp=d.pp(align='CENTER', line=130), size=12, color=C['muted'], bold=True, font=F['head']))
            self.gap(6)
        bar = ('SOLID', 0.9, C['accent'])
        if style == 'band':
            t = d.table([self.W - 30], [[Cell(title, bfid=d.bf(fill=C['head_fill'], t=bar, b=bar), align='CENTER', va='CENTER', size=20, bold=True, font=F['display'],
                                               color=C['ink'], line=135, margin=(4, 4, 5, 5), word=True)]], heights=[26], grid=False)
        elif style == 'classic':
            t = d.table([self.W - 16], [[Cell(title, bfid=d.bf(fill=C['accent'], b=('SOLID', 1.4, C.get('pop', C['ink']))), align='CENTER', va='CENTER', size=23, bold=True,
                                               font=F['display'], color='#FFFFFF', line=140, margin=(5, 5, 9, 9), word=True)]], heights=[38], grid=False)
        elif style == 'rule':
            t = d.table([self.W - 40], [[Cell(title, bfid=d.bf(t=('SOLID', 0.4, C['ink']), b=('SOLID', 0.4, C['ink'])), align='CENTER', va='CENTER', size=20,
                                               bold=True, font=F['display'], color=C['ink'], line=140, margin=(2, 2, 7, 7), word=True)]], heights=[30], grid=False)
        else:      # card: 둥근 색 판
            tp = d.p(title, pp=d.pp(align='CENTER', line=135), size=21, bold=True, font=F['display'], color='#FFFFFF')
            t = self.G.el('rect', self.W - 30, 34, text=tp, fill=C['accent'], line=S.NOLINE, round_=18, margin=(6, 6, 2, 2))
        if style == 'card':
            self.add(d.p_obj(t, pp=d.pp(align='CENTER', line=100)))
        else:
            self._obj(t, align='CENTER')
        if subtitle:
            self.gap(5)
            self.add(d.p(subtitle, pp=d.pp(align='CENTER', line=140), size=13, color=C['accent'], bold=True, font=F['head']))
        if scene:      # 표지 가운데 그림(연구 주제를 보여 주는 삽화나 사진). 그림 파일 | 그림 자리 이름 | 삽화 이름
            sw, sh = 128.0, 80.0
            if os.path.exists(str(scene)):
                sp = self.A.photo(scene, sw, sh, r=self.T.get('radius', 3.0))
            elif isinstance(scene, tuple):
                sp = self.slot(str(scene[0]), sw, sh, brief=scene[2] if len(scene) > 2 else f'문서 표지의 대표 그림: {title.replace(chr(10), " ")}', fallback=scene[1])
            else:
                sp = self._fit_art(self.A.scene(scene, sw), sw, sh, self.T.get('radius', 3.0), 'round')
            self.gap(12)
            self.add(self._picp(sp, sw, sh, align='CENTER', alt='표지 그림입니다.'))
            self.gap(22)
        else:
            self.gap(70)
        if date:
            self.add(d.p(date, pp=d.pp(align='CENTER', line=130), size=13, color=C['muted'], font=F['body']))
            self.gap(3)
        if org:
            self.add(d.p(org, pp=d.pp(align='CENTER', line=130), size=19, color=C['ink'], bold=True, font=F['display']))

    def _cover_art(self, style, title, subtitle, org, date, tag, art, scene):
        """그림 바탕 표지. 그림은 종이 전체에 글 뒤로 깔고, 글은 그림의 빈 자리에 놓는다."""
        d, C, F = self.D, self.C, self.F
        title = title.replace('\n', '↵')
        kind = art or self.T.get('cover_art', 'bloom' if style == 'art' else 'frame')
        if not (style == 'editorial' and (scene or getattr(self, '_cover_figures', None))):      # 편집형 표지에 그림·숫자를 주면 색 면 바탕 대신 그것을 크게 싣는다
            path = kind if os.path.exists(str(kind)) else self.A.cover(kind)
            bgp = d.pic(path, 210, 297, float_={'x': 0, 'y': 0, 'rel': 'PAPER', 'wrap': 'BEHIND_TEXT'}, alt='표지 바탕 그림입니다.')
            self.add(d.p_obj(bgp, pp=d.pp(align='LEFT', line=100)))
        left = 6.0 if style == 'art' else 2.0
        if style == 'art':
            self.gap(22 if kind == 'field' else 46)
            if tag:
                w = round(d.est_mm(tag, 10.5) + 9.0, 1)
                tp = d.p(tag, pp=d.pp(align='CENTER', line=100), size=10.5, bold=True, color='#FFFFFF', font=F['head'])
                self.add(d.p_obj(self.G.el('rect', w, 7.4, text=tp, fill=self.P[1 % len(self.P)], line=S.NOLINE, round_=50, margin=(0.5, 0.5, 0, 0)),
                                 pp=d.pp(align='LEFT', line=100, left=left, nxt=4.0)))
            tsz = 38.0
            longest = max(title.split('↵'), key=lambda x: d.est_mm(x, 10))
            while tsz > 24.0 and d.est_mm(longest, tsz) > 128.0:      # 가장 긴 줄이 표지의 글 자리(128mm)에 들어가게
                tsz -= 1.0
            self.add(d.p(title, pp=d.pp(align='LEFT', line=120, left=left, keep_word=True), size=tsz, bold=True, color=C['ink'], font=F['display'], spacing=-4))
            if subtitle:
                self.add(d.p(subtitle, pp=d.pp(align='LEFT', line=140, left=left, prev=4.0, keep_word=True), size=13.5, color=C['text'], font=F['body']))
            if scene:      # 삽화는 정해진 자리에 띄운다(field 표지는 색 면 바로 위에 올려놓는다). 그림 파일 | 그림 자리 (이름, 대신할 그림[, 주문 글]) | 삽화 이름
                if isinstance(scene, tuple):
                    sp = self.slot(str(scene[0]), 108, 72, brief=scene[2] if len(scene) > 2 else f'문서 표지의 대표 그림: {title.replace("↵", " ")}',
                                   fallback=scene[1], r=self.T.get('radius', 3.0))
                else:
                    sp = scene if os.path.exists(str(scene)) else self.A.scene(scene, 108)
                sy = (297 * 0.70 - 2.2 - 72.0 + 3.4) if kind == 'field' else 150.0
                self.add(d.p_obj(d.pic(sp, 108, 72, float_={'x': 210 - 15 - 108, 'y': sy, 'rel': 'PAPER', 'wrap': 'BEHIND_TEXT'}, alt='표지 삽화입니다.'),
                                 pp=d.pp(align='LEFT', line=100)))
            self._cover_foot = (org, date, 'LEFT' if kind == 'field' else 'RIGHT', left if kind == 'field' else 0.0)
        else:
            block = bool(getattr(self, '_cover_figures', None)) and not scene      # 숫자 표지: 위쪽을 주색 면으로 깔고 제목을 흰 글자로
            pop = C.get('pop', C['accent'])
            if block:
                bg = self.G.el('rect', 210, 150, fill=C['accent'], line=S.NOLINE, float_={'x': 0, 'y': 0, 'rel': 'PAPER', 'wrap': 'BEHIND_TEXT'})
                bar = self.G.el('rect', 210, 3.0, fill=pop, line=S.NOLINE, float_={'x': 0, 'y': 150, 'rel': 'PAPER', 'wrap': 'BEHIND_TEXT'})
                # 색 면 오른쪽에 겹친 원 장식(색 면 안에서만): 옅은 원 면 + 가는 고리 + 강조색 점
                deco = self.G.el('ellipse', 132, 132, fill=_tint2(C['accent'], 0.08), line=S.NOLINE, float_={'x': 156, 'y': -4, 'rel': 'PAPER', 'wrap': 'BEHIND_TEXT'})
                deco += self.G.el('ellipse', 86, 86, fill=_tint2(C['accent'], 0.16), line=S.NOLINE, float_={'x': 179, 'y': 19, 'rel': 'PAPER', 'wrap': 'BEHIND_TEXT'})
                deco += self.G.el('ellipse', 146, 146, fill=None, line=('SOLID', 0.5, _tint2(C['accent'], 0.34)), float_={'x': 149, 'y': -11, 'rel': 'PAPER', 'wrap': 'BEHIND_TEXT'})
                deco += self.G.el('ellipse', 8, 8, fill=pop, line=S.NOLINE, float_={'x': 166, 'y': 108, 'rel': 'PAPER', 'wrap': 'BEHIND_TEXT'})
                self.add(d.p_obj(bg + deco + bar, pp=d.pp(align='LEFT', line=100)))
            both = bool(scene) and bool(getattr(self, '_cover_figures', None))      # 그림과 숫자를 함께 싣는 표지: 간격을 줄여 한 쪽에 들게
            if both and self.T.get('cover_band', True):
                # 그림 + 숫자 표지: 위쪽을 주색 면으로 깔고 제목을 흰 글자로, 그림이 면의 아래 끝에 걸치게 둔다(잡지 표지처럼 무게가 실린다).
                # 면 높이는 제목 줄 수로 정한다: 제목·부제가 면 안에 들고, 그림 윗부분이 면에 8mm쯤 걸친다.
                nl_ = str(title).replace('↵', '\n').count('\n') + 1
                hb = 44.0 + nl_ * 12.6 + 10.2 + (7.0 if subtitle else 0.0) + 12.0
                bg = self.G.el('rect', 210, hb, fill=C['ink'], line=S.NOLINE, float_={'x': 0, 'y': 0, 'rel': 'PAPER', 'wrap': 'BEHIND_TEXT'})      # 먹색 면: 로고 네모의 과제 색이 면과 섞이지 않게
                deco = self.G.el('ellipse', 120, 120, fill=_tint2(C['ink'], 0.08), line=S.NOLINE, float_={'x': 150, 'y': -38, 'rel': 'PAPER', 'wrap': 'BEHIND_TEXT'})
                deco += self.G.el('ellipse', 136, 136, fill=None, line=('SOLID', 0.5, _tint2(C['ink'], 0.3)), float_={'x': 142, 'y': -46, 'rel': 'PAPER', 'wrap': 'BEHIND_TEXT'})
                self.add(d.p_obj(bg + deco, pp=d.pp(align='LEFT', line=100)))
                block = True
            self.gap(20 if both else 30)
            if tag:
                self.add(d.p(tag, pp=d.pp(align='LEFT', line=120, left=left, nxt=5.0), size=10.5, bold=True, color='#FFFFFF' if block else C['accent'], font=F['head'], spacing=10))
            mk = getattr(self, '_cover_mark', None)
            mruns = ''
            if mk and (not block or both):      # 사업 로고: 제목 첫 줄 높이에 맞춰 본문 오른쪽 끝에 띄운다(제목 문단 기준). 색 면 위에서는 뜻 글자를 밝게
                _, mw_, _ = self._logo_tiles(mk[0], mk[1] if len(mk) > 1 else None, 9.0)
                shp, _, _ = self._logo_tiles(mk[0], mk[1] if len(mk) > 1 else None, 9.0, self.W - mw_, 1.0, float_=True, rel='PARA', on_dark=block)
                mruns = ''.join(f'<hp:run charPrIDRef="{d.cp(1.0)}">{x}<hp:t/></hp:run>' for x in shp)
            self.add(d.p(title, pp=d.pp(align='LEFT', line=124, left=left, keep_word=True), size=30 if block else 29, bold=True, color='#FFFFFF' if block else C['ink'],
                         font=F['display'], spacing=-4, extra_runs=mruns))
            self._obj(d.table([46], [[Cell('', bfid=d.bf(t=('SOLID', 1.2, pop if block else C['accent'])), margin=(0, 0, 0, 0))]], heights=[1.2], grid=False), prev=5.0, nxt=4.0)
            if subtitle:
                self.add(d.p(subtitle, pp=d.pp(align='LEFT', line=145, left=left, keep_word=True), size=12.5, color='#FFFFFF' if block else C['text'], font=F['body']))
            if scene:
                sw, sh = self.W - left, round((self.W - left) * (0.5 if both else 0.56), 1)
                if os.path.exists(str(scene)):
                    sp = self.A.photo(scene, sw, sh, r=0)
                elif isinstance(scene, tuple):
                    sp = self.slot(str(scene[0]), sw, sh, brief=scene[2] if len(scene) > 2 else f'문서 표지의 대표 그림: {title.replace("↵", " ")}', fallback=scene[1], r=0)
                else:
                    sp = self._fit_art(self.A.scene(scene, sw), sw, sh, 0, 'rect')
                self.gap(10 if both else 16)
                self.add(self._picp(sp, sw, sh, align='RIGHT', alt='표지 그림입니다.'))
            figs = getattr(self, '_cover_figures', None)
            if figs:      # 핵심 숫자: 큰 숫자 + 단위, 아래에 이름(가는 선으로 나눔)
                self.gap(7 if both else 62)
                n = len(figs)
                cw = round((self.W - left) / n, 2)
                cells = []
                for k, it in enumerate(figs):
                    v, u, lab = it[0], it[1], it[2]
                    fc = _shade(C.get('pop', C['accent']), 0.1) if k == 0 else C['accent']
                    if getattr(self, '_ckeys', None):      # 색 열쇠가 있으면 숫자 이름의 뜻대로(맞는 낱말이 없으면 먹색)
                        fc = _shade(self._kcol(lab, k, neutral=C['ink']), 0.05)
                    p1 = d.p(str(v), pp=d.pp(align='LEFT', line=100), size=34, bold=True, color=fc, font=F['display'],
                             after_runs=(f'<hp:run charPrIDRef="{d.cp(13, fc, True, None, F["head"])}"><hp:t>{"" if str(u).startswith("%") else " "}{escape(str(u))}</hp:t></hp:run>' if u else ''))
                    p2 = d.p(lab, pp=d.pp(align='LEFT', line=130, prev=1.6, keep_word=True), size=10.5, color=C['text'], font=F['body'])
                    cells.append(Cell([p1, p2], bfid=d.bf(t=('SOLID', 0.6, C['accent']), l=self._ln(0.12, C['line']) if k else None), va='TOP', margin=(3.0 if k else 0.0, 2.0, 3.2, 1.0)))
                self._obj(d.table([cw] * (n - 1) + [round(self.W - left - cw * (n - 1), 2)], [cells], heights=[32], grid=False), align='RIGHT', prev=0.0, nxt=0.0)
                fn = getattr(self, '_cover_fnote', '')
                if fn:
                    self.add(d.p(fn, pp=d.pp(align='LEFT', line=140, left=left, prev=4.0, keep_word=True), size=10.0, color=C['muted'], font=F['body']))
            self._cover_foot = (org, date, 'LEFT', left)
        # 발행 기관·날짜는 종이 아래쪽 정해진 자리에 띄운 글상자로 둔다(위 내용 길이와 상관없이 같은 자리)
        org_, date_, al, lf = self._cover_foot
        ps = ''
        on_field = (style == 'art' and kind == 'field')
        if date_:
            ps += d.p(date_, pp=d.pp(align=al, line=130), size=12, color='#FFFFFF' if on_field else C['muted'], font=F['body'])
        if org_:
            ps += d.p(org_, pp=d.pp(align=al, line=130, prev=1.0), size=18 if on_field else 17, bold=True, color='#FFFFFF' if on_field else C['ink'], font=F['display'])
        if ps:
            box = self.G.el('rect', 120, 22, text=ps, fill=self.P[0] if on_field else None, line=S.NOLINE, margin=(0, 0, 0, 0), valign='BOTTOM',
                            float_={'x': (210 - 15 - 120) if al == 'RIGHT' else 15 + lf, 'y': 252 if on_field else (246 if style == 'art' else 248), 'rel': 'PAPER', 'wrap': 'IN_FRONT_OF_TEXT'})
            self.add(d.p_obj(box, pp=d.pp(align='LEFT', line=100)))

    # ------------------------------------------------------------------ 제목
    def plate(self, pad=4.0, color=None, k=0.94):
        """그림판: `with b.plate(): b.combine(...)`처럼 감싼 도식(한글 도형 묶음)을 옅은 색 둥근 판 위에 올린다. 문서의 대표 도식 한두 개에만 쓴다.
        판 안에서는 본문 너비가 양옆 pad만큼 좁아지고, 판은 도식 위아래로 pad만큼 넉넉하다. 캡션은 with 밖에서 부른다."""
        return _Plate(self, pad, color, k)

    def motif(self, word, words=None, color=None):
        """문서의 상징 표지(사업·모형 이름의 낱자 네모): 장 머리 오른쪽 끝에 작게 되풀이해 문서마다 다른 얼굴을 준다(표지·머리말 로고와 같은 낱자).
        b.motif('JUMP') 뒤로 부르는 장 머리에 붙는다. color를 주면 한 색(모형이 한 과제에 딸릴 때)."""
        self._motif = (word, words, color)

    def _motif_cell(self, h, on=None):
        """장 머리 오른쪽 칸에 넣을 낱자 네모 묶음(한글 도형). (칸 너비, 칸 내용)을 돌려준다."""
        mt = getattr(self, '_motif', None)
        if not mt:
            return 0.0, None
        word, words, color = mt
        letters = [ch for ch in word if ch.isalpha()]
        ts = min(7.2, max(h - 4.0, 5.0))
        tg = ts * 0.14
        gw = len(letters) * ts + (len(letters) - 1) * tg
        kids = []
        for k, ch in enumerate(letters):
            col = color or self.series(k)
            lp = self.D.p(ch.upper(), pp=self.D.pp(align='CENTER', line=100), size=ts * 1.75, bold=True, color='#FFFFFF', font=self.F['display'])
            kids.append(self.G.el('rect', ts, ts, text=lp, fill=col, line=S.NOLINE, round_=16, margin=(0, 0, 0, 0), valign='CENTER', at=(k * (ts + tg), 0), level=1))
        grp = self.G.group(gw, ts, kids)
        return gw + 6.0, [self.D.p_obj(grp, pp=self.D.pp(align='RIGHT', line=100))]

    def chapter(self, num, title, page_break=False, lede=''):
        """장 제목. 프리셋의 chapter: plate(둥근 제목판) | rule(번호 + 굵은 제목 + 가는 선) | ribbon(색 띠) |
        opener(큰 번호 + 제목 + 한 줄 요약) | pill(색 원 번호 + 옅은 둥근 띠) | bar(색 띠 전체 너비) |
        strip(번호 칸 + 그러데이션 띠 + 밑줄 제목, report-box) | frame(번호 칸 + 테두리 상자 제목, report-band).
        lede: 장 제목 아래 한 줄 요약(그 장의 결론을 먼저 말한다)."""
        d, C, Z = self.D, self.C, self.Z
        style = self.T['chapter']
        self.heads.append([1, str(num), title])
        if lede and not getattr(self, '_first_lede', ''):
            self._first_lede = re.sub(r'\{[a-z]:[0-9A-Fa-f]{6}:([^}]*)\}', r'\1', lede)[:200]
        self._chap_i += 1
        self._cur_ch = (self._chap_i, str(num))
        fx = 0.0 if self._top(page_break) else self._fx(1.5)
        keep = (getattr(d, 'fscale', 1.0), getattr(d, 'lscale', 1.0))
        d.fscale = d.lscale = 1.0
        try:
            self._chapter(style, num, title, page_break, lede, fx)
        finally:
            d.fscale, d.lscale = keep

    def _chapter(self, style, num, title, page_break, lede='', fx=0.0):
        d, C, Z, F = self.D, self.C, self.Z, self.F
        top = self._top(page_break)
        if style == 'text':      # 표·도형 없는 문단 제목(담백형): 'Ⅰ. 추진 배경', '1. 추진 배경'
            lab = str(num)
            lab = lab + ('' if not lab or lab[-1] in '.)' else '.')
            self.add(d.p(f'{lab} {title}'.strip(), pp=d.pp(align='LEFT', line=130, prev=0 if top else 5.0 + fx, nxt=1.6, keep_next=True, keep_word=True),
                         size=Z['chapter'], bold=True, font=F['head'], color=C['ink'], page_break=page_break, extra_runs=self._before(page_break)))
            self._lede(lede)
            return
        if style == 'plate':
            tp = d.p(title, pp=d.pp(align='CENTER', line=100), size=Z['chapter'], bold=True, font=F['head'], color=C['ink'])
            nump = d.p(str(num), pp=d.pp(align='CENTER', line=100), size=Z['chapter'] - 1.5, bold=True, font=F['head'], color='#FFFFFF')
            kids = [self.G.el('rect', 92, 9.8, text=tp, fill=C['plate'], line=('SOLID', 0.4, C.get('line', '#98A8C0')), round_=50,
                              margin=(7.0, 2.0, 0, 0), at=(6.0, 1.1), level=1),
                    self.G.el('ellipse', 12, 12, text=nump, fill=C['accent'], line=('SOLID', 0.5, '#FFFFFF'), margin=(0, 0, 0, 0), at=(0, 0), level=1)]
            self.add(d.p_obj(self.G.group(98, 12, kids), pp=d.pp(align='CENTER', line=100, prev=0 if top else 3.0 + fx, nxt=1.4, keep_next=True),
                             page_break=page_break, before=self._before(page_break)))
        elif style == 'band':      # 주색 번호 칸 + 옅은 제목 띠 + 강조색 밑줄
            pop = C.get('pop', C['accent'])
            mw, mcell = self._motif_cell(11.5)
            cells_ = [Cell(str(num), bfid=d.bf(fill=C['accent'], b=('SOLID', 0.8, pop)), align='CENTER', va='CENTER', size=Z['chapter'] + 1.5, bold=True, font=F['num'],
                           color='#FFFFFF', line=100, margin=(0, 0, 0, 0)),
                      Cell(title, bfid=d.bf(fill=C['tint'], b=('SOLID', 0.8, pop)), align='LEFT', va='CENTER', size=Z['chapter'] + 1.0,
                           bold=True, font=F['display'], color=C['ink'], line=100, margin=(4.0, 1, 0, 0))]
            ws_ = [16, self.W - 16]
            if mcell:
                cells_.append(Cell(mcell, bfid=d.bf(fill=C['tint'], b=('SOLID', 0.8, pop)), va='CENTER', margin=(0, 2.4, 0, 0)))
                ws_ = [16, round(self.W - 16 - mw, 2), round(mw, 2)]
            t = d.table(ws_, [cells_], heights=[11.5], grid=False)
            self._obj(t, prev=0 if top else 3.6 + fx, nxt=2.0, page_break=page_break, keep_next=True)
        elif style == 'bar':
            t = d.table([13, self.W - 13],
                        [[Cell(str(num), bfid=d.bf(fill=C['accent']), align='CENTER', va='CENTER', size=Z['chapter'], bold=True, font=F['head'], color='#FFFFFF', line=100,
                               margin=(0, 0, 0, 0)),
                          Cell(title, bfid=d.bf(fill=C['plate'], t=('SOLID', 0.5, C['accent']), b=('SOLID', 0.5, C['accent'])), align='LEFT', va='CENTER', size=Z['chapter'],
                               bold=True, font=F['head'], color=C['ink'], line=100, margin=(3.2, 1, 0, 0))]], heights=[9.6], grid=False)
            self._obj(t, prev=0 if top else 3.6 + fx, nxt=1.8, page_break=page_break, keep_next=True)
        elif style == 'rule':
            t = d.table([14, self.W - 14],
                        [[Cell(str(num), bfid=d.bf(b=('SOLID', 0.7, C['ink'])), align='LEFT', va='BOTTOM', size=Z['chapter'] + 3, bold=True, font=F['head'], color=C['accent'],
                               line=100, margin=(0.5, 0, 0.6, 0.8)),
                          Cell(title, bfid=d.bf(b=('SOLID', 0.7, C['ink'])), align='LEFT', va='BOTTOM', size=Z['chapter'], bold=True, font=F['head'], color=C['ink'], line=100,
                               margin=(0.5, 0, 0.6, 1.1))]], heights=[10.5], grid=False)
            self._obj(t, prev=0 if top else 4.0 + fx, nxt=2.0, page_break=page_break, keep_next=True)
        elif style == 'strip':      # 개조식 보고서(요약 상자형): 주색 번호 칸 + 흰 틈 + 옅은 그러데이션 띠 + 제목(제목 칸에만 회색 밑줄)
            tsz = Z['chapter']
            ws_ = [11, 2.2, 1.6, round(min(self.W - 14.8, d.est_mm(title, tsz) * 1.08 + 10), 2)]      # 자간을 벌린 만큼 넉넉히
            t = d.table(ws_, [[Cell(str(num), bfid=d.bf(fill=C['accent']), align='CENTER', va='CENTER', size=tsz - 1.0, font=F['body'], bold=True, color='#FFFFFF',
                                    line=100, margin=(0, 0, 0, 0)),
                               Cell('', bfid=d.bf(fill='#FFFFFF'), size=1, line=100, margin=(0, 0, 0, 0)),
                               Cell('', bfid=d.bf(grad=(C.get('grad', _tint2(C['accent'], 0.55)), '#FFFFFF', 0)), size=1, line=100, margin=(0, 0, 0, 0)),
                               Cell(title, bfid=d.bf(b=('SOLID', 0.3, C['line'])), align='LEFT', va='CENTER', size=tsz, font=F['display'], color=C['ink'],
                                    line=100, margin=(2.5, 0, 0, 0), spacing=8)]], heights=[10], grid=False)
            self._obj(t, prev=0 if top else 5.0 + fx, nxt=2.0, page_break=page_break, keep_next=True)
        elif style == 'frame':      # 개조식 보고서(굵은 띠형): 강조색 번호 칸 + 작은 틈 + 가는 테두리의 옅은 상자에 든 제목
            t = d.table([10, 2.5, self.W - 12.5],
                        [[Cell(str(num), bfid=d.bf(fill=C['accent2']), align='CENTER', va='CENTER', size=Z['chapter'] - 2.0, font=F['body'], color='#FFFFFF',
                               line=100, margin=(0, 0, 0, 0)),
                          Cell('', size=1, line=100, margin=(0, 0, 0, 0)),
                          Cell(title, bfid=d.bf(fill=C['plate'], all=('SOLID', 0.4, C['line'])), align='LEFT', va='CENTER', size=Z['chapter'], font=F['display'],
                               color=C['ink'], line=100, margin=(4, 0, 0, 0))]], heights=[10.5], grid=False)
            self._obj(t, prev=0 if top else 5.0 + fx, nxt=2.5, page_break=page_break, keep_next=True)
        elif style == 'opener':
            nw = 21.0
            ps = [d.p(title, pp=d.pp(align='LEFT', line=110, keep_word=True), size=Z['chapter'] + 1.0, bold=True, font=F['display'], color=C['ink'], spacing=-3)]
            hh = 14.0
            if lede:      # 한 줄 요약은 그 장의 결론: 본문보다 크고 굵게(제목 글꼴), 주색으로. 하위 글보다 먼저 읽힌다
                ps.append(d.p(lede, pp=d.pp(align='LEFT', line=135, prev=1.2, keep_word=True), size=Z['body'] + 1.0, bold=True, color=_shade(C['accent'], 0.28),
                              font=F['head']))
                hh += self._th(lede, self.W - nw - 5.6 - (self._motif_cell(14.0)[0] if getattr(self, '_motif', None) else 0.0), Z['body'] + 1.0, 135) + 1.2
            # 장 머리 블록: 주색 번호 칸(흰 숫자) + 옅은 주색 바탕의 제목 칸. 가는 선만 두던 머리보다 장이 바뀌는 자리가 또렷하다
            top_ln, bot_ln = ('SOLID', 1.0, C['ink']), ('SOLID', 0.2, C['ink'])
            mw, mcell = self._motif_cell(hh)
            cells_ = [Cell(str(num), bfid=d.bf(fill=C['accent'], t=top_ln, b=bot_ln), align='CENTER', va='CENTER', size=27, font=F['num'], color='#FFFFFF', line=100,
                           margin=(0.3, 0.3, 1.6, 1.2)),
                      Cell(ps, bfid=d.bf(fill=_tint2(C['accent'], 0.93), t=top_ln, b=bot_ln), va='CENTER', margin=(3.6, 1.0, 1.8, 1.4))]
            ws_ = [nw, self.W - nw]
            if mcell:      # 문서 상징(낱자 네모)을 장 머리 오른쪽 끝에
                cells_.append(Cell(mcell, bfid=d.bf(fill=_tint2(C['accent'], 0.93), t=top_ln, b=bot_ln), va='CENTER', margin=(0, 2.6, 0, 0)))
                ws_ = [nw, round(self.W - nw - mw, 2), round(mw, 2)]
            t = d.table(ws_, [cells_], heights=[round(hh, 1)], grid=False)
            self._obj(t, prev=0 if top else 5.0 + fx, nxt=2.6, page_break=page_break, keep_next=True)
        elif style == 'pill':
            col = self.hue()
            tp = d.p(title, pp=d.pp(align='LEFT', line=100), size=Z['chapter'], bold=True, font=F['display'], color=C['ink'])
            nump = d.p(str(num), pp=d.pp(align='CENTER', line=100), size=Z['chapter'] - 1.0, bold=True, font=F['num'], color='#FFFFFF')
            if str(num).strip():
                kids = [self.G.el('rect', self.W - 5.0, 10.6, text=tp, fill=_tint2(col, 0.86), line=S.NOLINE, round_=50, margin=(12.0, 14.0, 0, 0), at=(5.0, 1.2), level=1),
                        self.G.el('ellipse', 13, 13, text=nump, fill=col, line=('SOLID', 0.8, '#FFFFFF'), margin=(0, 0, 0, 0), at=(0, 0), level=1)]
            else:      # 번호 없는 장: 빈 원을 그리지 않고 띠 왼쪽 끝에 주색 막대만 둔다
                kids = [self.G.el('rect', self.W, 10.6, text=tp, fill=_tint2(col, 0.86), line=S.NOLINE, round_=50, margin=(8.0, 14.0, 0, 0), at=(0, 1.2), level=1),
                        self.G.el('rect', 2.2, 6.0, fill=col, line=S.NOLINE, round_=50, at=(4.0, 3.5), level=1)]
            self.add(d.p_obj(self.G.group(self.W, 13, kids), pp=d.pp(align='LEFT', line=100, prev=0 if top else 3.6 + fx, nxt=1.8, keep_next=True),
                             page_break=page_break, before=self._before(page_break)))
        else:      # ribbon
            tp = d.p(f'{num}  {title}', pp=d.pp(align='LEFT', line=100), size=Z['chapter'], bold=True, font=F['head'], color='#FFFFFF')
            rw = min(self.W, max(self.W * 0.62, d.est_mm(f'{num}  {title}', Z['chapter']) + 16.0))      # 제목이 길면 띠를 본문 너비까지 넓힌다
            rb = self.G.poly(S.g_ribbon(rw, 11, 3.2), text=tp, fill=C['accent'], line=S.NOLINE, margin=(5.0, 6.0, 0, 0))
            self.add(d.p_obj(rb, pp=d.pp(align='LEFT', line=100, prev=0 if top else 3.0 + fx, nxt=1.6, keep_next=True), page_break=page_break,
                             before=self._before(page_break)))
        if style != 'opener':
            self._lede(lede)

    def _lede(self, lede):
        """장 첫머리 한 줄 요약(그 장의 결론). 옅은 회색 작은 글은 하위 글보다 약해 보이므로 주색 굵은 글로 둔다(rules/design.md). 한 번만 찍는다."""
        if not lede:
            return
        d, C, Z, F = self.D, self.C, self.Z, self.F
        self.add(d.p(lede, pp=d.pp(align='LEFT', line=140, nxt=1.4, keep_word=True), size=Z['body'] + 0.5, bold=True, color=_shade(C['accent'], 0.28),
                     font=F['head']))

    def _tab_run(self):
        """장 색인 탭(쪽 바깥 여백의 색 띠에 장 번호). 한글 도형이라 글자를 고칠 수 있고, 장마다 내려가며 놓인다."""
        d, C = self.D, self.C
        k, num = self._cur_ch
        w, h = 6.0, 22.0      # 종이 끝에서 5mm 안쪽에 두고(사무실 프린터가 못 찍는 가장자리 4~5mm를 피한다)(프린터가 찍지 못하는 가장자리에 걸리지 않게), 본문 끝과는 5mm 넘게 띄운다
        y = 36.0 + (k - 1) * (h + 4.0)
        if y + h > 270:
            y = 36.0 + ((k - 1) % 8) * (h + 4.0)
        tp = d.p(num, pp=d.pp(align='CENTER', line=100), size=9.5, bold=True, font=self.F['num'], color='#FFFFFF')
        col = C['accent']      # 장 색인 탭은 주색 하나(과제 색과 겹쳐 뜻이 둘이 되지 않게)
        shp = self.G.el('rect', w, h, text=tp, fill=col, line=S.NOLINE, round_=40, margin=(0, 0, 0, 0),
                        float_={'x': 210.0 - 5.0 - w, 'y': y, 'rel': 'PAPER', 'wrap': 'IN_FRONT_OF_TEXT'}, valign='CENTER')
        return f'<hp:run charPrIDRef="{d.cp(1.0)}">{shp}<hp:t/></hp:run>'

    def section(self, num, title, page_break=False):
        """절 제목. 프리셋의 section: boxnum(번호 칸 + 밑줄) | badge(주색 둥근 번호 배지 + 굵은 제목 + 가는 밑줄) | plain(번호. 제목 + 가는 선) | tag(오각 이름표) | dot(색 원 번호 + 점선) |
        numline(번호 칸 + 밑줄 친 제목, 개조식 보고서)."""
        d, C, Z = self.D, self.C, self.Z
        style = self.T['section']
        self.heads.append([2, str(num), title])
        self._sub_n = 0      # 소제목(가. 나.)은 절마다 다시 센다
        prev = 0 if self._top(page_break) else self.T['gap']['section'] + self._fx(1.0)
        keep = (getattr(d, 'fscale', 1.0), getattr(d, 'lscale', 1.0))
        d.fscale = d.lscale = 1.0
        try:
            self._section(style, num, title, page_break, prev)
        finally:
            d.fscale, d.lscale = keep

    def _section(self, style, num, title, page_break, prev):
        d, C, Z, F = self.D, self.C, self.Z, self.F
        if style == 'text':      # 표·도형 없는 문단 제목(담백형): '가. 운영 현황'
            lab = str(num)
            lab = lab + ('' if not lab or lab[-1] in '.)' else '.')
            self.add(d.p(f'{lab} {title}'.strip(), pp=d.pp(align='LEFT', line=130, prev=prev, nxt=1.0, keep_next=True, keep_word=True),
                         size=Z['section'], bold=True, font=F['head'], color=C['ink'], page_break=page_break, extra_runs=self._before(page_break)))
            return
        if style == 'boxnum':
            ul = ('SOLID', 0.5, C['accent2'])
            t = d.table([7.6, self.W - 7.6],
                        [[Cell(str(num), bfid=d.bf(fill=_deepen(C['accent2']), b=ul), align='CENTER', va='CENTER', size=Z['section'], color='#FFFFFF', bold=True, font=F['head'], line=110,
                               margin=(0, 0, 0.35, 0.35)),
                          Cell(title, bfid=d.bf(b=ul), va='CENTER', size=Z['section'], color=C['ink'], bold=True, font=F['head'], line=110, margin=(2.4, 1, 0.35, 0.35))]],
                        heights=[6.4], grid=False)
            self._obj(t, prev=prev, nxt=1.0, page_break=page_break, keep_next=True)
        elif style == 'badge':      # 주색 번호 배지(흰 굵은 숫자) + 굵은 제목 + 가는 밑줄: 번호가 먼저 눈에 들어온다
            ul = ('SOLID', 0.25, C['line'])
            nump = d.p(str(num), pp=d.pp(align='CENTER', line=100), size=Z['section'] - 1.6, bold=True, font=F['num'], color='#FFFFFF')
            badge = self.G.el('rect', 6.4, 6.4, text=nump, fill=C['accent'], line=S.NOLINE, round_=22, margin=(0, 0, 0, 0), valign='CENTER')
            t = d.table([8.6, self.W - 8.6],
                        [[Cell([d.p_obj(badge, pp=d.pp(align='LEFT', line=100))], bfid=d.bf(b=ul), va='CENTER', margin=(0, 0, 0.5, 0.6)),
                          Cell(title, bfid=d.bf(b=ul), va='CENTER', size=Z['section'], color=C['ink'], bold=True, font=F['head'], line=110, margin=(0.6, 0, 0.5, 0.6))]],
                        heights=[8.0], grid=False)
            self._obj(t, prev=prev, nxt=1.4, page_break=page_break, keep_next=True)
        elif style == 'numline':      # 개조식 보고서: 주색 번호 칸 + 작은 틈 + 밑줄 친 제목(밑줄은 제목 길이만큼)
            ul = ('SOLID', 0.4, C['line'])
            tw = round(min(self.W - 11.5, max(60.0, d.est_mm(title, Z['section']) + 8.0)), 2)
            t = d.table([9, 2.5, tw],
                        [[Cell(str(num), bfid=d.bf(fill=C['accent']), align='CENTER', va='CENTER', size=Z['section'] - 1.0, font=F['display'], color='#FFFFFF', line=100,
                               margin=(0, 0, 0, 0)),
                          Cell('', bfid=d.bf(b=ul), size=1, line=100, margin=(0, 0, 0, 0)),
                          Cell(title, bfid=d.bf(b=ul), align='LEFT', va='CENTER', size=Z['section'], font=F['display'], color=C['ink'], line=100, margin=(1, 0, 0, 0))]],
                        heights=[9], grid=False)
            self._obj(t, prev=prev, nxt=1.5, page_break=page_break, keep_next=True)
        elif style == 'plain':
            t = d.table([self.W], [[Cell(f'{{b:{C["accent"][1:]}:{num}.}} {title}', bfid=d.bf(b=('SOLID', 0.25, C['line'])), va='CENTER', size=Z['section'],
                                         color=C['ink'], bold=True, font=F['head'], line=110, margin=(0.3, 0, 0.3, 0.9))]], heights=[6.6], grid=False)
            self._obj(t, prev=prev, nxt=1.2, page_break=page_break, keep_next=True)
        elif style == 'dot':
            col = self.hue()
            nump = d.p(str(num), pp=d.pp(align='CENTER', line=100), size=Z['section'] - 1.4, bold=True, font=F['num'], color='#FFFFFF')
            dot = self.G.el('ellipse', 6.2, 6.2, text=nump, fill=col, line=S.NOLINE, margin=(0, 0, 0, 0))
            t = d.table([8.2, self.W - 8.2],
                        [[Cell([d.p_obj(dot, pp=d.pp(align='LEFT', line=100))], va='CENTER', margin=(0, 0, 0, 0)),
                          Cell(title, bfid=d.bf(b=('SOLID', 0.12, _tint2(col, 0.45))), va='CENTER', size=Z['section'], color=C['ink'], bold=True, font=F['head'], line=110,
                               margin=(0.8, 0, 0.3, 0.9))]],
                        heights=[7.2], grid=False)
            self._obj(t, prev=prev, nxt=1.2, page_break=page_break, keep_next=True)
        else:      # tag
            tp = d.p(str(num), pp=d.pp(align='CENTER', line=100), size=Z['section'], bold=True, font=F['head'], color='#FFFFFF')
            tag = self.G.poly(S.g_home(11, 6.6, 2.6), text=tp, fill=_deepen(C['accent2']), line=S.NOLINE, margin=(0.2, 2.4, 0, 0))
            t = d.table([13, self.W - 13],
                        [[Cell([d.p_obj(tag, pp=d.pp(align='LEFT', line=100))], va='CENTER', margin=(0, 0, 0, 0)),
                          Cell(title, bfid=d.bf(), va='CENTER', size=Z['section'], color=C['ink'], bold=True, font=F['head'], line=110, margin=(1.2, 0, 0.2, 0.2))]],
                        heights=[6.8], grid=False)
            self._obj(t, prev=prev, nxt=0.8, page_break=page_break, keep_next=True)

    def heading(self, title, page_break=False):
        """번호 없는 제목(참고문헌, 부록). 차례에는 장과 같은 수준으로 오른다."""
        d, C, Z = self.D, self.C, self.Z
        self.heads.append([1, '', title])
        prev = 0 if self._top(page_break) else self.T['gap']['section'] + 1.0 + self._fx(1.0)
        self.add(d.p(title, pp=d.pp(align='LEFT', line=130, prev=prev, nxt=1.2, keep_next=True), size=Z['section'], bold=True, color=C['ink'],
                     font=self.F['head'], page_break=page_break))

    def sub(self, text, page_break=False):
        """소제목(가. 나. …)."""
        d, C = self.D, self.C
        mark = self.T['sub_mark']
        if mark == '가.':      # 공문서 위계(Ⅰ. → 1. → 가.): 절마다 가·나·다로 다시 센다
            self._sub_n = getattr(self, '_sub_n', 0) + 1
            mark = '가나다라마바사아자차카타파하'[(self._sub_n - 1) % 14] + '.'
        mc = self.hue() if self.T.get('hue_cycle') else C['accent2']
        self.add(d.p((f'{{c:{mc[1:]}:{mark}}} ' if mark else '') + text,
                     pp=d.pp(align='LEFT', line=140, prev=0 if self._top(page_break) else 2.4 + self._fx(0.5), nxt=0.5, keep_next=True),
                     size=self.Z['sub'], color=C['ink'], bold=True, font=self.F['head'], page_break=page_break))

    # ------------------------------------------------------------------ 본문
    def para(self, text, size=None, footnote=None, prev=None, **kw):
        """줄글 문단(양쪽 정렬. 줄 나눔은 프리셋의 wrap: char=글자 단위, word=어절 단위). footnote를 주면 문단 끝에 각주를 단다.
        prev: 문단 위 간격(mm). 문답처럼 덩어리를 나눌 때 준다."""
        if footnote:
            kw['after_runs'] = self.D.footnote(footnote)
            if self._cur_page is not None and self._cur_page not in self._fn_pages:
                self._fn_pages.append(self._cur_page)
        pp = self.pp_body
        if prev is None and not self._top() and self.D.body and '</hp:tbl>' in self.D.body[-1][-200:]:
            prev = 1.6      # 표 바로 아래 줄글: 표 선에 붙지 않게 띄운다
        if prev is not None and not self._top():
            pp = self.D.pp(align=self._body_align(), line=self.T['line']['body'], keep_word=self.T.get('wrap', 'char') == 'word', indent=self.T.get('indent', 0.0), prev=prev)
        self.add(self.D.p(text, pp=pp, size=size or self.Z['body'], color=self.C['text'], **kw))

    def line(self, text, align='LEFT', size=None, bold=False, color=None, prev=0.0, nxt=0.0):
        """한 줄짜리 글(날짜, 발신 명의, 인사말처럼 줄글 문단이 아닌 것). align: LEFT | CENTER | RIGHT."""
        d = self.D
        self.add(d.p(text, pp=d.pp(align=align, line=150, prev=0.0 if self._top() else prev, nxt=nxt, keep_word=True), size=size or self.Z['body'], bold=bold,
                     color=color or self.C['text']))

    def bullets(self, items, size=None):
        """개조식 목록. 둘째 줄은 글 첫 글자 자리에서 시작한다(내어쓰기)."""
        d = self.D
        for x in items:
            t, _ = d.phrase_wrap('▸⇥' + x, self.W - 0.5, size or self.Z['body'], 100)
            self.add(d.p(t, pp=self.pp_bul, size=size or self.Z['body'], color=self.C['text']))

    def note(self, text):
        """참고 표시(※). 회색 작은 글이 아니라 본문 색으로 쓴다."""
        d = self.D
        ind = float(self.T.get('note_indent', 0.0))      # 개조식 보고서 꼴은 ※를 글머리표 글 자리만큼 들여 쓴다
        self.add(d.p('※ ' + text, pp=d.pp(align='LEFT', line=130, left=ind + 3.4, indent=-3.4, prev=0.4), size=self.Z['table'], color=self.C['text']))

    def caption(self, text):
        d = self.D
        m = re.match(r'^(\[[^\]]{1,12}\]|<[^>]{1,12}>)\s*(.*)$', text)      # '[그림 3]'만 굵게, 설명은 보통 굵기: 소제목과 다투지 않는다
        if m and '**' not in text:
            text = f'**{m.group(1)}** {m.group(2)}'
        self.add(d.p(text, pp=d.pp(align='CENTER', line=130, prev=0.6, nxt=2.6), size=self.Z['table'], color=self.C['muted'], bold=not m, font=self.F['head']))      # 그림 캡션 아래는 띄운다(바로 다음 표 캡션과 붙지 않게)

    def figure(self, path, width, caption=''):
        d = self.D
        self.add(d.p_obj(d.pic(path, width), pp=d.pp(align='CENTER', line=100, prev=1.0)))
        if caption:
            self.caption(caption)

    # ------------------------------------------------------------------ 표
    def _hcell(self, text, j, n, **kw):
        d, C, style = self.D, self.C, self.T['table']
        if style == 'grid':
            bf = d.bf(fill=C['head_fill'], t=('SOLID', 0.5, C['accent']), b=self._ln(0.25, C['ink']), l=self._ln() if j else None, r=self._ln() if j < n - 1 else None)
            col = C['ink']
        elif style == 'open':
            bf = d.bf(t=('SOLID', 0.6, C['ink']), b=('SOLID', 0.3, C['ink']))
            col = C['ink']
        else:      # band: 색 머리줄 + 흰 글자
            bf = d.bf(fill=C['accent'], l=('SOLID', 0.3, '#FFFFFF') if j else None)
            col = '#FFFFFF'
        return Cell(text, bfid=bf, align='CENTER', va='CENTER', size=self.Z['table'], color=col, bold=True, font=self.F['head'], line=122, **kw)

    def _auto_cols(self, header, rows, size):
        """글 길이로 칸 너비를 정한다: 짧은 칸은 글만큼, 긴 글 칸이 나머지를 나눠 갖는다. 합은 본문 너비."""
        hrows = header if (header and isinstance(header[0], (list, tuple)) and not (len(header[0]) in (2, 3) and isinstance(header[0][1], int))) else ([header] if header else [])
        ncol = max([len(r) for r in rows] + [sum((h[1] if isinstance(h, (list, tuple)) and len(h) > 1 else 1) for h in hr) for hr in hrows] or [1])
        need = [8.0] * ncol
        for r in list(rows) + [hr for hr in hrows if all(not isinstance(h, (list, tuple)) for h in hr)]:
            for j, c in enumerate(r[:ncol]):
                t = str(c.content if hasattr(c, 'content') else c)
                longest = max((self.D.est_mm(x, size) for x in t.split('\n')), default=0)
                need[j] = max(need[j], min(longest + 5.0, 70.0))
        W = self.W
        if sum(need) <= W:
            extra = W - sum(need)
            grow = [j for j in range(ncol) if need[j] >= 30.0] or list(range(ncol))
            for j in grow:
                need[j] += extra / len(grow)
        else:
            short = [j for j in range(ncol) if need[j] < 30.0]
            left = W - sum(need[j] for j in short)
            longs = [j for j in range(ncol) if j not in short]
            if longs and left > 15 * len(longs):
                tot = sum(need[j] for j in longs)
                for j in longs:
                    need[j] = left * need[j] / tot
            else:
                k = W / sum(need)
                need = [x * k for x in need]
        need = [round(x, 2) for x in need]
        need[-1] = round(W - sum(need[:-1]), 2)
        return need

    def table(self, cols, header, rows, aligns=None, label_col=True, size=None, row_h=6.0, bullets=False, prev=0.6, nxt=0.6,
              caption=None, repeat_header=False, unit=None, source=None, note=None, total=False, zebra=None, corner=None, merge_labels=True, hl=None, em=None):
        """머리행 + 본문행 표. cols: 칸 너비(mm, 합이 본문 너비. None이면 글 길이로 나눔), rows: 문자열이나 Cell. label_col: 첫 칸을 이름 칸으로 꾸밈.
        프리셋의 table: grid(선 표, 머리·이름 칸 바탕) | open(가로선만) | band(색 머리줄, 줄무늬 바탕).
        caption: 표 위에 붙는 캡션(예: '<표 1> 추진 일정'). repeat_header: 쪽을 넘는 긴 표로 만들고(글자처럼 취급하지 않음) 머리행을 쪽마다 다시 보인다.
        unit: 표 오른쪽 위의 단위('명, %'). source / note: 표 아래의 자료 출처와 주. total=True: 마지막 줄을 합계 줄로(굵게, 윗선).
        header를 [[…], […]]처럼 두 줄로 주면 머리행이 두 줄이 된다. 칸은 글 또는 (글, 가로 합칠 수, 세로 합칠 수).
        corner=('열 이름', '행 이름'): 첫 머리칸에 대각선을 긋고 두 이름을 나눠 적는다.
        hl=[열 번호, …]: 그 열을 강조색 옅은 바탕 + 굵은 글로(학습한 계획서에서 '시사점'·'반영 사항' 열에 자주 쓴 꼴).
        em=[열 번호, …]: 바탕 없이 그 열의 글만 굵은 짙은 주색으로(목표 값처럼 핵심 열. 강조 열 표를 한 문서에 한 번만 쓸 때 다른 표에 쓴다)."""
        d, C, style = self.D, self.C, self.T['table']
        size = size or self.Z['table']
        n = len(rows)
        if cols is None:      # 칸 너비를 글 길이로 나눈다(엑셀·csv에서 가져온 표처럼 너비를 정하기 어려울 때)
            cols = self._auto_cols(header, rows, size)
        elif self.W * 0.85 <= sum(cols) < self.W - 0.5:      # 본문보다 조금 좁은 표는 본문 너비로 늘린다(오른쪽 끝이 어긋나 보이지 않게)
            k = self.W / sum(cols)
            cols = [round(c * k, 2) for c in cols]
            cols[-1] = round(self.W - sum(cols[:-1]), 2)
        elif sum(cols) > self.W + 0.5:      # 본문보다 넓은 표는 본문 너비에 맞춰 줄인다(쪽 밖으로 나가지 않게)
            import sys as _sys
            print(f'[표] 칸 너비 합 {sum(cols):g}mm가 본문 너비 {self.W:g}mm보다 넓어 비율대로 줄였습니다. cols=None이면 글 길이로 나눕니다.', file=_sys.stderr)
            k = self.W / sum(cols)
            cols = [round(c * k, 2) for c in cols]
            cols[-1] = round(self.W - sum(cols[:-1]), 2)
        if aligns is None:      # 수치만 있는 열은 가운데
            ncol = len(cols)
            aligns = ['CENTER'] + ['LEFT'] * (ncol - 1)
            for j in range(1, ncol):
                vals = [str(r[j]).strip() for r in rows if j < len(r) and isinstance(r[j], (str, int, float))]
                vals = [v for v in vals if v]
                if vals and all(re.fullmatch(r'[-+]?[\d,]+(\.\d+)?\s*(%|%p|명|권|건|회|개|원|천 원|점|시간|분|일|학급|쪽)?', v) or v == '-' for v in vals):
                    aligns[j] = 'CENTER'
        aligns = aligns or (['CENTER'] + ['LEFT'] * (len(cols) - 1))
        hrows = header if (header and isinstance(header[0], (list, tuple)) and not (len(header[0]) in (2, 3) and isinstance(header[0][1], int))) else ([header] if header else [])
        out = []
        for hi, hr in enumerate(hrows):
            row_ = []
            for j, h in enumerate(hr):
                if isinstance(h, (list, tuple)):
                    c = self._hcell(h[0], j, len(hr))
                    c.cs, c.rs = (h[1] if len(h) > 1 else 1), (h[2] if len(h) > 2 else 1)
                else:
                    c = self._hcell(h, j, len(hr))
                    if len(hrows) == 1 and j < len(aligns) and aligns[j] in ('R', 'RIGHT') and getattr(c, 'align', 'CENTER') == 'CENTER':
                        c.align = 'RIGHT'      # 오른쪽에 맞춘 수치 열(금액)은 머리도 오른쪽에: 머리와 숫자의 끝선을 맞춘다
                    elif style == 'open' and len(hrows) == 1 and j and j < len(aligns) and aligns[j] in ('L', 'LEFT') and getattr(c, 'align', 'CENTER') == 'CENTER':
                        c.align = 'LEFT'      # 가로선만 있는 표: 왼쪽에 맞춘 글 열은 머리도 왼쪽에(머리와 글의 시작선을 맞춘다)
                row_.append(c)
            out.append(row_)
        if corner and out:
            c0 = out[0][0]
            c0.content = f'{corner[0]:>14}↵{corner[1]}'
            c0.align = 'LEFT'
            if style == 'band':      # 색 머리줄 프리셋: 대각선 칸도 같은 색 바탕 + 흰 글자(옅은 바탕 위 흰 글자가 되지 않게)
                c0.bfid = d.bf(fill=C['accent'], r=('SOLID', 0.3, '#FFFFFF'), b=('SOLID', 0.3, '#FFFFFF'), diag=chr(92))
            else:
                c0.bfid = d.bf(fill=C['head_fill'] if style != 'open' else None, t=('SOLID', 0.5, C['accent'] if style == 'grid' else C['ink']), b=self._ln(0.25, C['ink']),
                               r=self._ln(), diag=chr(92))
        if caption and unit:      # 캡션(표 위 가운데) 다음에 단위(오른쪽): 단위가 캡션 위로 올라가지 않게
            self.add(d.p(caption, pp=d.pp(align='CENTER', line=130, prev=0.0 if self._top() else max(prev, 2.6), nxt=0.0, keep_word=True), size=size, bold=True,
                         font=self.F['head'], color=C['ink']))
            if self._cur_page is not None:
                self._cap_pages[str(self._cur_page)] = self._cap_pages.get(str(self._cur_page), 0) + 1
            caption, prev = None, 0.0
        elif caption:
            prev = prev if self._top() else max(prev, 2.6)      # 캡션 위는 앞 덩어리와 띄운다
        if unit:
            self.add(d.p(f'(단위: {unit})', pp=d.pp(align='RIGHT', line=120, prev=0.0 if self._top() else prev, nxt=0.3), size=size - 1.0, color=C['muted'], font=self.F['body']))
            prev = 0.0
        if merge_labels and label_col and not total and n > 1:      # 첫 칸에 같은 이름이 이어지면 세로로 합친다
            rows = [list(r) for r in rows]
            i = 0
            while i < n:
                v = rows[i][0] if rows[i] else None
                k = i + 1
                while isinstance(v, str) and v.strip() and k < n and rows[k] and rows[k][0] == v:
                    k += 1
                if k - i > 1:
                    rows[i][0] = Cell(v, rs=k - i, align='CENTER', va='CENTER', size=size, bold=True, color=C['ink'], line=125, font=self.F['head'],
                                      bfid=d.bf(t=self._ln() if (i or not header) else None, b=self._ln(), r=self._ln() if style == 'grid' else None, l=None))
                    for m in range(i + 1, k):
                        rows[m][0] = None
                i = k
        for i, row in enumerate(rows):
            r, last = [], i == n - 1
            tot = total and last
            zb = (zebra if zebra is not None else False) and i % 2 == 1
            for j, c in enumerate(row):
                if isinstance(c, Cell) or c is None:
                    r.append(c)
                    continue
                lab = (label_col and j == 0) or tot
                if style == 'grid':
                    bf = d.bf(fill=C['label_fill'] if lab else None, t=self._ln() if (i or not header) else None,
                              b=('SOLID', 0.5, C['accent']) if last else self._ln(), l=self._ln() if j else None, r=self._ln() if j < len(row) - 1 else None)
                elif style == 'open':
                    bf = d.bf(b=('SOLID', 0.6, C['ink']) if last else self._ln(0.12, C['line'], 'SOLID'))
                else:
                    bf = d.bf(fill=C['tint'] if i % 2 else None, b=('SOLID', 0.5, C['accent']) if last else self._ln(0.12))
                if tot:      # 합계 줄: 윗선을 굵게, 옅은 바탕
                    bf = d.bf(fill=C['tint'], t=self._ln(0.4, C['ink']), b=('SOLID', 0.5, C['accent']) if style != 'open' else ('SOLID', 0.6, C['ink']),
                              l=self._ln() if (j and style == 'grid') else None)
                elif zb and style != 'band':
                    bf = d.bf(fill=C['tint'], t=self._ln() if (i or not header) else None, b=('SOLID', 0.5, C['accent']) if last else self._ln(),
                              l=self._ln() if (j and style == 'grid') else None)
                hj = bool(hl) and j in hl and not tot
                hlc = C['ink'] if getattr(self, '_ckeys', None) else C['pop']      # 색 열쇠가 있는 문서: 강조 열은 먹색(과제 색과 뜻이 겹치지 않게)
                if hj:      # 강조 열: 옅은 강조색 바탕, 굵은 짙은 강조색 글
                    bf = d.bf(fill=_tint2(hlc, 0.9), t=self._ln() if (i or not header) else None,
                              b=('SOLID', 0.5, C['accent']) if (last and style != 'open') else (('SOLID', 0.6, C['ink']) if last else self._ln()),
                              l=self._ln() if (j and style == 'grid') else None, r=self._ln() if (j < len(row) - 1 and style == 'grid') else None)
                ej = bool(em) and j in em and not tot and not hj
                r.append(Cell(self._b(c), bfid=bf, align=aligns[j], va='CENTER', size=size, bold=lab or hj or ej,
                              color=(_shade(hlc, 0.35 if hlc == C['pop'] else 0.05) if hj else (_shade(C['accent'], 0.25) if ej else (C['ink'] if lab else C['text']))),
                              line=self.T['line']['table'], bullet=self.pp_cell_bul if bullets else None, font=self.F['head'] if (lab or hj or ej) else None))
            out.append([x for x in r if x is not None])      # 세로로 합친 칸에 덮인 자리는 뺀다
        cap = d.p(caption, pp=d.pp(align='CENTER', line=130), size=size, bold=True, font=self.F['head'], color=C['ink']) if caption else None
        if caption and self._cur_page is not None:
            self._cap_pages[str(self._cur_page)] = self._cap_pages.get(str(self._cur_page), 0) + 1
        hh = [(11.0 if (corner and k == 0 and len(hrows) == 1) else 6.2) for k in range(len(hrows))]
        t = d.table(cols, out, heights=hh + [row_h] * n, margin=(1.6, 1.6, 0.8, 0.8), grid=False,
                    caption=cap, repeat_header=(len(hrows) if (repeat_header and header) else False), flow=bool(repeat_header))
        self._obj(t, prev=prev, nxt=0.3 if (source or note) else nxt)
        if source or note:
            txt = '   '.join(x for x in ((f'자료: {_src(source)}' if source else ''), (f'주: {_src(note, "주")}' if note else '')) if x)
            self.add(d.p(txt, pp=d.pp(align='LEFT', line=125, prev=1.0, nxt=nxt + 0.6, keep_word=True), size=size - 1.0, color=C['muted'], font=self.F['body']))

    def keyvalue(self, pairs, label_w=27.0, size=None):
        """이름 칸 | 내용 칸 표(머리행 없음)."""
        self.table([label_w, self.W - label_w], None, [[k, v] for k, v in pairs], aligns=['CENTER', 'LEFT'], size=size)

    # ------------------------------------------------------------------ 묶음 부품
    def callout(self, label, text, size=None):
        """알림 상자: 이름표 + 글. 프리셋의 callout: label(이름 칸 + 글 칸) | bar(왼쪽 굵은 선) | tint(옅은 바탕 + 색 이름표)."""
        d, C, style = self.D, self.C, self.T['callout']
        size = size or self.Z['table'] + 0.2
        lw = 22.0
        if style in ('label', 'rule'):      # 글 칸은 구절 자리에서 미리 나눈다(줄 수를 알아야 칸 높이가 맞는다)
            text, _ = d.phrase_wrap(text, self.W - lw - (4.4 if style == 'label' else 1.6), size, 100)
        if style == 'label':
            ln = ('SOLID', 0.4, C['accent'])
            t = d.table([lw, self.W - lw],
                        [[Cell(label, bfid=d.bf(fill=_shade(C.get('pop', C['accent']), 0.12), t=ln, b=ln, l=ln), align='CENTER', va='CENTER', size=size, color='#FFFFFF', bold=True, font=self.F['head'], line=120),
                          Cell(text, bfid=d.bf(t=ln, b=ln, r=ln), va='CENTER', size=size, color=C['text'], line=140, margin=(2.4, 2.0, 1.0, 1.0))]],
                        heights=[8], grid=False)
        elif style == 'rule':
            ln = self._ln(0.2, C['ink'])
            t = d.table([lw, self.W - lw],
                        [[Cell(label, bfid=d.bf(t=('SOLID', 0.6, C['ink']), b=ln), align='LEFT', va='CENTER', size=size, color=_shade(C.get('pop', C['accent']), 0.1), bold=True, font=self.F['head'], line=120,
                               margin=(0.6, 0.6, 1.0, 1.0)),
                          Cell(text, bfid=d.bf(t=('SOLID', 0.6, C['ink']), b=ln), va='CENTER', size=size, color=C['text'], line=142, margin=(1.0, 0.6, 1.0, 1.0))]],
                        heights=[8], grid=False)
        elif style == 'bar':
            t = d.table([self.W], [[Cell(f'{{b:{C["accent"][1:]}:{label}}}  {text}', bfid=d.bf(l=('SOLID', 1.0, C['accent'])), va='CENTER', size=size,
                                         color=C['text'], line=145, margin=(3.2, 1.0, 0.6, 0.6))]], heights=[8], grid=False)
        else:
            import hwpx as _h
            _h.BADGE[label] = _deepen(C['accent2'])      # 흰 글자 이름표: 대비 4.6 이상으로
            t = d.table([self.W], [[Cell(f'«{label}» {text}', bfid=d.bf(fill=C['tint']), va='CENTER', size=size, color=C['text'], line=145,
                                         margin=(3.0, 2.4, 1.6, 1.6))]], heights=[9], grid=False)
        self._obj(t, prev=1.0, nxt=1.0)

    def flow(self, steps, size=None, body_h=12.0):
        """단계 흐름: steps = [(이름, 내용), ...]. 머리는 화살 모양 도형, 아래는 내용 칸. 한 표로 만든다(칸 너비가 같아 세로선이 맞는다)."""
        d, C = self.D, self.C
        n = len(steps)
        size = size or self.Z['table']
        w = round(self.W / n, 2)
        ws = [w] * (n - 1) + [round(self.W - w * (n - 1), 2)]
        shades = self.T['flow_shades'][:n] if len(self.T['flow_shades']) >= n else [C['accent']] * n
        r0, r1 = [], []
        for i, (h, body) in enumerate(steps):
            hp = d.p(h, pp=d.pp(align='CENTER', line=100), size=size + 0.4, bold=True, font=self.F['head'], color=_ink_on(shades[i]))
            pts = S.g_home(ws[i], 5.8, 2.2) if self.T['flow_head'] == 'arrow' else S.g_round(ws[i] - 0.8, 5.8, (2, 2, 0, 0))
            r0.append(Cell([d.p_obj(self.G.poly(pts, text=hp, fill=shades[i], line=S.NOLINE, margin=(0.3, 2.2 if self.T['flow_head'] == 'arrow' else 0.3, 0, 0)),
                                    pp=d.pp(align='LEFT', line=100))], va='CENTER', margin=(0, 0, 0, 0)))
            r1.append(Cell(self._b(body), bfid=d.bf(l=self._ln() if i else self._ln(0.3, C['ink']), r=self._ln(0.3, C['ink']) if i == n - 1 else None,
                                           t=self._ln(0.3, C['ink']), b=self._ln(0.3, C['ink'])),
                           va='TOP', size=size, color=C['text'], line=self.T['line']['table'], margin=(1.6, 1.2, 0.9, 0.9), bullet=self.pp_cell_bul))
        self._obj(d.table(ws, [r0, r1], heights=[5.8, body_h], grid=False), prev=0.8, nxt=0.8)

    def cards(self, items, gap=3.0, size=None, body_h=14.0):
        """나란한 카드: items = [(머리, 글), ...]. 카드 사이에 빈 칸을 둔 한 표."""
        d, C = self.D, self.C
        n = len(items)
        size = size or self.Z['table']
        cw = round((self.W - gap * (n - 1)) / n, 2)
        cols, r0, r1 = [], [], []
        for i, (h, body) in enumerate(items):
            if i:
                cols.append(gap); r0.append(Cell('', margin=(0, 0, 0, 0))); r1.append(Cell('', margin=(0, 0, 0, 0)))
            cols.append(cw)
            ln = self._ln(0.3, C['accent2'])
            if self.T['table'] == 'open':
                r0.append(Cell(h, bfid=d.bf(t=('SOLID', 0.6, C['ink']), b=self._ln(0.2)), align='LEFT', va='CENTER', size=size + 0.6, bold=True, font=self.F['head'], color=C['ink'],
                               line=120, margin=(0.6, 0.6, 0.6, 0.6)))
                r1.append(Cell(self._b(body), va='TOP', size=size, color=C['text'], line=self.T['line']['table'], margin=(0.6, 0.6, 1.0, 1.0)))
                continue
            r0.append(Cell(h, bfid=d.bf(fill=C['head_fill'] if self.T['table'] != 'band' else C['accent'], t=('SOLID', 0.6, C['accent']), l=ln, r=ln, b=ln),
                           align='CENTER', va='CENTER', size=size + 0.6, bold=True, font=self.F['head'], color=C['ink'] if self.T['table'] != 'band' else '#FFFFFF', line=120))
            r1.append(Cell(body, bfid=d.bf(l=ln, r=ln, b=ln), va='TOP', size=size, color=C['text'], line=self.T['line']['table'], margin=(2.0, 1.8, 1.0, 1.0)))
        cols[-1] = round(self.W - sum(cols[:-1]), 2)
        self._obj(d.table(cols, [r0, r1], heights=[6.2, body_h], grid=False), prev=0.8, nxt=0.8)


    # ------------------------------------------------------------------ 차례
    def toc(self, entries=None, title='차례', levels=2):
        """차례. 새 쪽에서 시작하고, 차례 다음 내용도 새 쪽에서 시작한다. 쪽 번호 앞은 점선으로 채운다(오른쪽 탭).
        entries=[(수준, 글, 쪽)]을 주면 그대로 싣는다. 주지 않으면 이 문서의 장·절 제목을 모아 싣고,
        쪽 번호는 tools/toc.py가 적어 둔 것(<출력 경로>.toc.json)을 쓴다. 그 파일이 아직 없으면 쪽 번호 자리는 비어 있다.
        표지 바로 다음이나 문서 맨 앞에 두면 쪽 번호는 차례 다음 쪽부터 1쪽으로 센다."""
        d, C = self.D, self.C
        if self._n_added == 0 and not self._has_cover:      # 문서 맨 앞의 차례: 표지처럼 다루어 그다음 쪽부터 쪽 번호를 센다
            self._has_cover = self._need_ctrl = True
        self._num_after_toc = self._need_ctrl
        tp = self._fixed(lambda: d.p(title, pp=d.pp(align='CENTER', line=130, nxt=5.0), size=self.Z['chapter'] + 1, bold=True, font=self.F['head'], color=C['ink'],
                                     page_break=self._n_added > 0))
        d.add(tp)
        self._n_added += 1
        self._toc = {'at': len(d.body), 'entries': entries, 'levels': levels}
        self._pb_pending = True

    def _toc_xml(self, out_path):
        d = self.D
        keep = (getattr(d, 'fscale', 1.0), getattr(d, 'lscale', 1.0), getattr(d, 'rscale', 1.0))
        d.fscale = d.lscale = d.rscale = 1.0      # 차례 쪽은 본문 쪽의 채움 배율(마지막 쪽 값)을 물려받지 않는다
        try:
            return self._toc_xml0(out_path)
        finally:
            d.fscale, d.lscale, d.rscale = keep

    def _toc_xml0(self, out_path):
        d, C, Z = self.D, self.C, self.Z
        t = self._toc
        if t['entries'] is not None:
            rows = [(lv, text, str(pg)) for lv, text, pg in t['entries']]
        else:
            pages = {}
            for f in (out_path + '.toc.json', self._toc_state):      # 방금 tools/toc.py가 적은 것이 먼저, 없으면 문서가 들고 있는 것
                if f and os.path.exists(f):
                    pages = json.load(open(f, encoding='utf8')).get('pages', {})
                    break
            rows = [(lv, f'{num}. {title}' if num else title, str(pages.get(str(i), ''))) for i, (lv, num, title) in enumerate(self.heads) if lv <= t['levels']]
        out = []
        n1 = sum(1 for r in rows if r[0] == 1)
        avail = float(self.T.get('toc_fill', 240.0)) - 2.2 * max(0, n1 - 1)      # 차례 제목 아래 남는 높이(mm)를 줄 수로 나눠 쪽 아래까지 고르게 벌린다(렌더러로 재어 맞춘 값)
        per = avail / max(1, len(rows))
        line = int(max(150, min(240, per / (Z['body'] * 0.3528) * 100)))
        # 줄 간격을 더 벌릴 수 없으면(항목이 적은 차례) 남는 높이를 장과 장 사이에 나눠 넣어 쪽 아래까지 채운다
        rest = avail - len(rows) * Z['body'] * 0.3528 * line / 100
        gap1 = 2.2 + (max(0.0, rest) / max(1, n1 - 1) if n1 > 1 else 0.0)
        for k, (lv, text, pg) in enumerate(rows):
            pp = d.pp(align='LEFT', line=line, prev=round(gap1, 1) if (lv == 1 and k) else 0.0, tab=d.tabstop(self.W, 'RIGHT', 'DASH'), keep_word=True)
            pad = '\u3000' * (lv - 1)      # 아래 수준은 전각 빈칸으로 들여 쓴다(왼쪽 여백을 쓰면 탭 자리가 줄마다 달라진다)
            out.append(d.p(f'{pad}{text}⇢{pg}', pp=pp, size=Z['body'] + (0.6 if lv == 1 else 0), bold=lv == 1, color=C['ink'] if lv == 1 else C['text']))
        return out

    # ------------------------------------------------------------------ 그래프·조직도·참고문헌
    def bars(self, items, unit='', max_value=None, label_w=34.0, bar_h=3.4, series=None, fmt='{:g}', size=None):
        """가로 막대 그래프. items=[(이름, 값)] 또는 [(이름, [값1, 값2])](사전·사후처럼 두세 계열). series=['사전', '사후']를 주면 범례를 단다.
        값은 받은 자료의 숫자를 그대로 넣는다(지어내지 않는다). max_value를 주지 않으면 단위가 %일 때 100, 아니면 가장 큰 값이 끝이 된다.
        막대는 도형이고 한 표 안에 놓인다(이름 칸 | 막대와 값)."""
        d, C = self.D, self.C
        size = size or self.Z['table']
        rows_v = [(k, list(v) if isinstance(v, (list, tuple)) else [v]) for k, v in items]
        top = max_value or (100.0 if unit == '%' else max(x for _, vs in rows_v for x in vs))
        ns = max(len(vs) for _, vs in rows_v)
        colors = [C['accent']] if ns == 1 else ([_tint(C['accent'], 0.55), C['accent']] if ns == 2 else [_tint(C['accent'], 0.6), C['accent'], C.get('pop', C['accent'])])
        bw = self.W - label_w - 2.4 - 15.0      # 막대가 가장 길 때의 너비: 칸 안쪽 너비에서 값 글자 자리(15mm)를 뺀다
        if series:
            leg = '   '.join(f'{{c:{colors[i % len(colors)][1:]}:■}} {s}' for i, s in enumerate(series))
            self.add(d.p(leg, pp=d.pp(align='RIGHT', line=130, prev=0.6), size=size - 0.4, color=C['text']))
        out = []
        n = len(rows_v)
        for i, (k, vs) in enumerate(rows_v):
            ps = []
            for j, v in enumerate(vs):
                w = max(0.4, min(float(v), top) / top * bw)
                bar = self.G.el('rect', w, bar_h, fill=colors[j % len(colors)], line=S.NOLINE)
                val = f'<hp:run charPrIDRef="{d.cp(size - 0.4, C["ink"], True)}"><hp:t> {escape(fmt.format(v) + unit)}</hp:t></hp:run>'
                # 줄 높이는 고정값으로 둔다(비율로 두면 쪽 채움 배율에 따라 한글과 렌더러의 줄 높이가 달라진다)
                ps.append(d.p_obj(bar, pp=d.pp(align='LEFT', line=(bar_h + 1.0) * 2.835, line_type='FIXED'), after=val))
            last = i == n - 1
            hl = self._ln(0.12)
            out.append([Cell(k, bfid=d.bf(t=self._ln(0.3, C['ink']) if i == 0 else hl, b=self._ln(0.3, C['ink']) if last else hl, r=self._ln(0.3, C['ink'])),
                             align='RIGHT', va='CENTER', size=size, bold=True, font=self.F['head'], color=C['ink'], line=100, margin=(1.0, 2.0, 0.8, 0.8)),
                        Cell(ps, bfid=d.bf(t=self._ln(0.3, C['ink']) if i == 0 else hl, b=self._ln(0.3, C['ink']) if last else hl),
                             va='CENTER', margin=(1.2, 1.2, 0.9, 0.7))])
        # 행 높이는 내용 높이와 똑같이 준다(막대 줄 높이 x 줄 수 + 칸 여백). 내용보다 작게 주면 한글과 렌더러가 표 높이를 서로 다르게 잡는다.
        self._obj(d.table([label_w, self.W - label_w], out, heights=[(bar_h + 1.0) * ns + 1.6] * n, grid=False),
                  prev=0.4 if series else 0.8, nxt=0.8)

    def org(self, top, children, gap=None, size=None, body_h=11.0, colors=None, icons=None):
        """조직도(2단). top='이름' 또는 (이름, 설명), children=[(이름, 설명), ...](1~5개).
        한 표로 만들고 잇는 선은 칸 테두리로 그린다. 상자 너비는 아래 상자 수에 따라 정해진다.
        colors=[i 또는 '#색' 또는 None, …]이면 팀 머리를 그 과제 색으로(팀이 맡은 목표와 같은 색), icons=['users', …]이면 팀 이름 앞에 아이콘."""
        d, C = self.D, self.C
        size = size or self.Z['table']
        n = len(children)
        g_ = gap if gap is not None else (5.0 if n % 2 else 9.0)      # 짝수일 때는 가운데 줄기와 상자 옆선이 4mm 넘게 떨어지게 넓힌다
        cw = (self.W - g_ * (n - 1)) / n
        h1 = round(cw / 2, 2)
        cols = []
        for i in range(n):
            cols += [h1, round(cw - h1, 2)]
            if i < n - 1:
                cols += [round(g_ / 2, 2), round(g_ - round(g_ / 2, 2), 2)]
        cols[-1] = round(self.W - sum(cols[:-1]), 2)
        nc = len(cols)
        ln = self._ln(0.3, C['accent2'])
        box = ('SOLID', 0.4, C['accent'])
        blank = lambda cs, **b: Cell('', cs=cs, bfid=d.bf(**b) if b else None, margin=(0, 0, 0, 0), size=1, line=100)
        a, b_ = (2 * n - 2, 2 * n) if n % 2 else (2 * n - 3, 2 * n + 1)
        tname, tsub = (top, '') if isinstance(top, str) else top
        ttext = f'**{tname}**' + (f'↵{tsub}' if tsub else '')
        need = max(d.est_mm(tname, size + 0.6) * 1.1, d.est_mm(tsub, size + 0.6) if tsub else 0.0) + 12.0      # 맨 위 상자 안쪽에 여백이 남게
        while a >= 1 and nc - b_ >= 1 and sum(cols[a:b_]) < need:
            a, b_ = a - 1, b_ + 1
        rA = ([blank(a)] if a else []) + [Cell(ttext, cs=b_ - a, bfid=d.bf(fill=C['accent'], all=box), align='CENTER', va='CENTER', size=size + 0.6, color='#FFFFFF',
                                               line=125, margin=(1.0, 1.0, 0.8, 0.8), word=True)] + ([blank(nc - b_)] if nc - b_ else [])
        rB = [blank(2 * n - 1, r=ln), blank(nc - (2 * n - 1), l=ln)]
        if n == 1:
            rC = [blank(1, r=ln), blank(1, l=ln)]
        else:
            rC = [blank(1, r=ln)] + [blank(4, t=ln, l=ln, r=ln) for _ in range(n - 1)] + [blank(1, l=ln)]
        rD, rE = [], []
        has_body = any((c[1] if not isinstance(c, str) else '') for c in children)
        for i, c in enumerate(children):
            name, body = (c, '') if isinstance(c, str) else c
            cc = colors[i] if colors and i < len(colors) else None
            cc = self.series(cc) if isinstance(cc, int) else cc
            ic = icons[i] if icons and i < len(icons) else None
            nm_ = (self.ico(ic, _shade(cc, 0.1) if cc else C['accent']) + ' ' if ic else '') + name
            rD.append(Cell(nm_, cs=2, bfid=d.bf(fill=_tint2(cc, 0.86) if cc else C['head_fill'], t=('SOLID', 0.8, cc) if cc else box, l=ln, r=ln, b=ln), align='CENTER',
                           va='CENTER', size=size + 0.3, bold=True, font=self.F['head'], color=_shade(cc, 0.3) if cc else C['ink'], line=122, word=True))
            rE.append(Cell(body, cs=2, bfid=d.bf(l=ln, r=ln, b=ln), va='CENTER', size=size, color=C['text'], line=self.T['line']['table'],
                           margin=(1.6, 1.4, 1.2, 1.2), bullet=self.pp_cell_bul))
            if i < n - 1:
                rD.append(blank(2)); rE.append(blank(2))
        rows, hs = [rA, rB, rC, rD], [10.4 if tsub else 7.6, 2.6, 2.6, 6.4]
        if has_body:
            rows.append(rE); hs.append(body_h)
        self._obj(d.table(cols, rows, heights=hs, grid=False), prev=1.0, nxt=1.0)

    def references(self, items, size=None):
        """참고문헌 목록. 둘째 줄부터 들여 쓴다. 확인하지 못한 서지는 지어내지 말고 self.unsure()를 붙여 둔다."""
        d = self.D
        for x in items:
            self.add(d.p(x, pp=d.pp(align='LEFT', line=140, left=7.0, indent=-7.0, nxt=0.5, keep_word=True), size=size or self.Z['table'] + 0.3,
                         color=self.C['text']))

    @staticmethod
    def unsure(text='확인'):
        """확인하지 못한 수치·서지 자리에 넣는 빨간 표시. b.para('응답자의 ' + b.unsure('○○') + '%가 …')"""
        return '{c:C00000:' + (text if text.startswith('○') else f'[{text}]') + '}'

    # ------------------------------------------------------------------ 저장
    def _first(self):
        d = self.D
        sec = open(os.path.join(self.tpl, 'Contents', 'section0.xml'), encoding='utf-8').read()
        secpr = sec[sec.find('<hp:secPr'):sec.find('</hp:secPr>') + len('</hp:secPr>')]
        if self.margins:      # 쪽 여백: 위·아래는 머리말·꼬리말 자리(10mm까지)와 나머지로 나눈다
            t, bo, l, r = self.margins
            hu = lambda v: str(int(round(v * 7200 / 25.4)))
            ht, fb = min(10.0, t / 2), min(10.0, bo / 2)
            secpr = re.sub(r'<hp:margin [^>]*/>', f'<hp:margin header="{hu(ht)}" footer="{hu(fb)}" gutter="0" left="{hu(l)}" right="{hu(r)}" top="{hu(t - ht)}" bottom="{hu(bo - fb)}"/>', secpr, count=1)
        run = '' if self._has_cover else self._ctrl()
        return (f'<hp:p id="1" paraPrIDRef="{d.pp(align="LEFT", line=100)}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">'
                f'<hp:run charPrIDRef="{d.cp(1)}">{secpr}<hp:ctrl><hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="1" sameSz="1" sameGap="0"/></hp:ctrl>'
                f'</hp:run>{run}<hp:run charPrIDRef="{d.cp(1)}"><hp:t/></hp:run></hp:p>')

    def page_break(self):
        d = self.D
        self.add(d.p('', pp=d.pp(align='LEFT', line=100), size=1, page_break=True))

    def art_direction(self, topic, audience='', setting='', mood='', medium=None, avoid=None, people=True):
        """문서 전체의 그림 방향. 외부 도구로 그림을 만들 때(tools/images.py prompts) 모든 그림 주문에 같이 들어가서
        그림끼리 그림체·색·분위기가 같고, 문서의 기획(주제·읽는 사람·말투)과 맞게 된다.
        topic: 문서 주제(예: '학급 독서 운영 연구학교'). audience: 읽는 사람(예: '교원, 심사위원'). setting: 배경(예: '한국 초등학교 교실과 도서관').
        mood: 분위기(예: '단정하고 차분한'). medium: 그림체(없으면 프리셋의 image_style). avoid: 더 피할 것. people: 사람을 그려도 되는지."""
        self.direction = {'topic': topic, 'audience': audience, 'setting': setting, 'mood': mood, 'medium': medium or self.T.get('image_style', ''),
                          'avoid': avoid or '', 'people': people}
        return self.direction

    def doc_info(self, subject='', keywords=(), description='', author=''):
        """문서 정보(한글의 파일 > 문서 정보). 주제·핵심어·설명·지은이. 주지 않으면 저장할 때 제목·장 제목·첫 장 요약으로 채운다.
        지은이는 따로 줄 때만 적는다(받는 사람에게 이름이 보이므로)."""
        self._info = {'subject': subject, 'keyword': ', '.join(keywords) if not isinstance(keywords, str) else keywords,
                      'description': description, 'creator': author}
        return self

    def save(self, out_path):
        os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
        inf = dict(getattr(self, '_info', None) or {})      # 문서 정보: 비면 제목·장 제목·첫 장 요약으로
        heads1 = [h[2] for h in self.heads if h and h[0] == 1][:8] or [h[2] for h in self.heads if h and h[0] == 2][:8]
        inf.setdefault('subject', ''); inf.setdefault('keyword', ''); inf.setdefault('description', '')
        dt = getattr(self, '_doc_title', '')      # 표지·제호 제목(머리말 글이 없을 때 문서 제목으로)
        if dt and getattr(self.D, 'title', '문서') in ('', '문서'):
            self.D.title = re.sub(r'\{[a-z]:[0-9A-Fa-f]{6}:([^}]*)\}', r'\1', dt)
        inf['subject'] = inf['subject'] or getattr(self.D, 'title', '')
        inf['keyword'] = inf['keyword'] or ', '.join(re.sub(r'\s+', ' ', str(t)).strip() for t in heads1)
        inf['description'] = inf['description'] or getattr(self, '_first_lede', '')
        self.D.meta = inf
        body = self.D.body
        if self._toc:      # 차례 줄은 저장할 때 만들어 제자리에 끼운다(저장이 끝나면 본문 목록은 원래대로 둔다)
            self.D.body = body[:self._toc['at']] + self._toc_xml(out_path) + body[self._toc['at']:]
        self.D.save(out_path, self._first())
        self.D.body = body
        if self.slots:      # 그림 자리 목록: 외부 도구로 만든 그림을 이 이름으로 images 폴더에 넣고 다시 지으면 그 그림이 들어간다
            json.dump({'image_dir': os.path.abspath(self.image_dir), 'style': self.T.get('image_style', ''), 'palette': self.P, 'slots': self.slots,
                       'direction': getattr(self, 'direction', None) or {}, 'look': self.look},
                      open(out_path + '.images.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
        json.dump({'heads': self.heads, 'toc': bool(self._toc), 'cover': self._has_cover, 'num_after_toc': self._num_after_toc,
                   'footnote_pages': self._fn_pages, 'captions': self._cap_pages, 'flex': self._flex,
                   'loose': getattr(self, '_loose_pages', False), 'quoted': getattr(self, '_quoted', [])},
                  open(out_path + '.heads.json', 'w', encoding='utf8'), ensure_ascii=False)
        json.dump(self.marks, open(out_path + '.marks.json', 'w', encoding='utf8'), ensure_ascii=False)      # 쪽 표지: 자동 쪽 채움용
        return out_path


def _figure_parts():
    """그래프 부품에 caption=(그림 아래 캡션)과 source=(자료 줄)를 붙인다. 표 부품(table, bar_table, gantt)은 따로 받는다."""
    import functools, inspect

    def wrap(fn):
        @functools.wraps(fn)
        def w(self, *a, caption=None, source=None, **k):
            r = fn(self, *a, **k)
            if caption:
                self.caption(caption)
            if source:
                d = self.D
                self.add(d.p(f'자료: {_src(source)}', pp=d.pp(align='CENTER' if caption else 'LEFT', line=125, prev=0.0, nxt=1.2, keep_word=True),
                             size=self.Z['table'] - 1.0, color=self.C['muted'], font=self.F['body']))
            return r
        sig = inspect.signature(fn)
        ps = list(sig.parameters.values())
        extra = [inspect.Parameter('caption', inspect.Parameter.KEYWORD_ONLY, default=None), inspect.Parameter('source', inspect.Parameter.KEYWORD_ONLY, default=None)]
        if ps and ps[-1].kind == inspect.Parameter.VAR_KEYWORD:
            ps = ps[:-1] + extra + ps[-1:]
        else:
            ps = ps + extra
        w.__signature__ = sig.replace(parameters=ps)
        w.__doc__ = (fn.__doc__ or '') + ' caption=: 그림 아래 캡션([그림 n] …), source=: 자료 줄.'
        return w
    for name in ('bars', 'likert', 'prepost', 'donuts', 'linechart', 'cycle', 'system', 'swot', 'acronym'):
        if hasattr(Book, name):
            setattr(Book, name, wrap(getattr(Book, name)))


_figure_parts()
