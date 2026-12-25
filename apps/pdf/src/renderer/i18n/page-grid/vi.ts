import type { zh } from './zh'

export const vi = {
  pageGrid: 'Lưới trang',
  pageGridTip:
    'Xem tất cả trang theo dạng lưới. Nhấp đúp hoặc nhấn Enter để mở trang, hoặc nhấn Esc để đóng.',
  pageGridCount: '{total} trang',
  pageGridSelected: 'Đã chọn {count} trang',
  pageGridSizeLabel: 'Kích thước hình thu nhỏ',
  pageGridSmaller: 'Nhỏ hơn',
  pageGridLarger: 'Lớn hơn',
  pageGridClose: 'Quay lại chế độ đọc',
  pageGridPageLabel: 'Trang {page}',
} satisfies Record<keyof typeof zh, string>
