# 외부 도구·에셋

쓸 수 있는 것, 쓰는 법, 지킬 조건을 적는다. 라이선스는 바뀔 수 있으니 쓰기 전에 원문을 확인한다.

## 1. HWPX를 다루는 공개 도구

| 도구 | 하는 일 | 이 스킬에서의 자리 |
|---|---|---|
| rhwp (`@rhwp/core`, MIT) | HWP·HWPX를 SVG로 그리는 렌더러(WASM) | `tools/render.py`가 불러 쪽수·쪽 그림을 만든다. 꼬리 줄·쪽 채움 점검용 |
| pyhwpxlib | HWPX 만들기·고치기·변환, 구조 검증(`pyhwpxlib validate`), HWP → HWPX 변환, rhwp 미리보기 | 구조 검증 |
| python-hwpx(Apache-2.0, requirements.txt에 있음) | 순수 파이썬으로 HWPX 읽기·고치기·만들기, HWP(5.0) 열기 | `tools/hwp2hwpx.py`가 HWP 양식·예시를 HWPX로 바꿀 때 쓴다. 받은 문서를 더 깊이 고쳐야 할 때(글 채우기·줄 늘리기는 `tools/fill_form.py`로 한다) |
| hwpforge | HWPX 문서 모델, Markdown 연결, PDF 렌더러(Rust, 파이썬·명령줄·MCP) | Markdown 초안을 빠르게 HWPX로 옮길 때 후보 |
| 한글(한컴오피스) | 최종 확인 | 쪽수·쪽 시작·줄 나눔 확인은 한글에서 |

이 스킬의 엔진은 XML을 직접 짠다. 새 문서를 세밀하게 조판할 때는 엔진을, 받은 양식에 글을 채우고 표 줄을 늘릴 때는 `tools/fill_form.py`를, 예시 문서 모양을 따를 때는 `tools/like.py`를 쓴다. 양식의 서식 자체를 바꾸는 편집은 python-hwpx 같은 편집 도구가 맞다.

### 렌더러 준비

```bash
bash tools/setup_renderer.sh                          # @rhwp/core를 받아 tools/rhwp_www/에 넣고 playwright·chromium을 설치한다
python tools/setup_renderer.py                        # 윈도: 같은 일을 파이썬만으로(npm 없이). 끝에 견본을 그려 확인하고, 그리지 못하면 받은 파일을 지운다
python3 tools/render.py out/plan.hwpx out/render      # PNG=1이면 PNG도 만든다
```

렌더러는 그 컴퓨터에 깔린 글꼴로 글자 너비를 잰다. 맑은 고딕이 없는 컴퓨터에서는 줄 나눔이 한글과 조금 다르게 나온다.
한글과 줄 높이·글자 폭이 조금 다르므로 렌더러 결과는 초벌 확인으로만 쓴다. 잰 차이는 `refs/calibration.md`에 있다.
rhwp 파일은 저장소에 넣지 않는다(MIT 라이선스의 남의 코드라 각자 내려받는다).

#### 다른 쪽 그리기 명령(`GOSU_RENDER_CMD`)

크롬·playwright를 깔 수 없는 곳에서는 쪽 그림을 그리는 다른 명령을 환경 변수 `GOSU_RENDER_CMD`에 JSON 배열로 준다. 이 값이 있으면 `tools/render.py`는 크롬을 띄우지 않고 그 명령을 부른다.

```bash
GOSU_RENDER_CMD='["node", "render.mjs"]' python3 tools/render.py out/plan.hwpx out/render
GOSU_RENDER_CMD='{"cmd": ["app.exe", "render.js"], "env": {"ELECTRON_RUN_AS_NODE": "1"}}' python3 tools/render.py out/plan.hwpx out/render
```

- 렌더러를 특별한 환경 변수로 띄워야 하면 `{"cmd": [...], "env": {"이름": "값"}}` 꼴로 준다. `env`는 그 명령에만 더해진다. 예를 들어 앱의 Electron을 `ELECTRON_RUN_AS_NODE=1`로 Node처럼 돌리면, 브라우저 모드가 뜨지 못하는 격리 환경(샌드박스)에서도 쪽을 그릴 수 있다.

