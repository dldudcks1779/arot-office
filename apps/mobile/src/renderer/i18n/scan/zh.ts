import { zh as base } from './base/zh'
import { zh as review } from './review/zh'
import { zh as output } from './output/zh'
import { zh as home } from './home/zh'
import { zh as insert } from './insert/zh'
import { zh as camera } from './camera/zh'
import { zh as book } from './book/zh'

// Each area keeps its own files (base/, review/, output/, home/, insert/, camera/, book/);
// a task changes only its own area's folder. zh defines the keys.
export const zh = { ...base, ...review, ...output, ...home, ...insert, ...camera, ...book } as const
