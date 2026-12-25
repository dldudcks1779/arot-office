// Ink tool module "textBoxLink" (T15): the bar's [Text box] and the annotation text boxes.
// [Text box] itself is answered by the text feature (features/text): a tap on empty page area
// writes an annotation text box (FreeText, spec S9; features/text/freeTextModel.ts), a tap on a
// box reopens it, a drag moves it, and a tap on document text still edits that text. The bar's
// press goes to the text feature, so this module, hosted by the draw feature, watches
// `ctx.activeTool` itself: when [Text box] is turned on in edit mode it says what the tool does.
import { useEffect, useRef } from 'react'
import type { PdfFeatureContext } from '../../../edit/types'
import type { InkToolChrome, InkToolModule } from '../types'

const NOTHING: InkToolChrome = {}

function useTextBoxLink(ctx: PdfFeatureContext): InkToolChrome {
  const on = ctx.editing && ctx.activeTool === 'textbox'
  const wasOn = useRef(on)
  const { services, t } = ctx
  useEffect(() => {
    const turnedOn = on && !wasOn.current
    wasOn.current = on
    if (turnedOn) services.showToast({ message: t('pdfInkTextHint'), tone: 'info' })
  }, [on, services, t])
  return NOTHING
}

export const textBoxLinkModule: InkToolModule = {
  id: 'textBoxLink',
  tool: 'textbox',
  useTool: useTextBoxLink,
}
