import type { zh } from './zh'

export const vi = {
  pdfDropPagesAdded: 'Đã chèn {n} trang và lưu tệp',
  pdfDropSkipped: 'Không chèn được {n} tệp',
  pdfDropNone: 'Không có tệp nào được thả vào là PDF hoặc hình ảnh có thể chèn.',
  pdfDropPwBody: '"{name}" được bảo vệ bằng mật khẩu. Nhập mật khẩu để chèn các trang của tệp.',
  pdfDropPwSubmit: 'Chèn',
} satisfies Record<keyof typeof zh, string>
