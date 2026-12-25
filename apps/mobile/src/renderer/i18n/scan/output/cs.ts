import type { zh } from './zh'

export const cs = {
  scanPaperLabel: 'Velikost papíru',
  scanPaperImageSize: 'Velikost obrázku',
  scanQualityLabel: 'Kvalita',
  scanQualityOriginal: 'Původní',
  scanQualityBalanced: 'Vyvážená',
  scanQualityCompact: 'Malá',
  scanQualityEstimate: 'Odhadovaná velikost: ~{size}',
  scanRecentNamesLabel: 'Nedávné názvy',
  scanCopyAllText: 'Kopírovat veškerý text',
  scanCopiedTextToast: 'Text všech stránek byl zkopírován.',
  scanAskAi: 'Zeptat se AI',
  scanDeleteAfterExportConfirm: 'Export dokončen. Smazat tuto sadu?',
  scanDeleteAfterExportDelete: 'Smazat',
  scanDeleteAfterExportKeep: 'Ponechat',
  scanErrStorageFull: 'Nedostatek úložného prostoru. Sada zůstává uložena.',
  scanErrCopyFailed: 'Text se nepodařilo zkopírovat.',
} as const satisfies Record<keyof typeof zh, string>
