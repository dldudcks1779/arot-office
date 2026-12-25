import type { zh } from './zh'

export const it = {
  scanInsertEntry: 'Scansiona e inserisci',
  scanInsertTitle: 'Scansiona e inserisci',
  scanInsertStartHint:
    'Le pagine scansionate vengono inserite in questo PDF e rimosse alla chiusura.',
  scanInsertAction: 'Inserisci',
  scanInsertPageSizeHint:
    'Le pagine inserite corrispondono alle dimensioni della pagina precedente (o della successiva se all’inizio).',
  scanInsertSheetCount: 'Inserisci {n} pagine scansionate.',
  scanInsertPreparing: 'Preparazione delle pagine scansionate…',
  scanInsertFailed: 'Impossibile inserire le pagine scansionate.',
} as const satisfies Record<keyof typeof zh, string>
