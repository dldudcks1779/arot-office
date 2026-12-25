import type { zh } from './zh'

export const ja = {
  pdfInkLassoHint: 'ペンで手書きを囲むと、移動・サイズ変更・回転・色の変更・コピーができます',
  pdfInkLassoMenu: '選択した手書き',
  pdfInkLassoFrame: '選択範囲、ドラッグで移動',
  pdfInkLassoResize: 'サイズ変更',
  pdfInkLassoRotate: '回転',
  pdfInkLassoCopy: 'コピー',
  pdfInkLassoCut: '切り取り',
  pdfInkLassoPaste: '貼り付け',
  pdfInkLassoDelete: '削除',
  pdfInkLassoCopied: 'コピーしました',
  pdfInkLassoHasReplies: '返信のある手書きは移動か丸ごと削除のみできます',
} as const satisfies Record<keyof typeof zh, string>
