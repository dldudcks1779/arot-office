import type { zh } from './zh'

export const ms = {
  imagePagesAdded: 'Halaman ditambah daripada gambar dan disimpan: {n}',
  imagePagesSkipped: 'Gambar yang tidak dapat dibaca dilangkau: {n}',
  imagePagesNone:
    'Tiada fail yang dilepaskan ialah gambar yang boleh dijadikan halaman (JPG, PNG, WebP, GIF, BMP).',
} satisfies Record<keyof typeof zh, string>
