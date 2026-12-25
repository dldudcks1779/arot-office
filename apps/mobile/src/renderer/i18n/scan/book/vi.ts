import type { zh } from './zh'

export const vi = {
  scanBookTabSource: 'Ảnh gốc',
  scanBookKindLabel: 'Kiểu xử lý',
  scanBookKindDocument: 'Tài liệu',
  scanBookKindBook: 'Sách',
  scanBookLayoutLabel: 'Bố cục trang',
  scanBookLayoutSingle: 'Một trang',
  scanBookLayoutSpread: 'Hai trang',
  scanBookOrderLabel: 'Thứ tự hai trang',
  scanBookOrderLeftFirst: 'Trái trước',
  scanBookOrderRightFirst: 'Phải trước',
  scanBookFingerTitle: 'Xóa ngón tay',
  scanBookFingerHint: 'Xóa ngón tay giữ gần mép trang.',
  scanBookSplitLabel: 'Đường chia trang',
  scanBookSplitAdjust: 'Chỉnh đường chia trang',
  scanBookSplitApply: 'Áp dụng đường chia',
  scanBookSplitReset: 'Về giữa',
  scanBookSplitHandleTop: 'Tay cầm trên của đường chia',
  scanBookSplitHandleCenter: 'Tay cầm giữa của đường chia',
  scanBookSplitHandleBottom: 'Tay cầm dưới của đường chia',
  scanBookErrPermissionDenied:
    'Cần quyền truy cập máy ảnh. Vui lòng cấp quyền trong cài đặt thiết bị.',
} as const satisfies Record<keyof typeof zh, string>
