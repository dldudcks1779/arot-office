# -*- coding: utf-8 -*-
"""그림 자리 관리: 외부 도구(Canva 같은 이미지 생성·디자인 도구, 사진)로 만든 그림을 문서의 그림 자리에 잇는다.

만드는 스크립트에서 b.slot('이름', 너비, 높이, brief='무슨 그림'), b.gallery(), b.photo_story(), b.cover(scene=('이름', 대신할 그림))로
자리를 만들면, 만들 때 <출력>.images.json에 자리 목록이 적힌다. images 폴더에 자리 이름의 그림이 있으면 그 그림이 들어가고,
없으면 대신할 그림(내장 삽화)이 들어간다. b.art_direction(...)으로 문서 전체의 그림 방향(주제·배경·분위기·그림체)을 정해 두면
모든 주문 글에 같이 들어가 그림끼리 결이 맞는다.

    python3 tools/images.py list    out.hwpx                     # 자리와 상태
    python3 tools/images.py prompts out.hwpx [--json] [--all]    # 빈 삽화 자리마다 생성 도구에 줄 주문 글과 비율(Canva 비율 이름 포함)
    python3 tools/images.py fetch   out.hwpx 자리이름 URL [URL…]  # 내려받아 빈 쪽을 거르고 가장자리 여백을 잘라 자리에 넣는다
    python3 tools/images.py fetch   out.hwpx --map urls.json      # {"자리이름": "URL" | ["URL", …], …} 한 번에
    python3 tools/images.py fetch   out.hwpx --order 이름1,이름2 URL1 URL2 …   # 한 디자인의 여러 쪽(빈 쪽은 빼고 차례대로)
    python3 tools/images.py place   out.hwpx 자리이름 받은그림.png  # 가진 파일을 자리에 넣는다
    python3 tools/images.py check   out.hwpx                     # 넣은 그림의 해상도와 잘리는 정도
그다음 문서를 다시 지으면(같은 스크립트를 다시 돌리면) 그림이 들어간다.

Canva로 만드는 순서(에이전트가 Canva 커넥터 도구를 부른다. refs/external-tools.md 3절)
  1. prompts의 주문 글과 aspect로 generate-image → get-generate-image-job(성공하면 media id)
  2. create-design(brief='한 장짜리 그림 페이지. 참조 그림 하나를 여백 없이 페이지 전체에 꽉 채운다. 글자를 넣지 않는다.',
     references=[media id], format=prompts의 canva_format) → get-create-design-async-job(design id)
  3. get-export-formats → export-design(type png, width 2400 안팎, lossless) → 내려받기 URL
  4. images.py fetch out.hwpx 자리이름 <URL> (내보낸 쪽이 여러 장이면 URL을 모두 준다: 빈 쪽은 알아서 거른다)

사진 자리(kind='photo': 수업·행사 실적 사진)는 주문 글을 만들지 않는다. 학교가 찍은 사진만 place로 넣는다.
생성 그림을 실제 활동 사진처럼 쓰지 않는다(보고서의 실적은 기록이다).
"""
import sys, os, json, shutil, re, tempfile, urllib.request
import utf8io      # 윈도 기본 코드 페이지(cp949)에서도 다른 도구와 UTF-8로 주고받게

CANVA_RATIOS = [('SQUARE_1_1', 1.0), ('LANDSCAPE_16_9', 16 / 9), ('LANDSCAPE_5_4', 5 / 4), ('LANDSCAPE_4_3', 4 / 3), ('LANDSCAPE_3_2', 3 / 2),
                ('LANDSCAPE_2_1', 2.0), ('PORTRAIT_9_16', 9 / 16), ('PORTRAIT_4_5', 4 / 5), ('PORTRAIT_3_4', 3 / 4), ('PORTRAIT_2_3', 2 / 3),
                ('PORTRAIT_1_2', 0.5)]
