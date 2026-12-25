import type { zh } from './zh'

export const ar = {
  recording: 'جارٍ التسجيل',
  paused: 'متوقف مؤقتًا',
  showRecording: 'الانتقال إلى التسجيل',
  unsavedTitle: 'التسجيلات غير المحفوظة',
  recordedOn: 'سُجّل: {when}',
  addedTo: 'سُجّل تكملةً لـ {name}',
  unread: 'يتضمن صوتًا تعذّرت قراءته',
  endedDisk: 'انتهى التسجيل: نفدت المساحة',
  endedAppAbsent: 'انتهى التسجيل: كان التطبيق مغلقًا',
  endedSystem: 'انتهى التسجيل: أُغلق الكمبيوتر أو سُجّل الخروج',
  endedBroken: 'انقطع التسجيل',
  checking: 'جارٍ التحقق',
  open: 'فتح',
  delete: 'حذف',
  openOne: 'فتح {name}',
  deleteOne: 'حذف {name}',
  models: 'نماذج التحويل إلى نص',
  modelsDesc:
    'تشغل النماذج التي تحوّل التسجيلات إلى نص {size} على هذا الكمبيوتر. إذا حُذفت فستُنزَّل من جديد عند الحاجة إليها.',
  modelsDelete: 'حذف النماذج',
  modelsConfirm: 'حذف نماذج التحويل إلى نص؟ يتوقف أي تحويل جارٍ. وتبقى التسجيلات والنصوص.',
  modelsFailed: 'تعذّر حذف النماذج.',
} satisfies Record<keyof typeof zh, string>
