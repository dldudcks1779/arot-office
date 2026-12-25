import type { zh } from './zh'

export const it = {
  imagePagesAdded: 'Pagine aggiunte da immagini e salvate: {n}',
  imagePagesSkipped: 'Immagini non leggibili escluse: {n}',
  imagePagesNone:
    'Nessuno dei file rilasciati è un’immagine utilizzabile come pagina (JPG, PNG, WebP, GIF, BMP).',
} satisfies Record<keyof typeof zh, string>
