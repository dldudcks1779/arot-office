/**
 * The app's own looks and motions for a title, as the kit's library lists them,
 * and the typefaces they use. A title is one page of the kit (text.html) that
 * every title of a project shares: a look and a motion are only values of its
 * CSS variables, so the person changes every part of one afterwards.
 *
 * The typefaces hold Korean and Latin. They are under the SIL Open Font
 * License, each with its license beside it (`../library/text/text/files/fonts/`);
 * the first is the app's own, put there by the build (vendor/video-kit).
 * Names: the languages of the kit's page.
 */
const names = (en, ko, ja, zh, es) => ({ en, ko, ja, 'zh-CN': zh, es })

/** family, file, and the weights the file has */
export const TITLE_FONTS = [
  { family: 'Pretendard', file: 'PretendardVariable.woff2', weight: '45 920' },
  { family: 'Black Han Sans', file: 'BlackHanSans.woff2', weight: '400' },
  { family: 'Jua', file: 'Jua.woff2', weight: '400' },
  { family: 'Gowun Batang', file: 'GowunBatang-Bold.woff2', weight: '700' },
  { family: 'Gaegu', file: 'Gaegu-Bold.woff2', weight: '700' },
]

/** what the kit sets a title in by itself: a Chinese typeface, then what the computer has */
export const KIT_FONT =
  "'Smiley Sans', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', 'Hiragino Sans GB', sans-serif"
/** words no typeface before it can write (a rare syllable, Chinese, Japanese) are the next one's */
const then = (first) =>
  `${first ? `'${first}', ` : ''}'Pretendard', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', 'Hiragino Sans GB', sans-serif`
export const TITLE_FONT = then()

const BLACK = { '--font': then('Black Han Sans'), '--weight': '400' }
const ROUND = { '--font': then('Jua'), '--weight': '400' }
const SERIF = { '--font': then('Gowun Batang'), '--weight': '700' }
const HAND = { '--font': then('Gaegu'), '--weight': '700' }
const SOFT_SHADOW = '0 0.04em 0.16em rgba(0, 0, 0, 0.55)'
/** for thin letters, which a soft one leaves unread on a bright picture */
const CLOSE_SHADOW = '0 0 0.05em rgba(0, 0, 0, 0.85), 0 0.03em 0.22em rgba(0, 0, 0, 0.75)'
/** the same for letters filled with a gradient: a text shadow would lie over it */
const CLOSE_GLOW =
  'drop-shadow(0 0 0.03em rgba(0, 0, 0, 0.9)) drop-shadow(0 0.03em 0.14em rgba(0, 0, 0, 0.7))'
const edge = (width, color) => ({ '--stroke': width, '--stroke-color': color })
const box = (color, pad, radius = '0') => ({
  '--box': color,
  '--box-pad': pad,
  '--box-radius': radius,
})

