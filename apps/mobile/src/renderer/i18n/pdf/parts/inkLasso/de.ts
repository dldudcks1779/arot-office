import type { zh } from './zh'

export const de = {
  pdfInkLassoHint:
    'Handschrift mit dem Stift umkreisen, dann verschieben, skalieren, drehen, umfärben oder kopieren',
  pdfInkLassoMenu: 'Ausgewählte Handschrift',
  pdfInkLassoFrame: 'Auswahl, zum Verschieben ziehen',
  pdfInkLassoResize: 'Größe ändern',
  pdfInkLassoRotate: 'Drehen',
  pdfInkLassoCopy: 'Kopieren',
  pdfInkLassoCut: 'Ausschneiden',
  pdfInkLassoPaste: 'Einfügen',
  pdfInkLassoDelete: 'Löschen',
  pdfInkLassoCopied: 'Kopiert',
  pdfInkLassoHasReplies: 'Handschrift mit Antworten kann nur verschoben oder ganz gelöscht werden',
} as const satisfies Record<keyof typeof zh, string>
