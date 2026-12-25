# -*- coding: utf-8 -*-
"""HWPX 본문 글을 문단 단위로 뽑는다(표 칸도 문서에 놓인 차례대로). python3 dumptext.py file.hwpx [--pics] > out.txt
강제 줄바꿈(↵)과 묶음 빈칸은 빈칸으로 되돌려 한 문단을 한 줄로 적는다. 그림 글자(아이콘)는 [그림]으로 적지 않고 뺀다.
줄 앞 표시: ▦ 표의 한 줄(칸은 ' | ', 칸 안 문단은 ' / '),  ◇ 도형 안 글,  ◈ 표 캡션,  † 각주·미주. 머리말·꼬리말은 싣지 않는다."""
import sys, zipfile, re
import xml.etree.ElementTree as ET
import utf8io; utf8io.stdio()      # 윈도 기본 코드 페이지(cp949)에서도 한글 출력이 깨지지 않게
HP = '{http://www.hancom.co.kr/hwpml/2011/paragraph}'
PICS = '--pics' in sys.argv      # 줄 안 그림 자리에 ◘를 적는다(빈 괄호를 '채우지 않은 자리'로 잘못 보지 않게)
z = zipfile.ZipFile(sys.argv[1])
names = sorted(n for n in z.namelist() if re.match(r'Contents/section\d+\.xml', n))
def ptext(p):
    out = []
    for run in p.findall(HP + 'run'):
        for el in run:
            if el.tag == HP + 'pic' and PICS: out.append('◘')
            if el.tag == HP + 't':
                if el.text: out.append(el.text)
                for ch in el:
                    if ch.tag in (HP + 'lineBreak', HP + 'nbSpace', HP + 'fwSpace', HP + 'tab'): out.append(' ')
                    if ch.tail: out.append(ch.tail)
    return re.sub(r'\s+', ' ', ''.join(out)).strip()
def walk(el, depth, out):
    for p in el.findall(HP + 'p'):
        t = ptext(p)
        if t: out.append(('  ' * depth) + t)
        for run in p.findall(HP + 'run'):
            for obj in run:
                if obj.tag == HP + 'ctrl':      # 각주·미주는 '†'로 적는다. 머리말·꼬리말은 쪽마다 되풀이되므로 뺀다
                    for fn in list(obj.iter(HP + 'footNote')) + list(obj.iter(HP + 'endNote')):
                        for sl in fn.findall(HP + 'subList'):
                            sub = []; walk(sl, 0, sub)
                            if sub: out.append(('  ' * depth) + '† ' + ' / '.join(s.strip() for s in sub))
                    continue
                if obj.tag == HP + 'tbl':
                    for cap in obj.findall(HP + 'caption'):      # 표 캡션은 '◈'로 적는다
                        for sl in cap.findall(HP + 'subList'):
                            sub = []; walk(sl, 0, sub)
                            if sub: out.append(('  ' * depth) + '◈ ' + ' / '.join(s.strip() for s in sub))
                    for tr in obj.findall(HP + 'tr'):
                        cells = []
                        for tc in tr.findall(HP + 'tc'):
                            sub = []
                            for sl in tc.findall(HP + 'subList'): walk(sl, 0, sub)
                            cells.append(' / '.join(s.strip() for s in sub))
                        line = ' | '.join(c for c in cells if c)
                        if line: out.append(('  ' * depth) + '▦ ' + line)
                else:
                    for dt in obj.iter(HP + 'drawText'):
                        for sl in dt.findall(HP + 'subList'):
                            sub = []; walk(sl, 0, sub)
                            if sub: out.append(('  ' * depth) + '◇ ' + ' / '.join(s.strip() for s in sub))
for n in names:
    root = ET.fromstring(z.read(n)); out = []
    walk(root, 0, out)
    print('\n'.join(out))
