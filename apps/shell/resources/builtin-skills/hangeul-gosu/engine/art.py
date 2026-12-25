# -*- coding: utf-8 -*-
"""한글 고수: 그림 재료 공장.

문서에 넣을 그림을 그 자리에서 만든다. 글자는 그림에 넣지 않는다(글은 한글에서 고칠 수 있어야 한다).
  - 바탕: 둥근 카드(부드러운 그림자), 띠 배너, 표지 그림, 무늬
  - 그래프: 도넛, 반원 계기, 원, 선
  - 아이콘: Lucide(ISC) 2,500여 개를 원하는 색·바탕 모양으로
  - 삽화: 아이콘을 바탕 얼룩·작은 장식과 묶은 한 컷, 손으로 짠 장면(학교, 언덕, 책 등)
  - 사진 다듬기: 둥근 모서리, 원, 테두리, 그림자, 두 색 톤
  - QR 코드

    from art import Art
    A = Art('out/art', colors=['#C4500A', '#1C7C8C', '#F2B01E', '#364FC7'])
    A.card(58, 30)                      # 둥근 카드 바탕(PNG 경로)
    A.icon('book-open', '#C4500A', bg='#FFE8D6')
    A.spot('calendar-check')            # 삽화 한 컷

만든 그림은 내용이 같으면 같은 파일을 다시 쓴다(파일 이름이 내용의 해시).
SVG를 PNG로 바꾸는 데 resvg-py를 쓴다(pip install resvg-py). QR은 qrcode(pip install qrcode).
"""
import os, re, json, math, hashlib, random, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
_ICONS = None


def _icons():
    global _ICONS
    if _ICONS is None:
        _ICONS = json.load(open(os.path.join(ROOT, 'assets', 'lucide.json'), encoding='utf8'))
    return _ICONS


def icon_names(query=''):
    """아이콘 이름 찾기: icon_names('book') → 이름에 book이 든 아이콘 목록."""
    return [k for k in _icons() if query in k]


def _rgb(c):
    return tuple(int(c[i:i + 2], 16) for i in (1, 3, 5))


def _lum(c):
    c = c.lstrip('#')
    v = [int(c[k:k + 2], 16) / 255 for k in (0, 2, 4)]
    v = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in v]
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]


