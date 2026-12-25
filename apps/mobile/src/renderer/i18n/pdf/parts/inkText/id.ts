import type { zh } from './zh'

export const id = {
  pdfInkTextHint:
    'Ketuk tempat kosong untuk menambahkan kotak teks. Seret kotak untuk memindahkannya dan ketuk untuk mengeditnya; ketuk teks dokumen untuk mengubahnya di tempat.',
  pdfInkTextResize: 'Seret untuk mengubah lebar kotak',
  pdfInkTextRedrawOthers:
    'Kotak teks dari aplikasi lain digambar ulang dan tampilannya akan sedikit berubah.',
  pdfInkTextReplied:
    'Kotak teks yang memiliki balasan tidak dapat diubah teks atau formatnya. Kotak itu hanya bisa dipindahkan atau dihapus.',
} as const satisfies Record<keyof typeof zh, string>
