import type { zh } from './zh'

export const vi = {
  untitled: 'Hình ảnh chưa đặt tên',
  dlgSaveTitle: 'Lưu hình ảnh',
  btnSave: 'Lưu',
  btnDontSave: 'Không lưu',
  btnCancel: 'Hủy',
  closeUnsavedMsg: 'Bạn có muốn lưu thay đổi của hình ảnh này không?',
  closeUnsavedDetail: 'Thay đổi sẽ mất nếu bạn không lưu.',
  flattenMsg: 'Các phần trong suốt sẽ thành màu trắng. Lưu dưới dạng JPEG?',
  flattenDetail: 'Để giữ độ trong suốt, hãy lưu dưới dạng PNG hoặc WebP.',
  failUnreadable: 'Không thể đọc tệp.',
  failNotPicture: 'Đây không phải hình ảnh PNG, JPEG, WebP, GIF hoặc BMP.',
  photoFiles: 'Hình ảnh',
  dlgPickPhotos: 'Chọn ảnh',
  dlgPickFolder: 'Chọn thư mục',
  dlgPickSaveFolder: 'Chọn nơi lưu',
  btnSaveHere: 'Lưu vào đây',
  coveredFolder: 'Ảnh đã che mặt',
  convertedFolder: 'Ảnh đã chuyển đổi',
} satisfies Record<keyof typeof zh, string>
