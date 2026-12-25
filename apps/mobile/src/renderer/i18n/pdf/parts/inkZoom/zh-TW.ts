import type { zh } from './zh'

export const zhTW = {
  pdfInkZoomBar: '放大書寫工具',
  pdfInkZoomTitle: '放大書寫 · {zoom}倍',
  pdfInkZoomStrip: '書寫區。在這裡寫的字會縮小放進頁面上的方框',
  pdfInkZoomBox: '放大的方框，拖曳以移動',
  pdfInkZoomResize: '調整方框大小',
  pdfInkZoomNext: '下一格',
  pdfInkZoomClose: '關閉放大書寫',
} as const satisfies Record<keyof typeof zh, string>
