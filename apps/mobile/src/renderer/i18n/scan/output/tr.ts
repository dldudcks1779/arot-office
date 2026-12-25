import type { zh } from './zh'

export const tr = {
  scanPaperLabel: 'Kağıt boyutu',
  scanPaperImageSize: 'Görsel boyutu',
  scanQualityLabel: 'Kalite',
  scanQualityOriginal: 'Orijinal',
  scanQualityBalanced: 'Dengeli',
  scanQualityCompact: 'Küçük',
  scanQualityEstimate: 'Tahmini boyut: ~{size}',
  scanRecentNamesLabel: 'Son adlar',
  scanCopyAllText: 'Tüm metni kopyala',
  scanCopiedTextToast: 'Tüm sayfalardaki metin kopyalandı.',
  scanAskAi: 'Yapay zekaya sor',
  scanDeleteAfterExportConfirm: 'Dışa aktarma tamamlandı. Bu paket silinsin mi?',
  scanDeleteAfterExportDelete: 'Sil',
  scanDeleteAfterExportKeep: 'Sakla',
  scanErrStorageFull: 'Yeterli depolama alanı yok. Paketiniz hâlâ kayıtlı.',
  scanErrCopyFailed: 'Metin kopyalanamadı.',
} as const satisfies Record<keyof typeof zh, string>
