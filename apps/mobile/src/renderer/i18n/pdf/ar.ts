import type { zh } from './zh'
import { ar as view } from './parts/view/ar'
import { ar as edit } from './parts/edit/ar'
import { ar as annot } from './parts/annot/ar'
import { ar as draw } from './parts/draw/ar'
import { ar as sign } from './parts/sign/ar'
import { ar as form } from './parts/form/ar'
import { ar as text } from './parts/text/ar'
import { ar as pages } from './parts/pages/ar'
import { ar as link } from './parts/link/ar'
import { ar as redact } from './parts/redact/ar'
import { ar as ai } from './parts/ai/ar'
import { ar as ink } from './parts/ink/ar'
import { ar as inkEraser } from './parts/inkEraser/ar'
import { ar as inkLasso } from './parts/inkLasso/ar'
import { ar as inkText } from './parts/inkText/ar'
import { ar as inkZoom } from './parts/inkZoom/ar'
import { ar as inkPages } from './parts/inkPages/ar'

// Each feature of track T2 fills its own part under ./parts; this file only joins them.
export const ar = {
  ...view,
  ...edit,
  ...annot,
  ...draw,
  ...sign,
  ...form,
  ...text,
  ...pages,
  ...link,
  ...redact,
  ...ai,
  ...ink,
  ...inkEraser,
  ...inkLasso,
  ...inkText,
  ...inkZoom,
  ...inkPages,
} as const satisfies Record<keyof typeof zh, string>