- `render.py`는 배열 뒤에 `<hwpx 경로> <출력 폴더>`를 붙여 셸 없이 실행한다(경로에 빈칸이 있어도 된다).
- 그 명령은 `pages N`을 한 줄 찍고(빈 줄은 넘긴다), 출력 폴더에 쪽마다 `r00.svg`, `r01.svg` …(0부터, 두 자리)를 쓴다. SVG만 쓰면 된다.
- `PNG=1`이면 PNG는 `render.py`가 resvg-py로 만든다. 글꼴은 그 컴퓨터에 깔린 것(맑은 고딕, Apple SD Gothic Neo, Noto Sans KR 등 렌더러가 적어 둔 대신할 글꼴)으로 그린다. 크롬 쪽처럼 한컴 전용 글꼴을 굵기별 Pretendard로 잇지는 않아 제목 글꼴이 덜 굵어 보일 수 있다. 글자 자리는 렌더러가 정하므로 줄 나눔·쪽 나눔은 같다. `RHWP_WWW` 폴더의 ttf·otf는 함께 불러온다(woff·woff2는 읽지 못한다).
- 값이 JSON 배열이나 위 꼴이 아니거나(`cmd`는 비지 않은 문자열 배열, `env`는 문자열→문자열), 명령이 실패하거나, 쪽 그림을 하나도 쓰지 않으면 `render.py`는 알리고 0이 아닌 값으로 끝난다. 이때 `autofit.py`·`toc.py`는 문서를 채움 없이 남기고 건너뛰었다고 알린다.

## 2. 삽화·그림

| 도구 | 쓰임 | 지킬 것 |
|---|---|---|
| 캔바(연결 도구) | 삽화 생성, 디자인 내보내기(PNG) | 생성 이미지의 이용 조건 확인, 결과 링크를 함께 전달 |
| 미리캔버스·망고보드 등 | 국내 양식·삽화 | 요금제별 상업적 이용·출처 표시 조건 확인 |
| 엔진 도형(`shapes.py`) | 화살·리본·말풍선·띠·원형 조각 | 한글에서 고칠 수 있는 개체로 남는다. 될 수 있으면 이것부터 |

삽화를 부탁할 때 적을 것: 대상(누가, 몇 명, 연령대), 장면, 분위기(문서 대상 독자에 맞게), 단순화 정도(픽토그램 / 간결한 삽화 / 세밀화), 배경(흰색 또는 투명), 가로세로 비율, 글자를 넣지 말 것.
구조도는 그림 한 장으로 만들지 않는다. 표로 틀을 짜고 칸 안에 삽화를 넣는다.

## 3. 글꼴

- 글꼴은 한글에 딸려 오는 것만 쓴다(`hwpx.HANGUL_FONTS`). 한글 문서는 글꼴을 파일에 담지 않으므로, 받는 PC에 없는 글꼴은 대체 글꼴(함초롬)로 바뀐다.
- 다른 글꼴이 필요하면 공공 글꼴을 쓰고 받는 쪽에도 설치를 안내한다: 공유마당 '안심글꼴', 공공누리 글꼴, Pretendard·Noto Sans KR·나눔글꼴(OFL).
- 글꼴 파일을 저장소나 스킬에 넣지 않는다.

## 4. 아이콘·사진·공공저작물

- 공공누리: 제1유형(출처 표시, 상업적 이용·변경 가능), 제2유형(+ 상업적 이용 금지), 제3유형(+ 변경 금지), 제4유형(+ 둘 다 금지). 계획서에 넣어 고쳐 쓰려면 제1유형이 안전하다. 출처는 '기관 이름, 누리집 주소' 꼴로 적는다.
- 공유마당(한국저작권위원회): 자유이용 저작물, 안심글꼴, 교육 분야 추천 이미지.
- 공개 아이콘 묶음(예: Tabler, Lucide, Material Symbols)은 각 라이선스 문서를 확인하고 PNG로 바꿔 `register_icons`에 등록한다.
- 학생 사진·작품은 보호자 동의를 받은 것만, 얼굴과 이름이 드러나지 않게.

