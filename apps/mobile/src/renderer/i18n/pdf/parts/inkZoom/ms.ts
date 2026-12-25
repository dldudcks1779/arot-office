import type { zh } from './zh'

export const ms = {
  pdfInkZoomBar: 'Alat tulis dengan zum',
  pdfInkZoomTitle: 'Tulis dengan zum · {zoom}×',
  pdfInkZoomStrip:
    'Jalur tulis. Apa yang anda tulis di sini masuk lebih kecil ke dalam kotak pada halaman',
  pdfInkZoomBox: 'Kotak dizum, seret untuk alih',
  pdfInkZoomResize: 'Ubah saiz kotak',
  pdfInkZoomNext: 'Tempat seterusnya',
  pdfInkZoomClose: 'Tutup tulis dengan zum',
} as const satisfies Record<keyof typeof zh, string>
