import type { zh } from './zh'
import { en as base } from './base/en'
import { en as review } from './review/en'
import { en as output } from './output/en'
import { en as home } from './home/en'
import { en as insert } from './insert/en'
import { en as camera } from './camera/en'
import { en as book } from './book/en'

export const en = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