## 5. 쓰지 않는 것

- 다른 기관 계획서의 문장·그림을 옮겨 오지 않는다. 구성과 표현의 경향만 참고한다.
- 출처를 확인할 수 없는 이미지, 상표·캐릭터가 들어간 그림.


## 그림 재료(2.0에서 더함)

| 재료 | 무엇에 쓰나 | 준비 | 라이선스 |
|---|---|---|---|
| resvg-py | `engine/art.py`가 만든 SVG를 PNG로 바꾼다(삽화, 표지 그림, 도넛·선 그래프, 마디 그림, 아이콘) | `pip install resvg-py` | MPL-2.0(resvg). 싣지 않고 의존으로 쓴다 |
| qrcode | `b.qr()`의 QR 코드 | `pip install qrcode` | BSD. 의존으로 쓴다 |
| Lucide 아이콘 | `b.ico('이름')`, `art.Art.icon()`. 2,506개를 `assets/lucide.json` 한 파일에 실었다(lucide-static 1.88.0) | 따로 없음 | ISC(일부는 Feather에서 온 MIT). `assets/LUCIDE-LICENSE.txt`를 함께 싣는다 |
| 내장 장면 삽화 | `art.Art.scene()` 8종, 표지 그림, 무늬 | 따로 없음 | 이 저장소의 MIT |

- 그림에는 글자를 넣지 않는다. 렌더러에 깔린 글꼴에 따라 모양이 달라지고, 한글에서 고칠 수 없기 때문이다.
- 칸 바탕으로 쓰는 그림은 흰 바탕 위에 올려 비침이 없게 만든다(한글 2022에서 반투명 화소가 검게 나오는 것을 확인했다). 글 위에 띄우는 그림과 줄 안 그림은 비침이 있어도 된다.
- 머리말에 띄운 그림은 모든 쪽에 되풀이된다. 한글은 그 자리를 머리말 영역에서 재므로 엔진이 왼쪽 여백과 머리말 위치만큼 빼서 놓는다(`Book.page_art`).

## 이미지 생성 도구 연결

문서에 그림 자리를 두고(`b.slot`, `cover(scene=)`, `hero(art=)`, `timeline(art=)`, `info(art=)`, `gallery`, `photo_story`), 바깥에서 만든 그림을 자리 이름으로 넣는다. 도구를 가리지 않지만, Canva 커넥터로는 사람 손 없이 끝까지 이어지는 것을 2026. 12. 6. 확인했다.

### 1) 문서의 그림 방향을 정한다

```python
b.art_direction('학급 독서 습관을 기르는 연구학교 운영 계획', audience='교원과 연구학교 심사위원',
                setting='밝은 한국 공립 초등학교 교실과 학교 도서관', mood='단정하고 차분한, 공문서에 어울리는')
b.cover('제목', ..., scene=('cover', ('scene', 'books'), '교실 한쪽 학급 문고 앞에서 아이들이 각자 고른 책을 읽는 아침 장면'))
```

- 그림 방향(주제, 읽는 사람, 배경, 분위기)과 프리셋의 그림체(`image_style`)와 팔레트 색 이름이 모든 주문 글에 똑같이 들어간다. 그래서 한 문서의 그림끼리 선 굵기·색·분위기가 맞는다.
- 그림 자리는 `(자리 이름, 대신할 그림, 주문 글)`로 준다. 주문 글은 그 자리의 내용(무엇을 하는 장면인지)을 한 문장으로 쓴다. '표지 그림', '삽화'처럼 비어 있는 말은 쓰지 않는다.
- 실적 사진 자리는 `kind='photo'`로 둔다(`gallery`, `photo_story`). 이 자리는 주문 글을 만들지 않는다. 수업·행사 실적은 기록이므로 학교가 찍은 사진만 넣고, 생성 그림을 실제 활동 사진처럼 쓰지 않는다.

### 2) 주문 글을 받는다

