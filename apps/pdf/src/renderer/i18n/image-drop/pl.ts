import type { zh } from './zh'

export const pl = {
  imagePagesAdded: 'Dodane i zapisane strony z obrazów: {n}',
  imagePagesSkipped: 'Pominięte nieczytelne obrazy: {n}',
  imagePagesNone:
    'Żaden z upuszczonych plików nie jest obrazem, który może stać się stroną (JPG, PNG, WebP, GIF, BMP).',
} satisfies Record<keyof typeof zh, string>
