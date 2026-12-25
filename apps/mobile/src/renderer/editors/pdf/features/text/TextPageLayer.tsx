// One page of the Text box tool: the pending inserts and edits drawn the PC way
// (text-edit-preview.tsx: cover the old run, draw the new text), the annotation text boxes
// (spec S9: pending ones and saved ones the page bitmap no longer draws, laid out like the
// save; every box is a pick, drag and reopen target while the tool is on), the tap catcher of
// the active tool, and the input box of the open draft.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { viewToPdf, type PageGeom } from '../../../../../../../pdf/src/renderer/annotations'
import {
  textEditPreviewContent,
  textEditPreviewParts,
  textInsertPreviewContent,
  textInsertPreviewStyle,
  type LocalTextEdit,
  type LocalTextInsert,
} from '../../../../../../../pdf/src/renderer/text-edit-preview'
import type { PdfFeaturePage } from '../../edit/types'
import { draftBoxOf, draftOwner } from './draftBox'
import {
  FREETEXT_LINE_HEIGHT,
  FREETEXT_PADDING,
  MIN_FREETEXT_WIDTH,
  dragToPdf,
  freeTextLines,
  freeTextMeasure,
  freeTextViewBox,
  unitRgbToHex,
  type FreeTextFrame,
  type TextBoxItem,
} from './freeTextModel'
import { fontCss, isTextFontId, type TextDraft } from './textModel'

/** Finger travel (CSS px) under which a press counts as a tap, not a scroll or a drag. */
const TAP_SLOP = 10
/** One arrow key press on the width handle, points. */
const WIDTH_STEP = 10

export interface TextPageLayerProps {
  readonly page: PdfFeaturePage
  readonly inserts: readonly LocalTextInsert[]
  readonly edits: readonly LocalTextEdit[]
  /** The annotation text boxes of the page as they show now. */
  readonly boxes: readonly TextBoxItem[]
  /** The open draft, when it is on this page. */
  readonly draft: TextDraft | null
  /** The tool is on in edit mode: the layer takes taps. */
  readonly active: boolean
  readonly inputLabel: string
  /** Name of an annotation text box target. */
  readonly boxLabel: string
  /** Name of the width handle of the box being typed in. */
  readonly resizeLabel: string
  /** The open draft can be read but not changed. */
  readonly readOnly: boolean
  /** The press of this pointer is not a tap or a drag of its own: one of several fingers (undo by
      two fingers, a zoom), or the hand resting beside the pen. */
  strayPress(pointerId: number): boolean
  onTap(pageIndex: number, vx: number, vy: number): void
  onOpenInsert(id: string): void
  onMoveInsert(id: string, origin: [number, number]): void
  onOpenEdit(id: string): void
  onDraftValue(value: string): void
  /** The keyboard began (the input) or ended (null) composing a letter in the open draft. */
  onComposing(input: HTMLTextAreaElement | null): void
  onOpenBox(item: TextBoxItem): void
  /** Moved by (dx, dy) PDF points. */
  onMoveBox(item: TextBoxItem, dx: number, dy: number): void
  /** The width handle set the open box's width, in points; one drag passes the same `drag`. */
  onDraftWidth(widthPt: number, drag?: object): void
}

const pointIn = (e: { clientX: number; clientY: number }, el: Element, scale: number) => {
  const box = el.getBoundingClientRect()
  return [(e.clientX - box.left) / scale, (e.clientY - box.top) / scale] as const
}

export function TextPageLayer(props: TextPageLayerProps) {
  const { page, inserts, edits, draft, active } = props
  const { geom, scale, pageIndex } = page
  const owned = draft ? draftOwner(draft) : undefined
  return (
    <div
      className="m-pdf-text-layer"
      data-active={active}
      data-testid={`pdf-text-layer-${pageIndex}`}
    >
      {active && <TapCatcher page={page} strayPress={props.strayPress} onTap={props.onTap} />}
      {edits
        .filter((te) => te.input.pageIndex === pageIndex && te.id !== owned && !te.scanLayer)
        .map((te) => {
          const { style, coverStyle } = textEditPreviewParts(te, geom, scale)
          const css = fontCss(te.input.newFont)
          if (css) style.fontFamily = css
          return (
            <div key={te.id} className="m-pdf-text-edit-group">
              {coverStyle && <div className="m-pdf-text-cover" style={coverStyle} />}
              <div
                className="m-pdf-text-edit-preview"
                style={style}
                data-testid="pdf-text-edit-preview"
                onClick={active ? () => props.onOpenEdit(te.id) : undefined}
              >
                {textEditPreviewContent(te, scale)}
              </div>
            </div>
          )
        })}
      {inserts
        .filter(
          (ins) => ins.input.pageIndex === pageIndex && !ins.input.invisible && ins.id !== owned,
        )
        .map((ins) => (
          <InsertPreview
            key={ins.id}
            insert={ins}
            geom={geom}
            scale={scale}
            active={active}
            strayPress={props.strayPress}
            onOpen={() => props.onOpenInsert(ins.id)}
            onMove={(origin) => props.onMoveInsert(ins.id, origin)}
          />
        ))}
      {props.boxes
        .filter((item) => item.key !== owned)
        .map((item) => (
          <FreeTextBox
            key={item.key}
            item={item}
            geom={geom}
            scale={scale}
            active={active}
            label={props.boxLabel}
            strayPress={props.strayPress}
            onOpen={() => props.onOpenBox(item)}
            onMove={(dx, dy) => props.onMoveBox(item, dx, dy)}
          />
        ))}
      {draft && draft.pageIndex === pageIndex && (
        <DraftBox
          draft={draft}
          page={page}
          label={props.inputLabel}
          resizeLabel={props.resizeLabel}
          readOnly={props.readOnly}
          onValue={props.onDraftValue}
          onComposing={props.onComposing}
          onWidth={props.onDraftWidth}
        />
      )}
    </div>
  )
}