```bash
python3 tools/images.py prompts out.hwpx          # 사람이 읽는 꼴
python3 tools/images.py prompts out.hwpx --json   # 에이전트가 쓰는 꼴: name, aspect(Canva 비율 이름), canva_format, prompt, export_width
```

주문 글에는 다음이 들어간다: 장면(자리의 주문 글), 문서의 맥락(주제·독자), 배경, 그림체, 분위기, 팔레트 색 이름, 사람을 그릴 때의 기준(한국 초등학생과 교사, 얼굴을 크게 그리지 않음, 한 사람만 도드라지지 않음), 구도(자리 비율, 가운데 초점, 가장자리 잘림 허용), 피할 것(글자·숫자·간판·로고·워터마크·테두리·여러 칸 콜라주·상표·만화 캐릭터).

### 3) Canva 커넥터로 만들고 내려받는다(에이전트가 묻지 않고 한다)

1. 자리마다 `generate-image(prompt=주문 글, aspectRatio=aspect)` → `get-generate-image-job`을 성공할 때까지 부른다. 결과의 media id(`MA…`)를 모은다. 이 단계의 결과는 200px 미리 보기뿐이라 문서에 쓰지 않는다.
2. 그림 하나에 디자인 하나: `create-design(brief='참조 그림 한 장을 페이지에 여백 없이 꽉 채운다. 글자·장식·테두리를 넣지 않는다.', references=[media id], format=canva_format)` → `get-create-design-async-job`으로 design id(`D…`)를 받는다. 여러 장을 한 디자인에 묶으면 같은 그림이 여러 쪽에 되풀이되거나 차례가 바뀌는 일이 있었다(2026. 12. 견본 작업에서 두 번). 한 장짜리는 1쪽이 빈 쪽으로 나오고 그림이 2쪽에 들어가는 일이 있는데, `fetch`가 빈 쪽을 걸러 낸다.
3. `get-export-formats` → `export-design(format={type: png, width: export_width, lossless: true})` → 쪽마다 내려받기 주소가 나온다(`export-download.canva.com`, 몇 시간 뒤 만료).
4. `python3 tools/images.py fetch out.hwpx 자리 <주소…>`로 내려받아 빈 쪽을 거르고, 가장자리 단색 여백을 잘라 넣는다. 여러 자리를 한 번에 넣을 때는 `fetch out.hwpx --order 자리1,자리2,… <주소1> <주소2> …`.
5. 문서를 다시 만든다. `python3 tools/images.py check out.hwpx`로 해상도와 잘림을, 쪽 그림으로 그림체가 서로 맞는지를 본다. 맞지 않는 그림은 그 자리만 주문 글을 고쳐 다시 만든다.

- 같은 문서를 다시 만들 때는 `GOSU_IMAGES=<그림 폴더>`로 그림 폴더를 가리키면 된다.
- 셸에서 Canva 내려받기 주소에 바로 닿지 못하는 환경이면 주소를 사용자에게 주고 받은 파일을 `place`로 넣는다.
- Canva가 없거나 실패하면 대신할 그림(내장 삽화·아이콘 판)이 그대로 들어가고 문서는 완성된다. 무엇을 못 넣었는지 사용자에게 알린다.
- 생성 횟수 한도에 걸리면(잠시 기다리라는 응답) 이미 만든 그림을 먼저 넣고, 남은 자리는 대신할 그림으로 두거나 한도가 풀린 뒤 그 자리만 다시 만든다. 자리 수를 줄이는 것(사진 셋 → 둘)도 방법이다.

### 알아 둘 것

- 생성 그림의 이용 조건은 도구와 요금제마다 다르다. `templates/asset-ledger.md`에 도구 이름, 만든 날, 주문 글, Canva 링크를 적는다. 이 저장소의 견본 그림은 Canva AI로 만들었고 출처를 `samples/images/CREDITS.md`에 적었다.
- 사람이 나오는 그림은 인원·나이·차림이 내용과 맞는지 본다. 글자가 들어간 그림, 한 사람만 도드라진 그림은 다시 만든다.
- 그림 안에 글자를 넣지 않는다. 그림 위의 글은 한글의 글로 둔다(고칠 수 있게).
