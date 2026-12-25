import type { zh } from './zh'

export const nl = {
  untitled: 'Naamloze afbeelding',
  dlgSaveTitle: 'Afbeelding opslaan',
  btnSave: 'Opslaan',
  btnDontSave: 'Niet opslaan',
  btnCancel: 'Annuleren',
  closeUnsavedMsg: 'Wilt u de wijzigingen in deze afbeelding opslaan?',
  closeUnsavedDetail: 'Als u niet opslaat, gaan uw wijzigingen verloren.',
  flattenMsg: 'Doorzichtige delen worden wit. Opslaan als JPEG?',
  flattenDetail: 'Sla op als PNG of WebP om de transparantie te behouden.',
  failUnreadable: 'Het bestand kan niet worden gelezen.',
  failNotPicture: 'Dit is geen PNG-, JPEG-, WebP-, GIF- of BMP-afbeelding.',
  photoFiles: 'Afbeeldingen',
  dlgPickPhotos: 'Foto’s kiezen',
  dlgPickFolder: 'Een map kiezen',
  dlgPickSaveFolder: 'Kiezen waar u opslaat',
  btnSaveHere: 'Hier opslaan',
  coveredFolder: 'Foto’s met bedekte gezichten',
  convertedFolder: 'Omgezette foto’s',
} satisfies Record<keyof typeof zh, string>
