import type { zh } from './zh'

export const pt = {
  pdfDrawFirstHint: 'Um dedo desenha, dois dedos movem a vista',
  pdfDrawColorRed: 'Vermelho',
  pdfDrawColorYellow: 'Amarelo',
  pdfDrawColorGreen: 'Verde',
  pdfDrawColorBlue: 'Azul',
  pdfDrawColorBlack: 'Preto',
  pdfDrawRefused: 'Não é possível desenhar agora. Tente novamente em instantes.',
} as const satisfies Record<keyof typeof zh, string>
