import type { zh } from './zh'

export const he = {
  imagePagesAdded: 'עמודים שנוספו מתמונות ונשמרו: {n}',
  imagePagesSkipped: 'תמונות שלא ניתן לקרוא ולא נוספו: {n}',
  imagePagesNone: 'אף אחד מהקבצים שנגררו אינו תמונה שאפשר להפוך לעמוד (JPG, PNG, WebP, GIF, BMP).',
} satisfies Record<keyof typeof zh, string>
