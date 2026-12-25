import type { zh } from './zh'

export const it = {
  pdfDropPagesAdded: 'Pagine inserite e salvate: {n}',
  pdfDropSkipped: 'File non inseriti: {n}',
  pdfDropNone: 'Nessuno dei file trascinati è un PDF o un’immagine che si possa inserire.',
  pdfDropPwBody: '"{name}" è protetto da password. Inserisci la password per inserirne le pagine.',
  pdfDropPwSubmit: 'Inserisci',
} satisfies Record<keyof typeof zh, string>
