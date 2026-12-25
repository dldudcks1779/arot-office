import type { zh } from './zh'

export const ms = {
  scanPaperLabel: 'Saiz kertas',
  scanPaperImageSize: 'Saiz imej',
  scanQualityLabel: 'Kualiti',
  scanQualityOriginal: 'Asal',
  scanQualityBalanced: 'Seimbang',
  scanQualityCompact: 'Kecil',
  scanQualityEstimate: 'Anggaran saiz: ~{size}',
  scanRecentNamesLabel: 'Nama terkini',
  scanCopyAllText: 'Salin semua teks',
  scanCopiedTextToast: 'Teks daripada semua halaman telah disalin.',
  scanAskAi: 'Tanya AI',
  scanDeleteAfterExportConfirm: 'Eksport selesai. Padam himpunan ini?',
  scanDeleteAfterExportDelete: 'Padam',
  scanDeleteAfterExportKeep: 'Simpan',
  scanErrStorageFull: 'Ruang storan tidak mencukupi. Himpunan anda masih disimpan.',
  scanErrCopyFailed: 'Tidak dapat menyalin teks.',
} as const satisfies Record<keyof typeof zh, string>
