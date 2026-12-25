import type { zh } from './zh'
import { hi as base } from './base/hi'
import { hi as review } from './review/hi'
import { hi as output } from './output/hi'
import { hi as home } from './home/hi'
import { hi as insert } from './insert/hi'
import { hi as camera } from './camera/hi'
import { hi as book } from './book/hi'

export const hi = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
