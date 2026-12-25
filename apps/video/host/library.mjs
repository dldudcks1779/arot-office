/**
 * The app's own transitions and filters, as the editing kit's library lists
 * them. The kit takes its library from its maker's site, which the app does
 * not connect to; these stand in its place. The build puts them into the kit's
 * index (vendor/video-kit/bundle.mjs) with their pictures (`../library/`), and
 * the AI's edits name them by the same short names (film-ops.mjs).
 *
 * A transition is a fade of the timeline's, or two shots moving at once: the
 * keyframes the next shot comes in by, and those the last one goes out by. A
 * filter is a color grade: a channel mix, a saturation, and tone curves whose
 * values (0 to 1) stand at even steps from black to white.
 * Names: the languages of the kit's page.
 */
import { TITLE_GROUPS, titleEntries } from './titles.mjs'

const names = (en, ko, ja, zh, es) => ({ en, ko, ja, 'zh-CN': zh, es })

const SMOOTH = 'cubic-bezier(0.65, 0, 0.35, 1)'
const MOVE_SECONDS = 0.6

/** the direction a thing goes in: its words, and one step that way in the picture's width and height */
const WAYS = {
  left: { step: [-1, 0], word: names('left', '왼쪽으로', '左へ', '向左', 'a la izquierda') },
  right: { step: [1, 0], word: names('right', '오른쪽으로', '右へ', '向右', 'a la derecha') },
  up: { step: [0, -1], word: names('up', '위로', '上へ', '向上', 'hacia arriba') },
  down: { step: [0, 1], word: names('down', '아래로', '下へ', '向下', 'hacia abajo') },
}
/** what is hidden of the next shot as a wipe going that way begins: insets from the top, right, bottom, left */
const HIDDEN_AT_FIRST = {
  left: '0 0 0 100%',
  right: '0 100% 0 0',
  up: '100% 0 0 0',
  down: '0 0 100% 0',
}
const place = ([x, y]) => `translate: ${x * 100}vw ${y * 100}vh`
const ORDER = { en: 'after', es: 'after' }
const directed = (what, way) =>
  Object.fromEntries(
    Object.entries(what).map(([lang, word]) => [
      lang,
      ORDER[lang] ? `${word} ${WAYS[way].word[lang]}` : `${WAYS[way].word[lang]} ${word}`,
    ]),
  )
const everyWay = (slug, what, half) =>
  Object.keys(WAYS).map((way) => ({
    slug: `${slug}-${way}`,
    name: directed(what, way),
    ...half(way, WAYS[way].step),
  }))

const MOVES = [
  {
    group: 'slide',
    moves: [
      ...everyWay('push', names('Push', '밀기', 'プッシュ', '推', 'Empujar'), (_way, [x, y]) => ({
        in: `from { ${place([-x, -y])} } to { translate: 0 0 }`,
        out: `from { translate: 0 0 } to { ${place([x, y])} }`,
      })),
      ...everyWay('cover', names('Cover', '덮기', 'カバー', '覆盖', 'Cubrir'), (_way, [x, y]) => ({
        in: `from { ${place([-x, -y])} } to { translate: 0 0 }`,
      })),
    ],
  },
  {
    group: 'shape',
    moves: [
      ...everyWay('wipe', names('Wipe', '닦아내기', 'ワイプ', '擦除', 'Barrido'), (way) => ({
        in: `from { clip-path: inset(${HIDDEN_AT_FIRST[way]}) } to { clip-path: inset(0 0 0 0) }`,
      })),
      {
        slug: 'circle',
        name: names('Circle', '원형', '円形', '圆形', 'Círculo'),
        in: 'from { clip-path: circle(0% at 50% 50%) } to { clip-path: circle(75% at 50% 50%) }',
      },
      {
        slug: 'diamond',
        name: names('Diamond', '마름모', 'ひし形', '菱形', 'Rombo'),
        in: 'from { clip-path: polygon(50% 50%, 50% 50%, 50% 50%, 50% 50%) } to { clip-path: polygon(50% -50%, 150% 50%, 50% 150%, -50% 50%) }',
      },
      {
        slug: 'doors',
        name: names('Doors', '양쪽으로 열기', 'ドア', '开门', 'Puertas'),
        in: 'from { clip-path: inset(0 50% 0 50%) } to { clip-path: inset(0 0% 0 0%) }',
      },
    ],
  },
  {
    group: 'zoom',
    moves: [
      {
        slug: 'zoom-in',
        name: names('Zoom in', '확대', 'ズームイン', '放大', 'Acercar'),
        in: 'from { opacity: 0 } to { opacity: 1 }',
        out: 'from { scale: 1 } to { scale: 1.6 }',
      },
      {
        slug: 'zoom-out',
        name: names('Zoom out', '축소', 'ズームアウト', '缩小', 'Alejar'),
        in: 'from { opacity: 0; scale: 1.6 } to { opacity: 1; scale: 1 }',
      },
    ],
  },
]

