import type { zh } from './zh'

export const es = {
  imagePagesAdded: 'Páginas añadidas a partir de imágenes y guardadas: {n}',
  imagePagesSkipped: 'Imágenes que no se pudieron leer y se omitieron: {n}',
  imagePagesNone:
    'Ninguno de los archivos soltados es una imagen que pueda convertirse en página (JPG, PNG, WebP, GIF, BMP).',
} satisfies Record<keyof typeof zh, string>
