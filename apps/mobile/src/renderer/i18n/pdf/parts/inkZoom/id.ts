import type { zh } from './zh'

export const id = {
  pdfInkZoomBar: 'Alat menulis diperbesar',
  pdfInkZoomTitle: 'Menulis diperbesar · {zoom}×',
  pdfInkZoomStrip: 'Jalur tulis. Yang Anda tulis di sini masuk lebih kecil ke kotak di halaman',
  pdfInkZoomBox: 'Kotak yang diperbesar, seret untuk memindahkan',
  pdfInkZoomResize: 'Ubah ukuran kotak',
  pdfInkZoomNext: 'Tempat berikutnya',
  pdfInkZoomClose: 'Tutup menulis diperbesar',
} as const satisfies Record<keyof typeof zh, string>
