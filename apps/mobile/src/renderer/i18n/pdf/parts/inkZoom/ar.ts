import type { zh } from './zh'

export const ar = {
  pdfInkZoomBar: 'أدوات الكتابة مع التكبير',
  pdfInkZoomTitle: 'الكتابة مع التكبير · {zoom}×',
  pdfInkZoomStrip: 'شريط الكتابة. ما تكتبه هنا يدخل أصغر في المربع على الصفحة',
  pdfInkZoomBox: 'المربع المكبَّر، اسحب لنقله',
  pdfInkZoomResize: 'تغيير حجم المربع',
  pdfInkZoomNext: 'الموضع التالي',
  pdfInkZoomClose: 'إغلاق الكتابة مع التكبير',
} as const satisfies Record<keyof typeof zh, string>