# 디자인(내보내기용 쪽) 형식: 그림 비율에 가까운 Canva 형식 이름
CANVA_FORMATS = {'SQUARE_1_1': 'Instagram Post (Square)', 'LANDSCAPE_16_9': 'Presentation (16:9)', 'LANDSCAPE_4_3': 'Presentation (4:3)',
                 'LANDSCAPE_3_2': 'Postcard (Landscape)', 'LANDSCAPE_5_4': 'Presentation (4:3)', 'LANDSCAPE_2_1': 'Presentation (16:9)',
                 'PORTRAIT_3_4': 'Poster (Portrait - 18 × 24 in)', 'PORTRAIT_4_5': 'Instagram Post (Portrait)', 'PORTRAIT_2_3': 'Poster (Portrait - 24 × 36 in)',
                 'PORTRAIT_9_16': 'Instagram Story', 'PORTRAIT_1_2': 'Instagram Story'}

# 색 이름(주문 글용): 팔레트의 HEX를 가장 가까운 이름으로 바꾼다
NAMED = [('deep navy', '1F3A5F'), ('navy', '274B7A'), ('slate blue', '4A6B8A'), ('sky blue', '8DB8D9'), ('teal', '0B5C6B'), ('soft teal', '5E9EA0'),
         ('sage green', '8AA88A'), ('forest green', '1E7A5A'), ('olive', '7A7A3A'), ('mustard yellow', 'D4A72C'), ('warm orange', 'D9822B'),
         ('terracotta', 'B5573B'), ('brick red', '8A3B2E'), ('dusty pink', 'D9A3A3'), ('plum', '6B4A7A'), ('charcoal', '333333'), ('warm gray', '8C857B'),
         ('cool gray', '9AA3AD'), ('cream', 'F3EBDD'), ('ivory', 'FAF7F0')]


def hex_name(h):
    h = h.lstrip('#')
    r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    best = min(NAMED, key=lambda kv: sum((int(kv[1][i:i + 2], 16) - c) ** 2 for i, c in zip((0, 2, 4), (r, g, b))))
    return best[0]


def load(out):
    p = out + '.images.json'
    if not os.path.exists(p):
        sys.exit('그림 자리 목록이 없습니다: ' + p + ' (문서에 그림 자리가 없거나 아직 만들지 않았습니다)')
    return json.load(open(p, encoding='utf8'))


def ratio_of(s):
    w, h = s['w_mm'], s['h_mm']
    import math
    return min(CANVA_RATIOS, key=lambda kv: abs(math.log((w / h) / kv[1])))[0]


def order(s, m):
    """한 자리의 주문 글. 문서의 그림 방향 + 자리의 주문 + 비율 + 지킬 것."""
    D = m.get('direction') or {}
    pal = ', '.join(dict.fromkeys(hex_name(c) for c in (m.get('palette') or [])[:3]))
    medium = D.get('medium') or s.get('style') or m.get('style', '')
    w, h = s['w_mm'], s['h_mm']
    shape = 'wide landscape' if w > h * 1.15 else ('tall portrait' if h > w * 1.15 else 'near-square')
    parts = [f'Subject: {(s["brief"] or s["name"]).rstrip(". ")}.']
    ctx = ' '.join(str(D.get(k, '')) for k in ('topic', 'setting', 'audience'))
    school = any(k in ctx for k in ('학교', '초등', '중학', '고등학', '학생', '교실', '교원', '학부모', 'school', 'student'))      # 학교 문서인지(사람·옷차림 안내가 달라진다)
    if D.get('topic'):
        parts.append(f'Context: an illustration for a Korean {"school" if school else "public"} document about {D["topic"]}'
                     + (f', read by {D["audience"]}' if D.get('audience') else '') + '.')
    if D.get('setting'):
        parts.append(f'Setting: {D["setting"]}.')
    parts.append(f'Style: {medium}.' + (f' Mood: {D["mood"]}.' if D.get('mood') else ''))
    if pal:
        parts.append(f'Color palette limited to {pal} with plenty of white or off-white; no neon, no heavy gradients.')
    if D.get('people', True) and school:
        parts.append('People, if any: Korean elementary school students and teachers, natural and modest, small in the frame or seen from the side or back, '
                     'no close-up faces, nobody singled out. Students wear everyday casual clothes (Korean public elementary schools have no uniforms): '
                     'sweaters, hoodies, t-shirts, jeans; no school uniforms, ties, blazers, sailor collars or pleated uniform skirts. '
                     'Nobody holds a phone or tablet unless the subject asks for it.')
    elif D.get('people', True):
        parts.append('People, if any: Korean adults fitting the setting (for example young workers, staff, residents), natural and modest, '
                     'small in the frame or seen from the side or back, no close-up faces, nobody singled out. Everyday or work clothes that suit the place '
                     '(work jackets, safety vests only where the setting needs them); no suits and ties unless the subject asks. '
                     'Nobody holds a phone or tablet unless the subject asks for it.')
    else:
        parts.append('No people; show objects and spaces only.')
    parts.append(f'Composition: {shape} ({w:g}:{h:g}), one clear focal point near the center, calm empty margins so edges can be cropped, '
                 'pure white background that blends into the paper (no gray floor panel), '
                 'consistent line weight and lighting with the other illustrations in the same document.')
    avoid = ('any text, letters, numbers, signage, logos, watermarks, frames, borders, collage panels, brand products, cartoon characters, '
             + ('school uniforms, ' if school else '') + 'smartphones, adults standing with crossed arms, '
             + ('Japanese-style classrooms or sliding doors, ' if school else 'Japanese-style interiors, ') + 'colored floor shadows or blobs under the scene')
    if D.get('avoid'):
        avoid += ', ' + D['avoid']
    parts.append(f'Avoid: {avoid}.')
    return ' '.join(parts)


