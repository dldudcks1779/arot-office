import type { zh } from './zh'

export const ar = {
  scanBookTabSource: 'المصدر',
  scanBookKindLabel: 'نوع المعالجة',
  scanBookKindDocument: 'مستند',
  scanBookKindBook: 'كتاب',
  scanBookLayoutLabel: 'تخطيط الصفحة',
  scanBookLayoutSingle: 'صفحة واحدة',
  scanBookLayoutSpread: 'صفحتان',
  scanBookOrderLabel: 'ترتيب الصفحتين',
  scanBookOrderLeftFirst: 'اليسار أولاً',
  scanBookOrderRightFirst: 'اليمين أولاً',
  scanBookFingerTitle: 'إزالة الأصابع',
  scanBookFingerHint: 'يزيل الأصابع التي تضغط على حواف الصفحة.',
  scanBookSplitLabel: 'خط الفصل',
  scanBookSplitAdjust: 'ضبط خط الفصل',
  scanBookSplitApply: 'تطبيق خط الفصل',
  scanBookSplitReset: 'توسيط',
  scanBookSplitHandleTop: 'المقبض العلوي لخط الفصل',
  scanBookSplitHandleCenter: 'المقبض الأوسط لخط الفصل',
  scanBookSplitHandleBottom: 'المقبض السفلي لخط الفصل',
  scanBookErrPermissionDenied: 'إذن الكاميرا مطلوب. يرجى السماح بالوصول في إعدادات الجهاز.',
} as const satisfies Record<keyof typeof zh, string>
