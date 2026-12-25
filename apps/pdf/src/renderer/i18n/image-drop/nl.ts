import type { zh } from './zh'

export const nl = {
  imagePagesAdded: 'Pagina’s toegevoegd uit afbeeldingen en opgeslagen: {n}',
  imagePagesSkipped: 'Onleesbare afbeeldingen overgeslagen: {n}',
  imagePagesNone:
    'Geen van de neergezette bestanden is een afbeelding die een pagina kan worden (JPG, PNG, WebP, GIF, BMP).',
} satisfies Record<keyof typeof zh, string>
