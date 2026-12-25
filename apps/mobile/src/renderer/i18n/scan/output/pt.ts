import type { zh } from './zh'

export const pt = {
  scanPaperLabel: 'Tamanho do papel',
  scanPaperImageSize: 'Tamanho da imagem',
  scanQualityLabel: 'Qualidade',
  scanQualityOriginal: 'Original',
  scanQualityBalanced: 'Equilibrada',
  scanQualityCompact: 'Pequena',
  scanQualityEstimate: 'Tamanho estimado: ~{size}',
  scanRecentNamesLabel: 'Nomes recentes',
  scanCopyAllText: 'Copiar todo o texto',
  scanCopiedTextToast: 'Texto de todas as páginas copiado.',
  scanAskAi: 'Perguntar à IA',
  scanDeleteAfterExportConfirm: 'Exportação concluída. Excluir este conjunto?',
  scanDeleteAfterExportDelete: 'Excluir',
  scanDeleteAfterExportKeep: 'Manter',
  scanErrStorageFull: 'Espaço de armazenamento insuficiente. O conjunto continua salvo.',
  scanErrCopyFailed: 'Não foi possível copiar o texto.',
} as const satisfies Record<keyof typeof zh, string>
