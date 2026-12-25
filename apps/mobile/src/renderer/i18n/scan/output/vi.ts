import type { zh } from './zh'

export const vi = {
  scanPaperLabel: 'Khổ giấy',
  scanPaperImageSize: 'Theo kích thước ảnh',
  scanQualityLabel: 'Chất lượng',
  scanQualityOriginal: 'Gốc',
  scanQualityBalanced: 'Cân bằng',
  scanQualityCompact: 'Nhỏ gọn',
  scanQualityEstimate: 'Dung lượng ước tính: ~{size}',
  scanRecentNamesLabel: 'Tên gần đây',
  scanCopyAllText: 'Sao chép toàn bộ chữ',
  scanCopiedTextToast: 'Đã sao chép chữ từ tất cả các trang.',
  scanAskAi: 'Hỏi AI',
  scanDeleteAfterExportConfirm: 'Đã xuất xong. Xóa bộ quét này?',
  scanDeleteAfterExportDelete: 'Xóa',
  scanDeleteAfterExportKeep: 'Giữ lại',
  scanErrStorageFull: 'Không đủ dung lượng lưu trữ. Bộ quét của bạn vẫn được giữ nguyên.',
  scanErrCopyFailed: 'Không thể sao chép chữ.',
} as const satisfies Record<keyof typeof zh, string>