def _open(p):
    from PIL import Image
    try:
        return Image.open(p).convert('RGB')
    except Exception:
        head = open(p, 'rb').read(200)
        sys.exit(f'그림 파일이 아닙니다: {p}' + (' (내려받기 주소가 만료되었을 수 있습니다. Canva에서 다시 내보내세요)' if b'<' in head[:20] else ''))


def _pick_and_trim(paths):
    """여러 쪽 가운데 그림이 있는 쪽을 고르고(빈 쪽 거르기), 가장자리의 단색 여백을 잘라 낸다."""
    from PIL import Image, ImageStat, ImageChops
    best, score = None, -1.0
    for p in paths:
        im = _open(p)
        st = ImageStat.Stat(im.resize((200, int(200 * im.height / im.width) or 1)))
        sd = sum(st.stddev) / 3.0
        if sd > score:
            best, score = im, sd
    if best is None or score < 3.0:
        sys.exit('내려받은 그림이 모두 빈 쪽입니다. 디자인의 다른 쪽을 내보내세요.')
    bg = Image.new('RGB', best.size, best.getpixel((2, 2)))
    diff = ImageChops.difference(best, bg).convert('L').point(lambda v: 255 if v > 14 else 0)
    box = diff.getbbox()
    if box and (box[2] - box[0]) > best.width * 0.5 and (box[3] - box[1]) > best.height * 0.5:
        best = best.crop(box)
    return best


def _download(url, dst):
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'hangeul-gosu'})
        with urllib.request.urlopen(req, timeout=60) as r, open(dst, 'wb') as f:
            shutil.copyfileobj(r, f)
    except Exception as e:
        if not shutil.which('curl'):
            sys.exit(f'내려받지 못했습니다({e.__class__.__name__}): {url[:80]}… 주소가 만료되었거나 이 환경에서 그 주소에 닿지 못합니다. 파일을 받아 place로 넣으세요.')
        r = utf8io.run(['curl', '-sSL', '--fail', '-o', dst, url])
        if r.returncode:
            sys.exit('내려받지 못했습니다: ' + url[:80] + '… 주소가 만료되었거나(Canva 내보내기 주소는 몇 시간 뒤 만료) 닿지 못합니다. 다시 내보내거나 파일을 받아 place로 넣으세요.')


