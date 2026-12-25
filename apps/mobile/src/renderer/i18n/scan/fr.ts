import type { zh } from './zh'
import { fr as base } from './base/fr'
import { fr as review } from './review/fr'
import { fr as output } from './output/fr'
import { fr as home } from './home/fr'
import { fr as insert } from './insert/fr'
import { fr as camera } from './camera/fr'
import { fr as book } from './book/fr'

export const fr = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
