import type { zh } from './zh'

export const he = {
  scanPaperLabel: 'גודל נייר',
  scanPaperImageSize: 'גודל התמונה',
  scanQualityLabel: 'איכות',
  scanQualityOriginal: 'מקורית',
  scanQualityBalanced: 'מאוזנת',
  scanQualityCompact: 'קטנה',
  scanQualityEstimate: 'גודל משוער: ~{size}',
  scanRecentNamesLabel: 'שמות אחרונים',
  scanCopyAllText: 'העתק את כל הטקסט',
  scanCopiedTextToast: 'הטקסט מכל העמודים הועתק.',
  scanAskAi: 'שאל את ה-AI',
  scanDeleteAfterExportConfirm: 'הייצוא הסתיים. למחוק את האוסף הזה?',
  scanDeleteAfterExportDelete: 'מחק',
  scanDeleteAfterExportKeep: 'שמור',
  scanErrStorageFull: 'אין מספיק שטח אחסון. האוסף שלך עדיין שמור.',
  scanErrCopyFailed: 'לא ניתן להעתיק את הטקסט.',
} as const satisfies Record<keyof typeof zh, string>
