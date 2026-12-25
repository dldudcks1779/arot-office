import type { zh } from './zh'

export const vi = {
  pdfInkLassoHint: 'Dùng bút khoanh chữ viết tay để di chuyển, đổi cỡ, xoay, đổi màu hoặc sao chép',
  pdfInkLassoMenu: 'Nét viết đã chọn',
  pdfInkLassoFrame: 'Vùng chọn, kéo để di chuyển',
  pdfInkLassoResize: 'Đổi kích thước',
  pdfInkLassoRotate: 'Xoay',
  pdfInkLassoCopy: 'Sao chép',
  pdfInkLassoCut: 'Cắt',
  pdfInkLassoPaste: 'Dán',
  pdfInkLassoDelete: 'Xóa',
  pdfInkLassoCopied: 'Đã sao chép',
  pdfInkLassoHasReplies: 'Nét viết có trả lời chỉ có thể di chuyển hoặc xóa toàn bộ',
} as const satisfies Record<keyof typeof zh, string>
