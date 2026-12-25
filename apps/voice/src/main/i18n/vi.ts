import type { zh } from './zh'

export const vi = {
  recordingName: 'Bản ghi {when}',
  noteFiles: 'Ghi chú giọng nói',
  dlgSaveTitle: 'Lưu ghi chú giọng nói',
  dlgPickModel: 'Chọn tệp mô hình giọng nói',
  modelFiles: 'Mô hình giọng nói',
  dlgOpenSound: 'Mở tệp âm thanh',
  soundFiles: 'Tệp âm thanh',
  allFiles: 'Tất cả các tệp',

  dlgMakeTitle: 'Tạo tài liệu',
  filesHwp: 'Tài liệu HWP',
  filesWord: 'Tài liệu Word',
  filesExcel: 'Sổ làm việc Excel',
  filesCsv: 'CSV',
  filesMarkdown: 'Markdown',
  filesText: 'Văn bản',
  filesSubtitles: 'Phụ đề',
  replaceMsg: '“{name}” đã tồn tại. Thay thế?',
  replaceDetail: 'Nội dung hiện có trong tệp đó sẽ mất.',
  openNow: 'Tệp đó đang được mở. Hãy chọn tên khác.',
  failMake: 'Không thể tạo. Ghi chú vẫn như cũ. Hãy thử tên khác hoặc vị trí khác.',

  btnSave: 'Lưu',
  btnDontSave: 'Không lưu',
  btnCancel: 'Hủy',
  btnLater: 'Để sau',
  btnDiscard: 'Bỏ',
  btnDelete: 'Xóa',
  btnReplace: 'Thay thế',
  btnKeepRecording: 'Tiếp tục ghi âm',
  btnFinishAndClose: 'Kết thúc ghi âm và đóng',
  btnSaveAs: 'Lưu bằng tên khác',
  btnTryAgain: 'Thử lại',
  btnOk: 'OK',

  closeUnsavedMsg: 'Lưu các thay đổi của “{name}”?',
  closeUnsavedDetail: 'Nếu không lưu, những chỗ bạn đã sửa sẽ mất. Văn bản chép lời vẫn còn.',

  recordingMsg: 'Bạn đang ghi âm.',
  recordingTabDetail:
    'Nếu bạn tiếp tục ghi âm, chỉ thẻ bị đóng. Nút “Đang ghi âm” sẽ đưa thẻ trở lại.',
  recordingHideDetail:
    'Nếu bạn tiếp tục ghi âm, chỉ cửa sổ bị ẩn. Biểu tượng cạnh đồng hồ sẽ đưa cửa sổ trở lại.',
  recordingMinimizeDetail: 'Nếu bạn tiếp tục ghi âm, cửa sổ sẽ được thu nhỏ.',

  noAnswerMsg:
    'Chương trình ghi âm không trả lời nên việc ghi âm chưa kết thúc. Âm thanh đến lúc này vẫn ở trên máy tính này. Lát nữa hãy thử lại.',
  endedUnsettledMsg:
    'Đã kết thúc ghi âm. Âm thanh nằm trong danh sách bản ghi chưa lưu trên máy tính này.',

  settleMsg: 'Lưu bản ghi âm?',
  settleDetail:
    'Nếu chọn Để sau, bản ghi ở lại trong danh sách bản ghi chưa lưu trên máy tính này.',
  discardMsg: 'Bỏ bản ghi này?',
  discardDetail: 'Âm thanh sẽ bị xóa. Không thể hoàn tác.',
  discardAddedDetail: 'Chỉ phần bạn vừa ghi bị xóa. Ghi chú gốc vẫn còn. Không thể hoàn tác.',

  deleteMsg: 'Xóa bản ghi này?',
  deleteWithAddedDetail: 'Mọi phần đã ghi nối tiếp cũng bị xóa. Không thể hoàn tác.',
  deleteChangesMsg: 'Những chỗ đã sửa cũng sẽ mất.',
  deleteChangesDetail:
    'Không đọc được ghi chú mà bản ghi này được thêm vào, nên không thể đưa những chỗ sửa chưa lưu trở lại đó. Vẫn xóa?',
  deleteRefusedMsg: 'Bản ghi đang mở trong một thẻ hoặc vẫn đang được kiểm tra nên chưa bị xóa.',

  changedMsg: 'Ghi chú này đã được thay đổi ở nơi khác.',
  changedDetail:
    'Để giữ cả hai phiên bản, nội dung bạn thấy ở đây sẽ được lưu bằng tên khác. Tệp vẫn giữ nguyên.',
  goneMsg: 'Tệp của ghi chú này không còn nữa.',
  goneDetail: 'Có thể tệp đã bị di chuyển hoặc xóa. Hãy lưu nội dung bạn thấy ở đây bằng tên khác.',
  notReplacedMsg:
    'Không thể thay thế tệp một cách an toàn ở đây. Tệp gốc vẫn giữ nguyên. Hãy lưu bằng tên khác hoặc ở nơi khác.',
  inUseMsg: 'Chương trình khác đang dùng tệp này nên chưa lưu được.',
  inUseDetail:
    'Hãy đóng tệp trong chương trình đó hoặc chờ một lát rồi thử lại. Tệp gốc vẫn giữ nguyên.',
  openElsewhere: 'Tệp đó đang mở ở thẻ khác. Hãy chọn tên khác.',

  updateHeldMsg: 'GenOffice sẽ cài bản cập nhật khi bạn kết thúc ghi âm.',

  failNotANote: 'Tệp này không phải ghi chú giọng nói.',
  failTooLarge: 'Ghi chú giọng nói này quá lớn nên không mở được.',
  failUnreadable: 'Không thể đọc tệp.',
  failGone: 'Bản ghi này không còn nữa.',
  failNoRecorder:
    'Thiếu một thành phần của GenOffice mà ghi chú giọng nói cần. Hãy cài lại GenOffice.',
  failSave: 'Không thể lưu ghi chú. Bản ghi của bạn vẫn ở trên máy tính này.',
  failNoSpace: 'Ổ đĩa đã đầy. Bản ghi của bạn vẫn ở trên máy tính này.',
  failDeleteSound: 'Không thể xóa âm thanh.',

  trayRecording: 'Đang ghi âm',
  trayPaused: 'Đã tạm dừng ghi âm',
  trayOpen: 'Hiện bản ghi',
} satisfies Record<keyof typeof zh, string>
