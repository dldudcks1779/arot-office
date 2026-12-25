import type { zh } from './zh'
import { ru as base } from './base/ru'
import { ru as review } from './review/ru'
import { ru as output } from './output/ru'
import { ru as home } from './home/ru'
import { ru as insert } from './insert/ru'
import { ru as camera } from './camera/ru'
import { ru as book } from './book/ru'

export const ru = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
