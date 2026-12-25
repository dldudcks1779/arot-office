import type { zh } from './zh'
import { id as base } from './base/id'
import { id as review } from './review/id'
import { id as output } from './output/id'
import { id as home } from './home/id'
import { id as insert } from './insert/id'
import { id as camera } from './camera/id'
import { id as book } from './book/id'

export const id = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
