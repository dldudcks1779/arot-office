import type { zh } from './zh'
import { it as base } from './base/it'
import { it as review } from './review/it'
import { it as output } from './output/it'
import { it as home } from './home/it'
import { it as insert } from './insert/it'
import { it as camera } from './camera/it'
import { it as book } from './book/it'

export const it = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
