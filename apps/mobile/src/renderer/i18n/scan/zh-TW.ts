import type { zh } from './zh'
import { zhTW as base } from './base/zh-TW'
import { zhTW as review } from './review/zh-TW'
import { zhTW as output } from './output/zh-TW'
import { zhTW as home } from './home/zh-TW'
import { zhTW as insert } from './insert/zh-TW'
import { zhTW as camera } from './camera/zh-TW'
import { zhTW as book } from './book/zh-TW'

export const zhTW = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
