/**
 * The app's own words on the kit's page, by the kit's keys, where its words are
 * about something the app does another way, or are not in the page's language.
 * vendor/video-kit/bundle.mjs (CHANGES) has the page ask for them first.
 */
const effects = 'plugin.cut.videoEffects.'

/**
 * Taking a plain background out: the kit's "cut a person out" without the
 * models the app does not carry. The sliders' names have room for few letters.
 */
const COLOR_KEY = {
  ko: {
    cutout: '배경 색 지우기',
    removeBackground: '한 가지 색 배경 지우기',
    keyColor: '지울 색',
    keyTolerance: '색 범위',
    keySoftness: '부드러움',
    edge: '흐림',
    shrink: '가장자리 폭',
    despill: '번진 색 빼기',
    modeHint3: '영상의 배경에서 고른 색입니다. 덜 지워지면 색이나 색 범위를 바꾸세요.',
    cutoutHint:
      '초록이나 파란 천 앞에서 찍은 영상에 씁니다. 지운 자리에는 아래 트랙의 영상이나 사진이 보입니다.',
  },
  en: {
    cutout: 'Remove a background color',
    removeBackground: 'Remove a plain background',
    keyColor: 'Color to remove',
    keyTolerance: 'Color range',
    keySoftness: 'Softness',
    edge: 'Blur',
    shrink: 'Edge width',
    despill: 'Color spill',
    modeHint3:
      'Read from the background of the video. If some is left, change the color or its range.',
    cutoutHint:
      'For a video shot in front of a green or blue cloth. The track below shows where the color was.',
  },
  ja: {
    cutout: '背景色を消す',
    removeBackground: '単色の背景を消す',
    keyColor: '消す色',
    keyTolerance: '色の範囲',
    keySoftness: 'なめらかさ',
    edge: 'ぼかし',
    shrink: '縁の幅',
    despill: '色かぶり',
    modeHint3: '動画の背景から選んだ色です。残るときは、色か色の範囲を変えてください。',
    cutoutHint:
      '緑や青の布の前で撮った動画に使います。消した所には下のトラックの動画や写真が見えます。',
  },
  'zh-CN': {
    cutout: '去除背景颜色',
    removeBackground: '去除纯色背景',
    keyColor: '要去除的颜色',
    keyTolerance: '颜色范围',
    keySoftness: '柔化',
    edge: '模糊',
    shrink: '边缘宽度',
    despill: '溢色',
    modeHint3: '颜色取自视频的背景。如果没有去干净，请调整颜色或颜色范围。',
    cutoutHint: '用于在绿布或蓝布前拍摄的视频。去除的地方会显示下方轨道的视频或照片。',
  },
  es: {
    cutout: 'Quitar un color de fondo',
    removeBackground: 'Quitar un fondo liso',
    keyColor: 'Color que se quita',
    keyTolerance: 'Rango',
    keySoftness: 'Suavidad',
    edge: 'Difuminar',
    shrink: 'Borde',
    despill: 'Reflejo',
    modeHint3: 'Se ha leído del fondo del vídeo. Si queda algo, cambia el color o el rango.',
    cutoutHint:
      'Para un vídeo grabado delante de una tela verde o azul. Donde estaba el color se ve la pista de abajo.',
  },
}

/**
 * What the library says when a thing could not be fetched. Here the only such
 * things are the app's music (src/main/music-fetch.ts): a piece is fetched the
 * first time it is heard or put in, and the person's own file always works.
 */
const NOT_FETCHED = {
  ko: '인터넷에 연결되지 않아 받지 못했습니다. 내 음악 파일을 가져와 쓸 수 있습니다.',
  en: "It couldn't be downloaded without an internet connection. You can import a music file of your own.",
  ja: 'インターネットに接続できないため、ダウンロードできませんでした。お手持ちの音楽ファイルを読み込んで使えます。',
  'zh-CN': '未连接到互联网，无法下载。你可以导入自己的音乐文件来使用。',
  es: 'No se ha podido descargar porque no hay conexión a internet. Puedes importar un archivo de música propio.',
}

/** The step of the page's history in which the app dipped music once speech was heard (editor-page.mjs). */
const DIP_STEP = {
  ko: '말할 때 음악 줄이기',
  en: 'Lower music under speech',
  ja: '話す間は音楽を下げる',
  'zh-CN': '说话时调低音乐',
  es: 'Bajar la música al hablar',
}

/** The words for a language of the kit, by the kit's full keys. */
export const ownWords = (language) => ({
  ...Object.fromEntries(
    Object.entries(COLOR_KEY[language] ?? COLOR_KEY.en).map(([key, words]) => [
      `${effects}${key}`,
      words,
    ]),
  ),
  'assetDrawer.networkRetry': NOT_FETCHED[language] ?? NOT_FETCHED.en,
  'ieum.music.dipStep': DIP_STEP[language] ?? DIP_STEP.en,
})
export const OWN_WORDS = { COLOR_KEY, NOT_FETCHED, DIP_STEP }
