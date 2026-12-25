import type { zh } from './zh'

export const es = {
  pdfDropPagesAdded: 'Páginas insertadas y guardadas: {n}',
  pdfDropSkipped: 'Archivos que no se pudieron insertar: {n}',
  pdfDropNone: 'Ninguno de los archivos soltados es un PDF o una imagen que se pueda insertar.',
  pdfDropPwBody:
    '«{name}» está protegido con contraseña. Escriba la contraseña para insertar sus páginas.',
  pdfDropPwSubmit: 'Insertar',
} satisfies Record<keyof typeof zh, string>
