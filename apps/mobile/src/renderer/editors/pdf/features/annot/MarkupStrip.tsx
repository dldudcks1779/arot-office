// The edit strip of a tapped markup (spec 3.3): right above the markup (below it when
// there is no room), never a bottom sheet. It holds the eight markup colors, [Add memo]
// or [Open memo], [Delete], and — when the file names a person — the markup's author
// (never the PC default name, authorName.ts). The colors sit in a 4 × 2 grid and the
// two buttons in a column beside it, so every control keeps the 48 px touch target
// (--m-hit) with 8 px between controls on 360–412 px wide phones. A markup locked in the
// file gets a line saying so and the memo button only.
//
// It floats over the pages inside the stage (out of the flow, after the pages in the
// DOM), so opening and closing it never moves the document (I1). A press outside it, a
// scroll of the pages, or Back closes it; the press that opened it does not (the
// opener swallows its trailing click, pressClickGuard.ts).
import { IconButton, Swatch, iconPx } from '../../../../ds'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MARKUP_PALETTE } from '../../../../../../../pdf/src/renderer/annotations'
import { sameColor, type Rgb } from '../../../../../../../pdf/src/renderer/selection-colors'
import { useBackLayer } from '../../../../shell/backStack'
import type { PdfFeatureContext } from '../../edit/types'
import { shownAuthor } from './authorName'
import { IconAnnotDelete, IconAnnotNote } from './icons'

/** Where the tapped markup sits, in stage CSS px. */
export interface StripAnchor {
  /** The markup's top and bottom edges. */
  readonly top: number
  readonly bottom: number
}

/** Space between the markup and the strip, and from the stage's top edge (CSS px). Tunable. */
const STRIP_GAP_PX = 8

export interface MarkupStripProps {
  readonly t: PdfFeatureContext['t']
  readonly anchor: StripAnchor
  readonly color: Rgb
  /** The markup's /T, when the file has one (the PC default name is not shown). */
  readonly author: string | null
  /** A memo is linked to the markup: the memo button opens it. */
  readonly linked: boolean
  /** Locked in the file: no colors and no [Delete]. */
  readonly locked: boolean
  readonly onPick: (color: Rgb) => void
  readonly onMemo: () => void
  readonly onDelete: () => void
  readonly onClose: () => void
}

export function MarkupStrip(props: MarkupStripProps) {
  const { t, anchor } = props
  const rootRef = useRef<HTMLDivElement>(null)
  const close = useRef(props.onClose)
  close.current = props.onClose
  const [below, setBelow] = useState(false)

  // above the markup unless the strip would leave the stage's top
  useLayoutEffect(() => {
    const height = rootRef.current?.offsetHeight ?? 0
    setBelow(anchor.top - STRIP_GAP_PX - height < STRIP_GAP_PX)
  }, [anchor.top])

  // a press outside the strip or any scroll of the pages closes it
  useEffect(() => {
    const onPointerDown = (e: Event) => {
      const root = rootRef.current
      if (root && e.target instanceof Node && root.contains(e.target)) return
      close.current()
    }
    const onScroll = (e: Event) => {
      const root = rootRef.current
      if (root && e.target instanceof Node && root.contains(e.target)) return
      close.current()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [])
  useBackLayer(true, () => close.current())

  const top = below ? anchor.bottom + STRIP_GAP_PX : anchor.top - STRIP_GAP_PX
  const author = shownAuthor(props.author)
  return (
    <div
      ref={rootRef}
      className="m-pdf-annot-strip"
      data-place={below ? 'below' : 'above'}
      style={{ top }}
      role="toolbar"
      aria-label={t('pdfAnnotStripLabel')}
      data-testid="pdf-annot-strip"
    >
      {author && (
        <p className="m-pdf-annot-strip-author" data-testid="pdf-annot-strip-author">
          {t('pdfAnnotStripAuthor', { name: author })}
        </p>
      )}
      {props.locked && (
        <p className="m-pdf-annot-strip-author" data-testid="pdf-annot-strip-locked">
          {t('pdfAnnotLocked')}
        </p>
      )}
      <div className="m-pdf-annot-strip-row">
        {!props.locked && (
          <>
            <div
              className="m-pdf-annot-strip-colors"
              role="group"
              aria-label={t('pdfAnnotMarkupTitle')}
            >
              {MARKUP_PALETTE.map((p, i) => (
                <Swatch
                  key={p.hex}
                  color={p.hex}
                  label={t('pdfAnnotColor', { n: i + 1 })}
                  selected={sameColor(props.color, p.color)}
                  onSelect={() => props.onPick([...p.color])}
                  testId={`pdf-annot-strip-color-${i}`}
                />
              ))}
            </div>
            <span className="m-pdf-annot-strip-divider" aria-hidden="true" />
          </>
        )}
        <div className="m-pdf-annot-strip-actions">
          <IconButton
            label={props.linked ? t('pdfAnnotOpenNote') : t('pdfAnnotAddNote')}
            icon={<IconAnnotNote size={iconPx('m')} />}
            onClick={props.onMemo}
            data-testid="pdf-annot-strip-memo"
            data-linked={props.linked ? 'true' : undefined}
          />
          {!props.locked && (
            <IconButton
              label={t('pdfAnnotRemove')}
              icon={<IconAnnotDelete size={iconPx('m')} />}
              className="m-pdf-annot-strip-delete"
              onClick={props.onDelete}
              data-testid="pdf-annot-strip-delete"
            />
          )}
        </div>
      </div>
    </div>
  )
}
