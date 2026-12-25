import type { zh } from './zh'

export const vi = {
  imagePagesAdded: 'Đã thêm {n} trang từ hình ảnh và lưu tệp',
  imagePagesSkipped: 'Bỏ qua {n} hình ảnh không đọc được',
  imagePagesNone:
    'Không có tệp nào được thả là hình ảnh có thể làm trang (JPG, PNG, WebP, GIF, BMP).',
} satisfies Record<keyof typeof zh, string>
