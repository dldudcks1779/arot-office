import type { zh } from './zh'

export const es = {
  untitled: 'Imagen sin título',
  dlgSaveTitle: 'Guardar imagen',
  btnSave: 'Guardar',
  btnDontSave: 'No guardar',
  btnCancel: 'Cancelar',
  closeUnsavedMsg: '¿Desea guardar los cambios de esta imagen?',
  closeUnsavedDetail: 'Si no los guarda, los cambios se perderán.',
  flattenMsg: 'Las partes transparentes se volverán blancas. ¿Guardar como JPEG?',
  flattenDetail: 'Para conservar la transparencia, guarde como PNG o WebP.',
  failUnreadable: 'No se puede leer el archivo.',
  failNotPicture: 'No es una imagen PNG, JPEG, WebP, GIF ni BMP.',
  photoFiles: 'Imágenes',
  dlgPickPhotos: 'Elegir fotos',
  dlgPickFolder: 'Elegir una carpeta',
  dlgPickSaveFolder: 'Elegir dónde guardar',
  btnSaveHere: 'Guardar aquí',
  coveredFolder: 'Fotos con caras tapadas',
  convertedFolder: 'Fotos convertidas',
} satisfies Record<keyof typeof zh, string>
