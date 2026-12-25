import type { zh } from './zh'

export const ru = {
  pdfDrawFirstHint: 'Один палец рисует, двумя пальцами двигайте страницу',
  pdfDrawColorRed: 'Красный',
  pdfDrawColorYellow: 'Жёлтый',
  pdfDrawColorGreen: 'Зелёный',
  pdfDrawColorBlue: 'Синий',
  pdfDrawColorBlack: 'Чёрный',
  pdfDrawRefused: 'Сейчас рисовать нельзя. Повторите попытку чуть позже.',
} as const satisfies Record<keyof typeof zh, string>
