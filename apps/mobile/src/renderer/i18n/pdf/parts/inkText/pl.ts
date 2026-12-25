import type { zh } from './zh'

export const pl = {
  pdfInkTextHint:
    'Stuknij puste miejsce, aby dodać pole tekstowe. Przeciągnij pole, aby je przenieść, i stuknij, aby je edytować; stuknij tekst dokumentu, aby zmienić go w miejscu.',
  pdfInkTextResize: 'Przeciągnij, aby zmienić szerokość pola',
  pdfInkTextRedrawOthers:
    'Pola tekstowe z innych aplikacji zostaną narysowane ponownie i będą wyglądać nieco inaczej.',
  pdfInkTextReplied:
    'W polu tekstowym z odpowiedziami nie można zmienić tekstu ani formatu. Można je tylko przenieść lub usunąć.',
} as const satisfies Record<keyof typeof zh, string>
