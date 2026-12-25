import type { zh } from './zh'

export const vi = {
  homeFolderListLabel: 'Thư mục đã liên kết',
  homeFolderEmptyTitle: 'Chưa liên kết thư mục nào',
  homeFolderEmptyBody:
    'Liên kết thư mục bạn hay dùng, tài liệu và hình ảnh trong đó sẽ hiện ngay tại đây.',
  homeFolderLink: 'Thêm thư mục',
  homeFolderRelink: 'Liên kết lại',
  homeFolderRelinkNamed: 'Liên kết lại {name}',
  homeFolderOk: 'Đã liên kết',
  homeFolderLostRevoked: 'Quyền truy cập thư mục này đã mất. Hãy liên kết lại.',
  homeFolderLostMissing:
    'Không tìm thấy thư mục này. Nếu bạn đã chuyển hoặc xóa nó, hãy liên kết lại.',
  homeFolderLost: 'Không truy cập được thư mục. Hãy liên kết lại.',
  homeFolderMenu: 'Menu của {name}',
  homeFolderRemove: 'Gỡ',
  homeFolderRemoveTitle: 'Gỡ thư mục "{name}"?',
  homeFolderRemoveBody:
    '{count} mục gần đây và yêu thích của các tệp trong thư mục này cũng sẽ bị gỡ. Bản thân các tệp vẫn còn.',
  homeFolderRemoved: 'Đã gỡ thư mục.',
  homeFolderBack: 'Lên thư mục trên',
  homeFolderPath: 'Thư mục hiện tại',
  homeFolderSubfolder: 'Thư mục',
  homeFolderInsideEmpty: 'Thư mục này không có tài liệu hay hình ảnh nào để mở.',
  homeDeviceDocsTitle: 'Tài liệu trên thiết bị này',
  homeDeviceDocsRowMeta: 'Mọi tài liệu trong điện thoại trong một danh sách',
  homeDeviceDocsAskBody:
    'Tự động tìm các tài liệu HWP, Word, Excel, PDF và các loại khác trên điện thoại này rồi gom về đây.',
  homeDeviceDocsAskPrivacy:
    'Tài liệu chỉ được đọc khi bạn mở và không được gửi đi đâu cả. Nếu không cho phép, mọi thứ vẫn hoạt động như cũ.',
  homeDeviceDocsAllow: 'Cho phép',
  homeDeviceDocsAllowHint:
    'Trên trang cài đặt vừa mở, hãy bật quyền truy cập mọi tệp cho ứng dụng này rồi quay lại.',
  homeDeviceDocsNotGranted: 'Chưa được cho phép. Khi cần, hãy chạm lại.',
  homeDeviceDocsBack: 'Quay lại danh sách thư mục',
  homeDeviceDocsLoading: 'Đang tìm tài liệu',
  homeDeviceDocsFailed: 'Không lấy được danh sách tài liệu.',
  homeDeviceDocsRetry: 'Tìm lại',
  homeDeviceDocsEmpty: 'Không tìm thấy tài liệu nào có thể mở trên thiết bị này.',
  homeDeviceDocsSearch: 'Tìm theo tên tài liệu',
  homeDeviceDocsKinds: 'Loại tài liệu',
  homeDeviceDocsKindAll: 'Tất cả',
  homeDeviceDocsKindHwp: 'HWP',
  homeDeviceDocsKindWord: 'Word',
  homeDeviceDocsKindExcel: 'Excel',
  homeDeviceDocsKindPdf: 'PDF',
  homeDeviceDocsKindPpt: 'PowerPoint',
  homeDeviceDocsKindOther: 'Khác',
  homeDeviceDocsCount: '{count} tài liệu',
  homeDeviceDocsNoMatch: 'Không có tài liệu phù hợp.',
  homeDeviceDocsMore: 'Hiện thêm {count}',
  homeDeviceDocsOpenFailed:
    'Không mở được tài liệu. Có thể tài liệu đã bị xóa hoặc quyền truy cập mọi tệp đã tắt.',
} as const satisfies Record<keyof typeof zh, string>
