import type { zh } from './zh'

export const de = {
  untitled: 'Unbenanntes Bild',
  dlgSaveTitle: 'Bild speichern',
  btnSave: 'Speichern',
  btnDontSave: 'Nicht speichern',
  btnCancel: 'Abbrechen',
  closeUnsavedMsg: 'Möchten Sie die Änderungen an diesem Bild speichern?',
  closeUnsavedDetail: 'Ohne Speichern gehen Ihre Änderungen verloren.',
  flattenMsg: 'Transparente Bereiche werden weiß. Als JPEG speichern?',
  flattenDetail: 'Um die Transparenz zu behalten, speichern Sie als PNG oder WebP.',
  failUnreadable: 'Die Datei kann nicht gelesen werden.',
  failNotPicture: 'Das ist kein PNG-, JPEG-, WebP-, GIF- oder BMP-Bild.',
  photoFiles: 'Bilder',
  dlgPickPhotos: 'Fotos auswählen',
  dlgPickFolder: 'Ordner auswählen',
  dlgPickSaveFolder: 'Speicherort auswählen',
  btnSaveHere: 'Hier speichern',
  coveredFolder: 'Fotos mit verdeckten Gesichtern',
  convertedFolder: 'Umgewandelte Fotos',
} satisfies Record<keyof typeof zh, string>
