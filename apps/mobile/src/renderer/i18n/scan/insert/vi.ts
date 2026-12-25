import type { zh } from './zh'

export const vi = {
  scanInsertEntry: 'Quét và chèn',
  scanInsertTitle: 'Quét và chèn',
  scanInsertStartHint:
    'Các trang đã quét được chèn trực tiếp vào PDF này và bản quét tạm sẽ bị xóa khi đóng.',
  scanInsertAction: 'Chèn',
  scanInsertPageSizeHint:
    'Trang được chèn có kích thước theo trang trước đó (hoặc trang sau nếu chèn ở đầu).',
  scanInsertSheetCount: 'Chèn {n} trang đã quét.',
  scanInsertPreparing: 'Đang chuẩn bị các trang đã quét…',
  scanInsertFailed: 'Không thể chèn các trang đã quét.',
} as const satisfies Record<keyof typeof zh, string>
