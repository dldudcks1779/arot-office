import type { zh } from './zh'

export const en = {
  imagePagesAdded: 'Pages added from pictures and saved: {n}',
  imagePagesSkipped: 'Pictures that could not be read were left out: {n}',
  imagePagesNone:
    'None of the dropped files is a picture that can become a page (JPG, PNG, WebP, GIF, BMP).',
} satisfies Record<keyof typeof zh, string>
