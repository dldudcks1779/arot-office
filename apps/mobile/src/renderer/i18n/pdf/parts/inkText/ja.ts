import type { zh } from './zh'

export const ja = {
  pdfInkTextHint:
    '空いている所をタップするとテキストボックスを追加します。ボックスはドラッグで移動、タップで編集し、文書の文字をタップするとその場で修正します。',
  pdfInkTextResize: 'ドラッグしてボックスの幅を変更',
  pdfInkTextRedrawOthers:
    '他のアプリで作ったテキストボックスは描き直され、見た目が少し変わります。',
  pdfInkTextReplied:
    '返信のあるテキストボックスは文字や書式を変更できません。移動か削除のみできます。',
} as const satisfies Record<keyof typeof zh, string>
