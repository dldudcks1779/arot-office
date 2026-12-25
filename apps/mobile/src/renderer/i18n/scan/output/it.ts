import type { zh } from './zh'

export const it = {
  scanPaperLabel: 'Formato carta',
  scanPaperImageSize: 'Dimensioni immagine',
  scanQualityLabel: 'Qualità',
  scanQualityOriginal: 'Originale',
  scanQualityBalanced: 'Bilanciata',
  scanQualityCompact: 'Ridotta',
  scanQualityEstimate: 'Dimensione stimata: ~{size}',
  scanRecentNamesLabel: 'Nomi recenti',
  scanCopyAllText: 'Copia tutto il testo',
  scanCopiedTextToast: 'Testo di tutte le pagine copiato.',
  scanAskAi: 'Chiedi all’IA',
  scanDeleteAfterExportConfirm: 'Esportazione completata. Eliminare questo gruppo?',
  scanDeleteAfterExportDelete: 'Elimina',
  scanDeleteAfterExportKeep: 'Conserva',
  scanErrStorageFull: 'Spazio di archiviazione insufficiente. Il gruppo resta salvato.',
  scanErrCopyFailed: 'Impossibile copiare il testo.',
} as const satisfies Record<keyof typeof zh, string>
