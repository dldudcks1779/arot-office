import type { zh } from './zh'

export const ar = {
  scanPaperLabel: 'حجم الورق',
  scanPaperImageSize: 'حجم الصورة الأصلي',
  scanQualityLabel: 'الجودة',
  scanQualityOriginal: 'الجودة الأصلية',
  scanQualityBalanced: 'متوازنة',
  scanQualityCompact: 'صغيرة',
  scanQualityEstimate: 'الحجم التقديري: ~{size}',
  scanRecentNamesLabel: 'الأسماء الأخيرة',
  scanCopyAllText: 'نسخ كل النص',
  scanCopiedTextToast: 'تم نسخ النص من جميع الصفحات.',
  scanAskAi: 'اسأل الذكاء الاصطناعي',
  scanDeleteAfterExportConfirm: 'اكتمل التصدير. هل تريد حذف هذه المجموعة؟',
  scanDeleteAfterExportDelete: 'حذف',
  scanDeleteAfterExportKeep: 'إبقاء',
  scanErrStorageFull: 'مساحة التخزين غير كافية. لا تزال مجموعتك محفوظة.',
  scanErrCopyFailed: 'تعذر نسخ النص.',
} as const satisfies Record<keyof typeof zh, string>
