import type { zh } from './zh'
import { ms as base } from './base/ms'
import { ms as review } from './review/ms'
import { ms as output } from './output/ms'
import { ms as home } from './home/ms'
import { ms as insert } from './insert/ms'
import { ms as camera } from './camera/ms'
import { ms as book } from './book/ms'

export const ms = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
