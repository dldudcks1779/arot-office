import type { zh } from './zh'
import { he as base } from './base/he'
import { he as review } from './review/he'
import { he as output } from './output/he'
import { he as home } from './home/he'
import { he as insert } from './insert/he'
import { he as camera } from './camera/he'
import { he as book } from './book/he'

export const he = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
