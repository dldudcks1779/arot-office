import type { zh } from './zh'

export const pt = {
  untitled: 'Imagem sem título',
  dlgSaveTitle: 'Salvar imagem',
  btnSave: 'Salvar',
  btnDontSave: 'Não salvar',
  btnCancel: 'Cancelar',
  closeUnsavedMsg: 'Deseja salvar as alterações desta imagem?',
  closeUnsavedDetail: 'Se você não salvar, as alterações serão perdidas.',
  flattenMsg: 'As partes transparentes ficarão brancas. Salvar como JPEG?',
  flattenDetail: 'Para manter a transparência, salve como PNG ou WebP.',
  failUnreadable: 'Não é possível ler o arquivo.',
  failNotPicture: 'Esta não é uma imagem PNG, JPEG, WebP, GIF ou BMP.',
  photoFiles: 'Imagens',
  dlgPickPhotos: 'Escolher fotos',
  dlgPickFolder: 'Escolher uma pasta',
  dlgPickSaveFolder: 'Escolher onde salvar',
  btnSaveHere: 'Salvar aqui',
  coveredFolder: 'Fotos com rostos cobertos',
  convertedFolder: 'Fotos convertidas',
} satisfies Record<keyof typeof zh, string>
