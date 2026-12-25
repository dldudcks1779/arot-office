import type { zh } from './zh'

export const ja = {
  pdfInkZoomBar: '拡大して書くツール',
  pdfInkZoomTitle: '拡大して書く · {zoom}倍',
  pdfInkZoomStrip: '書き込み欄。ここに書いた文字はページ上の枠の中に小さく入ります',
  pdfInkZoomBox: '拡大する枠、ドラッグで移動',
  pdfInkZoomResize: '枠のサイズ変更',
  pdfInkZoomNext: '次の位置',
  pdfInkZoomClose: '拡大して書くを閉じる',
} as const satisfies Record<keyof typeof zh, string>
