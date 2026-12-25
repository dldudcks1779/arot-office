// The zoom writing strip (spec S10, pictures 09 and 10): a small bar (the pen slots, the eraser,
// undo, the zoom and [Close]) over a writing area that shows the box of the page `zoom` times
// larger. It is one dock in the stage column under the pages: on a tablet the handwriting row
// stays above, on a phone the strip takes the bottom bar's place (the module says so).
//
// The writing area stacks what a page box stacks: the page picture (ZoomPicture, or the paper of a
// note page not in the file yet), what was put on the page since the last save (text highlights,
// text, text boxes and signatures, shown only), the settled
// strokes (the ink layer's InkPageCanvas), the pending shapes (the draw layer, shown only), and
// the pen surface (the ink layer's InkWriteLayer) or the [Eraser] tool's surface (InkEraseLayer,
// with the eraser's remembered choices). The pen's side button erases inside the pen surface; the
// page-only side-button path (eraser/penButtonEraser.tsx) never sees the strip, which is no page. They all take a "page" whose geometry starts at
// the box's corner and whose scale is the zoom (zoomModel `zoomSubGeom`), so what is written here
// is written on the box's page, at the page's own size.
import type { SmoothingStrength } from '@genoffice/ink-engine'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { cssRgb, type LocalDrawing } from '../../../../../../../../pdf/src/renderer/DrawLayer'
import type { LocalMarkup } from '../../../../../../../../pdf/src/renderer/annotations'
import type { Params } from '@genoffice/i18n'
import { EditBar, iconPx, type EditBarItem } from '../../../../../ds'
import { IconChevronRight, IconClose, IconUndo } from '../../../../../components/MobileIcons'
import type { MobileStringKey } from '../../../../../i18n/strings'
import type { PdfFeaturePage } from '../../../edit/types'
import type { PenInputRouter } from '../../../../shared/penInput'
import { PdfNotePaper } from '../../../view/PdfNotePaper'
import type { PdfPendingPage } from '../../../view/pendingPages'
import { PendingMarkups } from '../../annot/AnnotPageLayer'
import { DrawPageLayer } from '../../draw/DrawPageLayer'
import { SignOverlay, type PlacedSignature } from '../../sign/SignOverlay'
import { TextPageLayer, type TextPageLayerProps } from '../../text/TextPageLayer'
import type { EraserOptions } from '../eraser/erasePlan'
import { InkEraseLayer } from '../eraser/InkEraseLayer'
import type { InkEraser } from '../eraser/useInkEraser'
import { IconInkEraser } from '../icons'
import { InkPageCanvas, InkWriteLayer, type InkStrokeItem, type WrittenStroke } from '../layer'
import type { InkPenStyle } from '../layer'
import { InkKindIcon, inkWidthSamplePx, presetLabel } from '../PresetWindow'
import type { InkPreset } from '../types'
import { ZoomPicture } from './ZoomPicture'
import type { ZoomBox, ZoomSize } from './zoomModel'

type T = (key: MobileStringKey, params?: Params) => string

/** The strip's tool: the chosen pen slot writes, or the eraser erases. */
export type ZoomStripTool = 'pen' | 'eraser'

/** The writing area's size until it was measured (tests, a first frame): the phone default. */
export const ZOOM_STRIP_FALLBACK_HEIGHT = 168

export interface ZoomStripProps {
  readonly t: T
  /** A phone: three pen slots (narrow bar), the strip is the one bottom bar. */
  readonly phone: boolean
  readonly zoomText: string
  readonly presets: readonly InkPreset[]
  readonly slot: number
  readonly tool: ZoomStripTool
  readonly onSlot: (index: number) => void
  readonly onEraser: () => void
  readonly canUndo: boolean
  readonly onUndo: () => void
  readonly onNext: () => void
  readonly onClose: () => void
  /** The writing area was measured (CSS px). */
  readonly onSize: (size: ZoomSize) => void
  /** Everything below is null until the box is placed and the area measured. */
  readonly view: ZoomStripView | null
}

