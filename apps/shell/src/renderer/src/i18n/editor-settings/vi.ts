import type { zh } from './zh'

export const vi = {
  sectionDesc:
    'Trình soạn thảo bị tắt sẽ biến khỏi danh sách tài liệu mới, và khi mở tệp của nó, ứng dụng sẽ hỏi có bật lại không. Tài liệu đang mở vẫn giữ nguyên.',
  aiOffKeeps:
    'Tắt AI không xóa đăng nhập, khóa, kỹ năng và cài đặt; bật lại thì mọi thứ trở lại như cũ. Lệnh terminal và MCP vẫn hoạt động.',
  aiOffAsk: 'Có {count} tác vụ AI đang chạy. Dừng chúng và tắt AI?',
  aiOffStop: 'Dừng và tắt',
  aiOffCancel: 'Hủy',
  saveFailed: 'Không thay đổi được. Hãy thử lại.',
  videoName: 'Trình chỉnh sửa video',
  videoNone:
    'Cắt video, thêm phụ đề và lưu thành MP4. Chỉ thêm khi bạn cần (tải về khoảng {size} MB).',
  videoOutdated: 'Phiên bản này cần tải lại (khoảng {size} MB). Các video của bạn vẫn được giữ.',
  videoAdd: 'Thêm',
  videoAddFile: 'Thêm từ tệp…',
  videoUpdate: 'Cập nhật',
  videoGetting: 'Đang tải {percent}%',
  videoUnpacking: 'Đang cài đặt {percent}%',
  videoReady: 'Đã thêm. Tạo video mới từ dấu + trên thanh thẻ (chiếm {size} MB).',
  videoRemove: 'Xóa',
  videoRemoving: 'Đang xóa…',
  videoRemoveAsk: 'Xóa trình chỉnh sửa video? Các video của bạn vẫn được giữ.',
  videoFailedDownload: 'Không tải được. Hãy kiểm tra kết nối Internet rồi thử lại.',
  videoFailedFile: 'Tệp này không dành cho phiên bản này.',
  videoFailedDisk: 'Không lưu được. Hãy kiểm tra dung lượng trống trên ổ đĩa.',
  videoFailedOpen: 'Hãy đóng hết các thẻ video đang mở rồi mới xóa.',
  videoFailedRemove: 'Không xóa được một số tệp. Hãy khởi động lại ứng dụng rồi thử lại.',
} satisfies Record<keyof typeof zh, string>
