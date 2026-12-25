import type { zh } from './zh'
import { ja as base } from './base/ja'
import { ja as review } from './review/ja'
import { ja as output } from './output/ja'
import { ja as home } from './home/ja'
import { ja as insert } from './insert/ja'
import { ja as camera } from './camera/ja'
import { ja as book } from './book/ja'

export const ja = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
