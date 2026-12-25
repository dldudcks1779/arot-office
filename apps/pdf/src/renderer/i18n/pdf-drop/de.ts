import type { zh } from './zh'

export const de = {
  pdfDropPagesAdded: 'Eingefügte und gespeicherte Seiten: {n}',
  pdfDropSkipped: 'Nicht eingefügte Dateien: {n}',
  pdfDropNone: 'Keine der abgelegten Dateien ist ein PDF oder Bild, das eingefügt werden kann.',
  pdfDropPwBody:
    '„{name}“ ist kennwortgeschützt. Geben Sie das Kennwort ein, um die Seiten einzufügen.',
  pdfDropPwSubmit: 'Einfügen',
} satisfies Record<keyof typeof zh, string>
