import type { zh } from './zh'
import { cs as base } from './base/cs'
import { cs as review } from './review/cs'
import { cs as output } from './output/cs'
import { cs as home } from './home/cs'
import { cs as insert } from './insert/cs'
import { cs as camera } from './camera/cs'
import { cs as book } from './book/cs'

export const cs = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