/** Takes taps on the page while letting one finger scroll it (pointercancel on pan). */
function TapCatcher({
  page,
  strayPress,
  onTap,
}: Pick<TextPageLayerProps, 'strayPress' | 'onTap'> & { page: PdfFeaturePage }) {
  const downRef = useRef<{ id: number; x: number; y: number } | null>(null)
  return (
    <div
      className="m-pdf-text-catcher"
      data-testid={`pdf-text-catcher-${page.pageIndex}`}
      onPointerDown={(e) => {
        // the hand put down while the pen is on the page: the pen's tap goes on
        if (strayPress(e.pointerId)) return
        downRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
      }}
      onPointerUp={(e) => {
        const down = downRef.current
        if (!down || down.id !== e.pointerId) return
        downRef.current = null
        if (e.defaultPrevented || strayPress(e.pointerId)) return
        if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_SLOP) return
        const [vx, vy] = pointIn(e, e.currentTarget, page.scale)
        onTap(page.pageIndex, vx, vy)
      }}
      onPointerCancel={(e) => {
        if (downRef.current?.id === e.pointerId) downRef.current = null
      }}
    />
  )
}

interface DragState {
  readonly id: number
  readonly from: [number, number]
  readonly to: [number, number]
}

function InsertPreview({
  insert,
  geom,
  scale,
  active,
  strayPress,
  onOpen,
  onMove,
}: {
  insert: LocalTextInsert
  geom: PageGeom
  scale: number
  active: boolean
  strayPress: (pointerId: number) => boolean
  onOpen: () => void
  onMove: (origin: [number, number]) => void
}) {
  const [drag, setDragState] = useState<DragState | null>(null)
  // The handlers read the live drag: a move and a release can land before a re-render
  const dragRef = useRef<DragState | null>(null)
  const setDrag = (next: DragState | null | ((cur: DragState | null) => DragState | null)) => {
    dragRef.current = typeof next === 'function' ? next(dragRef.current) : next
    setDragState(dragRef.current)
  }
  const style: CSSProperties = textInsertPreviewStyle(insert, geom, scale)
  const css = fontCss(insert.input.font)
  if (css) style.fontFamily = css
  const moved = drag
    ? Math.hypot(drag.to[0] - drag.from[0], drag.to[1] - drag.from[1]) > TAP_SLOP
    : false
  if (drag && moved) {
    style.transform = `translate(${drag.to[0] - drag.from[0]}px, ${drag.to[1] - drag.from[1]}px)${
      style.transform ? ` ${style.transform}` : ''
    }`
  }
  return (
    <div
      className="m-pdf-text-insert-preview"
      style={style}
      data-testid="pdf-text-insert-preview"
      data-moving={moved || undefined}
      onPointerDown={
        active
          ? (e) => {
              e.stopPropagation()
              if (strayPress(e.pointerId)) return
              e.currentTarget.setPointerCapture?.(e.pointerId)
              setDrag({ id: e.pointerId, from: [e.clientX, e.clientY], to: [e.clientX, e.clientY] })
            }
          : undefined
      }
      onPointerMove={
        active
          ? (e) =>
              setDrag((cur) =>
                cur && cur.id === e.pointerId ? { ...cur, to: [e.clientX, e.clientY] } : cur,
              )
          : undefined
      }
      onPointerUp={
        active
          ? (e) => {
              e.stopPropagation()
              const cur = dragRef.current
              if (!cur || cur.id !== e.pointerId) return
              setDrag(null)
              if (strayPress(e.pointerId)) return
              const dx = e.clientX - cur.from[0]
              const dy = e.clientY - cur.from[1]
              if (Math.hypot(dx, dy) <= TAP_SLOP) {
                onOpen()
                return
              }
              // PC App.tsx: the drag delta in view units, mapped into PDF space
              const [ax, ay] = viewToPdf(geom, 0, 0)
              const [bx, by] = viewToPdf(geom, dx / scale, dy / scale)
              onMove([insert.input.origin[0] + (bx - ax), insert.input.origin[1] + (by - ay)])
            }
          : undefined
      }
      onPointerCancel={
        active ? (e) => dragRef.current?.id === e.pointerId && setDrag(null) : undefined
      }
    >
      {textInsertPreviewContent(insert, scale)}
    </div>
  )
}

