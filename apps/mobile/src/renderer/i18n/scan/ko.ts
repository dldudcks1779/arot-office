import type { zh } from './zh'
import { ko as base } from './base/ko'
import { ko as review } from './review/ko'
import { ko as output } from './output/ko'
import { ko as home } from './home/ko'
import { ko as insert } from './insert/ko'
import { ko as camera } from './camera/ko'
import { ko as book } from './book/ko'

export const ko = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
