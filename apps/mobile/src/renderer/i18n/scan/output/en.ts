import type { zh } from './zh'

export const en = {
  scanPaperLabel: 'Paper size',
  scanPaperImageSize: 'Image size',
  scanQualityLabel: 'Quality',
  scanQualityOriginal: 'Original',
  scanQualityBalanced: 'Balanced',
  scanQualityCompact: 'Small',
  scanQualityEstimate: 'Estimated size: ~{size}',
  scanRecentNamesLabel: 'Recent names',
  scanCopyAllText: 'Copy all text',
  scanCopiedTextToast: 'Copied text from all pages.',
  scanAskAi: 'Ask AI',
  scanDeleteAfterExportConfirm: 'Export finished. Delete this bundle?',
  scanDeleteAfterExportDelete: 'Delete',
  scanDeleteAfterExportKeep: 'Keep',
  scanErrStorageFull: 'Not enough storage space. Your bundle is still saved.',
  scanErrCopyFailed: 'Could not copy text.',
} as const satisfies Record<keyof typeof zh, string>
