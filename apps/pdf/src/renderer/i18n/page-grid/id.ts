import type { zh } from './zh'

export const id = {
  pageGrid: 'Kisi halaman',
  pageGridTip:
    'Lihat semua halaman dalam kisi. Klik dua kali atau tekan Enter untuk membuka halaman, atau tekan Esc untuk menutup.',
  pageGridCount: '{total} halaman',
  pageGridSelected: '{count} dipilih',
  pageGridSizeLabel: 'Ukuran pratinjau',
  pageGridSmaller: 'Lebih kecil',
  pageGridLarger: 'Lebih besar',
  pageGridClose: 'Kembali ke tampilan baca',
  pageGridPageLabel: 'Halaman {page}',
} satisfies Record<keyof typeof zh, string>
