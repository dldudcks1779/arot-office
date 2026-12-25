import type { zh } from './zh'

export const cs = {
  pdfDrawFirstHint: 'Jeden prst kreslí, dvěma prsty posouváte zobrazení',
  pdfDrawColorRed: 'Červená',
  pdfDrawColorYellow: 'Žlutá',
  pdfDrawColorGreen: 'Zelená',
  pdfDrawColorBlue: 'Modrá',
  pdfDrawColorBlack: 'Černá',
  pdfDrawRefused: 'Teď nelze kreslit. Zkuste to za chvíli znovu.',
} as const satisfies Record<keyof typeof zh, string>
