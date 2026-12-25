/** The picture in the window, and everything the pointer does on it. */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactElement,
} from 'react'
import { createZoomWheelClassifier } from '@genoffice/ui'
import {
  boundsOf,
  drawNote,
  fontOf,
  LINE_HEIGHT,
  movedBy,
  noteAt,
  noteOfLayer,
  textPadding,
  type Box,
  type LineNote,
  type Note,
  type Point,
  type TextNote,
} from '../draw/annotation'
import { markAt, type Cover, type FaceMark } from '../faces/face-marks'
import { paintCovers } from '../faces/paint-covers'
import { boxBetween, dragCrop, type CropHandle, type Ratio } from '../draw/crop'
import { paintPicture, Shrinker } from '../draw/paint'
import { drawStroke, smooth, type Stroke } from '../draw/stroke'
import { toPicture, type Size, type Viewport } from '../draw/viewport'
import type { ImageView } from '../engine/image-document'
import { useI18n } from '../i18n/locale'
import type { LiveNote } from '../use-notes'

/** What a press on an empty part of the picture starts. */
export type StageMode =
  | { kind: 'look' }
  | { kind: 'crop'; frame: Box; ratio: Ratio }
  | { kind: 'mosaic' }
  | { kind: 'text' | 'number' | 'arrow' | 'box' }
  | ({ kind: 'stroke' } & Omit<Stroke, 'points'>)
  | { kind: 'faces'; marks: readonly FaceMark[]; cover: Cover; onToggle(id: number): void }

type Drag =
  | { kind: 'pan'; from: Point; view: Viewport }
  | { kind: 'crop'; handle: CropHandle; from: Point; frame: Box }
  | { kind: 'mosaic'; from: Point }
  | { kind: 'draw'; note: LineNote }
  | { kind: 'stroke'; points: Point[] }
  | { kind: 'move'; layer: number; note: Note; from: Point }
  | { kind: 'end'; layer: number; note: LineNote; end: 'from' | 'to' }

const CROP_HANDLES: readonly Exclude<CropHandle, 'move'>[] = [
  'nw',
  'n',
  'ne',
  'e',
  'se',
  's',
  'sw',
  'w',
]
/** Screen pixels around a thin line that still count as a hit. */
const HIT_SLACK = 6
/** A press that moved less than this was a click. */
const CLICK_SLACK = 3

