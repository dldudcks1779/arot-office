import type { zh } from './zh'

export const cs = {
  pdfInkLassoHint:
    'Obkreslete rukopis perem a pak ho můžete přesunout, změnit velikost, otočit, přebarvit nebo zkopírovat',
  pdfInkLassoMenu: 'Vybraný rukopis',
  pdfInkLassoFrame: 'Výběr, přetažením přesunete',
  pdfInkLassoResize: 'Změnit velikost',
  pdfInkLassoRotate: 'Otočit',
  pdfInkLassoCopy: 'Kopírovat',
  pdfInkLassoCut: 'Vyjmout',
  pdfInkLassoPaste: 'Vložit',
  pdfInkLassoDelete: 'Smazat',
  pdfInkLassoCopied: 'Zkopírováno',
  pdfInkLassoHasReplies: 'Rukopis s odpověďmi lze jen přesunout nebo smazat celý',
} as const satisfies Record<keyof typeof zh, string>
