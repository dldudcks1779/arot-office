// Two fingers tapped together undo and three redo (decision 0259) while a document is being
// edited and the pen menu's switch is on. The taps count on the pages and in the zoom writing
// strip; the recognizer (editors/shared/penInput.ts) leaves zooms, scrolls and a pen on the page
// alone. While a text box is being typed in, `services` steps through the typing instead.
import { useEffect } from 'react'
import { attachFingerTapGestures, type PenInputRouter } from '../../shared/penInput'
import type { PdfEditServices } from './types'

/** Where finger taps count: the page area and the zoom writing strip. */
export const FINGER_TAP_AREA = '.m-pdf-viewport, .m-pdf-zoom-dock'

export function useInkFingerTaps(options: {
  readonly on: boolean
  readonly services: PdfEditServices
  readonly router: PenInputRouter
}) {
  const { on, services, router } = options
  useEffect(() => {
    if (!on || typeof document === 'undefined') return
    return attachFingerTapGestures(document, {
      enabled: () => true,
      accept: (e) => e.target instanceof Element && e.target.closest(FINGER_TAP_AREA) !== null,
      isPenDown: () => router.penDown(),
      onUndo: () => {
        if (services.canUndo()) services.undo()
      },
      onRedo: () => {
        if (services.canRedo()) services.redo()
      },
    })
  }, [on, services, router])
}