export function Stage({
  view,
  viewport,
  size,
  mode,
  waiting,
  live,
  strokes,
  selected,
  newNote,
  onSize,
  onPan,
  onWheelZoom,
  onCropFrame,
  onRegion,
  onStroke,
  onSelect,
  onLive,
  onKeep,
}: {
  view: ImageView
  viewport: Viewport
  size: Size
  mode: StageMode
  /** an edit or a save is on its way: no new edit starts until it is done */
  waiting: boolean
  live: LiveNote | null
  /** drawn by hand and on their way into the picture */
  strokes: readonly Stroke[]
  selected: number | null
  /** a fresh note of this kind in the current style */
  newNote(kind: Note['kind'], at: Point): Note
  onSize(size: Size): void
  onPan(view: Viewport): void
  onWheelZoom(direction: 1 | -1, at: Point): void
  onCropFrame(frame: Box): void
  /** a part of the picture was picked out, for the mosaic or as one more face */
  onRegion(region: Box): void
  onStroke(stroke: Stroke): void
  onSelect(layer: number | null): void
  onLive(live: LiveNote | null): void
  onKeep(live: LiveNote): void
}): ReactElement {
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const shrinker = useRef(new Shrinker())
  const drag = useRef<Drag | null>(null)
  const [region, setRegion] = useState<Box | null>(null)
  const [line, setLine] = useState<Stroke | null>(null)
  /** where the tip of the pen is */
  const [tip, setTip] = useState<Point | null>(null)
  const [panning, setPanning] = useState(false)
  const [spaceHeld, setSpaceHeld] = useState(false)
  const [repaints, repaint] = useState(0)
  const { shown, info } = view
  const { scale } = viewport
  const faces = mode.kind === 'faces' ? mode : null
  const [marks, cover] = [faces?.marks, faces?.cover]

  useLayoutEffect(() => {
    const watch = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      onSize({ width, height })
    })
    watch.observe(stage.current!)
    return () => watch.disconnect()
  }, [onSize])

  useLayoutEffect(() => {
    const element = canvas.current
    if (!element) return
    const density = window.devicePixelRatio
    const [width, height] = [Math.round(size.width * density), Math.round(size.height * density)]
    // setting the size clears the canvas, even to the same numbers
    element.width = width
    element.height = height
    const ctx = element.getContext('2d')!
    ctx.setTransform(density, 0, 0, density, 0, 0)
    paintPicture(ctx, shown, viewport, size, shrinker.current, () => repaint((n) => n + 1))
    ctx.translate(viewport.x, viewport.y)
    ctx.scale(viewport.scale, viewport.scale)
    if (marks && cover) paintCovers(ctx, shown, marks, cover)
    for (const stroke of line ? [...strokes, line] : strokes) drawStroke(ctx, stroke)
    if (live && !live.typing) drawNote(ctx, live.note)
  }, [shown, viewport, size, live, strokes, line, marks, cover, repaints])

  // React listens to the wheel passively, and a passive listener cannot stop the page from zooming
  const wheel = useRef({ viewport, onPan, onWheelZoom })
  wheel.current = { viewport, onPan, onWheelZoom }
  useEffect(() => {
    const element = stage.current!
    const intents = createZoomWheelClassifier()
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const now = wheel.current
      if (e.ctrlKey || e.metaKey) {
        const intent = intents.feed(e, performance.now())
        if (intent) now.onWheelZoom(intent === 'zoom-in' ? 1 : -1, pointIn(element, e))
        return
      }
      const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY, 0] : [e.deltaX, e.deltaY]
      const { x, y } = now.viewport
      now.onPan({ ...now.viewport, x: x - dx, y: y - dy })
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.code !== 'Space' ||
        (e.target instanceof Element &&
          e.target.closest('input, textarea, button, [role="checkbox"]'))
      )
        return
      e.preventDefault()
      setSpaceHeld(e.type === 'keydown')
    }
    const release = () => setSpaceHeld(false)
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKey)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKey)
      window.removeEventListener('blur', release)
    }
  }, [])

  const selectedLayer = info.layers.find((layer) => layer.id === selected)
  const selectedNote =
    live && live.layer === selected ? live.note : selectedLayer ? noteOfLayer(selectedLayer) : null

  const startOf = (e: PointerEvent, at: Point): Drag | null => {
    const pan: Drag = { kind: 'pan', from: { x: e.clientX, y: e.clientY }, view: viewport }
    if (e.button === 1 || (e.button === 0 && spaceHeld)) return pan
    if (e.button !== 0) return null
    const { handle, end } = (e.target as Element as HTMLElement).dataset
    if (mode.kind === 'crop') {
      const { frame } = mode
      const inside =
        at.x >= frame.x &&
        at.y >= frame.y &&
        at.x <= frame.x + frame.width &&
        at.y <= frame.y + frame.height
      const grip = (handle as CropHandle | undefined) ?? (inside ? 'move' : null)
      return grip ? { kind: 'crop', handle: grip, from: at, frame } : pan
    }
    if (mode.kind === 'mosaic' || faces) return { kind: 'mosaic', from: at }
    // a letter is written with lines that touch: a press is always a new line here
    if (mode.kind === 'stroke') {
      const { color, width, opacity } = mode
      setLine({ points: [at], color, width, opacity })
      return { kind: 'stroke', points: [at] }
    }
    if (end && selected !== null && selectedNote && 'from' in selectedNote) {
      return { kind: 'end', layer: selected, note: selectedNote, end: end as 'from' | 'to' }
    }
    const layer = view.moving ? null : noteAt(info.layers, at, HIT_SLACK / scale)
    onSelect(layer)
    if (layer !== null) {
      const note = noteOfLayer(info.layers.find((l) => l.id === layer)!)!
      return { kind: 'move', layer, note, from: at }
    }
    if (mode.kind === 'text') {
      onLive({ note: newNote('text', at), typing: true })
      return null
    }
    if (mode.kind === 'number') {
      onKeep({ note: newNote('number', at), typing: false })
      return null
    }
    if (mode.kind === 'arrow' || mode.kind === 'box') {
      return { kind: 'draw', note: newNote(mode.kind, at) as LineNote }
    }
    return pan
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current) return
    // a press outside the text being typed ends the typing, and does nothing more
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    // an edit on its way may still move what is under the pointer; a double click waits for nothing
    if (live || waiting) return
    drag.current = startOf(e, toPicture(viewport, pointIn(stage.current!, e)))
    if (!drag.current) return
    e.preventDefault()
    stage.current!.setPointerCapture(e.pointerId)
    setPanning(drag.current.kind === 'pan')
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const now = drag.current
    if (mode.kind === 'stroke') setTip(pointIn(stage.current!, e))
    if (!now) return
    const at = toPicture(viewport, pointIn(stage.current!, e))
    switch (now.kind) {
      case 'pan':
        onPan({
          ...now.view,
          x: now.view.x + e.clientX - now.from.x,
          y: now.view.y + e.clientY - now.from.y,
        })
        break
      case 'crop': {
        const by = { x: at.x - now.from.x, y: at.y - now.from.y }
        if (mode.kind === 'crop') {
          onCropFrame(dragCrop(now.frame, now.handle, by, info, mode.ratio))
        }
        break
      }
      case 'mosaic':
        setRegion(boxBetween(now.from, at, info))
        break
      case 'draw':
        onLive({ note: withEnd(now.note, 'to', at, e.shiftKey), typing: false })
        break
      case 'stroke': {
        if (!line) break
        const [first] = now.points
        if (e.shiftKey) now.points = [first, evenly(first, at)]
        else {
          // a fast hand moves several times between two frames
          const passed = e.nativeEvent.getCoalescedEvents?.() ?? []
          const places = passed.map((p) => toPicture(viewport, pointIn(stage.current!, p)))
          for (const place of places.length > 0 ? places : [at]) {
            if (distance(place, now.points.at(-1)!) * scale >= 1) now.points.push(place)
          }
        }
        setLine({ ...line, points: smooth(now.points, 2 / scale) })
        break
      }
      case 'end':
        onLive({
          note: withEnd(now.note, now.end, at, e.shiftKey),
          layer: now.layer,
          typing: false,
        })
        break
      case 'move':
        if (live || distance(at, now.from) * scale >= CLICK_SLACK) {
          onLive({
            note: movedBy(now.note, at.x - now.from.x, at.y - now.from.y),
            layer: now.layer,
            typing: false,
          })
        }
        break
    }
  }

  const onPointerUp = () => {
    const now = drag.current
    drag.current = null
    setPanning(false)
    if (now?.kind === 'mosaic') {
      setRegion(null)
      if (region && Math.min(region.width, region.height) * scale >= CLICK_SLACK) onRegion(region)
      else {
        const mark = faces && markAt(faces.marks, now.from)
        if (mark) faces.onToggle(mark.id)
      }
    }
    if (now?.kind === 'stroke' && line) {
      setLine(null)
      onStroke(line)
    }
    if (!live || live.typing || !now) return
    if (now.kind === 'move' || now.kind === 'end') onKeep(live)
    if (now.kind === 'draw') {
      const { from, to } = live.note as LineNote
      if (distance(from, to) * scale >= CLICK_SLACK) onKeep(live)
      else onLive(null)
    }
  }

  const onDoubleClick = () => {
    if (selected !== null && selectedNote?.kind === 'text') {
      onLive({ note: selectedNote, layer: selected, typing: true })
    }
  }

  const onScreen = (box: Box): Box => ({
    x: viewport.x + box.x * scale,
    y: viewport.y + box.y * scale,
    width: box.width * scale,
    height: box.height * scale,
  })
  const picture = onScreen({ x: 0, y: 0, ...shown })
  const place: CSSProperties = {
    left: picture.x,
    top: picture.y,
    width: picture.width,
    height: picture.height,
  }
  return (
    <div
      ref={stage}
      className="im-stage"
      data-mode={panning ? 'panning' : spaceHeld ? 'look' : mode.kind}
      // the press itself would take the focus from the text field it has just opened
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={() => setTip(null)}
      onDoubleClick={onDoubleClick}
    >
      <div className="im-paper" style={place} />
      {view.moving ? (
        <MovingPicture file={view.moving} style={place} />
      ) : (
        <canvas ref={canvas} className="im-canvas" />
      )}
      <svg className="im-marks" aria-hidden={!faces}>
        {faces?.marks.map((mark) => (
          <FaceFrame
            key={mark.id}
            mark={mark}
            frame={onScreen(mark.box)}
            onToggle={() => faces.onToggle(mark.id)}
          />
        ))}
        {mode.kind === 'crop' && (
          <CropMarks frame={onScreen(mode.frame)} picture={picture} stage={size} />
        )}
        {mode.kind === 'stroke' && tip && !panning && !spaceHeld && (
          <circle
            className="im-tip"
            cx={tip.x}
            cy={tip.y}
            r={Math.max(1, (mode.width * scale) / 2)}
          />
        )}
        {region && <rect className="im-region" {...onScreen(region)} />}
        {selectedNote && !live?.typing && <NoteMarks note={selectedNote} onScreen={onScreen} />}
      </svg>
      {live?.typing && live.note.kind === 'text' && (
        <TextEditor
          note={live.note}
          viewport={viewport}
          onChange={(note) => onLive({ ...live, note })}
          onDone={() => onKeep(live)}
        />
      )}
    </div>
  )
}