def place(m, slots, name, src_img, generated=False):
    s = next((x for x in slots if x['name'] == name), None)
    if not s:
        sys.exit(f'그림 자리 "{name}"이 없습니다: ' + ', '.join(x['name'] for x in slots))
    if generated and s.get('kind') == 'photo' and '--photo-ok' not in sys.argv:
        sys.exit(f'"{name}"은 실적 사진 자리(kind=photo)입니다. 생성 그림을 실제 활동 사진처럼 넣지 않습니다. '
                 '학교가 찍은 사진이면 place로 넣고, 정말 생성 그림을 넣을 까닭이 있으면 --photo-ok를 붙이세요.')
    os.makedirs(m['image_dir'], exist_ok=True)
    from PIL import Image, ImageOps
    if isinstance(src_img, str):
        im = ImageOps.exif_transpose(_open_any(src_img))      # 휴대전화 사진의 방향을 바로잡고, 다시 저장해 위치 정보(EXIF)를 지운다
    else:
        im = src_img
    im = im.convert('RGB')
    need = s['min_px']
    cap = int(max(need[0], 400) * 1.6)      # 쓸 크기의 1.6배까지만 남겨 파일을 가볍게
    if im.width > cap:
        im = im.resize((cap, int(im.height * cap / im.width)), Image.LANCZOS)
    for e in ('.png', '.jpg', '.jpeg', '.webp'):      # 원본을 읽어 둔 뒤에 옛 파일을 지운다(같은 파일을 다시 넣어도 사라지지 않게)
        old = os.path.join(m['image_dir'], name + e)
        if os.path.exists(old):
            os.remove(old)
    dst = os.path.join(m['image_dir'], name + '.jpg')
    im.save(dst, quality=90)
    warn = '' if (im.width >= need[0] * 0.9 and im.height >= need[1] * 0.9) else f'  △ 해상도가 낮습니다({im.width}×{im.height}px, 권장 {need[0]}×{need[1]}px 이상)'
    sw, sh = s['w_mm'], s['h_mm']
    cut = 1.0 - min((im.width / im.height) / (sw / sh), (sw / sh) / (im.width / im.height))
    if cut > 0.25:
        warn += f'  △ 자리 비율과 달라 {cut * 100:.0f}%가 잘립니다'
    print(f'넣음: {dst} ({im.width}×{im.height}px){warn}')


