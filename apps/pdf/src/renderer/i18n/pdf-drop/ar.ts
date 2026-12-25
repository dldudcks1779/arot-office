import type { zh } from './zh'

export const ar = {
  pdfDropPagesAdded: 'الصفحات المُدرجة والمحفوظة: {n}',
  pdfDropSkipped: 'ملفات تعذر إدراجها: {n}',
  pdfDropNone: 'لا يوجد بين الملفات المسحوبة ملف PDF أو صورة يمكن إدراجها.',
  pdfDropPwBody: '"{name}" محمي بكلمة مرور. أدخل كلمة المرور لإدراج صفحاته.',
  pdfDropPwSubmit: 'إدراج',
} satisfies Record<keyof typeof zh, string>
