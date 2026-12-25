import type { zh } from './zh'

export const nl = {
  scanPaperLabel: 'Papierformaat',
  scanPaperImageSize: 'Afbeeldingsgrootte',
  scanQualityLabel: 'Kwaliteit',
  scanQualityOriginal: 'Origineel',
  scanQualityBalanced: 'Gebalanceerd',
  scanQualityCompact: 'Klein',
  scanQualityEstimate: 'Geschatte grootte: ~{size}',
  scanRecentNamesLabel: 'Recente namen',
  scanCopyAllText: 'Alle tekst kopiëren',
  scanCopiedTextToast: 'Tekst van alle pagina’s gekopieerd.',
  scanAskAi: 'Vraag AI',
  scanDeleteAfterExportConfirm: 'Exporteren voltooid. Deze bundel verwijderen?',
  scanDeleteAfterExportDelete: 'Verwijderen',
  scanDeleteAfterExportKeep: 'Bewaren',
  scanErrStorageFull: 'Onvoldoende opslagruimte. Uw bundel blijft bewaard.',
  scanErrCopyFailed: 'Kan tekst niet kopiëren.',
} as const satisfies Record<keyof typeof zh, string>
