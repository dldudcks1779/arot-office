/**
 * The page layer of the PC ink tools (spec S14): the pen (fountain or ballpoint),
 * the hand highlighter, the eraser and the annotation text box take the pointer
 * here, above the draw layer. With no tool armed it offers the saved pen and
 * shape annotations of the page as click targets (to pick and delete), and every
 * annotation text box, pending or saved, to pick, drag, widen by its right edge
 * and open again for its text and style (double click, or a click with the text
 * box tool; spec S9). A saved highlighter stroke has no target here: the page's own
 * click picks it (ink-pick.ts), so the words under it stay selectable. Signatures (a
 * signature mark, or bound to a signature field) are never offered to that pick (spec
 * S12 "signature", S14), and a pen, highlighter or eraser press before the handwriting
 * engine is ready is refused with a notice (`onEngineNotReady`) instead of vanishing on
 * release.
 *
 * Coordinates: the layer is the page box in CSS pixels; samples are kept in view
 * units at 100% (pixels / zoom) and the pure modules map them to PDF space. The
 * stroke being written is drawn by updating one SVG element in place, without a
 * React render per pointer move (spec S5 "performance").
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { isInkEngineReady } from '@genoffice/ink-engine'
import { shortcutLetterOf } from '@genoffice/ui'
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactElement,
} from 'react'
import { pdfToView, viewToPdf } from '../annotations'
import type { PageGeom } from '../annotations'
import { cssRgb, HIGHLIGHTER_PREVIEW_OPACITY, type DrawTool } from '../DrawLayer'
import { EDIT_FONTS, type FreeTextFontId } from '../../shared/ipc'
import type { SavedEditableAnnot } from '../../shared/saved-annots'
import { savedAnnotKey } from '../edit-state'
import { isHighlighterInk } from './ink-pick'
import {
  buildInkStroke,
  heldAtEnd,
  reportsPressure,
  type InkDrawing,
  type PenSample,
} from './ink-stroke'
import {
  MIN_FREETEXT_WIDTH,
  freeTextBoxWithWidth,
  freeTextLines,
  freeTextMeasure,
  freeTextRoom,
  freeTextViewBox,
} from './ink-text'
import {
  inkDraftFrame,
  inkDraftOf,
  inkDraftOn,
  type InkDrafts,
  type InkTextDraft,
} from './ink-text-draft'
import {
  boxShiftInPage,
  isLockedTextBox,
  textBoxEditView,
  type TextBoxItem,
  type TextBoxStyle,
} from './ink-textbox'
import { FreeTextSvg } from './FreeTextSvg'
import {
  HIGHLIGHTER_WIDTHS,
  PEN_COLORS,
  PEN_WIDTHS,
  TEXT_SIZES,
  sameRgb,
  type InkColorName,
  type InkPrefs,
} from './ink-prefs'

/** Eraser radius in screen pixels: pen tip and mouse (spec S19 "eraser size") */
const ERASER_PX_PEN = 8
const ERASER_PX_MOUSE = 12

/** PointerEvent.buttons bit of a pen's eraser end */
const PEN_ERASER_BUTTONS = 32

/** Two clicks on one text box within this many ms open it for editing */
const DOUBLE_CLICK_MS = 450

export interface InkLayerLabels {
  textPlaceholder: string
  textDone: string
  textBold: string
  textFont: string
  textSize: string
  textColor: string
  selectSaved: string
  textBoxTarget: string
  textBoxResize: string
  /** What a mark locked in the file says instead of what can be done with it */
  locked: string
  /** The colour chips' names (ink-prefs.ts `inkColorNames`) */
  colorNames: Record<InkColorName, string>
}

