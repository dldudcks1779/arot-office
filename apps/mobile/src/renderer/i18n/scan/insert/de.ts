import type { zh } from './zh'

export const de = {
  scanInsertEntry: 'Scannen & einfügen',
  scanInsertTitle: 'Scannen und einfügen',
  scanInsertStartHint:
    'Gescannte Seiten werden direkt in dieses PDF eingefügt und beim Schließen verworfen.',
  scanInsertAction: 'Einfügen',
  scanInsertPageSizeHint:
    'Eingefügte Seiten übernehmen die Größe der vorherigen Seite (bzw. der nächsten am Anfang).',
  scanInsertSheetCount: '{n} gescannte Seiten einfügen.',
  scanInsertPreparing: 'Gescannte Seiten werden vorbereitet…',
  scanInsertFailed: 'Gescannte Seiten konnten nicht eingefügt werden.',
} as const satisfies Record<keyof typeof zh, string>
