import type { zh } from './zh'

export const vi = {
  recording: 'Đang ghi âm',
  paused: 'Đã tạm dừng',
  showRecording: 'Đến bản ghi',
  unsavedTitle: 'Bản ghi chưa lưu',
  recordedOn: 'Ghi lúc {when}',
  addedTo: 'Ghi nối tiếp {name}',
  unread: 'Có âm thanh không đọc được',
  endedDisk: 'Đã kết thúc ghi âm: hết chỗ trống',
  endedAppAbsent: 'Đã kết thúc ghi âm: ứng dụng đã đóng',
  endedSystem: 'Đã kết thúc ghi âm: máy tính đã tắt hoặc đăng xuất',
  endedBroken: 'Ghi âm đã bị gián đoạn',
  checking: 'Đang kiểm tra',
  open: 'Mở',
  delete: 'Xóa',
  openOne: 'Mở {name}',
  deleteOne: 'Xóa {name}',
  models: 'Mô hình chép lời',
  modelsDesc:
    'Các mô hình chuyển bản ghi thành chữ chiếm {size} trên máy tính này. Nếu xóa, chúng sẽ được tải lại khi cần.',
  modelsDelete: 'Xóa các mô hình',
  modelsConfirm:
    'Xóa các mô hình chép lời? Việc chép lời đang chạy sẽ dừng. Bản ghi và văn bản vẫn còn.',
  modelsFailed: 'Không thể xóa các mô hình.',
} satisfies Record<keyof typeof zh, string>
