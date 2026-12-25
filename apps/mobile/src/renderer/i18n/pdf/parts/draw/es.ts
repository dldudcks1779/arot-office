import type { zh } from './zh'

export const es = {
  pdfDrawFirstHint: 'Un dedo dibuja, dos dedos mueven la vista',
  pdfDrawColorRed: 'Rojo',
  pdfDrawColorYellow: 'Amarillo',
  pdfDrawColorGreen: 'Verde',
  pdfDrawColorBlue: 'Azul',
  pdfDrawColorBlack: 'Negro',
  pdfDrawRefused: 'No se puede dibujar ahora. Inténtalo de nuevo en un momento.',
} as const satisfies Record<keyof typeof zh, string>
