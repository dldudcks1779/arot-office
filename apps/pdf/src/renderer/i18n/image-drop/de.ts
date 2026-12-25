import type { zh } from './zh'

export const de = {
  imagePagesAdded: 'Aus Bildern hinzugefügte und gespeicherte Seiten: {n}',
  imagePagesSkipped: 'Nicht lesbare Bilder ausgelassen: {n}',
  imagePagesNone:
    'Keine der abgelegten Dateien ist ein Bild, das zur Seite werden kann (JPG, PNG, WebP, GIF, BMP).',
} satisfies Record<keyof typeof zh, string>
