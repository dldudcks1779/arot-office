# -*- coding: utf-8 -*-
"""한글 그리기 개체(사각형·타원·다각형·선·묶음)를 hwpx XML로 만든다.
요소 순서와 속성은 한글이 저장한 hwpx의 rect·container를 따른다.
길이 단위는 mm. 모든 개체는 '글자처럼 취급'으로 넣거나 묶음(container)의 자식으로 넣는다."""
import math
from hwpx import mm

NOLINE = ('NONE', 0.1, '#000000')


# ---------------------------------------------------------------- 점 목록(다각형 모양)
def _arc(cx, cy, r, a0, a1, n=8):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def g_round(w, h, r=(1, 1, 1, 1), n=6):
    """모서리별 반지름(왼위, 오른위, 오른아래, 왼아래)을 줄 수 있는 둥근 사각형."""
    tl, tr, br, bl = r
    p = []
    p += _arc(tl, tl, tl, 180, 270, n) if tl else [(0, 0)]
    p += _arc(w - tr, tr, tr, 270, 360, n) if tr else [(w, 0)]
    p += _arc(w - br, h - br, br, 0, 90, n) if br else [(w, h)]
    p += _arc(bl, h - bl, bl, 90, 180, n) if bl else [(0, h)]
    return p


def g_chevron(w, h, tip):
    return [(0, 0), (w - tip, 0), (w, h / 2), (w - tip, h), (0, h), (tip, h / 2)]


def g_home(w, h, tip):
    return [(0, 0), (w - tip, 0), (w, h / 2), (w - tip, h), (0, h)]


def g_arrow(w, h, head=None, shaft=0.5, direction='r'):
    head = head if head is not None else min(w, h) * 0.55
    if direction in 'rl':
        s0, s1 = h * (1 - shaft) / 2, h * (1 + shaft) / 2
        p = [(0, s0), (w - head, s0), (w - head, 0), (w, h / 2), (w - head, h), (w - head, s1), (0, s1)]
        return p if direction == 'r' else [(w - x, y) for x, y in p]
    s0, s1 = w * (1 - shaft) / 2, w * (1 + shaft) / 2
    p = [(s0, 0), (s1, 0), (s1, h - head), (w, h - head), (w / 2, h), (0, h - head), (s0, h - head)]
    return p if direction == 'd' else [(x, h - y) for x, y in p]


def g_tri(w, h, direction='r'):
    return {'r': [(0, 0), (w, h / 2), (0, h)], 'l': [(w, 0), (0, h / 2), (w, h)], 'd': [(0, 0), (w, 0), (w / 2, h)], 'u': [(0, h), (w / 2, 0), (w, h)]}[direction]


def g_hex(w, h, cut):
    return [(cut, 0), (w - cut, 0), (w, h / 2), (w - cut, h), (cut, h), (0, h / 2)]


def g_ribbon(w, h, notch):
    return [(0, 0), (w, 0), (w - notch, h / 2), (w, h), (0, h), (notch, h / 2)]


def g_para(w, h, skew):
    return [(skew, 0), (w, 0), (w - skew, h), (0, h)]


def g_trap(w, h, top_inset_l, top_inset_r=None):
    r = top_inset_l if top_inset_r is None else top_inset_r
    return [(top_inset_l, 0), (w - r, 0), (w, h), (0, h)]


def g_bubble(w, h, r=1.5, tail_x=6, tail_w=3, tail_h=2.5, n=5):
    """아래쪽에 꼬리가 달린 둥근 말풍선. 전체 높이 h 가운데 tail_h는 꼬리."""
    b = h - tail_h
    p = _arc(r, r, r, 180, 270, n) + _arc(w - r, r, r, 270, 360, n) + _arc(w - r, b - r, r, 0, 90, n)
    p += [(tail_x + tail_w, b), (tail_x + tail_w * 0.3, h), (tail_x, b)]
    p += _arc(r, b - r, r, 90, 180, n)
    return p


def g_ring(cx, cy, r_out, r_in, a0, a1, n=14, gap=0.0):
    """고리 조각(도넛 부채꼴). 각도는 도, 3시 방향 0°에서 시계 방향."""
    a0, a1 = a0 + gap, a1 - gap
    return _arc(cx, cy, r_out, a0, a1, n) + list(reversed(_arc(cx, cy, r_in, a0, a1, n)))


def g_pie(cx, cy, r, a0, a1, n=14):
    return [(cx, cy)] + _arc(cx, cy, r, a0, a1, n)


def g_bracket(w, h, direction='r', n=6):
    """표 옆에 세우는 꺾쇠 선(열린 다각형으로 쓴다)."""
    if direction == 'r':
        return [(0, 0), (w * 0.5, 0), (w * 0.5, h / 2 - w * 0.5), (w, h / 2), (w * 0.5, h / 2 + w * 0.5), (w * 0.5, h), (0, h)]
    return [(w, 0), (w * 0.5, 0), (w * 0.5, h / 2 - w * 0.5), (0, h / 2), (w * 0.5, h / 2 + w * 0.5), (w * 0.5, h), (w, h)]


