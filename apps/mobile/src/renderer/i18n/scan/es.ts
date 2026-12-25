import type { zh } from './zh'
import { es as base } from './base/es'
import { es as review } from './review/es'
import { es as output } from './output/es'
import { es as home } from './home/es'
import { es as insert } from './insert/es'
import { es as camera } from './camera/es'
import { es as book } from './book/es'

export const es = {
  ...base,
  ...review,
  ...output,
  ...home,
  ...insert,
  ...camera,
  ...book,
} as const satisfies Record<keyof typeof zh, string>
