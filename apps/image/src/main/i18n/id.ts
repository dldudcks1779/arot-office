import type { zh } from './zh'

export const id = {
  untitled: 'Gambar Tanpa Judul',
  dlgSaveTitle: 'Simpan Gambar',
  btnSave: 'Simpan',
  btnDontSave: 'Jangan Simpan',
  btnCancel: 'Batal',
  closeUnsavedMsg: 'Simpan perubahan pada gambar ini?',
  closeUnsavedDetail: 'Perubahan akan hilang jika tidak disimpan.',
  flattenMsg: 'Bagian transparan akan menjadi putih. Simpan sebagai JPEG?',
  flattenDetail: 'Agar tetap transparan, simpan sebagai PNG atau WebP.',
  failUnreadable: 'File tidak dapat dibaca.',
  failNotPicture: 'Ini bukan gambar PNG, JPEG, WebP, GIF, atau BMP.',
  photoFiles: 'Gambar',
  dlgPickPhotos: 'Pilih Foto',
  dlgPickFolder: 'Pilih Folder',
  dlgPickSaveFolder: 'Pilih Tempat Menyimpan',
  btnSaveHere: 'Simpan di Sini',
  coveredFolder: 'Foto dengan wajah tertutup',
  convertedFolder: 'Foto hasil konversi',
} satisfies Record<keyof typeof zh, string>