def contrast(a, b):
    """두 색의 대비(WCAG). 흰 글자를 올리는 색은 4.5 이상."""
    la, lb = sorted((_lum(a), _lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def ink_on(fill, dark='#1A1A1A'):
    """fill 위에 올릴 글자색: 흰색이 4.5 이상이면 흰색, 아니면 fill을 짙게 한 색."""
    if contrast('#FFFFFF', fill) >= 4.5:
        return '#FFFFFF'
    if contrast(shade(fill, 0.62), fill) >= 4.5:
        return shade(fill, 0.62)
    return max(('#FFFFFF', '#0E0E0E', dark), key=lambda c: contrast(c, fill))      # 가운데 밝기 칸: 흰색과 검정 가운데 대비가 더 큰 쪽


def deepen(c, target=4.6):
    """흰 글자가 올라가도 읽히도록(대비 target) 같은 색상에서 조금씩 짙게 한다.
    검정을 섞으면 색이 탁해지므로 색상(H)은 두고 밝기(L)만 내리며 채도(S)는 조금 올려 맑은 색을 지킨다."""
    import colorsys
    if contrast('#FFFFFF', c) >= target:
        return c
    r, g, b = [v / 255 for v in _rgb(c)]
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    out = c
    for k in range(1, 61):
        l2 = max(0.0, l - 0.01 * k)
        s2 = min(1.0, s * (1 + 0.004 * k)) if s > 0.08 else s
        rr, gg, bb = colorsys.hls_to_rgb(h, l2, s2)
        out = '#%02X%02X%02X' % (round(rr * 255), round(gg * 255), round(bb * 255))
        if contrast('#FFFFFF', out) >= target:
            return out
    return out

def tint(color, t):
    """흰색 쪽으로 t(0~1)만큼 옅게."""
    return '#%02X%02X%02X' % tuple(int(round(v + (255 - v) * t)) for v in _rgb(color))


def shade(color, t):
    """검은색 쪽으로 t(0~1)만큼 짙게."""
    return '#%02X%02X%02X' % tuple(int(round(v * (1 - t))) for v in _rgb(color))


def mix(a, b, t):
    ra, rb = _rgb(a), _rgb(b)
    return '#%02X%02X%02X' % tuple(int(round(x + (y - x) * t)) for x, y in zip(ra, rb))


def _blob_path(cx, cy, r, seed, n=7, wobble=0.22):
    """부드러운 얼룩 모양(닫힌 곡선)."""
    rnd = random.Random(seed)
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n + rnd.uniform(-0.18, 0.18)
        rr = r * (1 + rnd.uniform(-wobble, wobble))
        pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    d = ''
    for i in range(n):      # 캣멀롬 곡선을 3차 베지어로
        p0, p1, p2, p3 = pts[(i - 1) % n], pts[i], pts[(i + 1) % n], pts[(i + 2) % n]
        c1 = (p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6)
        c2 = (p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6)
        if i == 0:
            d += f'M{p1[0]:.2f},{p1[1]:.2f}'
        d += f'C{c1[0]:.2f},{c1[1]:.2f} {c2[0]:.2f},{c2[1]:.2f} {p2[0]:.2f},{p2[1]:.2f}'
    return d + 'Z'


def _wave_path(w, y, amp, n, h, phase=0.0):
    """아래를 채운 물결 띠."""
    d = f'M0,{y + amp * math.sin(phase):.2f}'
    steps = max(n * 24, 48)
    for i in range(1, steps + 1):
        x = w * i / steps
        d += f'L{x:.2f},{y + amp * math.sin(phase + 2 * math.pi * n * i / steps):.2f}'
    return d + f'L{w},{h}L0,{h}Z'


def _arc(cx, cy, r, a0, a1):
    """a0→a1(도, 12시가 0, 시계 방향) 호의 경로 조각."""
    def pt(a):
        t = math.radians(a - 90)
        return cx + r * math.cos(t), cy + r * math.sin(t)
    x0, y0 = pt(a0); x1, y1 = pt(a1)
    large = 1 if (a1 - a0) % 360 > 180 else 0
    return f'M{x0:.3f},{y0:.3f}A{r:.3f},{r:.3f} 0 {large} 1 {x1:.3f},{y1:.3f}'


class Art:
    def __init__(self, outdir=None, colors=None, ppmm=12):
        """outdir: 그림을 둘 폴더(없으면 임시 폴더). colors: 그림에 쓸 색 목록(주색, 둘째 색, 포인트 색, …). ppmm: mm당 픽셀(12 ≈ 300dpi)."""
        self.dir = outdir or os.path.join(tempfile.gettempdir(), 'gosu-art')
        os.makedirs(self.dir, exist_ok=True)
        self.colors = list(colors or ['#C4500A', '#1C7C8C', '#F2B01E', '#364FC7'])
        self.ppmm = ppmm
        self.ink = '#22303C'

    def col(self, i):
        return self.colors[i % len(self.colors)]

    # ------------------------------------------------------------------ 기본
    def _png(self, tag, svg, w_mm, ppmm=None, matte=None):
        """SVG를 PNG로. matte: 바탕색을 주면 그 색 위에 올려 비침이 없는 그림으로 만든다.
        한글은 칸 바탕 그림의 반투명 화소를 섞지 못해 가장자리가 검게 나오므로, 칸 바탕으로 쓸 그림은 반드시 matte를 준다."""
        px = max(int(round(w_mm * (ppmm or self.ppmm))), 8)
        key = hashlib.md5((svg + str(px) + str(matte)).encode('utf8')).hexdigest()[:12]
        path = os.path.join(self.dir, f'{tag}-{key}.png')
        if not os.path.exists(path):
            try:
                import resvg_py
            except ImportError as e:      # 안내를 붙여 다시 던진다
                raise ImportError('그림을 만들려면 resvg-py가 필요합니다: pip install resvg-py') from e
            raw = bytes(resvg_py.svg_to_bytes(svg_string=svg, width=px))
            if matte:
                import io
                from PIL import Image
                im = Image.open(io.BytesIO(raw)).convert('RGBA')
                base = Image.new('RGBA', im.size, _rgb(matte) + (255,))
                base.alpha_composite(im)
                base.convert('RGB').save(path, optimize=True)
            else:
                open(path, 'wb').write(raw)
        return path

    @staticmethod
    def _svg(w, h, body, defs=''):
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.3f} {h:.3f}" width="{w:.3f}" height="{h:.3f}">'
                f'<defs>{defs}</defs>{body}</svg>')

    # ------------------------------------------------------------------ 바탕
    def card(self, w, h, fill='#FFFFFF', r=3.2, shadow=1.0, stroke=None, stroke_w=0.25, bar=None, grad=None, shadow_color='#1B2B45', notch=None, pad=None, matte='#FFFFFF'):
        """둥근 카드 바탕. 칸 바탕 그림으로 쓴다(칸 크기 w×h mm와 같은 비율로 만든다).
        shadow: 그림자 번짐(mm). 0이면 그림자 없음. 카드는 그림 안쪽으로 shadow*1.6mm 들어가 있다(pad()).
        bar: (색, 'top'|'left'|'bottom', 두께mm) 강조 띠. grad: (색1, 색2) 위→아래 그러데이션. notch: 왼쪽 위 꼬리표 색."""
        p = self.pad(shadow) if pad is None else pad
        x, y, cw, ch = p, (p * 0.7 if shadow else p), w - 2 * p, h - 2 * p
        defs = (f'<filter id="s" x="-20%" y="-20%" width="140%" height="150%"><feGaussianBlur stdDeviation="{shadow * 0.75:.3f}"/></filter>'
                f'<clipPath id="c"><rect x="{x}" y="{y}" width="{cw}" height="{ch}" rx="{r}"/></clipPath>')
        body = ''
        if shadow:
            body += f'<rect x="{x + 0.1}" y="{y + shadow * 0.75}" width="{cw - 0.2}" height="{ch}" rx="{r}" fill="{shadow_color}" opacity="0.20" filter="url(#s)"/>'
        f = fill
        if grad:
            defs += f'<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{grad[0]}"/><stop offset="1" stop-color="{grad[1]}"/></linearGradient>'
            f = 'url(#g)'
        body += f'<rect x="{x}" y="{y}" width="{cw}" height="{ch}" rx="{r}" fill="{f}"/>'
        if bar:
            c, side, t = bar
            if side == 'top':
                body += f'<rect x="{x}" y="{y}" width="{cw}" height="{t}" fill="{c}" clip-path="url(#c)"/>'
            elif side == 'bottom':
                body += f'<rect x="{x}" y="{y + ch - t}" width="{cw}" height="{t}" fill="{c}" clip-path="url(#c)"/>'
            else:
                body += f'<rect x="{x}" y="{y}" width="{t}" height="{ch}" fill="{c}" clip-path="url(#c)"/>'
        if notch:
            body += f'<circle cx="{x + cw}" cy="{y}" r="{min(cw, ch) * 0.42}" fill="{notch}" opacity="0.5" clip-path="url(#c)"/>'
        if stroke:
            body += f'<rect x="{x + stroke_w / 2}" y="{y + stroke_w / 2}" width="{cw - stroke_w}" height="{ch - stroke_w}" rx="{max(r - stroke_w / 2, 0)}" fill="none" stroke="{stroke}" stroke-width="{stroke_w}"/>'
        return self._png('card', self._svg(w, h, body, defs), w, matte=matte)

    @staticmethod
    def pad(shadow=1.0):
        """card()의 카드가 그림 가장자리에서 들어간 거리(mm). 칸 안 여백을 잡을 때 더한다."""
        return round(shadow * 1.6, 2) if shadow else 0.0

    def panel(self, w, h, color=None, color2=None, r=4.0, deco='circles', seed=1, accent=None, matte='#FFFFFF'):
        """띠 배너 바탕: 그러데이션 + 장식. deco: circles | waves | dots | rays | hills | none."""
        c1 = color or self.col(0)
        c2 = color2 or shade(c1, 0.24)
        ac = accent or self.col(2)
        rnd = random.Random(seed)
        defs = (f'<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{c1}"/><stop offset="1" stop-color="{c2}"/></linearGradient>'
                f'<clipPath id="c"><rect width="{w}" height="{h}" rx="{r}"/></clipPath>')
        b = f'<rect width="{w}" height="{h}" rx="{r}" fill="url(#g)"/><g clip-path="url(#c)">'
        if deco == 'circles':
            b += f'<circle cx="{w * 0.90}" cy="{h * 0.12}" r="{h * 0.62}" fill="#FFFFFF" opacity="0.12"/>'
            b += f'<circle cx="{w * 0.78}" cy="{h * 1.02}" r="{h * 0.36}" fill="{ac}" opacity="0.95"/>'
            b += f'<circle cx="{w * 0.965}" cy="{h * 0.78}" r="{h * 0.17}" fill="#FFFFFF" opacity="0.28"/>'
            b += f'<circle cx="{w * 0.69}" cy="{h * 0.20}" r="{h * 0.055}" fill="#FFFFFF" opacity="0.55"/>'
        elif deco == 'waves':
            b += f'<path d="{_wave_path(w, h * 0.62, h * 0.07, 2, h, 0.4)}" fill="#FFFFFF" opacity="0.14"/>'
            b += f'<path d="{_wave_path(w, h * 0.76, h * 0.06, 3, h, 1.9)}" fill="#FFFFFF" opacity="0.16"/>'
            b += f'<circle cx="{w * 0.88}" cy="{h * 0.30}" r="{h * 0.16}" fill="{ac}"/>'
        elif deco == 'dots':
            s = max(h / 9, 1.6)
            for i in range(int(w * 0.42 / s) + 1):
                for j in range(int(h / s) + 1):
                    b += f'<circle cx="{w * 0.60 + i * s:.2f}" cy="{s * 0.5 + j * s:.2f}" r="{s * 0.13:.2f}" fill="#FFFFFF" opacity="{0.10 + 0.5 * i / (w * 0.42 / s + 1):.2f}"/>'
        elif deco == 'rays':
            cx, cy = w * 0.86, h * 1.05
            for i in range(9):
                a0 = math.radians(180 + i * 20); a1 = math.radians(180 + i * 20 + 10)
                R = max(w, h) * 1.2
                b += (f'<path d="M{cx},{cy}L{cx + R * math.cos(a0):.2f},{cy + R * math.sin(a0):.2f}L{cx + R * math.cos(a1):.2f},{cy + R * math.sin(a1):.2f}Z" '
                      f'fill="#FFFFFF" opacity="0.10"/>')
            b += f'<circle cx="{cx}" cy="{cy}" r="{h * 0.42}" fill="{ac}"/>'
        elif deco == 'hills':
            b += f'<circle cx="{w * 0.84}" cy="{h * 0.36}" r="{h * 0.20}" fill="{ac}"/>'
            b += f'<path d="{_wave_path(w, h * 0.70, h * 0.10, 1, h, 2.6)}" fill="#FFFFFF" opacity="0.18"/>'
            b += f'<path d="{_wave_path(w, h * 0.84, h * 0.07, 2, h, 0.8)}" fill="#FFFFFF" opacity="0.22"/>'
        b += '</g>'
        return self._png('panel', self._svg(w, h, b, defs), w, matte=matte)

    def blob(self, w, h=None, color=None, seed=3, opacity=1.0, extra=True):
        """얼룩 장식(바탕이 비치는 PNG). 쪽 모서리나 제목 뒤에 띄운다."""
        h = h or w
        c = color or self.col(0)
        b = f'<path d="{_blob_path(w * 0.5, h * 0.5, min(w, h) * 0.40, seed)}" fill="{c}" opacity="{opacity}"/>'
        if extra:
            b += f'<circle cx="{w * 0.80}" cy="{h * 0.22}" r="{min(w, h) * 0.07}" fill="{self.col(2)}"/>'
            b += f'<circle cx="{w * 0.16}" cy="{h * 0.80}" r="{min(w, h) * 0.045}" fill="{self.col(1)}"/>'
        return self._png('blob', self._svg(w, h, b), w)

    def pattern(self, w, h, kind='dots', color=None, opacity=0.5, step=3.0):
        """옅은 무늬 바탕: dots | grid | stripes | plus."""
        c = color or self.col(0)
        b = ''
        if kind == 'dots':
            for i in range(int(w / step) + 1):
                for j in range(int(h / step) + 1):
                    b += f'<circle cx="{i * step + step / 2:.2f}" cy="{j * step + step / 2:.2f}" r="{step * 0.09:.2f}" fill="{c}"/>'
        elif kind == 'grid':
            for i in range(int(w / step) + 2):
                b += f'<path d="M{i * step:.2f},0V{h}" stroke="{c}" stroke-width="0.08"/>'
            for j in range(int(h / step) + 2):
                b += f'<path d="M0,{j * step:.2f}H{w}" stroke="{c}" stroke-width="0.08"/>'
        elif kind == 'stripes':
            for i in range(-int(h / step) - 1, int(w / step) + 2):
                b += f'<path d="M{i * step:.2f},0l{h},{h}" stroke="{c}" stroke-width="{step * 0.22:.2f}"/>'
        elif kind == 'plus':
            for i in range(int(w / step) + 1):
                for j in range(int(h / step) + 1):
                    x, y, s = i * step + step / 2, j * step + step / 2, step * 0.16
                    b += f'<path d="M{x - s:.2f},{y:.2f}h{2 * s:.2f}M{x:.2f},{y - s:.2f}v{2 * s:.2f}" stroke="{c}" stroke-width="0.12" stroke-linecap="round"/>'
        return self._png('pat', self._svg(w, h, f'<g opacity="{opacity}">{b}</g>'), w, ppmm=8)

    def divider(self, w, kind='wave', color=None, h=2.4):
        """구분선 그림: wave | dots | zigzag."""
        c = color or self.col(0)
        if kind == 'wave':
            n = max(int(w / 6), 2)
            d = f'M0,{h / 2}' + ''.join(f'q{w / n / 4:.3f},{-h * 0.42 if i % 2 == 0 else h * 0.42:.3f} {w / n / 2:.3f},0' for i in range(n * 2))
            b = f'<path d="{d}" fill="none" stroke="{c}" stroke-width="0.35" stroke-linecap="round"/>'
        elif kind == 'zigzag':
            n = max(int(w / 3), 2)
            d = f'M0,{h * 0.8}' + ''.join(f'L{w * (i + 1) / n:.2f},{h * (0.2 if i % 2 == 0 else 0.8):.2f}' for i in range(n))
            b = f'<path d="{d}" fill="none" stroke="{c}" stroke-width="0.3" stroke-linejoin="round" stroke-linecap="round"/>'
        else:
            n = max(int(w / 2.2), 2)
            b = ''.join(f'<circle cx="{w * (i + 0.5) / n:.2f}" cy="{h / 2}" r="{0.32}" fill="{c}"/>' for i in range(n))
        return self._png('div', self._svg(w, h, b), w)

    # ------------------------------------------------------------------ 표지 그림
    def cover(self, kind='bloom', w=210.0, h=297.0, bg=None, seed=7):
        """표지 전체 바탕 그림(A4). 글자는 넣지 않는다. 제목이 놓일 자리는 비워 둔다.
        bloom: 큰 원과 얼룩(밝고 활기찬 안내 자료) | paper: 겹친 종이 언덕 | wave: 아래 물결
        frame: 얇은 선과 색 면(차분한 보고서) | band: 왼쪽 색 띠 | corner: 모서리 삼각 면 | arc: 큰 호"""
        c0, c1, c2, c3 = self.col(0), self.col(1), self.col(2), self.col(3)
        defs, b = '', ''
        if kind == 'bloom':
            bg = bg or tint(c0, 0.92)
            b += f'<rect width="{w}" height="{h}" fill="{bg}"/>'
            b += f'<path d="{_blob_path(w * 0.92, h * 0.10, w * 0.36, seed)}" fill="{c0}"/>'
            b += f'<circle cx="{w * 0.70}" cy="{h * 0.045}" r="{w * 0.045}" fill="{c2}"/>'
            b += f'<path d="{_blob_path(w * 0.06, h * 0.93, w * 0.40, seed + 1)}" fill="{c1}"/>'
            b += f'<circle cx="{w * 0.46}" cy="{h * 0.95}" r="{w * 0.085}" fill="{c2}"/>'
            b += f'<path d="{_blob_path(w * 0.97, h * 0.60, w * 0.10, seed + 2)}" fill="{c3}" opacity="0.9"/>'
            for i, (x, y) in enumerate([(0.12, 0.10), (0.20, 0.07), (0.16, 0.16), (0.82, 0.50), (0.87, 0.53)]):
                b += f'<circle cx="{w * x}" cy="{h * y}" r="{1.3 if i % 2 else 2.0}" fill="{[c1, c2, c0, c0, c2][i]}"/>'
        elif kind == 'field':      # 흰 윗면 + 아래 색 면. 제목은 위에, 기관·날짜는 색 면 위에 흰 글자로
            bg = bg or '#FFFFFF'
            b += f'<rect width="{w}" height="{h}" fill="{bg}"/>'
            b += f'<rect y="{h * 0.70}" width="{w}" height="{h * 0.30}" fill="{c0}"/>'
            b += f'<rect y="{h * 0.70 - 2.2}" width="{w}" height="2.2" fill="{c2}"/>'
            b += f'<rect x="{w * 0.071}" y="{h * 0.085}" width="{w * 0.10}" height="1.6" fill="{c0}"/>'
        elif kind == 'paper':
            bg = bg or tint(c1, 0.90)
            b += f'<rect width="{w}" height="{h}" fill="{bg}"/>'
            b += f'<circle cx="{w * 0.76}" cy="{h * 0.60}" r="{w * 0.11}" fill="{c2}"/>'
            for i, (yy, col, ph, amp) in enumerate([(0.66, tint(c1, 0.55), 0.3, 0.030), (0.74, tint(c1, 0.25), 2.2, 0.035), (0.82, c1, 4.0, 0.03), (0.90, shade(c1, 0.25), 1.2, 0.025)]):
                b += f'<path d="{_wave_path(w, h * yy, h * amp, 1 + i % 2, h, ph)}" fill="{col}"/>'
            for x, y, s in [(0.16, 0.12, 9), (0.30, 0.08, 6), (0.84, 0.16, 8)]:      # 구름
                b += (f'<g fill="#FFFFFF" opacity="0.9"><ellipse cx="{w * x}" cy="{h * y}" rx="{s * 1.6}" ry="{s * 0.55}"/>'
                      f'<circle cx="{w * x - s * 0.5}" cy="{h * y - s * 0.3}" r="{s * 0.55}"/><circle cx="{w * x + s * 0.45}" cy="{h * y - s * 0.42}" r="{s * 0.7}"/></g>')
        elif kind == 'wave':
            bg = bg or '#FFFFFF'
            b += f'<rect width="{w}" height="{h}" fill="{bg}"/>'
            b += f'<path d="{_wave_path(w, h * 0.80, h * 0.022, 2, h, 0.5)}" fill="{tint(c0, 0.70)}"/>'
            b += f'<path d="{_wave_path(w, h * 0.85, h * 0.020, 2, h, 2.4)}" fill="{tint(c0, 0.35)}"/>'
            b += f'<path d="{_wave_path(w, h * 0.905, h * 0.018, 3, h, 4.1)}" fill="{c0}"/>'
            b += f'<circle cx="{w * 0.83}" cy="{h * 0.73}" r="{w * 0.05}" fill="{c2}"/>'
        elif kind == 'frame':
            bg = bg or '#FFFFFF'
            b += f'<rect width="{w}" height="{h}" fill="{bg}"/>'
            b += f'<rect x="0" y="0" width="{w}" height="{h * 0.012}" fill="{c0}"/>'
            b += f'<rect x="{w * 0.62}" y="{h * 0.60}" width="{w * 0.38}" height="{h * 0.40}" fill="{tint(c0, 0.88)}"/>'
            b += f'<rect x="{w * 0.72}" y="{h * 0.70}" width="{w * 0.28}" height="{h * 0.30}" fill="{c0}"/>'
            b += f'<rect x="{w * 0.62}" y="{h * 0.60}" width="{w * 0.10}" height="{h * 0.10}" fill="{c2}"/>'
        elif kind == 'band':
            bg = bg or '#FFFFFF'
            b += f'<rect width="{w}" height="{h}" fill="{bg}"/><rect width="{w * 0.30}" height="{h}" fill="{c0}"/>'
            b += f'<rect x="{w * 0.30}" width="{w * 0.012}" height="{h}" fill="{c2}"/>'
            for i in range(6):
                for j in range(9):
                    b += f'<circle cx="{w * 0.05 + i * 6:.2f}" cy="{h * 0.76 + j * 6:.2f}" r="0.55" fill="#FFFFFF" opacity="0.55"/>'
        elif kind == 'corner':
            bg = bg or '#FFFFFF'
            b += f'<rect width="{w}" height="{h}" fill="{bg}"/>'
            b += f'<path d="M{w},0V{h * 0.36}L{w * 0.42},0Z" fill="{c0}"/><path d="M{w},0V{h * 0.20}L{w * 0.68},0Z" fill="{shade(c0, 0.22)}"/>'
            b += f'<path d="M0,{h}V{h * 0.80}L{w * 0.36},{h}Z" fill="{c2}"/><path d="M0,{h}V{h * 0.88}L{w * 0.62},{h}Z" fill="{c0}" opacity="0.9"/>'
        elif kind == 'arc':
            bg = bg or tint(c0, 0.94)
            b += f'<rect width="{w}" height="{h}" fill="{bg}"/>'
            for i, (rr, col) in enumerate([(0.78, tint(c0, 0.70)), (0.62, tint(c0, 0.45)), (0.46, c0), (0.26, c2)]):
                b += f'<circle cx="{w}" cy="{h}" r="{w * rr}" fill="{col}"/>'
            b += f'<circle cx="{w * 0.10}" cy="{h * 0.08}" r="{w * 0.03}" fill="{c1}"/>'
        else:
            raise ValueError(kind)
        return self._png('cover', self._svg(w, h, b, defs), w, ppmm=8, matte='#FFFFFF')

    def header_art(self, w=210.0, h=26.0, kind='soft', color=None):
        """쪽 머리 장식(종이 위쪽에 깔 띠 그림). soft: 옅은 색 면과 원 | line: 얇은 색 띠 | wave: 물결."""
        c = color or self.col(0)
        if kind == 'soft':
            b = (f'<rect width="{w}" height="{h * 0.62}" fill="{tint(c, 0.90)}"/><path d="{_wave_path(w, h * 0.55, h * 0.10, 2, h, 0.3)}" fill="#FFFFFF"/>'
                 f'<circle cx="{w * 0.93}" cy="{h * 0.25}" r="{h * 0.30}" fill="{self.col(2)}" opacity="0.9"/><circle cx="{w * 0.865}" cy="{h * 0.42}" r="{h * 0.11}" fill="{self.col(1)}"/>')
        elif kind == 'wave':
            b = f'<path d="M0,0H{w}V{h * 0.5}Z" fill="none"/><path d="{_wave_path(w, h * 0.45, h * 0.12, 2, 0, 1.0)}" fill="{c}"/>'
        else:
            b = f'<rect width="{w}" height="{h * 0.16}" fill="{c}"/><rect x="{w * 0.72}" width="{w * 0.10}" height="{h * 0.16}" fill="{self.col(2)}"/>'
        return self._png('head', self._svg(w, h, b), w, ppmm=8)

    # ------------------------------------------------------------------ 그래프
    def donut(self, pct, size=24.0, color=None, track=None, thick=0.20, cap='round', matte='#FFFFFF'):
        """도넛(한 값). pct: 0~100. 가운데 숫자는 칸의 글로 넣는다(칸 바탕 그림으로 쓴다)."""
        c = color or self.col(0)
        tr = track or tint(c, 0.82)
        r = size * (0.5 - thick / 2) * 0.96
        sw = size * thick * 0.5
        cx = cy = size / 2
        b = f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="{tr}" stroke-width="{sw}"/>'
        p = max(min(pct, 100.0), 0.0)
        if p >= 99.999:
            b += f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="{c}" stroke-width="{sw}"/>'
        elif p > 0:
            b += f'<path d="{_arc(cx, cy, r, 0, 360 * p / 100)}" fill="none" stroke="{c}" stroke-width="{sw}" stroke-linecap="{cap}"/>'
        return self._png('donut', self._svg(size, size, b), size, matte=matte)

    def pie(self, values, size=30.0, colors=None, hole=0.55, gap=1.2):
        """여러 값의 도넛(hole=0이면 원 그래프). 값의 비율대로 나눈다."""
        tot = float(sum(values)) or 1.0
        cx = cy = size / 2
        R = size * 0.48
        r = R * hole
        b, a = '', 0.0
        for i, v in enumerate(values):
            a1 = a + 360 * v / tot
            c = (colors or self.colors)[i % len(colors or self.colors)]
            g = gap if len(values) > 1 else 0
            mid_r = (R + r) / 2
            b += f'<path d="{_arc(cx, cy, mid_r, a + g / 2, a1 - g / 2 - 0.001)}" fill="none" stroke="{c}" stroke-width="{R - r}"/>'
            a = a1
        return self._png('pie', self._svg(size, size, b), size)

    def gauge(self, pct, w=40.0, color=None, track=None):
        """반원 계기."""
        c = color or self.col(0)
        tr = track or tint(c, 0.82)
        h = w * 0.56
        cx, cy, r, sw = w / 2, w * 0.5, w * 0.40, w * 0.11
        p = max(min(pct, 100.0), 0.0)
        b = f'<path d="{_arc(cx, cy, r, 270, 450)}" fill="none" stroke="{tr}" stroke-width="{sw}" stroke-linecap="round"/>'
        if p > 0:
            b += f'<path d="{_arc(cx, cy, r, 270, 270 + 180 * p / 100)}" fill="none" stroke="{c}" stroke-width="{sw}" stroke-linecap="round"/>'
        return self._png('gauge', self._svg(w, h, b), w)

    def linechart(self, series, w=80.0, h=32.0, colors=None, area=True, dots=True, grid=4, ymin=None, ymax=None, centers=False):
        """선 그래프(그림). series: [[값, …], …]. 축 이름과 숫자는 그림 밖 표나 글로 적는다.
        centers=True: 점을 n등분한 칸의 가운데에 놓는다(아래에 같은 너비의 이름 칸 n개를 두면 점과 이름이 맞는다)."""
        allv = [v for s in series for v in s]
        lo = min(allv) if ymin is None else ymin
        hi = max(allv) if ymax is None else ymax
        if hi == lo:
            hi = lo + 1
        px, py = 1.2, 1.6
        def xy(i, v, n):
            x = w * (i + 0.5) / n if centers else px + (w - 2 * px) * i / max(n - 1, 1)
            return x, h - py - (h - 2 * py) * (v - lo) / (hi - lo)
        b = ''
        for g in range(grid + 1):
            y = py + (h - 2 * py) * g / grid
            dash = '' if g == grid else 'stroke-dasharray="0.6 0.6"'
            b += f'<path d="M{px},{y:.2f}H{w - px}" stroke="#D5DAE1" stroke-width="0.12" {dash}/>'
        for k, s in enumerate(series):
            c = (colors or self.colors)[k % len(colors or self.colors)]
            pts = [xy(i, v, len(s)) for i, v in enumerate(s)]
            d = 'M' + 'L'.join(f'{x:.2f},{y:.2f}' for x, y in pts)
            if area and k == 0:
                b += f'<path d="{d}L{pts[-1][0]:.2f},{h - py}L{pts[0][0]:.2f},{h - py}Z" fill="{c}" opacity="0.12"/>'
            b += f'<path d="{d}" fill="none" stroke="{c}" stroke-width="0.55" stroke-linejoin="round" stroke-linecap="round"/>'
            if dots:
                b += ''.join(f'<circle cx="{x:.2f}" cy="{y:.2f}" r="0.85" fill="#FFFFFF" stroke="{c}" stroke-width="0.45"/>' for x, y in pts)
        return self._png('line', self._svg(w, h, b), w)

    def progress(self, pct, w=40.0, h=2.6, color=None, track=None):
        """둥근 진행 막대."""
        c = color or self.col(0)
        tr = track or tint(c, 0.84)
        p = max(min(pct, 100.0), 0.0)
        b = f'<rect width="{w}" height="{h}" rx="{h / 2}" fill="{tr}"/>'
        if p > 0:
            b += f'<rect width="{max(w * p / 100, h)}" height="{h}" rx="{h / 2}" fill="{c}"/>'
        return self._png('prog', self._svg(w, h, b), w)

    # ------------------------------------------------------------------ 아이콘
    def _icon_svg(self, name, color, stroke=2.0):
        inner = _icons().get(name)
        if inner is None:
            near = ', '.join(icon_names(name.split('-')[0])[:8])
            raise KeyError(f'아이콘 "{name}"이 없습니다. 비슷한 이름: {near or "(없음)"}')
        return (f'<g fill="none" stroke="{color}" stroke-width="{stroke}" stroke-linecap="round" stroke-linejoin="round">{inner}</g>')

    _NODUO = {'chart-column', 'chart-bar', 'chart-line', 'chart-no-axes-column', 'presentation', 'route', 'trending-up', 'trending-down', 'library', 'wifi'}

    def _icon_fill(self, name, color):
        """두 톤 아이콘의 옅은 면: 아이콘의 도형·패스를 같은 색의 옅은 빛으로 채운다(선만 있는 흔한 아이콘보다 손본 느낌, 인쇄에서도 또렷하다)."""
        if name in self._NODUO or str(color).upper() in ('#FFFFFF', '#FFF', 'WHITE'):
            return ''
        inner = _icons().get(name, '')
        els = re.findall(r'<(circle|rect|ellipse|polygon|path)\b([^>]*?)/?>', inner)
        if not els:
            return ''
        return f'<g fill="{tint(color, 0.74)}" stroke="none">' + ''.join(f'<{t}{a}/>' for t, a in els) + '</g>'

    def icon(self, name, color=None, size=6.0, bg=None, shape='circle', stroke=2.0, ring=None, duo=True):
        """아이콘 그림. bg를 주면 그 색 바탕(circle | round | square | blob) 위에 올린다. size: 한 변 mm.
        duo=True(바탕 없는 아이콘): 선 아래에 옅은 면을 깐 두 톤 아이콘."""
        c = color or self.col(0)
        if bg is None:
            b = (self._icon_fill(name, c) if duo else '') + self._icon_svg(name, c, stroke)
            return self._png('ico', f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 26 26">{b}</svg>', size, ppmm=max(self.ppmm, 16))
        V = 48.0
        if shape == 'circle':
            back = f'<circle cx="24" cy="24" r="24" fill="{bg}"/>'
        elif shape == 'round':
            back = f'<rect width="48" height="48" rx="12" fill="{bg}"/>'
        elif shape == 'blob':
            back = f'<path d="{_blob_path(24, 24, 21.5, sum(map(ord, name)))}" fill="{bg}"/>'
        else:
            back = f'<rect width="48" height="48" fill="{bg}"/>'
        if ring:
            back += f'<circle cx="24" cy="24" r="23" fill="none" stroke="{ring}" stroke-width="1.6"/>' if shape == 'circle' else ''
        b = back + f'<g transform="translate(11.4 11.4) scale(1.05)">{self._icon_svg(name, c, stroke)}</g>'
        return self._png('ico', f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {V} {V}">{b}</svg>', size, ppmm=max(self.ppmm, 16))

    def spot(self, name, size=30.0, color=None, bg=None, accent=None, seed=None, stroke=1.6):
        """아이콘 판: 옅은 둥근 사각 바탕 + 가운데 아이콘. 얼룩·색 점·반짝임 같은 기성 꾸밈은 넣지 않는다(rules/design.md 2절).
        사진이나 장면 삽화를 아직 받지 못한 자리를 차분하게 채울 때 쓴다."""
        c = color or self.col(0)
        base = bg or tint(self.col(0), 0.90)
        V = 100.0
        b = f'<rect x="0" y="0" width="{V}" height="{V}" rx="6" fill="{base}"/>'
        b += f'<g transform="translate(32 32) scale(1.5)">{self._icon_svg(name, c, stroke)}</g>'
        return self._png('spot', f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {V} {V}">{b}</svg>', size)

    # ------------------------------------------------------------------ 장면 삽화
    def scene(self, name, w=60.0, h=None):
        """손으로 짠 장면 삽화(글자 없음). school | hills | books | team | growth | notice | desk | city
        배너·표지·안내문 머리에 쓴다. 색은 Art의 색 목록을 따른다. 그림 비율은 3:2로 고정이다(늘이지 않는다)."""
        b, V = self._scene_body(name)
        return self._png('scene', f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {V[0]} {V[1]}">{b}</svg>', w)

    SCENES = ('school', 'hills', 'books', 'team', 'growth', 'notice', 'desk', 'city')

    def _scene_body(self, name):
        c0, c1, c2, c3 = self.col(0), self.col(1), self.col(2), self.col(3)
        ink = self.ink
        V = (120.0, 80.0)
        b = ''
        if name == 'school':
            b += f'<circle cx="100" cy="16" r="9" fill="{c2}"/>'
            b += f'<g fill="#FFFFFF" opacity="0.95"><ellipse cx="24" cy="18" rx="12" ry="4.2"/><circle cx="20" cy="15" r="4.5"/><circle cx="27" cy="13.5" r="5.5"/></g>'
            b += f'<rect x="28" y="36" width="64" height="36" rx="2" fill="{tint(c0, 0.86)}"/>'
            b += f'<path d="M24,37L60,14L96,37Z" fill="{c0}"/><rect x="50" y="26" width="20" height="46" fill="#FFFFFF"/>'
            b += f'<path d="M46,27L60,16L74,27Z" fill="{shade(c0, 0.2)}"/><circle cx="60" cy="35" r="4.4" fill="{c2}"/>'
            b += f'<path d="M60,32.6V35H62" stroke="{ink}" stroke-width="0.9" fill="none" stroke-linecap="round"/>'
            b += f'<rect x="55" y="54" width="10" height="18" rx="5" fill="{c1}"/>'
            for x in (33, 41, 76, 84):
                b += f'<rect x="{x}" y="43" width="5" height="7" rx="1" fill="{c1}" opacity="0.85"/><rect x="{x}" y="56" width="5" height="7" rx="1" fill="{c1}" opacity="0.85"/>'
            b += f'<path d="M60,14V5" stroke="{ink}" stroke-width="0.9"/><path d="M60,5h8l-2,2.5l2,2.5h-8Z" fill="{c3}"/>'
            for x, s in ((14, 1.0), (106, 0.85)):
                b += f'<rect x="{x - 1}" y="{72 - 12 * s}" width="2" height="{12 * s}" fill="{shade(c1, 0.35)}"/><circle cx="{x}" cy="{72 - 16 * s}" r="{7.5 * s}" fill="{c1}"/>'
        elif name == 'hills':
            b += f'<circle cx="92" cy="22" r="11" fill="{c2}"/>'
            b += f'<g fill="#FFFFFF" opacity="0.95"><ellipse cx="30" cy="20" rx="13" ry="4.5"/><circle cx="26" cy="17" r="5"/><circle cx="34" cy="15" r="6"/></g>'
            b += f'<path d="{_wave_path(120, 50, 6, 1, 80, 2.4)}" fill="{tint(c1, 0.60)}"/>'
            b += f'<path d="{_wave_path(120, 58, 5, 1, 80, 5.0)}" fill="{tint(c1, 0.30)}"/>'
            b += f'<path d="{_wave_path(120, 66, 4, 2, 80, 0.7)}" fill="{c1}"/>'
            for x, y, s in ((22, 60, 1.0), (33, 63, 0.7), (96, 58, 0.9)):
                b += f'<rect x="{x - 0.8}" y="{y - 8 * s}" width="1.6" height="{9 * s}" fill="{shade(c1, 0.45)}"/><path d="M{x},{y - 20 * s}l{5.5 * s},{12 * s}h{-11 * s}Z" fill="{shade(c1, 0.25)}"/>'
            b += f'<path d="M52,74q8,-10 18,-8t20,-12" fill="none" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" opacity="0.8"/>'
        elif name == 'books':
            for i, (x, wd, col) in enumerate(((30, 58, c1), (34, 52, c0), (28, 60, c3))):
                y = 60 - i * 12
                b += f'<rect x="{x}" y="{y}" width="{wd}" height="11" rx="2.2" fill="{col}"/><rect x="{x + 4}" y="{y + 2.6}" width="{wd - 4}" height="5.8" rx="1" fill="#FFFFFF"/>'
                b += f'<rect x="{x + 8}" y="{y + 4.6}" width="{wd * 0.45}" height="1.4" rx="0.7" fill="{tint(col, 0.6)}"/>'
            b += f'<circle cx="50" cy="26" r="8" fill="{c2}"/><path d="M50,18q1,-5 5,-6" stroke="{shade(c1, 0.3)}" stroke-width="1.4" fill="none" stroke-linecap="round"/>'
            b += f'<path d="M51,13q5,-3 8,1q-5,3 -8,-1Z" fill="{c1}"/>'
            b += f'<g transform="rotate(28 84 30)"><rect x="80" y="10" width="7" height="30" rx="1" fill="{c2}"/><path d="M80,40h7l-3.5,7Z" fill="{tint(c2, 0.6)}"/><path d="M82.3,44.4h2.4l-1.2,2.6Z" fill="{ink}"/><rect x="80" y="10" width="7" height="5" rx="1" fill="{c0}"/></g>'
        elif name == 'team':
            for x, col, hh in ((34, c1, 0.92), (60, c0, 1.08), (86, c3, 0.92)):
                top = 72 - 44 * hh
                b += f'<path d="M{x - 13},72v{-18 * hh}a13,13 0 0 1 26,0v{18 * hh}Z" fill="{col}"/><circle cx="{x}" cy="{top + 9}" r="{8.2 * hh:.2f}" fill="{tint(c2, 0.35)}"/>'
            b += f'<path d="M78,8h26a4,4 0 0 1 4,4v10a4,4 0 0 1 -4,4h-14l-6,5v-5h-6a4,4 0 0 1 -4,-4v-10a4,4 0 0 1 4,-4Z" fill="#FFFFFF" stroke="{ink}" stroke-width="0.9"/>'
            b += f'<circle cx="84" cy="17" r="1.6" fill="{c0}"/><circle cx="91" cy="17" r="1.6" fill="{c2}"/><circle cx="98" cy="17" r="1.6" fill="{c1}"/>'
        elif name == 'growth':
            for i, (hh, col) in enumerate(((16, tint(c0, 0.55)), (26, tint(c0, 0.30)), (38, c0))):
                b += f'<rect x="{64 + i * 14}" y="{72 - hh}" width="10" height="{hh}" rx="2" fill="{col}"/>'
            b += f'<path d="M62,44L78,36L92,22" fill="none" stroke="{ink}" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M92,22l-6,1M92,22l-1,6" stroke="{ink}" stroke-width="1.2" stroke-linecap="round"/>'
            b += f'<path d="M22,58h28l-3,14h-22Z" fill="{c3}"/><rect x="20" y="54" width="32" height="6" rx="2" fill="{shade(c3, 0.2)}"/>'
            b += f'<path d="M36,54V30" stroke="{shade(c1, 0.3)}" stroke-width="1.8" stroke-linecap="round"/>'
            b += f'<path d="M36,40q-14,-2 -14,-14q14,0 14,14Z" fill="{c1}"/><path d="M36,34q12,-3 13,-15q-13,1 -13,15Z" fill="{tint(c1, 0.3)}"/>'
            b += f'<circle cx="102" cy="12" r="6" fill="{c2}"/>'
        elif name == 'notice':
            b += f'<path d="{_blob_path(60, 42, 34, 5, n=8, wobble=0.14)}" fill="{tint(c0, 0.84)}"/>'
            b += f'<g transform="rotate(-14 56 42)"><path d="M34,34h12l26,-14v44l-26,-14h-12a4,4 0 0 1 -4,-4v-8a4,4 0 0 1 4,-4Z" fill="{c0}"/>'
            b += f'<path d="M46,34l26,-14v44l-26,-14Z" fill="{shade(c0, 0.18)}"/><rect x="38" y="50" width="8" height="14" rx="2.5" fill="{c3}"/></g>'
            for i, r in enumerate((10, 17, 24)):
                b += f'<path d="{_arc(74, 36, r, 50, 118)}" fill="none" stroke="{[c2, c1, c2][i]}" stroke-width="2.2" stroke-linecap="round"/>'
            b += f'<circle cx="24" cy="18" r="4" fill="{c2}"/><circle cx="100" cy="66" r="3" fill="{c1}"/>'
        elif name == 'desk':
            b += f'<rect x="30" y="22" width="60" height="38" rx="3" fill="{ink}"/><rect x="33" y="25" width="54" height="32" rx="1.5" fill="#FFFFFF"/>'
            b += f'<rect x="38" y="30" width="20" height="3" rx="1.5" fill="{c0}"/><rect x="38" y="36" width="30" height="2" rx="1" fill="{tint(ink, 0.7)}"/><rect x="38" y="40.5" width="26" height="2" rx="1" fill="{tint(ink, 0.7)}"/>'
            for i, hh in enumerate((6, 10, 14)):
                b += f'<rect x="{68 + i * 5.5}" y="{53 - hh}" width="4" height="{hh}" rx="1" fill="{[c1, c2, c0][i]}"/>'
            b += f'<path d="M22,66h76l-4,6h-68Z" fill="{tint(ink, 0.55)}"/><rect x="52" y="60" width="16" height="6" fill="{tint(ink, 0.35)}"/>'
            b += f'<rect x="98" y="52" width="10" height="14" rx="2" fill="{c3}"/><path d="M108,55h3a3,3 0 0 1 0,7h-3" fill="none" stroke="{c3}" stroke-width="1.6"/>'
            b += f'<path d="M12,66v-12q0,-8 6,-10M12,58q-7,-2 -6,-9M12,60q6,-3 8,-9" fill="none" stroke="{c1}" stroke-width="2" stroke-linecap="round"/><rect x="7" y="64" width="10" height="8" rx="2" fill="{c0}"/>'
        elif name == 'city':
            b += f'<circle cx="96" cy="18" r="9" fill="{c2}"/>'
            for x, wd, hh, col in ((8, 16, 34, tint(c0, 0.55)), (26, 14, 48, c0), (42, 18, 28, tint(c1, 0.35)), (62, 14, 54, c1), (78, 18, 38, tint(c3, 0.3)), (98, 14, 26, c3)):
                b += f'<rect x="{x}" y="{72 - hh}" width="{wd}" height="{hh}" rx="1.6" fill="{col}"/>'
                for j in range(int(hh / 9)):
                    b += f'<rect x="{x + 3}" y="{72 - hh + 5 + j * 9}" width="{wd - 6}" height="3" rx="1" fill="#FFFFFF" opacity="0.65"/>'
            b += f'<rect x="0" y="72" width="120" height="3" rx="1.5" fill="{tint(ink, 0.6)}"/>'
        else:
            raise ValueError(f'장면 "{name}"이 없습니다: school, hills, books, team, growth, notice, desk, city')
        return b, V

    def hero(self, w, h, color=None, color2=None, r=4.0, deco='circles', scene=None, icon=None, accent=None, flat=False, matte='#FFFFFF'):
        """머리 배너 바탕(칸 바탕 그림). 오른쪽에 장면 삽화(scene)나 큰 아이콘(icon)을 흰 받침 위에 올린다.
        글이 놓일 왼쪽은 비워 둔다. 오른쪽 그림이 차지하는 너비는 hero_art_w(h)로 알 수 있다."""
        c1 = color or self.col(0)
        c2 = color2 or shade(c1, 0.24)
        ac = accent or self.col(2)
        defs = (f'<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{c1}"/><stop offset="1" stop-color="{c1 if flat else c2}"/></linearGradient>'
                f'<clipPath id="c"><rect width="{w}" height="{h}" rx="{r}"/></clipPath>')
        b = f'<rect width="{w}" height="{h}" rx="{r}" fill="url(#g)"/><g clip-path="url(#c)">'
        aw = self.hero_art_w(h) if (scene or icon) else 0
        if deco == 'circles':
            b += f'<circle cx="{w - aw * 0.5:.2f}" cy="{h * 0.5}" r="{h * 0.95}" fill="#FFFFFF" opacity="0.10"/>'
            b += f'<circle cx="{w * 0.045}" cy="{h * 1.02}" r="{h * 0.30}" fill="#FFFFFF" opacity="0.10"/>'
            b += f'<circle cx="{w - aw - h * 0.10:.2f}" cy="{h * 0.16}" r="{h * 0.07}" fill="{ac}"/>'
        elif deco == 'waves':
            b += f'<path d="{_wave_path(w, h * 0.70, h * 0.07, 2, h, 0.4)}" fill="#FFFFFF" opacity="0.12"/>'
            b += f'<path d="{_wave_path(w, h * 0.84, h * 0.05, 3, h, 1.9)}" fill="#FFFFFF" opacity="0.14"/>'
        elif deco == 'dots':
            s_ = max(h / 9, 1.6)
            for i in range(int(w * 0.36 / s_) + 1):
                for j in range(int(h / s_) + 1):
                    b += f'<circle cx="{w * 0.66 + i * s_:.2f}" cy="{s_ * 0.5 + j * s_:.2f}" r="{s_ * 0.12:.2f}" fill="#FFFFFF" opacity="{0.08 + 0.4 * i / (w * 0.36 / s_ + 1):.2f}"/>'
        elif deco == 'bars':
            for i in range(5):
                b += f'<rect x="{w - 6 - i * 5.2:.2f}" y="{h * (0.20 + 0.12 * i):.2f}" width="2.6" height="{h}" fill="#FFFFFF" opacity="{0.22 - i * 0.03:.2f}"/>'
        if scene:
            sb, V = self._scene_body(scene)
            sh = h * 0.70
            sw = sh * V[0] / V[1]
            x0, y0 = w - sw - h * 0.14, (h - sh) / 2
            b += f'<circle cx="{x0 + sw / 2:.2f}" cy="{h * 0.5:.2f}" r="{h * 0.64:.2f}" fill="#FFFFFF" opacity="0.95"/>'
            b += f'<g transform="translate({x0:.3f} {y0:.3f}) scale({sw / V[0]:.5f})">{sb}</g>'
        elif icon:
            s_ = h * 0.50
            cx, cy = w - aw / 2 - h * 0.05, h / 2
            b += f'<circle cx="{cx:.2f}" cy="{cy:.2f}" r="{h * 0.40:.2f}" fill="#FFFFFF" opacity="0.94"/>'
            b += f'<circle cx="{cx + h * 0.36:.2f}" cy="{cy - h * 0.30:.2f}" r="{h * 0.085:.2f}" fill="{ac}"/>'
            b += f'<g transform="translate({cx - s_ / 2:.3f} {cy - s_ / 2:.3f}) scale({s_ / 24:.5f})">{self._icon_svg(icon, c1, 1.7)}</g>'
        b += '</g>'
        return self._png('hero', self._svg(w, h, b, defs), w, matte=matte)

    @staticmethod
    def hero_art_w(h):
        """hero()의 오른쪽 그림이 차지하는 너비(mm). 글 칸의 오른쪽 여백을 이만큼 준다."""
        return round(h * 0.64 * 2 + h * 0.06, 1)

    def node(self, w, h, color=None, r=None, left=True, right=True, line=None, kind='fill', line_w=0.5, matte='#FFFFFF'):
        """단계 마디 그림(칸 바탕): 가운데 원 + 좌우로 칸 끝까지 닿는 이음선. 옆 칸의 선과 틈 없이 이어진다. 번호는 칸의 글로 넣는다."""
        c = color or self.col(0)
        lc = line or tint(c, 0.55)
        r = r or h * 0.42
        cy = h / 2
        b = ''
        if left:
            b += f'<rect x="0" y="{cy - line_w / 2:.3f}" width="{w / 2:.3f}" height="{line_w}" fill="{lc}"/>'
        if right:
            b += f'<rect x="{w / 2:.3f}" y="{cy - line_w / 2:.3f}" width="{w / 2:.3f}" height="{line_w}" fill="{lc}"/>'
        if kind == 'ring':
            b += f'<circle cx="{w / 2}" cy="{cy}" r="{r}" fill="#FFFFFF"/><circle cx="{w / 2}" cy="{cy}" r="{r - 0.35}" fill="none" stroke="{c}" stroke-width="0.7"/>'
        else:
            b += f'<circle cx="{w / 2}" cy="{cy}" r="{r + 0.7}" fill="#FFFFFF"/><circle cx="{w / 2}" cy="{cy}" r="{r}" fill="{c}"/>'
        return self._png('node', self._svg(w, h, b), w, ppmm=max(self.ppmm, 16), matte=matte)

    def vnode(self, w, h, color=None, r=1.5, top=True, bottom=True, line=None, y=None, line_w=0.5, matte='#FFFFFF'):
        """세로 연표 마디 그림(칸 바탕): 세로 이음선 + 원. 칸 높이 h에 꼭 맞춰 만든다(원이 찌그러지지 않게)."""
        c = color or self.col(0)
        lc = line or tint(c, 0.55)
        cy = y if y is not None else min(h / 2, 3.2)
        b = ''
        if top:
            b += f'<rect x="{w / 2 - line_w / 2:.3f}" y="0" width="{line_w}" height="{cy:.3f}" fill="{lc}"/>'
        if bottom:
            b += f'<rect x="{w / 2 - line_w / 2:.3f}" y="{cy:.3f}" width="{line_w}" height="{h - cy:.3f}" fill="{lc}"/>'
        b += f'<circle cx="{w / 2}" cy="{cy}" r="{r + 0.55}" fill="#FFFFFF"/><circle cx="{w / 2}" cy="{cy}" r="{r}" fill="{c}"/>'
        return self._png('vnode', self._svg(w, h, b), w, ppmm=max(self.ppmm, 16), matte=matte)

    # ------------------------------------------------------------------ 사진 다듬기
    def photo(self, path, w, h, shape='round', r=3.0, border=None, border_w=0.6, shadow=0.0, duotone=None, focus=(0.5, 0.5), gray=False):
        """사진을 w×h mm에 맞춰 자르고 모양을 낸다. shape: round | circle | rect | arch.
        duotone: (어두운 색, 밝은 색) 두 색 톤. focus: 자를 때 가운데로 둘 자리(0~1). shadow: 부드러운 그림자(mm)."""
        from PIL import Image, ImageDraw, ImageFilter, ImageOps
        pm = self.ppmm
        st = os.stat(path)
        tone = getattr(self, 'tone', None)
        key = hashlib.md5(repr((os.path.abspath(path), st.st_size, int(st.st_mtime), w, h, shape, r, border, border_w, shadow, duotone, focus, gray, pm, tone)).encode()).hexdigest()[:12]
        out = os.path.join(self.dir, f'photo-{key}.png')
        if os.path.exists(out):
            return out
        im = Image.open(path).convert('RGB')
        pad = int(round(shadow * 1.8 * pm))
        W, H = int(round(w * pm)) - 2 * pad, int(round(h * pm)) - 2 * pad
        im = ImageOps.fit(im, (W, H), Image.LANCZOS, centering=focus)
        if gray or duotone:
            g = ImageOps.grayscale(im)
            im = ImageOps.colorize(g, duotone[0], duotone[1]) if duotone else g.convert('RGB')
        elif tone:      # 흑백 삽화(채도가 낮은 그림)만 주제 색 세 톤으로 입힌다: 그림자는 주색, 중간은 주색과 강조색 사이, 종이는 흰색 그대로
            import numpy as _np
            a = _np.asarray(im).astype(int)
            ch = a.max(-1) - a.min(-1)
            lim = getattr(self, 'tone_sat', 8.0)      # 기본: 거의 흑백인 그림만. 문서 설정 image_tone_sat로 옅은 색 스케치까지 넓힐 수 있다
            if ch.mean() < lim and _np.percentile(ch, 95) < max(30, lim * 3):      # 거의 흑백인 그림만(옅은 색이 든 삽화를 몇 장만 물들이면 한 문서 안에서 그림체가 갈린다)
                g = ImageOps.autocontrast(ImageOps.grayscale(im), cutoff=0.5)
                im = ImageOps.colorize(g, black=tone[0], white='#FFFFFF', mid=tone[1], blackpoint=0, whitepoint=246, midpoint=150)
        S = 3
        mask = Image.new('L', (W * S, H * S), 0)
        d = ImageDraw.Draw(mask)
        rr = int(r * pm * S)
        if shape == 'circle':
            d.ellipse((0, 0, W * S - 1, H * S - 1), fill=255)
        elif shape == 'arch':
            d.rounded_rectangle((0, 0, W * S - 1, H * S - 1 + W * S), radius=W * S // 2, fill=255)
        elif shape == 'rect':
            d.rectangle((0, 0, W * S, H * S), fill=255)
        else:
            d.rounded_rectangle((0, 0, W * S - 1, H * S - 1), radius=rr, fill=255)
        mask = mask.resize((W, H), Image.LANCZOS)
        card = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        card.paste(im, (0, 0), mask)
        if border:
            bw = int(round(border_w * pm))
            ring = Image.new('L', (W * S, H * S), 0)
            d2 = ImageDraw.Draw(ring)
            box = (bw * S // 2, bw * S // 2, W * S - 1 - bw * S // 2, H * S - 1 - bw * S // 2)
            if shape == 'circle':
                d2.ellipse(box, outline=255, width=bw * S)
            elif shape == 'rect':
                d2.rectangle(box, outline=255, width=bw * S)
            else:
                d2.rounded_rectangle(box, radius=max(rr - bw * S // 2, 0), outline=255, width=bw * S)
            ring = ring.resize((W, H), Image.LANCZOS)
            col = Image.new('RGBA', (W, H), _rgb(border) + (255,))
            card.paste(col, (0, 0), ring)
        full = Image.new('RGBA', (W + 2 * pad, H + 2 * pad), (0, 0, 0, 0))
        if shadow:
            sh = Image.new('L', full.size, 0)
            sh.paste(mask.point(lambda v: int(v * 0.30)), (pad, pad + int(shadow * 0.7 * pm)))
            sh = sh.filter(ImageFilter.GaussianBlur(shadow * 0.7 * pm))
            full.paste(Image.new('RGBA', full.size, (27, 43, 69, 255)), (0, 0), sh)
        full.alpha_composite(card, (pad, pad))
        full.save(out)
        return out

    def placeholder(self, w, h, label_icon='image', color=None, r=3.0):
        """사진 자리 표시 그림(사진을 아직 받지 못했을 때): 옅은 바탕 + 아이콘."""
        c = color or self.col(1)
        s = min(w, h) * 0.34
        s = min(w, h) * 0.22
        b = (f'<rect x="0.3" y="0.3" width="{w - 0.6}" height="{h - 0.6}" rx="{r}" fill="#F3F4F6" stroke="#C9CDD2" stroke-width="0.35" stroke-dasharray="1.6 1.2"/>'
             f'<g transform="translate({(w - s) / 2:.2f} {(h - s) / 2:.2f}) scale({s / 24:.4f})">{self._icon_svg("camera", "#9AA3AD", 1.4)}</g>')
        return self._png('ph', self._svg(w, h, b), w, matte='#FFFFFF')

    # ------------------------------------------------------------------ QR
    def qr(self, text, size=22.0, color='#111111', quiet=2, round_=True):
        """QR 코드 그림. 인쇄물에서 누리집·설문으로 이어 줄 때 쓴다(20mm 이상 권장)."""
        try:
            import qrcode
        except ImportError as e:
            raise ImportError('QR 코드를 만들려면 qrcode가 필요합니다: pip install qrcode') from e
        q = qrcode.QRCode(border=0, error_correction=qrcode.constants.ERROR_CORRECT_M)
        q.add_data(text); q.make(fit=True)
        m = q.get_matrix()
        n = len(m)
        N = n + 2 * quiet
        b = f'<rect width="{N}" height="{N}" rx="{1.2 if round_ else 0}" fill="#FFFFFF"/>'
        for y, row in enumerate(m):
            for x, v in enumerate(row):
                if v:
                    b += f'<rect x="{x + quiet}" y="{y + quiet}" width="1.02" height="1.02" fill="{color}"/>'
        return self._png('qr', f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {N} {N}" shape-rendering="crispEdges">{b}</svg>', size, ppmm=max(self.ppmm, 16), matte='#FFFFFF')
