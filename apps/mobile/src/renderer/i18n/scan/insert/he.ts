import type { zh } from './zh'

export const he = {
  scanInsertEntry: 'סריקה והוספה',
  scanInsertTitle: 'סריקה והוספה',
  scanInsertStartHint: 'העמודים הסרוקים מתווספים לקובץ PDF זה ונמחקים עם הסגירה.',
  scanInsertAction: 'הוספה',
  scanInsertPageSizeHint:
    'גודל העמודים שנוספו תואם לעמוד הקודם (או לעמוד הבא כאשר מוסיפים בהתחלה).',
  scanInsertSheetCount: 'הוספת {n} עמודים סרוקים.',
  scanInsertPreparing: 'מכין עמודים סרוקים…',
  scanInsertFailed: 'לא ניתן היה להוסיף את העמודים הסרוקים.',
} as const satisfies Record<keyof typeof zh, string>
