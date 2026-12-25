import type { zh } from './zh'

export const fr = {
  scanPaperLabel: 'Format de papier',
  scanPaperImageSize: 'Taille de l’image',
  scanQualityLabel: 'Qualité',
  scanQualityOriginal: 'Originale',
  scanQualityBalanced: 'Équilibrée',
  scanQualityCompact: 'Réduite',
  scanQualityEstimate: 'Taille estimée : ~{size}',
  scanRecentNamesLabel: 'Noms récents',
  scanCopyAllText: 'Copier tout le texte',
  scanCopiedTextToast: 'Texte de toutes les pages copié.',
  scanAskAi: 'Demander à l’IA',
  scanDeleteAfterExportConfirm: 'Exportation terminée. Supprimer ce lot ?',
  scanDeleteAfterExportDelete: 'Supprimer',
  scanDeleteAfterExportKeep: 'Conserver',
  scanErrStorageFull: 'Espace de stockage insuffisant. Votre lot reste enregistré.',
  scanErrCopyFailed: 'Impossible de copier le texte.',
} as const satisfies Record<keyof typeof zh, string>