function pointIn(element: Element, e: { clientX: number; clientY: number }): Point {
  const box = element.getBoundingClientRect()
  return { x: e.clientX - box.left, y: e.clientY - box.top }
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

/** With Shift an arrow keeps to eighths of a turn and a box stays square. */
function withEnd(note: LineNote, end: 'from' | 'to', at: Point, even: boolean): LineNote {
  if (!even) return { ...note, [end]: at }
  const fixed = end === 'to' ? note.from : note.to
  const [dx, dy] = [at.x - fixed.x, at.y - fixed.y]
  if (note.kind === 'box') {
    const side = Math.max(Math.abs(dx), Math.abs(dy))
    const point = {
      x: fixed.x + side * (Math.sign(dx) || 1),
      y: fixed.y + side * (Math.sign(dy) || 1),
    }
    return { ...note, [end]: point }
  }
  return { ...note, [end]: evenly(fixed, at) }
}

/** As far from `fixed` as `at`, in the nearest eighth of a turn. */
function evenly(fixed: Point, at: Point): Point {
  const eighth = Math.PI / 4
  const angle = Math.round(Math.atan2(at.y - fixed.y, at.x - fixed.x) / eighth) * eighth
  const length = distance(at, fixed)
  return { x: fixed.x + length * Math.cos(angle), y: fixed.y + length * Math.sin(angle) }
}

function MovingPicture({ file, style }: { file: Blob; style: CSSProperties }): ReactElement {
  const { t } = useI18n()
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const made = URL.createObjectURL(file)
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [file])
  return <img className="im-moving" src={url} alt={t('appName')} style={style} draggable={false} />
}