/** The input box of the open draft, where the text sits on the page. */
function DraftBox({
  draft,
  page,
  label,
  resizeLabel,
  readOnly,
  onValue,
  onComposing,
  onWidth,
}: {
  draft: TextDraft
  page: PdfFeaturePage
  label: string
  resizeLabel: string
  readOnly: boolean
  onValue: (value: string) => void
  onComposing: TextPageLayerProps['onComposing']
  onWidth: TextPageLayerProps['onDraftWidth']
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const { box, cover, wraps, frame } = draftBoxOf(draft, page)
  // Grow with the text: the page shows every line being typed
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight}px`
  }, [draft.value, box.fontSize, box.width])
  const [initialSelection] = useState(() =>
    draft.kind === 'edit' ? draft.initialSelection : undefined,
  )
  useEffect(() => {
    const input = ref.current
    input?.focus({ preventScroll: true })
    if (initialSelection) input?.setSelectionRange(...initialSelection)
  }, [initialSelection])
  return (
    <>
      {cover && <div className="m-pdf-text-cover m-pdf-text-draft-cover" style={cover} />}
      <textarea
        ref={ref}
        className="m-pdf-text-draft"
        style={box}
        value={draft.value}
        wrap={wraps ? 'soft' : 'off'}
        rows={1}
        readOnly={readOnly}
        aria-label={label}
        data-testid="pdf-text-draft"
        data-kind={draft.kind}
        spellCheck={false}
        autoCapitalize="off"
        onChange={(e) => onValue(e.currentTarget.value)}
        onCompositionStart={(e) => onComposing(e.currentTarget)}
        onCompositionEnd={() => onComposing(null)}
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
      />
      {draft.kind === 'freetext' && frame && !readOnly && (
        <WidthHandle
          fontSize={draft.fontSize}
          frame={frame}
          page={page}
          label={resizeLabel}
          onWidth={onWidth}
        />
      )}
    </>
  )
}

/**
 * The handle on the right edge of the box being typed in: a drag or an arrow key sets the box
 * width, as far as the page's edge, where the handle can still be reached.
 */
function WidthHandle({
  fontSize,
  frame,
  page,
  label,
  onWidth,
}: {
  fontSize: number
  frame: FreeTextFrame
  page: PdfFeaturePage
  label: string
  onWidth: TextPageLayerProps['onDraftWidth']
}) {
  const { geom, scale } = page
  const k = scale * (geom.userUnit ?? 1)
  const width = frame.widthPt
  const set = (w: number, drag?: object) =>
    onWidth(Math.max(MIN_FREETEXT_WIDTH, Math.min(w, frame.maxWidthPt)), drag)
  const startRef = useRef<{ id: number; x: number; width: number; moved: boolean } | null>(null)
  const dragTo = (clientX: number) => {
    const start = startRef.current
    // a press that goes nowhere leaves the box fitting its text
    if (!start || (!start.moved && clientX === start.x)) return
    start.moved = true
    set(start.width + (clientX - start.x) / k, start)
  }
  const lineH = fontSize * FREETEXT_LINE_HEIGHT * k
  return (
    <div
      className="m-pdf-text-box-resize"
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={MIN_FREETEXT_WIDTH}
      aria-valuemax={Math.round(Math.max(width, frame.maxWidthPt))}
      aria-valuenow={Math.round(width)}
      data-testid="pdf-text-box-resize"
      style={{
        left: frame.x * scale + width * k,
        top: frame.y * scale + FREETEXT_PADDING * k + lineH / 2,
      }}
      onKeyDown={(e) => {
        const dir = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]
        if (!dir) return
        e.preventDefault()
        set(width + dir * WIDTH_STEP)
      }}
      onPointerDown={(e) => {
        // the input keeps the focus (and the keyboard stays up) while the handle is dragged
        e.preventDefault()
        e.stopPropagation()
        e.currentTarget.setPointerCapture?.(e.pointerId)
        startRef.current = { id: e.pointerId, x: e.clientX, width, moved: false }
      }}
      onPointerMove={(e) => {
        if (startRef.current?.id === e.pointerId) dragTo(e.clientX)
      }}
      onPointerUp={(e) => {
        e.stopPropagation()
        if (startRef.current?.id === e.pointerId) dragTo(e.clientX)
        startRef.current = null
      }}
      onPointerCancel={() => {
        startRef.current = null
      }}
    />
  )
}

/**
 * One annotation text box. A pending box, or a saved one moved in this session (the page bitmap
 * leaves it out), is drawn here the way the save lays it out; a saved box still in place is
 * drawn by the bitmap and only gets a target while the tool is on. While on, a tap reopens the
 * box and a drag moves it.
 */
function FreeTextBox({
  item,
  geom,
  scale,
  active,
  label,
  strayPress,
  onOpen,
  onMove,
}: {
  item: TextBoxItem
  geom: PageGeom
  scale: number
  active: boolean
  label: string
  strayPress: (pointerId: number) => boolean
  onOpen: () => void
  onMove: (dx: number, dy: number) => void
}) {
  const [drag, setDragState] = useState<DragState | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const setDrag = (next: DragState | null) => {
    dragRef.current = next
    setDragState(next)
  }
  const drawn = item.source.kind === 'pending' || item.drawnByLayer
  if (!drawn && !active) return null
  const box = freeTextViewBox(item.rect, geom)
  const k = scale * (geom.userUnit ?? 1)
  const { font, bold, fontSize, color } = item.style
  const moved = drag
    ? Math.hypot(drag.to[0] - drag.from[0], drag.to[1] - drag.from[1]) > TAP_SLOP
    : false
  const style: CSSProperties = {
    left: box.x * scale,
    top: box.y * scale,
    width: box.w * scale,
    height: box.h * scale,
    ...(drawn
      ? {
          padding: FREETEXT_PADDING * k,
          fontSize: fontSize * k,
          lineHeight: `${fontSize * FREETEXT_LINE_HEIGHT * k}px`,
          fontFamily: fontCss(isTextFontId(font) ? font : undefined),
          fontWeight: bold ? 700 : 400,
          color: unitRgbToHex(color),
        }
      : {}),
    ...(drag && moved
      ? {
          transform: `translate(${drag.to[0] - drag.from[0]}px, ${drag.to[1] - drag.from[1]}px)`,
        }
      : {}),
  }
  const lines = drawn
    ? freeTextLines(
        item.text,
        box.widthPt,
        freeTextMeasure(isTextFontId(font) ? font : 'arial', bold, fontSize),
      )
    : []
  return (
    <div
      className="m-pdf-text-box"
      style={style}
      role={active ? 'button' : undefined}
      tabIndex={active ? 0 : undefined}
      aria-label={active ? `${label}: ${item.text}` : undefined}
      data-testid="pdf-text-box"
      data-source={item.source.kind}
      data-text={item.text}
      data-drawn={drawn || undefined}
      data-moving={moved || undefined}
      // a screen reader or a keyboard opens it without a pointer; the click after a tap has a
      // count and is the tap's own
      onClick={active ? (e) => e.detail === 0 && onOpen() : undefined}
      onKeyDown={
        active
          ? (e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return
              e.preventDefault()
              onOpen()
            }
          : undefined
      }
      onPointerDown={
        active
          ? (e) => {
              e.stopPropagation()
              if (strayPress(e.pointerId)) return
              e.currentTarget.setPointerCapture?.(e.pointerId)
              setDrag({ id: e.pointerId, from: [e.clientX, e.clientY], to: [e.clientX, e.clientY] })
            }
          : undefined
      }
      onPointerMove={
        active
          ? (e) => {
              const cur = dragRef.current
              if (cur && cur.id === e.pointerId) setDrag({ ...cur, to: [e.clientX, e.clientY] })
            }
          : undefined
      }
      onPointerUp={
        active
          ? (e) => {
              e.stopPropagation()
              const cur = dragRef.current
              if (!cur || cur.id !== e.pointerId) return
              setDrag(null)
              if (strayPress(e.pointerId)) return
              const dx = e.clientX - cur.from[0]
              const dy = e.clientY - cur.from[1]
              if (Math.hypot(dx, dy) <= TAP_SLOP) {
                onOpen()
                return
              }
              const [px, py] = dragToPdf(geom, scale, dx, dy)
              onMove(px, py)
            }
          : undefined
      }
      onPointerCancel={
        active ? (e) => dragRef.current?.id === e.pointerId && setDrag(null) : undefined
      }
    >
      {lines.map((line, i) => (
        <div key={i} className="m-pdf-text-box-line">
          {line === '' ? '\u00a0' : line}
        </div>
      ))}
    </div>
  )
}
