import type { zh } from './zh'

export const ms = {
  untitled: 'Imej Tanpa Tajuk',
  dlgSaveTitle: 'Simpan Imej',
  btnSave: 'Simpan',
  btnDontSave: 'Jangan Simpan',
  btnCancel: 'Batal',
  closeUnsavedMsg: 'Simpan perubahan pada imej ini?',
  closeUnsavedDetail: 'Perubahan anda akan hilang jika tidak disimpan.',
  flattenMsg: 'Bahagian telus akan menjadi putih. Simpan sebagai JPEG?',
  flattenDetail: 'Untuk mengekalkan ketelusan, simpan sebagai PNG atau WebP.',
  failUnreadable: 'Fail tidak dapat dibaca.',
  failNotPicture: 'Ini bukan imej PNG, JPEG, WebP, GIF atau BMP.',
  photoFiles: 'Imej',
  dlgPickPhotos: 'Pilih Foto',
  dlgPickFolder: 'Pilih Folder',
  dlgPickSaveFolder: 'Pilih Tempat Menyimpan',
  btnSaveHere: 'Simpan di Sini',
  coveredFolder: 'Foto dengan wajah ditutup',
  convertedFolder: 'Foto yang ditukar',
} satisfies Record<keyof typeof zh, string>
