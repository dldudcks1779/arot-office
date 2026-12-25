import type { zh } from './zh'
import { nl as base } from './base/nl'
import { nl as review } from './review/nl'
import { nl as output } from './output/nl'
import { nl as home } from './home/nl'
import { nl as insert } from './insert/nl'
import { nl as camera } from './camera/nl'
import { nl as book } from './book/nl'

export const nl = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
