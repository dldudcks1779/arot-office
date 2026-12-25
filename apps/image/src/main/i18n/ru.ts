import type { zh } from './zh'

export const ru = {
  untitled: 'Изображение без названия',
  dlgSaveTitle: 'Сохранение изображения',
  btnSave: 'Сохранить',
  btnDontSave: 'Не сохранять',
  btnCancel: 'Отмена',
  closeUnsavedMsg: 'Сохранить изменения в этом изображении?',
  closeUnsavedDetail: 'Если не сохранить, изменения будут потеряны.',
  flattenMsg: 'Прозрачные области станут белыми. Сохранить как JPEG?',
  flattenDetail: 'Чтобы сохранить прозрачность, выберите PNG или WebP.',
  failUnreadable: 'Не удаётся прочитать файл.',
  failNotPicture: 'Это не изображение PNG, JPEG, WebP, GIF или BMP.',
  photoFiles: 'Изображения',
  dlgPickPhotos: 'Выбор фотографий',
  dlgPickFolder: 'Выбор папки',
  dlgPickSaveFolder: 'Куда сохранить',
  btnSaveHere: 'Сохранить сюда',
  coveredFolder: 'Фото со скрытыми лицами',
  convertedFolder: 'Преобразованные фото',
} satisfies Record<keyof typeof zh, string>
