import type { zh } from './zh'

export const ar = {
  imagePagesAdded: 'الصفحات المضافة من الصور والمحفوظة: {n}',
  imagePagesSkipped: 'صور تعذرت قراءتها ولم تُضف: {n}',
  imagePagesNone: 'لا يوجد بين الملفات المسحوبة صورة يمكن جعلها صفحة (JPG، PNG، WebP، GIF، BMP).',
} satisfies Record<keyof typeof zh, string>