/** Every look by the short name an AI uses. */
export const TITLE_LOOKS = [
  {
    slug: 'outline',
    name: names('Black outline', '검은 테두리', '黒フチ', '黑色描边', 'Borde negro'),
    vars: { ...BLACK, '--color': '#ffffff', ...edge('0.14em', '#111111') },
  },
  {
    slug: 'outline-yellow',
    name: names('Yellow outline', '노란 예능 자막', '黄色フチ', '黄色综艺字', 'Amarillo con borde'),
    vars: { ...BLACK, '--color': '#ffe14d', ...edge('0.14em', '#111111') },
  },
  {
    slug: 'outline-white',
    name: names('White outline', '흰 테두리', '白フチ', '白色描边', 'Borde blanco'),
    vars: { ...BLACK, '--color': '#e5352b', ...edge('0.14em', '#ffffff') },
  },
  {
    slug: 'offset',
    name: names('Hard shadow', '또렷한 그림자', 'くっきり影', '硬阴影', 'Sombra dura'),
    vars: { ...BLACK, '--color': '#fff6e0', '--shadow': '0.06em 0.06em 0 #d9482b' },
  },
  {
    slug: 'plain',
    name: names('Soft shadow', '은은한 그림자', 'やわらかい影', '柔和阴影', 'Sombra suave'),
    vars: { '--weight': '800', '--spacing': '-0.01em', '--shadow': SOFT_SHADOW },
  },
  {
    slug: 'band-dark',
    name: names('Dark band', '어두운 띠', '暗い帯', '深色底条', 'Banda oscura'),
    vars: { '--weight': '700', ...box('rgba(0, 0, 0, 0.66)', '0.2em 0.5em') },
  },
  {
    slug: 'band-white',
    name: names('White band', '흰 띠', '白い帯', '白色底条', 'Banda blanca'),
    vars: { '--weight': '800', '--color': '#16181d', ...box('#ffffff', '0.2em 0.5em') },
  },
  {
    slug: 'band-yellow',
    name: names('Yellow band', '노란 띠', '黄色い帯', '黄色底条', 'Banda amarilla'),
    vars: { '--weight': '800', '--color': '#16181d', ...box('#ffd83d', '0.2em 0.5em') },
  },
  {
    slug: 'label-blue',
    name: names('Blue label', '파란 이름표', '青いラベル', '蓝色标签', 'Etiqueta azul'),
    vars: { '--weight': '700', ...box('#1f5fd6', '0.22em 0.7em', '0.5em') },
  },
  {
    slug: 'serif',
    name: names('Serif', '명조', '明朝', '宋体', 'Con serifa'),
    vars: { ...SERIF, '--spacing': '0.06em', '--shadow': CLOSE_SHADOW },
  },
  {
    slug: 'serif-gold',
    name: names('Gold serif', '금빛 명조', '金色の明朝', '金色宋体', 'Serifa dorada'),
    vars: {
      ...SERIF,
      '--spacing': '0.06em',
      '--color': 'transparent',
      '--fill': 'linear-gradient(180deg, #fff3c9 10%, #e2b65a 55%, #b98432 95%)',
      '--glow': CLOSE_GLOW,
    },
  },
  {
    slug: 'round',
    name: names('Round', '둥근 글씨', '丸文字', '圆体', 'Redondeada'),
    vars: { ...ROUND, '--color': '#ffffff', ...edge('0.12em', '#ff6f61') },
  },
  {
    slug: 'round-mint',
    name: names('Round mint', '민트 둥근 글씨', 'ミントの丸文字', '薄荷圆体', 'Redondeada menta'),
    vars: { ...ROUND, '--color': '#0f8f80', ...edge('0.12em', '#ffffff') },
  },
  {
    slug: 'hand',
    name: names('Handwriting', '손글씨', '手書き', '手写', 'Manuscrita'),
    vars: { ...HAND, '--color': '#ffffff', '--shadow': CLOSE_SHADOW },
  },
  {
    slug: 'note',
    name: names('Note', '메모지', 'メモ', '便签', 'Nota'),
    vars: { ...HAND, '--color': '#3a3128', ...box('#fdf3cf', '0.18em 0.55em', '0.12em') },
  },
  {
    slug: 'sunset',
    name: names('Sunset letters', '노을빛 글씨', '夕焼け文字', '晚霞字', 'Letras atardecer'),
    vars: {
      ...BLACK,
      '--color': 'transparent',
      '--fill': 'linear-gradient(180deg, #ffd76a 12%, #ff7a59 60%, #d6457f 95%)',
      '--glow': CLOSE_GLOW,
    },
  },
]