export interface ZoomStripView {
  readonly doc: PDFDocumentProxy
  /** The page as the strip shows it: geometry from the box corner, scale = zoom. */
  readonly page: PdfFeaturePage
  /** The page's own geometry (the picture is drawn from it). */
  readonly pageGeom: PdfFeaturePage['geom']
  readonly box: ZoomBox
  readonly zoom: number
  readonly advanceRatio: number
  readonly hiddenAnnotIds?: readonly string[]
  /** The page when it is not in the file yet: its paper stands for the picture. */
  readonly pendingPage: PdfPendingPage | null
  /** What the page shows of the unsaved edits besides strokes and shapes. */
  readonly markups: readonly LocalMarkup[]
  readonly textInserts: TextPageLayerProps['inserts']
  readonly textEdits: TextPageLayerProps['edits']
  readonly textBoxes: TextPageLayerProps['boxes']
  readonly signatures: readonly PlacedSignature[]
  readonly painted: readonly InkStrokeItem[]
  readonly drawings: readonly LocalDrawing[]
  readonly pen: InkPenStyle
  readonly smoothing: SmoothingStrength
  readonly shapeSnap: boolean
  readonly fingerDraws: boolean
  readonly router: PenInputRouter
  readonly onStroke: (pageIndex: number, stroke: WrittenStroke) => void
  readonly onEngineFailed: () => void
  readonly eraser: InkEraser
  readonly eraserOptions: EraserOptions
}

// the layers of the page that the strip only shows
const nothing = () => {}
const never = () => false

function measure(el: HTMLElement): ZoomSize {
  const r = el.getBoundingClientRect()
  const width = r.width || el.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 0)
  const height = r.height || el.clientHeight || ZOOM_STRIP_FALLBACK_HEIGHT
  return { width: Math.round(width), height: Math.round(height) }
}

/** The page's unsaved edits that are no handwriting, at the strip's place and zoom; no input. */
function PendingEdits({ t, view }: { t: T; view: ZoomStripView }) {
  const { page, markups, textInserts, textEdits, textBoxes, signatures } = view
  return (
    <div className="m-pdf-zoom-edits" aria-hidden="true">
      {markups.length > 0 && (
        <PendingMarkups markups={markups} page={page} testId="pdf-ink-zoom-markup" />
      )}
      {textInserts.length + textEdits.length + textBoxes.length > 0 && (
        <TextPageLayer
          page={page}
          inserts={textInserts}
          edits={textEdits}
          boxes={textBoxes}
          draft={null}
          active={false}
          inputLabel=""
          boxLabel={t('pdfInkToolTextBox')}
          resizeLabel=""
          readOnly
          strayPress={never}
          onComposing={nothing}
          onTap={nothing}
          onOpenInsert={nothing}
          onMoveInsert={nothing}
          onOpenEdit={nothing}
          onDraftValue={nothing}
          onOpenBox={nothing}
          onMoveBox={nothing}
          onDraftWidth={nothing}
        />
      )}
      {signatures.length > 0 && (
        <SignOverlay
          page={page}
          signatures={signatures}
          interactive={false}
          placing={false}
          selectedId={null}
          labels={{ placed: t('pdfSignPlaced'), remove: '', resize: '', place: '' }}
          onPlace={nothing}
          onSelect={nothing}
          onMove={nothing}
          onResize={nothing}
          onRemove={nothing}
        />
      )}
    </div>
  )
}