const FADES = [
  {
    slug: 'dissolve',
    kind: 'dissolve',
    name: names('Cross dissolve', '겹쳐 바꾸기', 'ディゾルブ', '叠化', 'Fundido cruzado'),
  },
  {
    slug: 'dip-black',
    kind: 'dip-black',
    name: names('Through black', '검은 화면 거치기', '黒を挟む', '经黑场', 'Pasar por negro'),
  },
  {
    slug: 'dip-white',
    kind: 'dip-white',
    name: names('Through white', '흰 화면 거치기', '白を挟む', '经白场', 'Pasar por blanco'),
  },
]

/** Every transition by the short name an AI uses. `planned`: the kit's word for how its clips are laid. */
export const TRANSITIONS = [
  ...FADES.map(({ slug, kind, name }) => ({ slug, group: 'fade', name, planned: kind })),
  ...MOVES.flatMap(({ group, moves }) =>
    moves.map(({ slug, name, in: into, out }) => {
      const half = (edge, body) => ({
        name: `motion-cut-${edge}-${slug}`,
        body,
        secs: MOVE_SECONDS,
        ease: SMOOTH,
      })
      return {
        slug,
        group,
        name,
        planned: 'move',
        move: { in: half('in', into), ...(out ? { out: half('out', out) } : {}) },
      }
    }),
  ),
]

/** Every filter by its short name. */
export const FILTERS = [
  {
    slug: 'vivid',
    group: 'basic',
    name: names('Vivid', '선명하게', '鮮やか', '鲜艳', 'Vívido'),
    grade: { sat: 1.3, all: [0, 0.22, 0.5, 0.79, 1] },
  },
  {
    slug: 'clear',
    group: 'basic',
    name: names('Clear', '맑게', 'クリア', '清透', 'Claro'),
    grade: { sat: 1.08, all: [0, 0.3, 0.57, 0.81, 1], b: [0, 0.26, 0.52, 0.77, 1] },
  },
  {
    slug: 'soft',
    group: 'basic',
    name: names('Soft', '부드럽게', 'ソフト', '柔和', 'Suave'),
    grade: { sat: 0.92, all: [0.04, 0.29, 0.53, 0.76, 0.97] },
  },
  {
    slug: 'warm',
    group: 'basic',
    name: names('Warm', '따뜻하게', '暖かい', '暖色', 'Cálido'),
    grade: { r: [0, 0.28, 0.54, 0.79, 1], b: [0, 0.22, 0.45, 0.7, 0.93] },
  },
  {
    slug: 'cool',
    group: 'basic',
    name: names('Cool', '차갑게', '冷たい', '冷色', 'Frío'),
    grade: { r: [0, 0.22, 0.46, 0.71, 0.95], b: [0, 0.28, 0.55, 0.8, 1] },
  },
  {
    slug: 'film',
    group: 'film',
    name: names('Film', '필름', 'フィルム', '胶片', 'Película'),
    grade: {
      sat: 0.9,
      all: [0.05, 0.25, 0.52, 0.77, 0.96],
      r: [0, 0.27, 0.54, 0.79, 1],
      b: [0.03, 0.25, 0.47, 0.7, 0.92],
    },
  },
  {
    slug: 'faded',
    group: 'film',
    name: names('Faded', '빛바랜 사진', '色あせ', '褪色', 'Desvaído'),
    grade: { sat: 0.72, all: [0.1, 0.31, 0.53, 0.74, 0.92] },
  },
  {
    slug: 'cinema',
    group: 'film',
    name: names('Cinema', '영화', 'シネマ', '电影', 'Cine'),
    grade: { sat: 0.85, all: [0, 0.18, 0.44, 0.75, 0.98], b: [0.03, 0.28, 0.5, 0.72, 0.94] },
  },
  {
    slug: 'teal-orange',
    group: 'film',
    name: names(
      'Teal and orange',
      '청록과 주황',
      'ティール&オレンジ',
      '青橙',
      'Turquesa y naranja',
    ),
    grade: { sat: 1.1, r: [0, 0.2, 0.5, 0.82, 1], b: [0.07, 0.33, 0.5, 0.67, 0.87] },
  },
  {
    slug: 'vintage',
    group: 'film',
    name: names('Vintage', '옛날 사진', 'ビンテージ', '复古', 'Antiguo'),
    grade: {
      mix: [0.7, 0.26, 0.07, 0.01, 0.16, 0.74, 0.07, 0.01, 0.13, 0.25, 0.56, 0],
      all: [0.06, 0.28, 0.53, 0.76, 0.95],
    },
  },
  {
    slug: 'mono',
    group: 'mono',
    name: names('Black and white', '흑백', 'モノクロ', '黑白', 'Blanco y negro'),
    grade: { sat: 0 },
  },
  {
    slug: 'mono-strong',
    group: 'mono',
    name: names(
      'Strong black and white',
      '진한 흑백',
      '濃いモノクロ',
      '高对比黑白',
      'Negro intenso',
    ),
    grade: { sat: 0, all: [0, 0.14, 0.5, 0.86, 1] },
  },
  {
    slug: 'sepia',
    group: 'mono',
    name: names('Sepia', '갈색 사진', 'セピア', '棕褐色', 'Sepia'),
    grade: { mix: [0.393, 0.769, 0.189, 0, 0.349, 0.686, 0.168, 0, 0.272, 0.534, 0.131, 0] },
  },
  {
    slug: 'sunset',
    group: 'mood',
    name: names('Sunset', '노을', '夕焼け', '日落', 'Atardecer'),
    grade: { sat: 1.12, r: [0.03, 0.34, 0.62, 0.85, 1], b: [0.04, 0.2, 0.4, 0.62, 0.85] },
  },
  {
    slug: 'night',
    group: 'mood',
    name: names('Night', '밤', '夜', '夜晚', 'Noche'),
    grade: {
      sat: 0.7,
      r: [0, 0.12, 0.3, 0.5, 0.7],
      g: [0, 0.15, 0.36, 0.58, 0.8],
      b: [0.04, 0.26, 0.52, 0.76, 0.95],
    },
  },
  {
    slug: 'forest',
    group: 'mood',
    name: names('Forest', '숲', '森', '森林', 'Bosque'),
    grade: { sat: 0.92, r: [0, 0.21, 0.45, 0.71, 0.95], g: [0.02, 0.27, 0.53, 0.78, 1] },
  },
]