export interface InkLayerProps {
  /** Original page index */
  pageIndex: number
  geom: PageGeom
  scale: number
  /** Page display size at 100% */
  pageWidth: number
  pageHeight: number
  tool: DrawTool | null
  prefs: InkPrefs
  /** The page's saved pen and shape annotations no pending change holds */
  savedAnnots: readonly SavedEditableAnnot[]
  /** The page's annotation text boxes, pending and saved (ink-textbox.ts) */
  textBoxes: readonly TextBoxItem[]
  /** The picked text box (its TextBoxItem key) */
  selectedTextKey: string | null
  /** Open this text box's editor (a request from the selection popup) */
  editTextKey: string | null
  onEditTextOpened: () => void
  /** Offer the saved annotations as click targets (no tool armed, editable document) */
  selectable: boolean
  selectedSavedKey: string | null
  labels: InkLayerLabels
  onStroke: (d: InkDrawing, startMs: number, endMs: number) => void
  /** A pen, highlighter or eraser press came before the handwriting engine was ready */
  onEngineNotReady: () => void
  /** A saved text box locked in the file was to be opened */
  onLocked: () => void
  /** One stretch of the eraser trail (PDF space [x, y, r, …]); `gesture` names the press */
  onErase: (trail: number[], gesture: string) => void
  /** The text box being typed (of any page) */
  drafts: InkDrafts
  /** Put the typed box in the document and close it; resolves false when it stays open */
  onFinishText: () => Promise<boolean>
  /** Leave the typed box without keeping what was typed */
  onCancelText: () => void
  onPrefs: (prefs: InkPrefs) => void
  onSelectSaved: (annot: SavedEditableAnnot, clientX: number, clientY: number) => void
  onSelectText: (item: TextBoxItem, clientX: number, clientY: number) => void
  /** Drag a text box by (dx, dy) PDF points */
  onMoveText: (item: TextBoxItem, dx: number, dy: number) => void
  /** New text, style or box of a text box; resolves false to keep the editor open */
  onEditText: (
    item: TextBoxItem,
    next: { text: string; rect: [number, number, number, number]; style: TextBoxStyle },
  ) => Promise<boolean>
}

/** A signature the no-tool pick leaves alone (spec S12 "signature") */
const isSignature = (a: SavedEditableAnnot): boolean => a.signature

/** A text box the no-tool pick may take: not a saved signature */
const pickableTextBox = (b: TextBoxItem): boolean =>
  b.source.kind !== 'saved' || !isSignature(b.source.annot)

const pointsAttr = (geom: PageGeom, scale: number, flat: readonly number[]): string => {
  const out: string[] = []
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const [vx, vy] = pdfToView(geom, flat[i]!, flat[i + 1]!)
    out.push(`${vx * scale},${vy * scale}`)
  }
  return out.join(' ')
}

/** The click target of a saved annotation, drawn invisible over its strokes or box */
function savedTarget(a: SavedEditableAnnot, geom: PageGeom, scale: number): ReactElement[] {
  const w = Math.max(12, a.type === 'freetext' ? 0 : a.width * scale + 8)
  const line = (flat: readonly number[], key: string | number, closed = false) => {
    const pts = pointsAttr(geom, scale, flat)
    return closed ? (
      <polygon key={key} points={pts} fill="none" stroke="transparent" strokeWidth={w} />
    ) : (
      <polyline key={key} points={pts} fill="none" stroke="transparent" strokeWidth={w} />
    )
  }
  switch (a.type) {
    case 'ink':
      return a.paths.map((p, i) => line(p, i))
    case 'line':
    case 'polyline':
      return [line(a.points, 0)]
    case 'polygon':
      return [line(a.points, 0, true)]
    case 'square':
    case 'circle': {
      const [x0, y0, x1, y1] = a.points
      return [line([x0!, y0!, x1!, y0!, x1!, y1!, x0!, y1!], 0, true)]
    }
    default:
      // text boxes have their own targets (textBoxes)
      return []
  }
}

function viewBox(rect: readonly number[], geom: PageGeom, scale: number) {
  const [ax, ay] = pdfToView(geom, rect[0]!, rect[1]!)
  const [bx, by] = pdfToView(geom, rect[2]!, rect[3]!)
  return {
    x: Math.min(ax, bx) * scale,
    y: Math.min(ay, by) * scale,
    w: Math.abs(bx - ax) * scale,
    h: Math.abs(by - ay) * scale,
  }
}

