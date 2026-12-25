import type { zh } from './zh'
import { pt as base } from './base/pt'
import { pt as review } from './review/pt'
import { pt as output } from './output/pt'
import { pt as home } from './home/pt'
import { pt as insert } from './insert/pt'
import { pt as camera } from './camera/pt'
import { pt as book } from './book/pt'

export const pt = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
