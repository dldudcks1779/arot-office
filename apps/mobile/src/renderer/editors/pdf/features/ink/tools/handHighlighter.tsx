// Ink tool module "handHighlighter": [Hand highlighter], a see-through stroke drawn by hand
// (spec S6) on the ink layer (features/ink/layer). It looks laid under the text (multiply) and
// does not get darker where one stroke crosses itself. A stroke held still at its end becomes a
// straight line; the pen menu's "always straight" switch makes every stroke straight. Pressing
// the tool again opens its window: a color from the text highlighter's palette and one of three
// widths, remembered on this device (handHighlighterPrefs.ts). The style lives in `ctx.ink` so the
// bar's picture shows the color.
import { useMemo } from 'react'
import type { PdfFeatureContext } from '../../../edit/types'
import { HandHighlighterWindow } from '../HandHighlighterWindow'
import { DEFAULT_HAND_HIGHLIGHTER } from '../handHighlighterPrefs'
import type { InkPenStyle } from '../layer/inkStroke'
import { useInkWriting } from '../layer/useInkWriting'
import type { InkToolChrome, InkToolModule } from '../types'

/** The hand highlighter's first pen (before anything is chosen on this device). */
export const HAND_HIGHLIGHTER_PEN: InkPenStyle = {
  tool: 'highlighter',
  color: DEFAULT_HAND_HIGHLIGHTER.color,
  width: DEFAULT_HAND_HIGHLIGHTER.width,
}

function useHandHighlighter(ctx: PdfFeatureContext): InkToolChrome {
  const style = ctx.ink.handHighlighter
  const pen = useMemo<InkPenStyle>(
    () => ({ tool: 'highlighter', color: style.color, width: style.width }),
    [style],
  )
  const writing = useInkWriting(ctx, {
    tool: 'handHighlighter',
    pen,
    shapeSnap: false,
    straight: ctx.ink.settings.handHighlighterStraight ? 'always' : 'hold',
  })
  const on = ctx.editing && ctx.activeTool === 'handHighlighter'
  if (!on) return writing
  return {
    ...writing,
    toolPanel: (
      <HandHighlighterWindow t={ctx.t} style={style} onChange={ctx.ink.setHandHighlighter} />
    ),
  }
}

export const handHighlighterModule: InkToolModule = {
  id: 'handHighlighter',
  tool: 'handHighlighter',
  useTool: useHandHighlighter,
}
