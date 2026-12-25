import type { zh } from './zh'
import { tr as base } from './base/tr'
import { tr as review } from './review/tr'
import { tr as output } from './output/tr'
import { tr as home } from './home/tr'
import { tr as insert } from './insert/tr'
import { tr as camera } from './camera/tr'
import { tr as book } from './book/tr'

export const tr = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
