import type { zh } from './zh'

export const en = {
  scanBookTabSource: 'Source',
  scanBookKindLabel: 'Processing type',
  scanBookKindDocument: 'Document',
  scanBookKindBook: 'Book',
  scanBookLayoutLabel: 'Page layout',
  scanBookLayoutSingle: 'Single page',
  scanBookLayoutSpread: 'Two pages',
  scanBookOrderLabel: 'Spread order',
  scanBookOrderLeftFirst: 'Left first',
  scanBookOrderRightFirst: 'Right first',
  scanBookFingerTitle: 'Finger removal',
  scanBookFingerHint: 'Removes fingers pressing near the page edges.',
  scanBookSplitLabel: 'Split line',
  scanBookSplitAdjust: 'Adjust split line',
  scanBookSplitApply: 'Apply split line',
  scanBookSplitReset: 'Center',
  scanBookSplitHandleTop: 'Top split line handle',
  scanBookSplitHandleCenter: 'Center split line handle',
  scanBookSplitHandleBottom: 'Bottom split line handle',
  scanBookErrPermissionDenied:
    'Camera permission is required. Please allow camera access in device settings.',
} as const satisfies Record<keyof typeof zh, string>
