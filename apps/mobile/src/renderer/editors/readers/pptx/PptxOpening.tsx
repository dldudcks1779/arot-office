import type { Lang } from '@genoffice/i18n'
import { PROGRESS_DELAY_MS } from '../../../ds'
import { translateMobile } from '../../../i18n'
import { ReaderOpening } from '../shared/ReaderOpening'

/** Opening that ends within this time shows nothing (design system 5.12). */
export const PPTX_OPENING_DELAY_MS = PROGRESS_DELAY_MS

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

/**
 * The slide-shaped placeholder with "Opening…", shown once opening has taken longer than
 * the delay counted from `since`. Light on purpose: the kind file draws it before the
 * reader chunk has loaded.
 */
export function PptxOpening({
  lang,
  since,
  delayMs = PPTX_OPENING_DELAY_MS,
}: {
  readonly lang: Lang
  readonly since: number
  readonly delayMs?: number
}) {
  return (
    <ReaderOpening
      since={since}
      now={now}
      label={translateMobile(lang, 'readersOpening')}
      delayMs={delayMs}
      shape="slide"
      testId="pptx-opening"
    />
  )
}