const motion = (slug, seconds, ...said) => ({ slug, seconds, name: names(...said) })
/** Every motion, by when it plays; `slug` is the movement's name in the kit's page. */
export const TITLE_MOTIONS = {
  in: [
    motion('fade', 0.5, 'Fade in', '서서히', 'フェードイン', '淡入', 'Aparecer'),
    motion('rise', 0.5, 'Rise', '아래에서 위로', '下から', '上升', 'Subir'),
    motion('drop', 0.5, 'Drop', '위에서 아래로', '上から', '落下', 'Bajar'),
    motion('pop', 0.4, 'Pop', '톡 튀어나오기', 'ポップ', '弹出', 'Saltar'),
    motion('stamp', 0.4, 'Stamp', '도장 찍기', 'スタンプ', '盖章', 'Sello'),
    motion('bounce-in', 0.7, 'Bounce', '통통 튀기', 'バウンド', '弹跳', 'Rebote'),
    motion('zoom', 0.5, 'Zoom in', '커지며', 'ズーム', '放大', 'Acercar'),
    motion('blur', 0.6, 'Sharpen', '흐릿하다 또렷하게', 'ぼかしから', '由虚变实', 'Enfocar'),
    motion(
      'slide-left',
      0.5,
      'From the left',
      '왼쪽에서',
      '左から',
      '从左侧',
      'Desde la izquierda',
    ),
    motion(
      'slide-right',
      0.5,
      'From the right',
      '오른쪽에서',
      '右から',
      '从右侧',
      'Desde la derecha',
    ),
    motion('wipe', 0.8, 'Write out', '한 글자씩 쓰듯', '書くように', '书写', 'Escribir'),
  ],
  loop: [
    motion('float', 1.8, 'Float', '둥둥 뜨기', 'ふわふわ', '漂浮', 'Flotar'),
    motion('pulse', 1.2, 'Pulse', '두근두근', '脈打つ', '心跳', 'Latido'),
    motion('wiggle', 0.8, 'Wiggle', '갸우뚱', 'ゆらゆら', '摇摆', 'Menear'),
    motion('shake', 0.5, 'Shake', '부르르', 'ぶるぶる', '抖动', 'Temblar'),
    motion(
      'breathe',
      1.8,
      'Blink slowly',
      '천천히 깜빡',
      'ゆっくり点滅',
      '缓慢闪烁',
      'Parpadeo lento',
    ),
    motion('swing', 1.6, 'Swing', '흔들흔들', 'スイング', '晃动', 'Balanceo'),
  ],
  out: [
    motion('fade-out', 0.4, 'Fade out', '서서히', 'フェードアウト', '淡出', 'Desaparecer'),
    motion('lift', 0.4, 'Up', '위로', '上へ', '向上', 'Hacia arriba'),
    motion('sink', 0.4, 'Down', '아래로', '下へ', '向下', 'Hacia abajo'),
    motion('shrink', 0.4, 'Shrink', '작아지며', '縮む', '缩小', 'Encoger'),
    motion('blur-out', 0.5, 'Blur', '흐려지며', 'ぼかし', '变虚', 'Desenfocar'),
    motion('wipe-out', 0.5, 'Wipe away', '지우듯', '消すように', '擦除', 'Borrar'),
  ],
}

/** what a motion sets: the movement's name, and how long it takes */
export const motionVars = (slot, { slug, seconds }) => ({
  [`--${slot}`]: slug,
  [`--${slot}-time`]: `${seconds}s`,
})

export const TITLE_GROUPS = [
  { id: 'wordart', name: names('Styles', '꾸밈 글자', 'スタイル', '花字', 'Estilos') },
  { id: 'in', name: names('In', '나타나기', 'イン', '入场', 'Entrada') },
  { id: 'loop', name: names('While shown', '보이는 동안', 'ループ', '循环', 'En pantalla') },
  { id: 'out', name: names('Out', '사라지기', 'アウト', '出场', 'Salida') },
]

/** The looks and motions as the kit's library lists them. */
export const titleEntries = () => [
  ...TITLE_LOOKS.map(({ slug, name, vars }) => ({
    id: `text/styles/${slug}`,
    cat: 'text',
    group: 'wordart',
    name,
    kind: 'textstyle',
    vars,
  })),
  ...Object.entries(TITLE_MOTIONS).flatMap(([slot, list]) =>
    list.map((one) => ({
      id: `text/motions/${slot}-${one.slug}`,
      cat: 'text',
      group: slot,
      name: one.name,
      kind: 'textmotion',
      vars: motionVars(slot, one),
    })),
  ),
]

/** The typefaces as the title's page declares them. */
export const titleFaces = () =>
  TITLE_FONTS.map(
    ({ family, file, weight }) =>
      `@font-face { font-family: '${family}'; src: url(fonts/${file}) format('woff2'); font-weight: ${weight}; font-display: block; }`,
  ).join('\n')
