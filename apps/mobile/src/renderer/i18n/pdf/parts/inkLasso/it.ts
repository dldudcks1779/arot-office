import type { zh } from './zh'

export const it = {
  pdfInkLassoHint:
    'Cerchia la scrittura con la penna per spostarla, ridimensionarla, ruotarla, cambiarne il colore o copiarla',
  pdfInkLassoMenu: 'Scrittura selezionata',
  pdfInkLassoFrame: 'Selezione, trascina per spostare',
  pdfInkLassoResize: 'Ridimensiona',
  pdfInkLassoRotate: 'Ruota',
  pdfInkLassoCopy: 'Copia',
  pdfInkLassoCut: 'Taglia',
  pdfInkLassoPaste: 'Incolla',
  pdfInkLassoDelete: 'Elimina',
  pdfInkLassoCopied: 'Copiato',
  pdfInkLassoHasReplies: 'La scrittura con risposte si può solo spostare o eliminare per intero',
} as const satisfies Record<keyof typeof zh, string>
