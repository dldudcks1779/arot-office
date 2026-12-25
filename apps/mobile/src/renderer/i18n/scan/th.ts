import type { zh } from './zh'
import { th as base } from './base/th'
import { th as review } from './review/th'
import { th as output } from './output/th'
import { th as home } from './home/th'
import { th as insert } from './insert/th'
import { th as camera } from './camera/th'
import { th as book } from './book/th'

export const th = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
