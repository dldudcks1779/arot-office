import type { zh } from './zh'

export const vi = {
  pdfInkTextHint:
    'Chạm vào chỗ trống để thêm hộp văn bản. Kéo hộp để di chuyển và chạm để sửa; chạm vào chữ của tài liệu để sửa ngay tại chỗ.',
  pdfInkTextResize: 'Kéo để đổi độ rộng hộp',
  pdfInkTextRedrawOthers: 'Hộp văn bản tạo bằng ứng dụng khác sẽ được vẽ lại và trông hơi khác.',
  pdfInkTextReplied:
    'Hộp văn bản có phản hồi không thể đổi chữ hoặc định dạng. Bạn chỉ có thể di chuyển hoặc xóa nó.',
} as const satisfies Record<keyof typeof zh, string>
