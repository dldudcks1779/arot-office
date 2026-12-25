import type { zh } from './zh'
import { de as base } from './base/de'
import { de as review } from './review/de'
import { de as output } from './output/de'
import { de as home } from './home/de'
import { de as insert } from './insert/de'
import { de as camera } from './camera/de'
import { de as book } from './book/de'

export const de = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