export function ZoomStrip(props: ZoomStripProps) {
  const { t, phone, presets, slot, tool, view } = props
  const areaRef = useRef<HTMLDivElement | null>(null)
  const onSizeRef = useRef(props.onSize)
  useLayoutEffect(() => {
    onSizeRef.current = props.onSize
  })

  // the writing area's size: measured now, and again when the window or the strip changes
  useLayoutEffect(() => {
    const el = areaRef.current
    if (!el) return
    let last = ''
    const report = () => {
      const size = measure(el)
      const key = `${size.width}x${size.height}`
      if (key === last) return
      last = key
      onSizeRef.current(size)
    }
    report()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(report) : null
    observer?.observe(el)
    window.addEventListener('resize', report)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', report)
    }
  }, [])

  const slots = presets.slice(0, phone ? 3 : presets.length)
  const items: EditBarItem[] = [
    ...slots.map((preset, index): EditBarItem => ({
      id: `slot-${index}`,
      kind: 'toggle',
      pressed: tool === 'pen' && slot === index,
      label: presetLabel(t, index, preset),
      icon: (
        <span className="m-pdf-ink-preset-glyph" aria-hidden="true">
          <InkKindIcon kind={preset.kind} size={iconPx('m')} />
          <span
            className="m-pdf-ink-preset-line"
            // the slot's document color and width, as it will write
            style={{ background: cssRgb(preset.color), height: inkWidthSamplePx(preset.width) }}
          />
        </span>
      ),
      onPress: () => props.onSlot(index),
      testId: `pdf-ink-zoom-slot-${index}`,
    })),
    { id: 'sep', kind: 'separator' },
    {
      id: 'eraser',
      kind: 'toggle',
      pressed: tool === 'eraser',
      label: t('pdfInkToolEraser'),
      icon: <IconInkEraser size={iconPx('m')} />,
      onPress: props.onEraser,
      testId: 'pdf-ink-zoom-eraser',
    },
    {
      id: 'undo',
      label: t('undo'),
      icon: <IconUndo size={iconPx('m')} />,
      onPress: props.onUndo,
      disabled: !props.canUndo,
      testId: 'pdf-ink-zoom-undo',
    },
  ]
  const trailing: EditBarItem[] = [
    ...(phone
      ? []
      : [
          {
            id: 'zoom',
            kind: 'custom' as const,
            content: (
              <span className="m-pdf-zoom-title" data-testid="pdf-ink-zoom-title">
                {props.zoomText}
              </span>
            ),
          },
        ]),
    {
      id: 'close',
      label: t('pdfInkZoomClose'),
      icon: <IconClose size={iconPx('m')} />,
      onPress: props.onClose,
      testId: 'pdf-ink-zoom-close',
    },
  ]

  let layers: ReactNode = null
  if (view) {
    const { page } = view
    const advanceAt = page.width * view.advanceRatio
    layers = (
      <>
        {view.pendingPage ? (
          <PdfNotePaper
            paper={view.pendingPage.paper}
            geom={page.geom}
            scale={page.scale}
            width={page.width}
            height={page.height}
          />
        ) : (
          <ZoomPicture
            doc={view.doc}
            pageIndex={page.pageIndex}
            geom={view.pageGeom}
            x={view.box.x}
            y={view.box.y}
            zoom={view.zoom}
            width={page.width}
            height={page.height}
            hiddenAnnotIds={view.hiddenAnnotIds}
          />
        )}
        <PendingEdits t={t} view={view} />
        <span className="m-pdf-zoom-baseline" aria-hidden="true" />
        <span className="m-pdf-zoom-advance" aria-hidden="true" style={{ left: advanceAt }} />
        {view.painted.length > 0 && (
          // the painter keeps what it painted until the zoom or size changes; a moved box is a
          // different picture, so it starts a new canvas
          <InkPageCanvas
            key={`${page.pageIndex}:${view.box.x}:${view.box.y}:${view.zoom}`}
            page={page}
            items={view.painted}
          />
        )}
        {view.drawings.some((d) => d.input.kind !== 'ink') && (
          <DrawPageLayer
            page={page}
            drawings={view.drawings}
            active={false}
            tool="ink"
            style={{ color: view.pen.color, width: view.pen.width }}
            fingerDraws={view.fingerDraws}
            router={view.router}
            onCommit={nothing}
            onErase={nothing}
          />
        )}
        {tool === 'pen' ? (
          <InkWriteLayer
            page={page}
            pen={view.pen}
            smoothing={view.smoothing}
            shapeSnap={view.shapeSnap}
            straight="off"
            fingerDraws={view.fingerDraws}
            router={view.router}
            onStroke={view.onStroke}
            onEngineFailed={view.onEngineFailed}
            eraser={view.eraser}
          />
        ) : (
          <InkEraseLayer
            page={page}
            eraser={view.eraser}
            options={view.eraserOptions}
            fingerErases={view.fingerDraws}
            router={view.router}
          />
        )}
      </>
    )
  }

  return (
    <div
      className="m-pdf-zoom-dock"
      data-layout={phone ? 'phone' : 'tablet'}
      data-testid="pdf-ink-zoom-strip"
    >
      <EditBar label={t('pdfInkZoomBar')} items={items} trailing={trailing} />
      <div className="m-pdf-zoom-body">
        <div
          ref={areaRef}
          className="m-pdf-zoom-area"
          role="group"
          aria-label={t('pdfInkZoomStrip')}
          data-testid="pdf-ink-zoom-area"
        >
          {layers}
        </div>
        <button
          type="button"
          className="m-pdf-zoom-next-btn"
          onClick={props.onNext}
          data-testid="pdf-ink-zoom-next"
        >
          <IconChevronRight size={iconPx('m')} />
          <span>{t('pdfInkZoomNext')}</span>
        </button>
      </div>
    </div>
  )
}
