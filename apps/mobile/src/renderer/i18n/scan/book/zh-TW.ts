import type { zh } from './zh'

export const zhTW = {
  scanBookTabSource: '原圖設定',
  scanBookKindLabel: '處理類型',
  scanBookKindDocument: '文件',
  scanBookKindBook: '書籍',
  scanBookLayoutLabel: '頁面配置',
  scanBookLayoutSingle: '單頁',
  scanBookLayoutSpread: '雙頁',
  scanBookOrderLabel: '雙頁順序',
  scanBookOrderLeftFirst: '左頁優先',
  scanBookOrderRightFirst: '右頁優先',
  scanBookFingerTitle: '移除手指',
  scanBookFingerHint: '清除壓在頁面邊緣的手指。',
  scanBookSplitLabel: '分割線',
  scanBookSplitAdjust: '調整分割線',
  scanBookSplitApply: '套用分割線',
  scanBookSplitReset: '置中',
  scanBookSplitHandleTop: '分割線上端控制點',
  scanBookSplitHandleCenter: '分割線中央控制點',
  scanBookSplitHandleBottom: '分割線下端控制點',
  scanBookErrPermissionDenied: '需要相機權限。請在裝置設定中允許存取相機。',
} as const satisfies Record<keyof typeof zh, string>
