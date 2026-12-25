import type { zh } from './zh'

export const pl = {
  scanPaperLabel: 'Rozmiar papieru',
  scanPaperImageSize: 'Rozmiar obrazu',
  scanQualityLabel: 'Jakość',
  scanQualityOriginal: 'Oryginalna',
  scanQualityBalanced: 'Zrównoważona',
  scanQualityCompact: 'Mała',
  scanQualityEstimate: 'Szacowany rozmiar: ~{size}',
  scanRecentNamesLabel: 'Ostatnie nazwy',
  scanCopyAllText: 'Kopiuj cały tekst',
  scanCopiedTextToast: 'Skopiowano tekst ze wszystkich stron.',
  scanAskAi: 'Zapytaj AI',
  scanDeleteAfterExportConfirm: 'Eksport zakończony. Usunąć ten zestaw?',
  scanDeleteAfterExportDelete: 'Usuń',
  scanDeleteAfterExportKeep: 'Zachowaj',
  scanErrStorageFull: 'Brak wystarczającego miejsca w pamięci. Zestaw pozostał zapisany.',
  scanErrCopyFailed: 'Nie udało się skopiować tekstu.',
} as const satisfies Record<keyof typeof zh, string>