def g_note(w, h, fold):
    return [(0, 0), (w - fold, 0), (w, fold), (w, h), (0, h)]


def bbox(pts):
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    return min(xs), min(ys), max(xs), max(ys)


# ---------------------------------------------------------------- 개체 XML
class Shapes:
    def __init__(self, D):
        self.D = D
        self._inst = 700000000

    def _iid(self):
        self._inst += 1
        return self._inst

    def _fill(self, fill, grad, hatch, img=None):
        if img:      # 그림으로 채운 도형(그림을 도형 크기에 맞춰 늘인다)
            return (f'<hc:fillBrush><hc:imgBrush mode="TOTAL"><hc:img binaryItemIDRef="{self.D.img_item(img)}" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/>'
                    f'</hc:imgBrush></hc:fillBrush>')
        if grad:
            typ = grad[3] if len(grad) > 3 else 'LINEAR'
            cx = 50 if typ != 'LINEAR' else 0
            return (f'<hc:fillBrush><hc:gradation type="{typ}" angle="{grad[2]}" centerX="{cx}" centerY="{cx}" step="255" colorNum="2" stepCenter="50" alpha="0">'
                    f'<hc:color value="{grad[0]}"/><hc:color value="{grad[1]}"/></hc:gradation></hc:fillBrush>')
        if hatch:
            return f'<hc:fillBrush><hc:winBrush faceColor="{fill or "#FFFFFF"}" hatchColor="{hatch[1]}" hatchStyle="{hatch[0]}" alpha="0"/></hc:fillBrush>'
        if fill:
            return f'<hc:fillBrush><hc:winBrush faceColor="{fill}" hatchColor="#999999" alpha="0"/></hc:fillBrush>'
        return ''

    def el(self, kind, w, h, text=None, fill='#FFFFFF', grad=None, hatch=None, line=('SOLID', 0.12, '#000000'), round_=0, pts=None,
           margin=(0.5, 0.5, 0.3, 0.3), valign='CENTER', shadow=None, at=None, level=0, head='NORMAL', tail='NORMAL', hsz='SMALL_SMALL',
           closed=True, p1=None, p2=None, extra='', img=None, float_=None):
        """kind: rect | ellipse | polygon | line. at=(x, y)이면 묶음의 자식(자리만 갖고 크기·위치 요소는 없다).
        img: 도형을 그림으로 채운다. shadow=(종류, 색, 거리): 종류 PARELLEL_RIGHTBOTTOM 등.
        float_: 글자처럼 취급하지 않고 띄운다 {'x': mm, 'y': mm, 'rel': 'PAPER'|'PAGE'|'PARA', 'wrap': 'BEHIND_TEXT'}."""
        D = self.D
        W_, H_ = max(mm(w), 1), max(mm(h), 1)
        child = at is not None
        ox, oy = (mm(at[0]), mm(at[1])) if child else (0, 0)
        lvl = level if child else 0
        oid = D._next_oid()
        st, lw, lc = line
        pairs = '<hc:scaMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/>' * (lvl + 1)
        idpart = (f'id="0" zOrder="0" numberingType="NONE"' if child else f'id="{oid}" zOrder="{oid}" numberingType="PICTURE"')
        wrap = float_.get('wrap', 'BEHIND_TEXT') if (float_ and not child) else 'TOP_AND_BOTTOM'
        common = (f'{idpart} textWrap="{wrap}" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" href="" groupLevel="{lvl}" instid="{self._iid()}"')
        head_xml = (f'<hp:offset x="{ox}" y="{oy}"/><hp:orgSz width="{W_}" height="{H_}"/><hp:curSz width="{W_}" height="{H_}"/><hp:flip horizontal="0" vertical="0"/>'
                    f'<hp:rotationInfo angle="0" centerX="{W_ // 2}" centerY="{H_ // 2}" rotateimage="1"/>'
                    f'<hp:renderingInfo><hc:transMatrix e1="1" e2="0" e3="{ox}" e4="0" e5="1" e6="{oy}"/>{pairs}</hp:renderingInfo>')
        ls = (f'<hp:lineShape color="{lc}" width="{mm(lw)}" style="{st}" endCap="FLAT" headStyle="{head}" tailStyle="{tail}" headfill="1" tailfill="1" '
              f'headSz="{hsz}" tailSz="{hsz}" outlineStyle="NORMAL" alpha="0"/>')
        fx = '' if kind == 'line' else self._fill(fill, grad, hatch, img)
        sh = (f'<hp:shadow type="{shadow[0]}" color="{shadow[1]}" offsetX="{shadow[2]}" offsetY="{shadow[2]}" alpha="0"/>' if shadow
              else '<hp:shadow type="NONE" color="#B2B2B2" offsetX="0" offsetY="0" alpha="0"/>')
        dt = ''
        if text is not None:
            dt = (f'<hp:drawText lastWidth="{W_}" name="" editable="0"><hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="{valign}" '
                  f'linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">{text}</hp:subList>'
                  f'<hp:textMargin left="{mm(margin[0])}" right="{mm(margin[1])}" top="{mm(margin[2])}" bottom="{mm(margin[3])}"/></hp:drawText>')
        if kind == 'rect':
            tag, attr = 'rect', f' ratio="{round_}"'
            geo = f'<hc:pt0 x="0" y="0"/><hc:pt1 x="{W_}" y="0"/><hc:pt2 x="{W_}" y="{H_}"/><hc:pt3 x="0" y="{H_}"/>'
            cm = '사각형입니다.'
        elif kind == 'ellipse':
            tag, attr = 'ellipse', ' intervalDirty="0" hasArcPr="0" arcType="NORMAL"'
            cx, cy = W_ // 2, H_ // 2
            geo = (f'<hc:center x="{cx}" y="{cy}"/><hc:ax1 x="{W_}" y="{cy}"/><hc:ax2 x="{cx}" y="{H_}"/>'
                   f'<hc:start1 x="{W_}" y="{cy}"/><hc:end1 x="{W_}" y="{cy}"/><hc:start2 x="{W_}" y="{cy}"/><hc:end2 x="{W_}" y="{cy}"/>')
            cm = '타원입니다.'
        elif kind == 'polygon':
            tag, attr = 'polygon', ''
            q = list(pts) + ([pts[0]] if closed else [])
            geo = ''.join(f'<hc:pt x="{mm(x)}" y="{mm(y)}"/>' for x, y in q)
            cm = '다각형입니다.'
        elif kind == 'line':
            tag, attr = 'line', ' isReverseHV="0"'
            a, b = p1 or (0, 0), p2 or (w, h)
            geo = f'<hc:startPt x="{mm(a[0])}" y="{mm(a[1])}"/><hc:endPt x="{mm(b[0])}" y="{mm(b[1])}"/>'
            cm = '선입니다.'
        else:
            raise ValueError(kind)
        tailx = ''
        if not child:
            pos = D.float_pos(float_) if float_ else (
                f'<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="0" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="PARA" '
                f'vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>')
            tailx = (f'<hp:sz width="{W_}" widthRelTo="ABSOLUTE" height="{H_}" heightRelTo="ABSOLUTE" protect="0"/>{pos}'
                     f'<hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:shapeComment>{cm}</hp:shapeComment>')
        return f'<hp:{tag} {common}{attr}>{head_xml}{ls}{fx}{sh}{dt}{geo}{extra}{tailx}</hp:{tag}>'

    # 자주 쓰는 모양
    def poly(self, pts, text=None, **kw):
        x0, y0, x1, y1 = bbox(pts)
        pts = [(x - x0, y - y0) for x, y in pts]
        at = kw.pop('at', None)
        if at is not None:
            at = (at[0] + x0, at[1] + y0)
        return self.el('polygon', x1 - x0, y1 - y0, text=text, pts=pts, at=at, **kw)

    def group(self, w, h, children, at=None, level=0):
        """children: el(..., at=(x, y), level=1)로 만든 자식 XML들. 글자처럼 취급하는 묶음 개체."""
        D = self.D
        W_, H_ = mm(w), mm(h)
        oid = D._next_oid()
        child = at is not None
        ox, oy = (mm(at[0]), mm(at[1])) if child else (0, 0)
        lvl = level if child else 0
        pairs = '<hc:scaMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/>' * (lvl + 1)
        idpart = (f'id="0" zOrder="0" numberingType="NONE"' if child else f'id="{oid}" zOrder="{oid}" numberingType="PICTURE"')
        tailx = '' if child else (
            f'<hp:sz width="{W_}" widthRelTo="ABSOLUTE" height="{H_}" heightRelTo="ABSOLUTE" protect="0"/>'
            f'<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="0" allowOverlap="1" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="PARA" '
            f'vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>'
            f'<hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:shapeComment>묶음 개체입니다.</hp:shapeComment>')
        return (f'<hp:container {idpart} textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" href="" groupLevel="{lvl}" instid="{self._iid()}">'
                f'<hp:offset x="{ox}" y="{oy}"/><hp:orgSz width="{W_}" height="{H_}"/><hp:curSz width="{W_}" height="{H_}"/><hp:flip horizontal="0" vertical="0"/>'
                f'<hp:rotationInfo angle="0" centerX="{W_ // 2}" centerY="{H_ // 2}" rotateimage="1"/>'
                f'<hp:renderingInfo><hc:transMatrix e1="1" e2="0" e3="{ox}" e4="0" e5="1" e6="{oy}"/>{pairs}</hp:renderingInfo>'
                f'{"".join(children)}{tailx}</hp:container>')
