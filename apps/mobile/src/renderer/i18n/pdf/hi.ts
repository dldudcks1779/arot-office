import type { zh } from './zh'
import { hi as view } from './parts/view/hi'
import { hi as edit } from './parts/edit/hi'
import { hi as annot } from './parts/annot/hi'
import { hi as draw } from './parts/draw/hi'
import { hi as sign } from './parts/sign/hi'
import { hi as form } from './parts/form/hi'
import { hi as text } from './parts/text/hi'
import { hi as pages } from './parts/pages/hi'
import { hi as link } from './parts/link/hi'
import { hi as redact } from './parts/redact/hi'
import { hi as ai } from './parts/ai/hi'
import { hi as ink } from './parts/ink/hi'
import { hi as inkEraser } from './parts/inkEraser/hi'
import { hi as inkLasso } from './parts/inkLasso/hi'
import { hi as inkText } from './parts/inkText/hi'
import { hi as inkZoom } from './parts/inkZoom/hi'
import { hi as inkPages } from './parts/inkPages/hi'

// Each feature of track T2 fills its own part under ./parts; this file only joins them.
export const hi = {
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