function CropMarks({
  frame,
  picture,
  stage,
}: {
  frame: Box
  picture: Box
  stage: Size
}): ReactElement {
  const { x, y, width, height } = frame
  const outside = `M0 0H${stage.width}V${stage.height}H0zM${x} ${y}v${height}h${width}v${-height}z`
  const at = (handle: string): Point => ({
    x: handle.includes('w') ? x : handle.includes('e') ? x + width : x + width / 2,
    y: handle.includes('n') ? y : handle.includes('s') ? y + height : y + height / 2,
  })
  return (
    <>
      <path className="im-crop-outside" d={outside} />
      <rect className="im-crop-edge" {...frame} />
      {[1, 2].map((third) => (
        <g className="im-crop-third" key={third}>
          <path d={`M${x + (width * third) / 3} ${y}v${height}`} />
          <path d={`M${x} ${y + (height * third) / 3}h${width}`} />
        </g>
      ))}
      {picture.width > 0 &&
        CROP_HANDLES.map((handle) => (
          <rect
            key={handle}
            className="im-handle"
            data-handle={handle}
            x={at(handle).x - 5}
            y={at(handle).y - 5}
            width={10}
            height={10}
            rx={2}
          />
        ))}
    </>
  )
}

function FaceFrame({
  mark,
  frame,
  onToggle,
}: {
  mark: FaceMark
  frame: Box
  onToggle(): void
}): ReactElement {
  const { t } = useI18n()
  return (
    <rect
      className={`im-face${mark.covered ? '' : ' open'}${mark.sure ? '' : ' unsure'}`}
      {...frame}
      rx={4}
      role="checkbox"
      aria-checked={mark.covered}
      aria-label={t(mark.sure ? 'faceMark' : 'faceMarkUnsure', { number: mark.id })}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key !== ' ' && e.key !== 'Enter') return
        e.preventDefault()
        e.stopPropagation()
        onToggle()
      }}
    />
  )
}

function NoteMarks({ note, onScreen }: { note: Note; onScreen(box: Box): Box }): ReactElement {
  if ('at' in note) return <rect className="im-selected" {...onScreen(boundsOf(note))} />
  return (
    <>
      {(['from', 'to'] as const).map((end) => {
        const { x, y } = onScreen({ ...note[end], width: 0, height: 0 })
        return <circle key={end} className="im-handle" data-end={end} cx={x} cy={y} r={6} />
      })}
    </>
  )
}

function TextEditor({
  note,
  viewport,
  onChange,
  onDone,
}: {
  note: TextNote
  viewport: Viewport
  onChange(note: TextNote): void
  onDone(): void
}): ReactElement {
  const { t } = useI18n()
  const { scale } = viewport
  const box = boundsOf(note)
  return (
    <textarea
      className="im-typing"
      aria-label={t('toolText')}
      autoFocus
      spellCheck={false}
      value={note.text}
      style={{
        left: viewport.x + box.x * scale,
        top: viewport.y + box.y * scale,
        // room for the letter being typed
        width: (box.width + note.size) * scale,
        height: box.height * scale,
        padding: textPadding(note.size) * scale,
        font: fontOf({ ...note, size: note.size * scale }),
        lineHeight: LINE_HEIGHT,
        color: note.color,
        background: note.plate ?? 'transparent',
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onFocus={(e) => e.target.select()}
      onChange={(e) => onChange({ ...note, text: e.target.value })}
      onBlur={onDone}
      onKeyDown={(e) => {
        e.stopPropagation()
        // Escape ends the typing, not the text; an unfinished syllable keeps the key for itself
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) e.currentTarget.blur()
      }}
    />
  )
}
