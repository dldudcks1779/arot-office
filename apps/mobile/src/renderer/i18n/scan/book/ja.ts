import type { zh } from './zh'

export const ja = {
  scanBookTabSource: '元の設定',
  scanBookKindLabel: '処理の種類',
  scanBookKindDocument: '文書',
  scanBookKindBook: '本',
  scanBookLayoutLabel: 'ページ配置',
  scanBookLayoutSingle: '1ページ',
  scanBookLayoutSpread: '見開き2ページ',
  scanBookOrderLabel: '見開きの順序',
  scanBookOrderLeftFirst: '左ページから',
  scanBookOrderRightFirst: '右ページから',
  scanBookFingerTitle: '指の除去',
  scanBookFingerHint: 'ページ端を押さえている指を消します。',
  scanBookSplitLabel: '分割線',
  scanBookSplitAdjust: '分割線を調整',
  scanBookSplitApply: '分割線を適用',
  scanBookSplitReset: '中央に戻す',
  scanBookSplitHandleTop: '上側の分割線ハンドル',
  scanBookSplitHandleCenter: '中央の分割線ハンドル',
  scanBookSplitHandleBottom: '下側の分割線ハンドル',
  scanBookErrPermissionDenied:
    'カメラ権限が必要です。端末の設定でカメラへのアクセスを許可してください。',
} as const satisfies Record<keyof typeof zh, string>
