import type { zh } from './zh'

export const tr = {
  untitled: 'Adsız Görüntü',
  dlgSaveTitle: 'Görüntüyü Kaydet',
  btnSave: 'Kaydet',
  btnDontSave: 'Kaydetme',
  btnCancel: 'İptal',
  closeUnsavedMsg: 'Bu görüntüdeki değişiklikler kaydedilsin mi?',
  closeUnsavedDetail: 'Kaydetmezseniz değişiklikleriniz kaybolur.',
  flattenMsg: 'Saydam bölümler beyaz olacak. JPEG olarak kaydedilsin mi?',
  flattenDetail: 'Saydamlığı korumak için PNG veya WebP olarak kaydedin.',
  failUnreadable: 'Dosya okunamıyor.',
  failNotPicture: 'Bu bir PNG, JPEG, WebP, GIF veya BMP görüntüsü değil.',
  photoFiles: 'Görüntüler',
  dlgPickPhotos: 'Fotoğraf seçin',
  dlgPickFolder: 'Klasör seçin',
  dlgPickSaveFolder: 'Kaydedilecek yeri seçin',
  btnSaveHere: 'Buraya kaydet',
  coveredFolder: 'Yüzleri kapatılmış fotoğraflar',
  convertedFolder: 'Dönüştürülen fotoğraflar',
} satisfies Record<keyof typeof zh, string>
