import type { zh } from './zh'

export const id = {
  scanBookTabSource: 'Sumber',
  scanBookKindLabel: 'Jenis pemrosesan',
  scanBookKindDocument: 'Dokumen',
  scanBookKindBook: 'Buku',
  scanBookLayoutLabel: 'Tata letak halaman',
  scanBookLayoutSingle: 'Satu halaman',
  scanBookLayoutSpread: 'Dua halaman',
  scanBookOrderLabel: 'Urutan halaman',
  scanBookOrderLeftFirst: 'Kiri dulu',
  scanBookOrderRightFirst: 'Kanan dulu',
  scanBookFingerTitle: 'Hapus jari',
  scanBookFingerHint: 'Menghapus jari yang menekan tepi halaman.',
  scanBookSplitLabel: 'Garis pemisah',
  scanBookSplitAdjust: 'Sesuaikan garis pemisah',
  scanBookSplitApply: 'Terapkan pemisah',
  scanBookSplitReset: 'Tengah',
  scanBookSplitHandleTop: 'Pegangan atas garis pemisah',
  scanBookSplitHandleCenter: 'Pegangan tengah garis pemisah',
  scanBookSplitHandleBottom: 'Pegangan bawah garis pemisah',
  scanBookErrPermissionDenied:
    'Izin kamera diperlukan. Izinkan akses kamera di pengaturan perangkat.',
} as const satisfies Record<keyof typeof zh, string>
