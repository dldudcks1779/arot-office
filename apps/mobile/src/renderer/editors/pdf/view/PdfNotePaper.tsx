// The paper of a page added while editing (spec S11 "note pages"), before the save writes it:
// white paper, and for lined or squared paper the same lines the save draws into the page
// content (apps/pdf/src/shared/note-paper-lines.ts), turned with the page's pending rotation.
import { memo, useMemo } from 'react'
import {
  NOTE_PAPER_COLOR,
  NOTE_PAPER_LINE_WIDTH,
  notePaperLines,
} from '../../../../../../pdf/src/shared/note-paper-lines'
import type { NotePaper } from '../../../../../../pdf/src/shared/ipc'
import { pdfToView, type PageGeom } from '../../../../../../pdf/src/shared/page-geom'

/** Thinnest line shown (CSS px), so the paper stays visible when zoomed far out. */
const MIN_LINE_PX = 0.75

const STROKE = `rgb(${NOTE_PAPER_COLOR.map((c) => Math.round(c * 255)).join(', ')})`

export interface PdfNotePaperProps {
  readonly paper: NotePaper | undefined
  /** The page geometry with its pending rotation (view/pendingPages `pendingPageGeom`). */
  readonly geom: PageGeom
  readonly scale: number
  readonly width: number
  readonly height: number
}

export const PdfNotePaper = memo(function PdfNotePaper({
  paper,
  geom,
  scale,
  width,
  height,
}: PdfNotePaperProps) {
  // the save appends the page unturned and draws the paper before any rotation is applied
  const lines = useMemo(
    () => notePaperLines(paper, [0, 0, geom.pw, geom.ph], 0) ?? [],
    [paper, geom.pw, geom.ph],
  )
  return (
    <div
      className="m-pdf-page-content m-pdf-note-paper"
      data-paper={paper ?? 'blank'}
      data-testid="pdf-note-paper"
    >
      {lines.length > 0 && (
        <svg width={width} height={height} aria-hidden="true">
          <g stroke={STROKE} strokeWidth={Math.max(NOTE_PAPER_LINE_WIDTH * scale, MIN_LINE_PX)}>
            {lines.map((l, k) => {
              const [ax, ay] = pdfToView(geom, l.x1, l.y1)
              const [bx, by] = pdfToView(geom, l.x2, l.y2)
              return (
                <line key={k} x1={ax * scale} y1={ay * scale} x2={bx * scale} y2={by * scale} />
              )
            })}
          </g>
        </svg>
      )}
    </div>
  )
})
