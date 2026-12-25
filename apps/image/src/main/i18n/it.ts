import type { zh } from './zh'

export const it = {
  untitled: 'Immagine senza titolo',
  dlgSaveTitle: 'Salva immagine',
  btnSave: 'Salva',
  btnDontSave: 'Non salvare',
  btnCancel: 'Annulla',
  closeUnsavedMsg: 'Vuoi salvare le modifiche a questa immagine?',
  closeUnsavedDetail: 'Se non le salvi, le modifiche andranno perse.',
  flattenMsg: 'Le parti trasparenti diventeranno bianche. Salvare come JPEG?',
  flattenDetail: 'Per mantenere la trasparenza, salva come PNG o WebP.',
  failUnreadable: 'Impossibile leggere il file.',
  failNotPicture: 'Non è un’immagine PNG, JPEG, WebP, GIF o BMP.',
  photoFiles: 'Immagini',
  dlgPickPhotos: 'Scegli le foto',
  dlgPickFolder: 'Scegli una cartella',
  dlgPickSaveFolder: 'Scegli dove salvare',
  btnSaveHere: 'Salva qui',
  coveredFolder: 'Foto con volti coperti',
  convertedFolder: 'Foto convertite',
} satisfies Record<keyof typeof zh, string>
