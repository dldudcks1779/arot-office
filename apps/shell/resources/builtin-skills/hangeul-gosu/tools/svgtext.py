# -*- coding: utf-8 -*-
"""rhwp svg의 글자 요소를 읽는다. 장평이 100이 아닌 글자는 x·y 속성 대신 transform="translate(x,y) scale(r,1)"로 나오므로 두 꼴을 모두 읽는다."""
import re, html
PAT = re.compile(r'<text (?:x="([0-9.\-]+)" y="([0-9.\-]+)"|transform="translate\(([0-9.\-]+),\s*([0-9.\-]+)\)[^"]*")[^>]*?font-size="([0-9.]+)"[^>]*>([^<]*)</text>')
def chars(svg_text):
    body = svg_text[svg_text.find('</defs>'):]
    out = []
    for m in PAT.finditer(body):
        x = float(m.group(1) if m.group(1) is not None else m.group(3)); y = float(m.group(2) if m.group(2) is not None else m.group(4))
        out.append((x, y, float(m.group(5)), html.unescape(m.group(6))))
    return out
def lines(svg_text):
    """글자를 줄로 묶는다(같은 y, x가 이어짐)."""
    L = []
    for x, y, fs, ch in chars(svg_text):
        if L and abs(L[-1]['y'] - y) < 0.6 and x >= L[-1]['x1'] - 1 and x - L[-1]['x1'] < 4.5 * fs:
            a = L[-1]; a['t'] += ch; a['x1'] = x; a['fs'] = max(a['fs'], fs)
        else:
            L.append({'x0': x, 'x1': x, 'y': y, 'fs': fs, 't': ch})
    return L
