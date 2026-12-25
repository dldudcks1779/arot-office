import type { zh } from './zh'
import { pl as base } from './base/pl'
import { pl as review } from './review/pl'
import { pl as output } from './output/pl'
import { pl as home } from './home/pl'
import { pl as insert } from './insert/pl'
import { pl as camera } from './camera/pl'
import { pl as book } from './book/pl'

export const pl = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
