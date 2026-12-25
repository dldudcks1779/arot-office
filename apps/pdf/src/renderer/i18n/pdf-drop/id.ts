import type { zh } from './zh'

export const id = {
  pdfDropPagesAdded: 'Halaman disisipkan dan disimpan: {n}',
  pdfDropSkipped: 'File yang tidak dapat disisipkan: {n}',
  pdfDropNone: 'Tidak ada file yang dijatuhkan berupa PDF atau gambar yang dapat disisipkan.',
  pdfDropPwBody:
    '"{name}" dilindungi kata sandi. Masukkan kata sandi untuk menyisipkan halamannya.',
  pdfDropPwSubmit: 'Sisipkan',
} satisfies Record<keyof typeof zh, string>
