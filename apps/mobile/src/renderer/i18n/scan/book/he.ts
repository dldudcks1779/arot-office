import type { zh } from './zh'

export const he = {
  scanBookTabSource: 'מקור',
  scanBookKindLabel: 'סוג עיבוד',
  scanBookKindDocument: 'מסמך',
  scanBookKindBook: 'ספר',
  scanBookLayoutLabel: 'פריסת עמוד',
  scanBookLayoutSingle: 'עמוד אחד',
  scanBookLayoutSpread: 'שני עמודים',
  scanBookOrderLabel: 'סדר עמודים',
  scanBookOrderLeftFirst: 'שמאל תחילה',
  scanBookOrderRightFirst: 'ימין תחילה',
  scanBookFingerTitle: 'הסרת אצבעות',
  scanBookFingerHint: 'מסיר אצבעות האוחזות בקצוות העמוד.',
  scanBookSplitLabel: 'קו פיצול',
  scanBookSplitAdjust: 'התאם קו פיצול',
  scanBookSplitApply: 'החל פיצול',
  scanBookSplitReset: 'מרכז',
  scanBookSplitHandleTop: 'ידית עליונה של קו הפיצול',
  scanBookSplitHandleCenter: 'ידית מרכזית של קו הפיצול',
  scanBookSplitHandleBottom: 'ידית תחתונה של קו הפיצול',
  scanBookErrPermissionDenied: 'נדרשת הרשאת מצלמה. יש לאפשר גישה למצלמה בהגדרות המכשיר.',
} as const satisfies Record<keyof typeof zh, string>
