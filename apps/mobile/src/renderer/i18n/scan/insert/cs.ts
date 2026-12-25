import type { zh } from './zh'

export const cs = {
  scanInsertEntry: 'Skenovat a vložit',
  scanInsertTitle: 'Skenovat a vložit',
  scanInsertStartHint:
    'Naskenované stránky se vloží do tohoto PDF a po zavření se dočasný sken smaže.',
  scanInsertAction: 'Vložit',
  scanInsertPageSizeHint:
    'Vložené stránky odpovídají velikosti předchozí stránky (nebo následující při vložení na začátek).',
  scanInsertSheetCount: 'Vložit {n} naskenovaných stránek.',
  scanInsertPreparing: 'Příprava naskenovaných stránek…',
  scanInsertFailed: 'Naskenované stránky se nepodařilo vložit.',
} as const satisfies Record<keyof typeof zh, string>