def _open_any(p):
    from PIL import Image
    try:
        im = Image.open(p)
        im.load()
        return im
    except Exception:
        sys.exit(f'그림 파일을 열지 못했습니다: {p}')


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    cmd, out = sys.argv[1], sys.argv[2]
    m = load(out)
    slots = m['slots']
    if cmd == 'list':
        empty = [s for s in slots if s['status'] != 'filled']
        print(f'그림 자리 {len(slots)}개 가운데 빈 자리 {len(empty)}개. 그림 폴더: {m["image_dir"]}')
        for s in slots:
            mark = '■' if s['status'] == 'filled' else '□'
            kind = '사진' if s.get('kind') == 'photo' else '삽화'
            print(f'{mark} {s["name"]}  {s["w_mm"]:g}×{s["h_mm"]:g}mm  {kind}  {s["brief"][:60]}')
    elif cmd == 'prompts':
        allp = '--all' in sys.argv
        rows = []
        for s in slots:
            if s.get('kind') == 'photo':
                continue
            if s['status'] == 'filled' and not allp:
                continue
            a = ratio_of(s)
            rows.append({'name': s['name'], 'aspect': a, 'canva_format': CANVA_FORMATS[a], 'prompt': order(s, m), 'w_mm': s['w_mm'], 'h_mm': s['h_mm'],
                         'min_px': s['min_px'], 'export_width': max(1600, int(s['min_px'][0] * 1.4))})
        photos = [s['name'] for s in slots if s.get('kind') == 'photo' and s['status'] != 'filled']
        if '--json' in sys.argv:
            print(json.dumps({'items': rows, 'photo_slots': photos}, ensure_ascii=False, indent=1))
            return
        if not m.get('direction'):
            print('△ 문서의 그림 방향(b.art_direction)이 없습니다. 주제·배경·분위기를 정해 두면 그림끼리 결이 맞습니다.\n')
        for r in rows:
            print(f'■ {r["name"]}  {r["w_mm"]:g}×{r["h_mm"]:g}mm  비율 {r["aspect"]}  디자인 형식 "{r["canva_format"]}"  내보낼 너비 {r["export_width"]}px')
            print('  ' + r['prompt'] + '\n')
        if photos:
            print('사진 자리(실제 사진을 넣는다): ' + ', '.join(photos))
        if not rows and not photos:
            print('빈 삽화 자리가 없습니다(--all이면 채운 자리도 보입니다).')
    elif cmd == 'fetch':
        if '--order' in sys.argv:      # 한 디자인에 여러 그림을 쪽마다 하나씩 넣어 내보낸 경우: 빈 쪽을 빼고 차례대로 자리에 넣는다
            k = sys.argv.index('--order')
            names = sys.argv[k + 1].split(',')
            urls = [x for x in sys.argv[3:] if x not in ('--order', sys.argv[k + 1]) and not x.startswith('--')]
            tmp = tempfile.mkdtemp(prefix='gosu-img-')
            pages = []
            for i, u in enumerate(urls):
                f = u if os.path.exists(u) else os.path.join(tmp, f'{i}.png')
                if f != u:
                    _download(u, f)
                pages.append(f)
            from PIL import Image, ImageStat
            full = [f for f in pages if sum(ImageStat.Stat(Image.open(f).convert('RGB').resize((120, 90))).stddev) / 3 >= 3.0]
            if len(full) != len(names):
                sys.exit(f'그림이 든 쪽 {len(full)}장, 자리 {len(names)}개: 수가 맞지 않습니다. 쪽을 하나씩 확인해 fetch로 넣으세요.')
            for name, f in zip(names, full):
                place(m, slots, name, _pick_and_trim([f]), generated=True)
            print('→ 문서를 다시 지으면 그림이 들어갑니다.')
            return
        if '--map' in sys.argv:
            mp = json.load(open(sys.argv[sys.argv.index('--map') + 1], encoding='utf8'))
            jobs = [(k, v if isinstance(v, list) else [v]) for k, v in mp.items()]
        else:
            jobs = [(sys.argv[3], [x for x in sys.argv[4:] if not x.startswith('--')])]
        for name, urls in jobs:
            tmp = tempfile.mkdtemp(prefix='gosu-img-')
            files = []
            for i, u in enumerate(urls):
                if os.path.exists(u):
                    files.append(u)
                    continue
                f = os.path.join(tmp, f'{i}.png')
                _download(u, f)
                files.append(f)
            place(m, slots, name, _pick_and_trim(files), generated=True)
        print('→ 문서를 다시 지으면 그림이 들어갑니다.')
    elif cmd == 'place':
        place(m, slots, sys.argv[3], sys.argv[4])
        print('→ 문서를 다시 지으면 그림이 들어갑니다.')
    elif cmd == 'check':
        from PIL import Image
        bad = 0
        for s in slots:
            f = next((os.path.join(m['image_dir'], s['name'] + e) for e in ('.png', '.jpg', '.jpeg', '.webp')
                      if os.path.exists(os.path.join(m['image_dir'], s['name'] + e))), None)
            if not f:
                continue
            im = Image.open(f)
            need = s['min_px']
            low = im.width < need[0] * 0.9 or im.height < need[1] * 0.9
            cut = 1.0 - min((im.width / im.height) / (s['w_mm'] / s['h_mm']), (s['w_mm'] / s['h_mm']) / (im.width / im.height))
            msg = []
            if low:
                msg.append(f'해상도 낮음 {im.width}×{im.height}px(권장 {need[0]}×{need[1]})')
            if cut > 0.25:
                msg.append(f'{cut * 100:.0f}% 잘림')
            bad += bool(msg)
            print(('△ ' if msg else '○ ') + s['name'] + ('  ' + ', '.join(msg) if msg else ''))
        print(f'그림 점검: 알릴 것 {bad}개')
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    utf8io.stdio()
    main()