const GROUPS = {
  text: TITLE_GROUPS,
  transition: [
    { id: 'fade', name: names('Fade', '서서히', 'フェード', '淡化', 'Fundido') },
    { id: 'slide', name: names('Slide', '움직이기', 'スライド', '滑动', 'Deslizar') },
    { id: 'shape', name: names('Shape', '모양', '形', '形状', 'Forma') },
    { id: 'zoom', name: names('Zoom', '확대·축소', 'ズーム', '缩放', 'Zoom') },
  ],
  filter: [
    { id: 'basic', name: names('Basic', '기본', '基本', '基础', 'Básico') },
    { id: 'film', name: names('Film', '필름', 'フィルム', '胶片', 'Película') },
    { id: 'mono', name: names('One color', '단색', '単色', '单色', 'Un color') },
    { id: 'mood', name: names('Mood', '분위기', '雰囲気', '氛围', 'Ambiente') },
  ],
}

/** The picture the filters are shown on, by its place in the library. */
export const SAMPLE = 'samples/day.jpg'

/** A transition's and a filter's place in the kit's library; the kit tells a filter's layer by `filters/`. */
export const transitionId = (t) =>
  t.planned === 'move' ? `motions/move-${t.slug}` : `fades/${t.slug}`
export const filterId = (slug) => `filters/${slug}`

/** What the build adds to the kit's library index. */
export const libraryEntries = () => ({
  groups: GROUPS,
  items: [
    ...titleEntries(),
    ...TRANSITIONS.map((t) => ({
      id: transitionId(t),
      cat: 'transition',
      group: t.group,
      name: t.name,
      ...(t.planned === 'move'
        ? { kind: 'motion', place: 'cut', lap: true, motion: t.move }
        : { kind: 'fade', fade: t.planned }),
    })),
    ...FILTERS.map((f) => ({
      id: filterId(f.slug),
      cat: 'filter',
      group: f.group,
      name: f.name,
      kind: 'look',
      sample: SAMPLE,
      grade: f.grade,
    })),
  ],
})
