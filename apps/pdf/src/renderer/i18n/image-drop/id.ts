import type { zh } from './zh'

export const id = {
  imagePagesAdded: 'Halaman ditambahkan dari gambar dan disimpan: {n}',
  imagePagesSkipped: 'Gambar yang tidak terbaca dilewati: {n}',
  imagePagesNone:
    'Tidak ada file yang dijatuhkan berupa gambar yang dapat dijadikan halaman (JPG, PNG, WebP, GIF, BMP).',
} satisfies Record<keyof typeof zh, string>
