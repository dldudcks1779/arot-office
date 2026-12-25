import type { zh } from './zh'
import { vi as base } from './base/vi'
import { vi as review } from './review/vi'
import { vi as output } from './output/vi'
import { vi as home } from './home/vi'
import { vi as insert } from './insert/vi'
import { vi as camera } from './camera/vi'
import { vi as book } from './book/vi'

export const vi = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