/** A drag on a text box: moving it, or widening it by its right edge */
interface TextDrag {
  item: TextBoxItem
  mode: 'move' | 'resize'
  pointerId: number
  from: [number, number]
  to: [number, number]
}

export function InkLayer(props: InkLayerProps): ReactElement {
  const {
    pageIndex,
    geom,
    scale,
    pageWidth,
    pageHeight,
    tool,
    prefs,
    savedAnnots,
    textBoxes,
    selectable,
    selectedSavedKey,
    selectedTextKey,
    editTextKey,
    labels,
    drafts,
  } = props
  const inkTool =
    tool === 'pen' || tool === 'highlighter' || tool === 'eraser' || tool === 'textbox'
  const svgRef = useRef<SVGSVGElement>(null)
  const liveRef = useRef<SVGPolylineElement>(null)
  const cursorRef = useRef<SVGCircleElement>(null)
  /** The press in progress */
  const press = useRef<{
    kind: 'pen' | 'highlighter' | 'erase'
    pointerId: number
    pointerType: string
    samples: PenSample[]
    startMs: number
    gesture: string
    last: [number, number] | null
    /** Eraser radius in screen pixels */
    radius: number
  } | null>(null)
  const draft = useSyncExternalStore(drafts.subscribe, () => {
    const d = drafts.get()
    return d?.pageIndex === pageIndex ? d : null
  })
  const textRef = useRef<HTMLTextAreaElement>(null)
  const [drag, setDrag] = useState<TextDrag | null>(null)
  const lastClick = useRef<{ key: string; at: number } | null>(null)
  const unit = geom.userUnit ?? 1

  const prefsStyle = (): TextBoxStyle => ({
    font: prefs.textFont,
    fontSize: prefs.textSize,
    bold: prefs.textBold,
    color: prefs.textColor,
  })

  /** Start typing in a box; one still open on another page is finished first */
  const openDraft = (d: Omit<InkTextDraft, 'id' | 'pageIndex'>) => {
    if (!drafts.get()) {
      drafts.open({ ...d, pageIndex })
      return
    }
    void props.onFinishText().then((done) => {
      if (done && !drafts.get()) drafts.open({ ...d, pageIndex })
    })
  }

  const openEditor = (item: TextBoxItem) => {
    if (isLockedTextBox(item)) props.onLocked()
    else openDraft(inkDraftOf(item, geom))
  }

  // a request from the selection popup opens the box's editor on its page
  useEffect(() => {
    if (!editTextKey) return
    const item = textBoxes.find((b) => b.key === editTextKey)
    if (!item) return
    openEditor(item)
    props.onEditTextOpened()
    // the request is the trigger; the items are read as they are now
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editTextKey])

  const setDraftStyle = (style: TextBoxStyle) => {
    const d = draft && drafts.get()
    if (!d || d.finishing) return
    drafts.set({ ...inkDraftOn(d, geom), style })
    // a new box's style is remembered for the next one; an edited box keeps its own
    if (!d.target)
      props.onPrefs({
        ...prefs,
        textFont: style.font,
        textSize: style.fontSize,
        textBold: style.bold,
        textColor: style.color,
      })
  }

  const viewAt = (e: { clientX: number; clientY: number }): [number, number] => {
    const box = svgRef.current!.getBoundingClientRect()
    return [(e.clientX - box.left) / scale, (e.clientY - box.top) / scale]
  }

  // a tool put away during a press (Escape, H) ends it: what the pointer still draws until
  // it lifts belongs to no tool
  useEffect(() => {
    press.current = null
    clearLive()
  }, [tool])

  // arming another tool keeps what was typed
  useEffect(() => {
    if (tool !== null && tool !== 'textbox' && draft) void props.onFinishText()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool])

  // the page can be drawn anew under an open box: a save renumbers it, the page grid replaces it
  useLayoutEffect(() => {
    const box = textRef.current
    if (!draft || !box) return
    const { id } = draft
    return () => {
      drafts.caret = { id, at: [box.selectionStart, box.selectionEnd] }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.id])

  useEffect(() => {
    const box = textRef.current
    if (!draft || !box) return
    const caret = drafts.caret?.id === draft.id ? drafts.caret.at : null
    // a box coming back into view with its page takes the keyboard only when nothing has it
    const fresh = !caret
    const free = !document.activeElement || document.activeElement === document.body
    if (!fresh && !free) return
    box.focus({ preventScroll: !fresh })
    const [from, to] = caret ?? [box.value.length, box.value.length]
    box.setSelectionRange(from, to)
    // focus only when a box opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.id])

  const eraseStretch = (to: [number, number]) => {
    const p = press.current
    if (!p) return
    const from = p.last ?? to
    const [ax, ay] = viewToPdf(geom, from[0], from[1])
    const [bx, by] = viewToPdf(geom, to[0], to[1])
    p.last = to
    // the trail is in PDF units; a page's user unit makes one of them several view pixels
    const r = p.radius / scale / unit
    props.onErase([ax, ay, r, bx, by, r], p.gesture)
  }

  const moveCursor = (at: [number, number] | null, radius: number) => {
    const c = cursorRef.current
    if (!c) return
    if (!at) {
      c.setAttribute('visibility', 'hidden')
      return
    }
    c.setAttribute('visibility', 'visible')
    c.setAttribute('cx', String(at[0] * scale))
    c.setAttribute('cy', String(at[1] * scale))
    c.setAttribute('r', String(radius))
  }

  const clearLive = () => {
    liveRef.current?.setAttribute('visibility', 'hidden')
    liveRef.current?.setAttribute('points', '')
  }

  const appendLive = (pts: PenSample[]) => {
    const el = liveRef.current
    if (!el) return
    const list = (el as SVGPolylineElement & { points?: SVGPointList }).points
    const svg = svgRef.current
    if (list && svg && typeof svg.createSVGPoint === 'function') {
      for (const s of pts) {
        const point = svg.createSVGPoint()
        point.x = s.x * scale
        point.y = s.y * scale
        list.appendItem(point)
      }
      return
    }
    const prev = el.getAttribute('points') ?? ''
    el.setAttribute(
      'points',
      `${prev} ${pts.map((s) => `${s.x * scale},${s.y * scale}`).join(' ')}`.trim(),
    )
  }

  const samplesOf = (e: ReactPointerEvent): PenSample[] => {
    const native = e.nativeEvent as PointerEvent
    const events =
      typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : []
    const list = events.length > 0 ? events : [native]
    return list.map((ev) => {
      const [x, y] = viewAt(ev)
      return { x, y, t: ev.timeStamp, p: ev.pressure }
    })
  }

  // the line so far was drawn at the zoom it was written at
  useLayoutEffect(() => {
    const p = press.current
    if (!p || p.kind === 'erase' || !liveRef.current) return
    liveRef.current.setAttribute('points', '')
    appendLive([p.samples[0]!, ...p.samples])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scale])

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!inkTool) return
    const penEraser = e.pointerType === 'pen' && (e.buttons & PEN_ERASER_BUTTONS) !== 0
    if (e.button !== 0 && !penEraser) return
    e.preventDefault()
    // one press at a time: a palm or a second finger neither ends nor joins the stroke being
    // written. Only a pen takes over from a finger. The same pointer again means its release
    // was lost, so that press is over.
    const held = press.current
    if (
      held &&
      held.pointerId !== e.pointerId &&
      !(e.pointerType === 'pen' && held.pointerType === 'touch')
    )
      return
    if (tool === 'textbox') {
      if (drafts.get()) {
        // a click outside the open box finishes it; the next click opens a new one
        void props.onFinishText()
        return
      }
      const at = viewAt(e)
      // a click on a box opens it (never a signature); anywhere else starts a new one
      const hit = textBoxes
        .filter(pickableTextBox)
        .reverse()
        .find((b) => {
          const r = freeTextViewBox(b.rect, geom)
          return at[0] >= r.x && at[0] <= r.x + r.w && at[1] >= r.y && at[1] <= r.y + r.h
        })
      if (hit) openEditor(hit)
      else openDraft({ at, geom, text: '', style: prefsStyle(), target: null, widthPt: null })
      return
    }
    // strokes and the eraser need the engine; it loads when a tool is armed
    if (!isInkEngineReady()) {
      props.onEngineNotReady()
      return
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // a pointer the browser no longer tracks: the press still draws without capture
    }
    const at = viewAt(e)
    if (tool === 'eraser' || penEraser) {
      const px = e.pointerType === 'mouse' ? ERASER_PX_MOUSE : ERASER_PX_PEN
      press.current = {
        kind: 'erase',
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        samples: [],
        startMs: Date.now(),
        gesture: `ink-erase:${e.pointerId}:${e.timeStamp}`,
        last: null,
        radius: px,
      }
      moveCursor(at, px)
      eraseStretch(at)
      return
    }
    const first = { x: at[0], y: at[1], t: e.timeStamp, p: e.pressure }
    press.current = {
      kind: tool === 'pen' ? 'pen' : 'highlighter',
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      samples: [first],
      startMs: Date.now(),
      gesture: '',
      last: null,
      radius: 0,
    }
    liveRef.current?.setAttribute('points', '')
    liveRef.current?.setAttribute('visibility', 'visible')
    // twice: a line of one point paints nothing, a zero-length one paints its round cap
    appendLive([first, first])
  }

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const p = press.current
    if (!p) {
      if (tool === 'eraser') {
        moveCursor(viewAt(e), e.pointerType === 'mouse' ? ERASER_PX_MOUSE : ERASER_PX_PEN)
      }
      return
    }
    if (e.pointerId !== p.pointerId) return
    if (p.kind === 'erase') {
      const at = viewAt(e)
      moveCursor(at, p.radius)
      eraseStretch(at)
      return
    }
    const fresh = samplesOf(e)
    p.samples.push(...fresh)
    appendLive(fresh)
  }

  const finish = (e: ReactPointerEvent<SVGSVGElement>, cancelled: boolean) => {
    const p = press.current
    if (!p || e.pointerId !== p.pointerId) return
    press.current = null
    if (p.kind === 'erase') return
    clearLive()
    if (cancelled) return
    const pen = p.kind === 'pen'
    const drawing = buildInkStroke({
      tool: pen ? prefs.penKind : 'highlighter',
      samples: p.samples,
      width: pen
        ? (PEN_WIDTHS[prefs.penWidth] ?? PEN_WIDTHS[1])
        : (HIGHLIGHTER_WIDTHS[prefs.highlighterWidth] ?? HIGHLIGHTER_WIDTHS[1]),
      color: pen ? prefs.penColor : prefs.highlighterColor,
      geom,
      scale,
      usePressure: reportsPressure(
        p.pointerType,
        p.samples.map((s) => s.p),
      ),
      straight: !pen && heldAtEnd(p.samples, e.timeStamp),
    })
    if (drawing) props.onStroke(drawing, p.startMs, Date.now())
  }

  /** The width (points) a drag of the right edge gives a box: no further than the page */
  const draggedWidth = (box: { x: number; w: number }, by: number): number =>
    Math.max(MIN_FREETEXT_WIDTH, Math.min((box.w + by) / unit, freeTextRoom(box.x, geom)))

  const startDrag = (
    e: ReactPointerEvent<SVGElement>,
    item: TextBoxItem,
    mode: TextDrag['mode'],
  ) => {
    if (e.button !== 0) return
    // a press on a box picks or drags it instead of starting a text selection
    e.preventDefault()
    e.stopPropagation()
    try {
      // the layer, not the pressed box: a save that lands during the drag replaces that
      svgRef.current!.setPointerCapture(e.pointerId)
    } catch {
      // without capture the drag still ends on this layer's pointerup
    }
    const at = viewAt(e)
    drafts.dragged = item
    setDrag({ item, mode, pointerId: e.pointerId, from: at, to: at })
  }

  /** Where a width drag starts: the box as it is written again (textBoxEditView) */
  const resizedFrom = (item: TextBoxItem) => textBoxEditView(item, geom)

  /** How far a drag moves its box (PDF points): no further than the page */
  const draggedBy = (d: TextDrag): { dx: number; dy: number } => {
    if (isLockedTextBox(d.item)) return { dx: 0, dy: 0 }
    const [ax, ay] = viewToPdf(geom, d.from[0], d.from[1])
    const [bx, by] = viewToPdf(geom, d.to[0], d.to[1])
    return boxShiftInPage(d.item.rect, bx - ax, by - ay, geom)
  }

  const moveDrag = (e: ReactPointerEvent<SVGElement>) => {
    if (drag && e.pointerId === drag.pointerId) setDrag({ ...drag, to: viewAt(e) })
  }

  // the page of a dragged box can go in the middle of the drag
  const dragging = useRef(false)
  dragging.current = drag !== null
  useEffect(
    () => () => {
      if (dragging.current) drafts.dragged = null
    },
    [drafts],
  )

  const endDrag = (e: ReactPointerEvent<SVGElement>, cancelled: boolean) => {
    const d = drag
    if (!d || e.pointerId !== d.pointerId) return
    setDrag(null)
    const item = drafts.dragged
    drafts.dragged = null
    // null: a save or an undo during the drag took the box away
    if (cancelled || !item) return
    // a drag on a locked box is a click
    const moved =
      !isLockedTextBox(item) && Math.hypot(d.to[0] - d.from[0], d.to[1] - d.from[1]) * scale >= 3
    if (d.mode === 'resize') {
      if (!moved) return
      const box = resizedFrom(d.item)
      const width = draggedWidth(box, d.to[0] - d.from[0])
      const { style } = d.item
      const lines = freeTextLines(
        d.item.text,
        width,
        freeTextMeasure(style.font, style.bold, style.fontSize),
      )
      const rect = freeTextBoxWithWidth({
        at: [box.x, box.y],
        width,
        lineCount: lines.length,
        fontSize: style.fontSize,
        geom,
      })
      void props.onEditText(item, { text: d.item.text, rect, style })
      return
    }
    if (!moved) {
      const now = Date.now()
      const prev = lastClick.current
      lastClick.current = { key: item.key, at: now }
      if (prev && prev.key === item.key && now - prev.at < DOUBLE_CLICK_MS) {
        lastClick.current = null
        openEditor(item)
        return
      }
      props.onSelectText(item, e.clientX, e.clientY)
      return
    }
    const { dx, dy } = draggedBy(d)
    props.onMoveText(item, dx, dy)
  }

  const onTextKey = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    // keys typed into the box never reach the editor's shortcuts, but Save and Print take
    // the open box along
    const command = e.ctrlKey || e.metaKey
    const letter = shortcutLetterOf(e.nativeEvent) ?? e.key.toLowerCase()
    if (!(command && (letter === 's' || letter === 'p'))) e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      props.onCancelText()
    } else if (e.key === 'Enter' && command) {
      e.preventDefault()
      void props.onFinishText()
    }
  }

  const liveColor = tool === 'pen' ? prefs.penColor : prefs.highlighterColor
  const liveWidth =
    (tool === 'pen'
      ? (PEN_WIDTHS[prefs.penWidth] ?? PEN_WIDTHS[1])
      : (HIGHLIGHTER_WIDTHS[prefs.highlighterWidth] ?? HIGHLIGHTER_WIDTHS[1])) *
    unit *
    scale
  const draftStyle = draft?.style ?? prefsStyle()
  const draftFrame = draft && inkDraftFrame(draft, geom)
  const draftBox = draftFrame && freeTextViewBox(draftFrame.rect, geom)
  const fontCss = EDIT_FONTS.find((f) => f.id === draftStyle.font)?.css
  const selected = savedAnnots.find((a) => savedAnnotKey(a) === selectedSavedKey)
  const selectedText = textBoxes.find((b) => b.key === selectedTextKey)
  const textTargets = !inkTool && selectable && !draft
  const liveLine = (
    <polyline
      ref={liveRef}
      className={tool === 'pen' ? 'pdf-doc-ink' : undefined}
      visibility="hidden"
      fill="none"
      stroke={cssRgb(liveColor)}
      strokeWidth={liveWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      opacity={tool === 'highlighter' ? HIGHLIGHTER_PREVIEW_OPACITY : undefined}
    />
  )

  return (
    <>
      {tool === 'highlighter' && (
        <svg
          className="pdf-ink-multiply"
          width={pageWidth * scale}
          height={pageHeight * scale}
          aria-hidden
        >
          {liveLine}
        </svg>
      )}
      <svg
        ref={svgRef}
        className={`pdf-ink-layer${inkTool ? ` pdf-ink-active pdf-ink-${tool}` : ''}`}
        width={pageWidth * scale}
        height={pageHeight * scale}
        onPointerDown={onPointerDown}
        onPointerMove={(e) => (drag ? moveDrag(e) : onPointerMove(e))}
        onPointerUp={(e) => (drag ? endDrag(e, false) : finish(e, false))}
        onPointerCancel={(e) => (drag ? endDrag(e, true) : finish(e, true))}
        // a release the browser never sends (the capture was taken away) must not leave the
        // layer waiting for it; after a normal release there is no press left to finish
        onLostPointerCapture={(e) => (drag ? endDrag(e, true) : finish(e, false))}
        onPointerLeave={() => {
          if (!press.current) moveCursor(null, 0)
        }}
      >
        {!inkTool &&
          selectable &&
          savedAnnots
            .filter((a) => !isSignature(a) && !isHighlighterInk(a))
            .map((a) => (
              <g
                key={savedAnnotKey(a)}
                className="pdf-ink-hit"
                style={{ pointerEvents: 'stroke' }}
                onPointerDown={(e) => {
                  if (e.button !== 0) return
                  // a press on a saved stroke selects it instead of starting a text selection
                  e.preventDefault()
                  e.stopPropagation()
                  props.onSelectSaved(a, e.clientX, e.clientY)
                }}
              >
                <title>{a.locked ? labels.locked : labels.selectSaved}</title>
                {savedTarget(a, geom, scale)}
              </g>
            ))}
        {textBoxes.map((b) =>
          b.drawnByLayer && draft?.target?.key !== b.key ? (
            <g key={`draw-${b.key}`} className="pdf-doc-ink">
              <FreeTextSvg rect={b.rect} text={b.text} {...b.style} geom={geom} scale={scale} />
            </g>
          ) : null,
        )}
        {textTargets &&
          textBoxes.filter(pickableTextBox).map((b) => {
            const r = viewBox(b.rect, geom, scale)
            return (
              <rect
                key={`hit-${b.key}`}
                className="pdf-ink-hit pdf-ink-text-hit"
                x={r.x}
                y={r.y}
                width={r.w}
                height={r.h}
                onPointerDown={(e) => startDrag(e, b, 'move')}
              >
                <title>{isLockedTextBox(b) ? labels.locked : labels.textBoxTarget}</title>
              </rect>
            )
          })}
        {textTargets &&
          selectedText &&
          (() => {
            const r = viewBox(selectedText.rect, geom, scale)
            return (
              <>
                <rect
                  className="pdf-ink-selected"
                  x={r.x - 2}
                  y={r.y - 2}
                  width={r.w + 4}
                  height={r.h + 4}
                />
                {!isLockedTextBox(selectedText) && (
                  <rect
                    className="pdf-ink-hit pdf-ink-text-handle"
                    x={r.x + r.w - 3}
                    y={r.y + r.h / 2 - 6}
                    width={8}
                    height={12}
                    rx={2}
                    onPointerDown={(e) => startDrag(e, selectedText, 'resize')}
                  >
                    <title>{labels.textBoxResize}</title>
                  </rect>
                )}
              </>
            )
          })()}
        {drag &&
          (() => {
            if (drag.mode === 'resize') {
              const { x, y, w, h } = resizedFrom(drag.item)
              const width = draggedWidth({ x, w }, drag.to[0] - drag.from[0]) * unit
              return (
                <rect
                  className="pdf-ink-selected"
                  x={x * scale}
                  y={y * scale}
                  width={width * scale}
                  height={h * scale}
                />
              )
            }
            const [x0, y0, x1, y1] = drag.item.rect
            const { dx, dy } = draggedBy(drag)
            const r = viewBox([x0 + dx, y0 + dy, x1 + dx, y1 + dy], geom, scale)
            return <rect className="pdf-ink-selected" x={r.x} y={r.y} width={r.w} height={r.h} />
          })()}
        {selected &&
          (() => {
            const r = viewBox(selected.rect, geom, scale)
            return (
              <rect
                className="pdf-ink-selected"
                x={r.x - 2}
                y={r.y - 2}
                width={r.w + 4}
                height={r.h + 4}
              />
            )
          })()}
        {tool === 'pen' && liveLine}
        {tool === 'eraser' && (
          <circle ref={cursorRef} className="pdf-ink-eraser-cursor" visibility="hidden" r={0} />
        )}
      </svg>
      {draft && draftFrame && draftBox && (
        <div
          className="pdf-ink-textbox"
          style={{ left: draftBox.x * scale, top: draftBox.y * scale }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div
            className="pdf-ink-textbar"
            role="toolbar"
            // the buttons leave the keyboard in the text; the lists need it while they are open
            onMouseDown={(e) => {
              if (!(e.target as Element).closest('select')) e.preventDefault()
            }}
          >
            <select
              aria-label={labels.textFont}
              value={draftStyle.font}
              onChange={(e) => {
                setDraftStyle({ ...draftStyle, font: e.target.value as FreeTextFontId })
                textRef.current?.focus()
              }}
            >
              {EDIT_FONTS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
            <select
              aria-label={labels.textSize}
              value={draftStyle.fontSize}
              onChange={(e) => {
                setDraftStyle({ ...draftStyle, fontSize: Number(e.target.value) })
                textRef.current?.focus()
              }}
            >
              {[...new Set([...TEXT_SIZES, draftStyle.fontSize])]
                .sort((a, b) => a - b)
                .map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
            </select>
            <button
              type="button"
              className={`pdf-ink-textbar-bold${draftStyle.bold ? ' active' : ''}`}
              aria-pressed={draftStyle.bold}
              aria-label={labels.textBold}
              data-tip={labels.textBold}
              onClick={() => setDraftStyle({ ...draftStyle, bold: !draftStyle.bold })}
            >
              B
            </button>
            <span className="pdf-ink-swatches" role="group" aria-label={labels.textColor}>
              {PEN_COLORS.map((c) => (
                <button
                  key={c.name}
                  type="button"
                  className={`pdf-ink-swatch${sameRgb(c.rgb, draftStyle.color) ? ' active' : ''}`}
                  style={{ background: cssRgb(c.rgb) }}
                  aria-label={labels.colorNames[c.name]}
                  onClick={() => setDraftStyle({ ...draftStyle, color: c.rgb })}
                />
              ))}
            </span>
            <button
              type="button"
              className="pdf-ink-textbar-done"
              onClick={() => void props.onFinishText()}
            >
              {labels.textDone}
            </button>
          </div>
          <textarea
            ref={textRef}
            className={`pdf-ink-textarea${draft.target ? ' is-edit' : ''}${draftFrame.wraps ? ' wraps' : ''}`}
            value={draft.text}
            readOnly={draft.finishing === true}
            placeholder={labels.textPlaceholder}
            rows={Math.max(1, draft.text.split('\n').length)}
            style={{
              fontFamily: fontCss,
              fontSize: draftStyle.fontSize * unit * scale,
              fontWeight: draftStyle.bold ? 700 : 400,
              color: cssRgb(draftStyle.color),
              ...(draftFrame.wraps
                ? { width: draftBox.w * scale }
                : { maxWidth: freeTextRoom(draftBox.x, geom) * unit * scale }),
            }}
            onChange={(e) => {
              const d = drafts.get()
              if (d && d.id === draft.id && !d.finishing)
                drafts.set({ ...inkDraftOn(d, geom), text: e.target.value })
            }}
            onCompositionStart={() => void (drafts.composing = true)}
            onCompositionEnd={() => void (drafts.composing = false)}
            onKeyDown={onTextKey}
          />
        </div>
      )}
    </>
  )
}
