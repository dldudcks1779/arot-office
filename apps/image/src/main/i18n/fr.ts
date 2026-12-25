import type { zh } from './zh'

export const fr = {
  untitled: 'Image sans titre',
  dlgSaveTitle: 'Enregistrer l’image',
  btnSave: 'Enregistrer',
  btnDontSave: 'Ne pas enregistrer',
  btnCancel: 'Annuler',
  closeUnsavedMsg: 'Voulez-vous enregistrer les modifications de cette image ?',
  closeUnsavedDetail: 'Vos modifications seront perdues si vous ne les enregistrez pas.',
  flattenMsg: 'Les parties transparentes deviendront blanches. Enregistrer en JPEG ?',
  flattenDetail: 'Pour garder la transparence, enregistrez en PNG ou en WebP.',
  failUnreadable: 'Impossible de lire le fichier.',
  failNotPicture: 'Ce n’est pas une image PNG, JPEG, WebP, GIF ou BMP.',
  photoFiles: 'Images',
  dlgPickPhotos: 'Choisir des photos',
  dlgPickFolder: 'Choisir un dossier',
  dlgPickSaveFolder: 'Choisir où enregistrer',
  btnSaveHere: 'Enregistrer ici',
  coveredFolder: 'Photos aux visages masqués',
  convertedFolder: 'Photos converties',
} satisfies Record<keyof typeof zh, string>
