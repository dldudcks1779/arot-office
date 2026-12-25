import type { zh } from './zh'

export const he = {
  pdfInkLassoHint: 'הקיפו כתב יד בעט כדי להזיז, לשנות גודל, לסובב, לשנות צבע או להעתיק',
  pdfInkLassoMenu: 'כתב היד שנבחר',
  pdfInkLassoFrame: 'הבחירה, גררו כדי להזיז',
  pdfInkLassoResize: 'שינוי גודל',
  pdfInkLassoRotate: 'סיבוב',
  pdfInkLassoCopy: 'העתקה',
  pdfInkLassoCut: 'גזירה',
  pdfInkLassoPaste: 'הדבקה',
  pdfInkLassoDelete: 'מחיקה',
  pdfInkLassoCopied: 'הועתק',
  pdfInkLassoHasReplies: 'כתב יד עם תגובות אפשר רק להזיז או למחוק כולו',
} as const satisfies Record<keyof typeof zh, string>
