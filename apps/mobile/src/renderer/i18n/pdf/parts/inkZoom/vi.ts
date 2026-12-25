import type { zh } from './zh'

export const vi = {
  pdfInkZoomBar: 'Công cụ viết phóng to',
  pdfInkZoomTitle: 'Viết phóng to · {zoom}×',
  pdfInkZoomStrip: 'Dải viết. Chữ viết ở đây sẽ được thu nhỏ vào khung trên trang',
  pdfInkZoomBox: 'Khung phóng to, kéo để di chuyển',
  pdfInkZoomResize: 'Đổi kích thước khung',
  pdfInkZoomNext: 'Chỗ tiếp theo',
  pdfInkZoomClose: 'Đóng viết phóng to',
} as const satisfies Record<keyof typeof zh, string>
