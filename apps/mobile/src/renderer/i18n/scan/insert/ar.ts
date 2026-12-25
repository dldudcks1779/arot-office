import type { zh } from './zh'

export const ar = {
  scanInsertEntry: 'مسح وإدراج',
  scanInsertTitle: 'مسح وإدراج',
  scanInsertStartHint: 'تُدرج الصفحات الممسوحة في ملف PDF هذا وتُحذف المسودة المؤقتة عند الإغلاق.',
  scanInsertAction: 'إدراج',
  scanInsertPageSizeHint:
    'تتطابق الصفحات المدرجة مع حجم الصفحة السابقة (أو الصفحة التالية عند الإدراج في البداية).',
  scanInsertSheetCount: 'إدراج {n} صفحات ممسوحة.',
  scanInsertPreparing: 'جارٍ تجهيز الصفحات الممسوحة…',
  scanInsertFailed: 'تعذّر إدراج الصفحات الممسوحة.',
} as const satisfies Record<keyof typeof zh, string>
