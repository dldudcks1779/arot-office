import type { zh } from './zh'

export const cs = {
  imagePagesAdded: 'Stránky přidané z obrázků a uložené: {n}',
  imagePagesSkipped: 'Vynechané nečitelné obrázky: {n}',
  imagePagesNone:
    'Žádný z přetažených souborů není obrázek, ze kterého lze udělat stránku (JPG, PNG, WebP, GIF, BMP).',
} satisfies Record<keyof typeof zh, string>
