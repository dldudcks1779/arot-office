import type { zh } from './zh'

export const pl = {
  untitled: 'Obraz bez tytułu',
  dlgSaveTitle: 'Zapisywanie obrazu',
  btnSave: 'Zapisz',
  btnDontSave: 'Nie zapisuj',
  btnCancel: 'Anuluj',
  closeUnsavedMsg: 'Czy zapisać zmiany w tym obrazie?',
  closeUnsavedDetail: 'Jeśli ich nie zapiszesz, zmiany zostaną utracone.',
  flattenMsg: 'Przezroczyste miejsca staną się białe. Zapisać jako JPEG?',
  flattenDetail: 'Aby zachować przezroczystość, zapisz jako PNG lub WebP.',
  failUnreadable: 'Nie można odczytać pliku.',
  failNotPicture: 'To nie jest obraz PNG, JPEG, WebP, GIF ani BMP.',
  photoFiles: 'Obrazy',
  dlgPickPhotos: 'Wybierz zdjęcia',
  dlgPickFolder: 'Wybierz folder',
  dlgPickSaveFolder: 'Wybierz miejsce zapisu',
  btnSaveHere: 'Zapisz tutaj',
  coveredFolder: 'Zdjęcia z zakrytymi twarzami',
  convertedFolder: 'Przekonwertowane zdjęcia',
} satisfies Record<keyof typeof zh, string>
