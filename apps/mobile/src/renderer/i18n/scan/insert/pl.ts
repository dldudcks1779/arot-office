import type { zh } from './zh'

export const pl = {
  scanInsertEntry: 'Skanuj i wstaw',
  scanInsertTitle: 'Skanuj i wstaw',
  scanInsertStartHint: 'Zeskanowane strony są wstawiane do tego pliku PDF i usuwane po zamknięciu.',
  scanInsertAction: 'Wstaw',
  scanInsertPageSizeHint:
    'Wstawione strony dopasowują rozmiar do poprzedniej strony (lub następnej przy wstawieniu na początku).',
  scanInsertSheetCount: 'Wstaw {n} zeskanowanych stron.',
  scanInsertPreparing: 'Przygotowywanie zeskanowanych stron…',
  scanInsertFailed: 'Nie udało się wstawić zeskanowanych stron.',
} as const satisfies Record<keyof typeof zh, string>
