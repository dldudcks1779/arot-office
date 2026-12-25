# -*- coding: utf-8 -*-
"""주제 색 견본(정제형, 2쪽): engine/gosu.py의 THEMES 32가지를 무리별로 늘어놓는다.
칸의 색은 엔진이 실제로 쓰는 색(흰 글자 대비 4.6 이상으로 맞춘 색)이고, 칸의 글은 색 번호다.
Book(theme='이름')으로 고르고, 표 머리·옅은 바탕·선·그래프 색은 주색에서 엔진이 끌어낸다.

python3 samples/make_themes.py out/themes.hwpx"""
import sys, os
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'engine'))
from gosu import Book, THEMES, THEME_INFO, apply_theme, load_preset
from hwpx import Cell
from art import ink_on, tint

out = sys.argv[1] if len(sys.argv) > 1 else 'out/themes.hwpx'
b = Book(preset='refined', theme='graphite-mint', running_head='한글 고수 주제 색 견본', overrides={'section': 'plain'},      # 색 견본표: 절 제목을 가는 선으로 줄여 색 칸에 자리를 준다
         fit_state=os.path.join(HERE, 'themes.fit.json'), tight_state=os.path.join(HERE, 'themes.tight.json'))
d = b.D
groups = []
for name, (g, ko, use) in THEME_INFO.items():
    if not groups or groups[-1][0] != g:
        groups.append((g, []))
    groups[-1][1].append(name)
lede = {'단정': '계획서·공문·기관 보고서처럼 격식을 지켜야 하는 문서',
        '세련': '결과 보고서·정책 보고서·제안서처럼 편집 디자인이 돋보여야 하는 문서',
        '2026 흐름': '팬톤·핀터레스트가 꼽은 2025~2026년 색을 문서에 맞게',
        '젊은': '학생·청년 대상 안내, 소식지, 행사처럼 밝고 산뜻해야 하는 문서',
        '따뜻·자연': '계절 행사, 생태·환경, 마을 공동체 문서',
        '한국의 색': '단청·오방색·먹과 인주·청자에서 고른 색'}


def rows_for(names):
    rows = []
    for nm in names:
        g, ko, use = THEME_INFO[nm]
        pal = apply_theme(load_preset('refined'), nm)['palette']
        cells = [Cell(f'{nm}↵{{s:6A6A6A:{ko}}}', align='LEFT', va='CENTER', size=8.6, bold=True, color='#1E1E1E', line=125, margin=(1.6, 1.0, 0.6, 0.6),
                      bfid=d.bf(b=('SOLID', 0.12, '#C8C8C8')))]
        for c in pal:
            cells.append(Cell(c, align='CENTER', va='CENTER', size=7.6, bold=True, color=ink_on(c), bfid=d.bf(fill=c, r=('SOLID', 0.8, '#FFFFFF'),
                                                                                                            b=('SOLID', 0.8, '#FFFFFF')), margin=(0.4, 0.4, 0, 0)))
        cells.append(Cell(use, align='LEFT', va='CENTER', size=8.4, color='#333333', line=125, margin=(2.0, 1.0, 0.6, 0.6),
                          bfid=d.bf(fill=tint(pal[0], 0.92), b=('SOLID', 0.8, '#FFFFFF'))))
        rows.append(cells)
    return rows


W = b.W
cw = [44.0, 17.0, 17.0, 17.0, 17.0, round(W - 44.0 - 68.0, 2)]
page = 1
b.page(1)
b.chapter('01', '주제 색 32가지', lede='네 색은 과제·영역 색이다. 첫째가 주색(제목·표 머리), 둘째가 강조색(핵심 숫자), 셋째·넷째가 과제 색이다.')
for gi, (g, names) in enumerate(groups):
    if g == '젊은':
        page += 1
        b.page(page)
        b.chapter('02', '주제 색 32가지(이어서)', lede='Book(theme=\'이름\')으로 고른다. 두 색만 주면 셋째·넷째는 엔진이 만든다: Book(theme=(\'#주색\', \'#강조색\')).')
    b.section(gi + 1, f'{g}  {{s:6A6A6A:{lede[g]}}}')
    t = d.table(cw, rows_for(names), heights=[11.0 if page == 1 else 10.6] * len(names), grid=False)
    b._obj(t, prev=0.6, nxt=1.6)
b.section(len(groups) + 1, '주색 하나에서 끌어내는 색  {s:6A6A6A:cool-persimmon의 예}')
T = apply_theme(load_preset('refined'), 'cool-persimmon')['color']
keys = [('accent', '주색: 제목·장 번호'), ('ink', '짙은 주색: 본문 강조'), ('accent2', '중간: 이름표'), ('line', '선: 표 선·구분선'), ('head_fill', '표 머리 바탕'),
        ('tint', '옅은 바탕: 상자·줄무늬')]
cells = []
for k, lab in keys:
    c = T[k]
    cells.append(Cell(f'{lab}↵{c}', align='CENTER', va='CENTER', size=8.0, bold=True, color=ink_on(c), line=130, bfid=d.bf(fill=c, r=('SOLID', 0.8, '#FFFFFF')),
                      margin=(0.6, 0.6, 0.4, 0.4)))
b._obj(d.table([round(W / 6, 2)] * 5 + [round(W - 5 * round(W / 6, 2), 2)], [cells], heights=[14.0], grid=False), prev=0.6, nxt=1.0)
b.save(out)
print('saved', out)
