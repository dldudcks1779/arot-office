import type { zh } from './zh'

export const it = {
  pdfInkTextHint:
    'Tocca uno spazio vuoto per aggiungere una casella di testo. Trascina la casella per spostarla e toccala per modificarla; tocca il testo del documento per cambiarlo sul posto.',
  pdfInkTextResize: 'Trascina per cambiare la larghezza della casella',
  pdfInkTextRedrawOthers:
    'Le caselle di testo create in altre app vengono ridisegnate e cambieranno leggermente aspetto.',
  pdfInkTextReplied:
    'Una casella di testo con risposte non può cambiare testo o formato. Puoi solo spostarla o eliminarla.',
} as const satisfies Record<keyof typeof zh, string>
