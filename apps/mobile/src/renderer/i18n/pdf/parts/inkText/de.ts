import type { zh } from './zh'

export const de = {
  pdfInkTextHint:
    'Tippen Sie auf eine leere Stelle, um ein Textfeld einzufügen. Ein Textfeld verschieben Sie durch Ziehen und bearbeiten es durch Tippen; Dokumenttext ändern Sie durch Tippen direkt an Ort und Stelle.',
  pdfInkTextResize: 'Ziehen, um die Breite des Felds zu ändern',
  pdfInkTextRedrawOthers:
    'Textfelder aus anderen Apps werden neu gezeichnet und sehen danach etwas anders aus.',
  pdfInkTextReplied:
    'Bei einem Textfeld mit Antworten lassen sich Text und Format nicht ändern. Es kann nur verschoben oder gelöscht werden.',
} as const satisfies Record<keyof typeof zh, string>
