import type { zh } from './zh'

export const ms = {
  pdfDropPagesAdded: 'Halaman disisipkan dan disimpan: {n}',
  pdfDropSkipped: 'Fail yang tidak dapat disisipkan: {n}',
  pdfDropNone: 'Tiada fail yang dilepaskan ialah PDF atau gambar yang boleh disisipkan.',
  pdfDropPwBody:
    '"{name}" dilindungi kata laluan. Masukkan kata laluan untuk menyisipkan halamannya.',
  pdfDropPwSubmit: 'Sisipkan',
} satisfies Record<keyof typeof zh, string>
