import type { zh } from './zh'
import { ar as base } from './base/ar'
import { ar as review } from './review/ar'
import { ar as output } from './output/ar'
import { ar as home } from './home/ar'
import { ar as insert } from './insert/ar'
import { ar as camera } from './camera/ar'
import { ar as book } from './book/ar'

export const ar = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
