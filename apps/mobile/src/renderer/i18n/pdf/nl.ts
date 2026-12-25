import type { zh } from './zh'
import { nl as view } from './parts/view/nl'
import { nl as edit } from './parts/edit/nl'
import { nl as annot } from './parts/annot/nl'
import { nl as draw } from './parts/draw/nl'
import { nl as sign } from './parts/sign/nl'
import { nl as form } from './parts/form/nl'
import { nl as text } from './parts/text/nl'
import { nl as pages } from './parts/pages/nl'
import { nl as link } from './parts/link/nl'
import { nl as redact } from './parts/redact/nl'
import { nl as ai } from './parts/ai/nl'
import { nl as ink } from './parts/ink/nl'
import { nl as inkEraser } from './parts/inkEraser/nl'
import { nl as inkLasso } from './parts/inkLasso/nl'
import { nl as inkText } from './parts/inkText/nl'
import { nl as inkZoom } from './parts/inkZoom/nl'
import { nl as inkPages } from './parts/inkPages/nl'

// Each feature of track T2 fills its own part under ./parts; this file only joins them.
export const nl = {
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
