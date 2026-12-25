import type { zh } from './zh'

export const ar = {
  pageGrid: 'شبكة الصفحات',
  pageGridTip:
    'عرض جميع الصفحات في شبكة. انقر نقرًا مزدوجًا أو اضغط Enter لفتح صفحة، أو اضغط Esc للإغلاق.',
  pageGridCount: '{total} صفحة',
  pageGridSelected: 'تم تحديد {count}',
  pageGridSizeLabel: 'حجم الصور المصغّرة',
  pageGridSmaller: 'أصغر',
  pageGridLarger: 'أكبر',
  pageGridClose: 'العودة إلى عرض القراءة',
  pageGridPageLabel: 'الصفحة {page}',
} satisfies Record<keyof typeof zh, string>
