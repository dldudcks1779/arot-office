// Ink tool module "penWriting": [Pen] with the chosen slot (spec S5). The slot's pen writes on the
// ink layer (features/ink/layer): the fountain pen follows pressure, the ballpoint keeps one
// width, tremor smoothing at the pen menu's strength, a tap leaves a dot, and a stroke held still
// at its end snaps to a shape while "shape snap" is on. A shape picked with the bar's [Shapes] is
// drawn once by the shape layer (features/draw/DrawPageLayer.tsx), then the pen writes again.
import type { PdfFeatureContext } from '../../../edit/types'
import { useInkWriting } from '../layer/useInkWriting'
import type { InkToolChrome, InkToolModule } from '../types'

/** localStorage key: the "one finger draws, two fingers move" notice was shown (device only). */
export const PEN_FIRST_HINT_KEY = 'ieum.mobile.pdf.penFirstHint'

/** True the first time on this device; remembers that it was asked. */
function takeFirstHint(): boolean {
  try {
    const store = typeof window !== 'undefined' ? window.localStorage : null
    if (!store || store.getItem(PEN_FIRST_HINT_KEY)) return false
    store.setItem(PEN_FIRST_HINT_KEY, '1')
    return true
  } catch {
    return false
  }
}

function usePenWriting(ctx: PdfFeatureContext): InkToolChrome {
  const on = ctx.editing && ctx.activeTool === 'pen'
  const { preset, shape, settings } = ctx.ink
  const writing = useInkWriting(ctx, {
    tool: 'pen',
    pen: shape === null ? { tool: preset.kind, color: preset.color, width: preset.width } : null,
    shapeSnap: settings.shapeSnap,
    straight: 'off',
  })
  return {
    ...writing,
    legacyDraw:
      on && shape !== null ? { tool: shape, color: preset.color, width: preset.width } : undefined,
    onToolPress: (active) => {
      if (active && takeFirstHint()) ctx.services.showToast(ctx.t('pdfDrawFirstHint'))
    },
  }
}

export const penWritingModule: InkToolModule = {
  id: 'penWriting',
  tool: 'pen',
  useTool: usePenWriting,
}
