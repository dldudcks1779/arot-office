import type { zh } from './zh'

export const id = {
  scanPaperLabel: 'Ukuran kertas',
  scanPaperImageSize: 'Ukuran gambar',
  scanQualityLabel: 'Kualitas',
  scanQualityOriginal: 'Asli',
  scanQualityBalanced: 'Seimbang',
  scanQualityCompact: 'Kecil',
  scanQualityEstimate: 'Perkiraan ukuran: ~{size}',
  scanRecentNamesLabel: 'Nama terbaru',
  scanCopyAllText: 'Salin semua teks',
  scanCopiedTextToast: 'Teks dari semua halaman telah disalin.',
  scanAskAi: 'Tanya AI',
  scanDeleteAfterExportConfirm: 'Ekspor selesai. Hapus bundel ini?',
  scanDeleteAfterExportDelete: 'Hapus',
  scanDeleteAfterExportKeep: 'Simpan',
  scanErrStorageFull: 'Ruang penyimpanan tidak cukup. Bundel Anda tetap tersimpan.',
  scanErrCopyFailed: 'Tidak dapat menyalin teks.',
} as const satisfies Record<keyof typeof zh, string>
