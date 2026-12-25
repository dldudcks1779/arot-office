import type { zh } from './zh'

export const ar = {
  scanHomeActionDocument: 'مستند',
  scanHomeActionBook: 'كتاب',
  scanHomeActionPhotos: 'استيراد من الصور',
  scanHomeDraftsHeading: 'عمليات مسح قيد التقدم',
  scanHomeDraftPages: '{n} صفحة',
  scanHomeDraftExported: 'تم التصدير',
  scanHomeDraftMenu: 'قائمة {name}',
  scanHomeDraftDelete: 'حذف',
  scanHomeDraftDeleteConfirm: 'هل تريد حذف "{name}" نهائياً؟ لا يمكن التراجع عن ذلك.',
  scanHomeDraftDeletedToast: 'تم حذف حزمة المسح.',
  scanHomeEmptyTitle: 'لا توجد عمليات مسح قيد التقدم.',
  scanHomeEmptyBody: 'ابدأ مسح مستند أو استورد صوراً من الأعلى وسيتم حفظ عملك هنا.',
  scanHomeMlKitDeclinedHint:
    'تم رفض إشعار ماسح Google: خيار "مستند" يستورد الصور والتعرف على النص متوقف.',
  scanStorageTitle: 'عمليات مسح قيد التقدم',
  scanStorageSummary: '{count} حزم · {size}',
  scanStorageDeleteAll: 'حذف الكل',
  scanStorageDeleteAllAria: 'حذف جميع عمليات المسح قيد التقدم',
  scanStorageDeleteAllTitle: 'حذف جميع عمليات المسح قيد التقدم؟',
  scanStorageDeleteAllBody:
    'سيتم حذف {count} حزمة مسح محفوظة ({size}) نهائياً. لا يمكن التراجع عن ذلك.',
  scanShortcutDisabledToast: 'فعّل أدوات PDF في الإعدادات لاستخدام مسح المستندات.',
  scanHomeDraftDeleteBusy: 'لا يمكن حذف حزمة مسح مفتوحة أو قيد الالتقاط.',
  scanStorageDeleteAllPartial:
    'تم تفريغ {size}. تم الاحتفاظ بعدد {remaining} من الحزم قيد الاستخدام.',
  scanStorageDeleteAllBusy: 'لا يمكن حذف {remaining} من حزم المسح قيد الاستخدام حالياً.',
} as const satisfies Record<keyof typeof zh, string>
