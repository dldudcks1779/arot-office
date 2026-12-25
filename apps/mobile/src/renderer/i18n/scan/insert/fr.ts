import type { zh } from './zh'

export const fr = {
  scanInsertEntry: 'Numériser et insérer',
  scanInsertTitle: 'Numériser et insérer',
  scanInsertStartHint:
    'Les pages numérisées sont insérées dans ce PDF et supprimées à la fermeture.',
  scanInsertAction: 'Insérer',
  scanInsertPageSizeHint:
    'Les pages insérées adoptent la taille de la page précédente (ou de la suivante au début).',
  scanInsertSheetCount: 'Insérer {n} pages numérisées.',
  scanInsertPreparing: 'Préparation des pages numérisées…',
  scanInsertFailed: 'Impossible d’insérer les pages numérisées.',
} as const satisfies Record<keyof typeof zh, string>
