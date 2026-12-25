// Pen and finger on a drawing layer (shared by PDF and PPTX). Before any pen has touched
// the screen, a finger draws. Once a pointer of type "pen" has been used, the pen draws
// and a finger moves the view (one finger scrolls/swipes, two fingers zoom) — unless the
// "draw with finger too" switch is on. Both facts stay on this device only.
// While a pen is down, finger contacts (a resting palm) never draw.
// Also here: the pen's side button / eraser end turns that pen into an eraser while held
// (`isPenEraserSignal`, `PointerDecision.eraser`, `router.move`; on Android the app reports the
// held side button itself, `NATIVE_PEN_ERASER_EVENT`), a tool may let fingers draw
// even after a pen (`fingerAlwaysDraws`), a finger's press that ends when a second finger lands
// anywhere on the pages (`claimFinger`), and two/three-finger taps undo/redo
// (`createFingerTapRecognizer` for the logic, `attachFingerTapGestures` to wire it up).

/** localStorage key of the remembered pen state (device only, never in a document). */
export const PEN_PREFS_KEY = 'ieum-mobile-pdf-pen-input'

export interface PenPrefs {
  /** A pen has been used on this device. */
  readonly penSeen: boolean
  /** The "draw with finger too" switch. */
  readonly fingerDraws: boolean
}

export const DEFAULT_PEN_PREFS: PenPrefs = { penSeen: false, fingerDraws: false }

type PrefsStorage = Pick<Storage, 'getItem' | 'setItem'>

function deviceStorage(): PrefsStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

/** The remembered state; anything unreadable counts as never set. */
export function loadPenPrefs(storage: PrefsStorage | null = deviceStorage()): PenPrefs {
  try {
    const raw = storage?.getItem(PEN_PREFS_KEY)
    if (!raw) return DEFAULT_PEN_PREFS
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object') return DEFAULT_PEN_PREFS
    const record = value as Record<string, unknown>
    return { penSeen: record.penSeen === true, fingerDraws: record.fingerDraws === true }
  } catch {
    return DEFAULT_PEN_PREFS
  }
}

export function savePenPrefs(prefs: PenPrefs, storage: PrefsStorage | null = deviceStorage()) {
  try {
    storage?.setItem(
      PEN_PREFS_KEY,
      JSON.stringify({ penSeen: prefs.penSeen, fingerDraws: prefs.fingerDraws }),
    )
  } catch {
    // not remembered: the next start asks the pen again
  }
}

/**
 * Whether a finger draws under these prefs (otherwise it moves the view). A tool that always
 * takes fingers (the text highlighter) passes `fingerAlwaysDraws`.
 */
export const fingerDrawsWith = (prefs: PenPrefs, fingerAlwaysDraws = false): boolean =>
  fingerAlwaysDraws || !prefs.penSeen || prefs.fingerDraws

// ── pen side button and eraser end ──────────────────────────────────────────

/** Pointer Events values: side (barrel) button and eraser end, as Chromium documents them. */
const PEN_BARREL_BUTTON = 2
const PEN_BARREL_BUTTONS_BIT = 2
const PEN_ERASER_BUTTON = 5
const PEN_ERASER_BUTTONS_BIT = 32

/** The button fields of a pointer event (a PointerEvent fits). */
export interface PenButtons {
  readonly button?: number
  readonly buttons?: number
}

export interface PenButtonSample extends PenButtons {
  readonly pointerType: string
}

/**
 * True while a pen's side button is held or its eraser end touches: that pointer erases.
 * The only place that reads the raw values; adjust it when a real device reports others.
 * `buttons` (the held state) wins; `button` (what changed) is used only when a webview
 * reports no `buttons`, since on a move `button` also names a button just released.
 */
export function isPenEraserSignal(sample: PenButtonSample): boolean {
  if (sample.pointerType !== 'pen') return false
  const buttons = sample.buttons ?? 0
  if (buttons !== 0) return (buttons & (PEN_BARREL_BUTTONS_BIT | PEN_ERASER_BUTTONS_BIT)) !== 0
  return sample.button === PEN_BARREL_BUTTON || sample.button === PEN_ERASER_BUTTON
}

// ── native eraser state (Android pen side button) ───────────────────────────
// On Android a pen with its side button held reaches the webview as a context menu, never as
// pointer events with button bits. The app (plugin PenButtonEraser.kt) takes the bits off so
// the pen writes as a plain pen, and reports the held state here instead.

/** Window event the Android app sends when the held state flips; `detail.active` is a boolean. */
export const NATIVE_PEN_ERASER_EVENT = 'ieum:pen-eraser'

/** Set by the app before each event, so a page that starts listening late reads the state. */
interface NativePenEraserWindow {
  __ieumPenEraser?: unknown
}

let nativeEraserOn = false
let nativeEraserListening = false
const nativeEraserListeners = new Set<(active: boolean) => void>()

function listenNativePenEraser() {
  if (nativeEraserListening || typeof window === 'undefined') return
  nativeEraserListening = true
  nativeEraserOn = (window as NativePenEraserWindow).__ieumPenEraser === true
  window.addEventListener(NATIVE_PEN_ERASER_EVENT, (e) => {
    const detail = (e as CustomEvent<{ active?: unknown } | null>).detail
    const next = detail?.active === true
    if (next === nativeEraserOn) return
    nativeEraserOn = next
    for (const listener of [...nativeEraserListeners]) listener(next)
  })
}

/** Set while a kept pen event is replayed: the held state of the moment it happened. */
let replayedNativeEraser: boolean | null = null

/** The app reports a pen side button (or eraser end) held right now. False off Android. */
export function nativePenEraserActive(): boolean {
  listenNativePenEraser()
  return replayedNativeEraser ?? nativeEraserOn
}

/**
 * Runs `replay` as if the app's held state were `active`: a pen event kept for later (writing
 * from view mode) is replayed with the state it had, not the one of now. Synchronous only.
 */
export function withNativePenEraser(active: boolean, replay: () => void): void {
  const before = replayedNativeEraser
  replayedNativeEraser = active
  try {
    replay()
  } finally {
    replayedNativeEraser = before
  }
}

/** Calls `listener` whenever the app's held state flips. Returns the unsubscribe function. */
export function subscribeNativePenEraser(listener: (active: boolean) => void): () => void {
  listenNativePenEraser()
  nativeEraserListeners.add(listener)
  return () => {
    nativeEraserListeners.delete(listener)
  }
}

/**
 * - `draw`: this pointer draws (capture it, no scrolling).
 * - `pass`: not ours; the view scrolls or zooms with it.
 * - `block`: swallowed without drawing or scrolling (a palm while the pen is down).
 */
export type PointerRoute = 'draw' | 'pass' | 'block'

export interface PointerDecision {
  readonly route: PointerRoute
  /** The stroke in progress must be dropped (a pen came down over a palm, or a second finger). */
  readonly abortLive: boolean
  /** Present (true) only when this drawing pen erases: side button held or eraser end. */
  readonly eraser?: true
}

/** What a pointer-down carries besides its id and type. */
export interface PointerDownInput extends PenButtons {
  /** The current tool lets a finger draw even after a pen was used (the text highlighter). */
  readonly fingerAlwaysDraws?: boolean
}

/** The eraser state of the drawing pointer after a move. */
export interface PointerMoveDecision {
  /** The drawing pointer erases now. */
  readonly eraser: boolean
  /** The state flipped on this move (end the gesture so far and start the other kind). */
  readonly changed: boolean
}

export interface PenInputRouter {
  /** A pointer went down on the drawing layer. */
  down(pointerId: number, pointerType: string, input?: PointerDownInput): PointerDecision
  /** A pointer moved: re-reads the pen buttons of the drawing pointer (others answer no change). */
  move(pointerId: number, input: PenButtons): PointerMoveDecision
  /** A pointer went up or was cancelled anywhere (idempotent). */
  up(pointerId: number): void
  /** A pen touches the screen right now. */
  penDown(): boolean
  /** The drawing pointer erases right now (side button or eraser end). */
  eraser(): boolean
  prefs(): PenPrefs
  setFingerDraws(on: boolean): void
}

export interface PenInputRouterOptions {
  readonly initial?: PenPrefs
  /** Called with the new prefs whenever they change (remember them, re-render). */
  readonly onChange?: (prefs: PenPrefs) => void
  /**
   * The app's held side-button state, read for pen pointers next to the Pointer Events
   * values; defaults to `nativePenEraserActive` (tests pass their own).
   */
  readonly nativeEraser?: () => boolean
}

/** The pen/finger state machine. One per editor, shared by every page or slide layer. */
export function createPenInputRouter(options: PenInputRouterOptions = {}): PenInputRouter {
  let prefs = options.initial ?? DEFAULT_PEN_PREFS
  const nativeEraser = options.nativeEraser ?? nativePenEraserActive
  // start listening now, so a state the app sends before the first pen down is not missed
  if (!options.nativeEraser) listenNativePenEraser()
  listenPageFingers()
  /** The web signal or the app's state; only ever asked for pen pointers. */
  const penErases = (input: PenButtons, pointerType: string) =>
    isPenEraserSignal({ ...input, pointerType }) || nativeEraser()
  const pens = new Set<number>()
  const touches = new Set<number>()
  /** The pointer that is drawing now, if any, and whether it erases. */
  let drawing: { id: number; type: string; eraser: boolean } | null = null

  const update = (next: PenPrefs) => {
    if (next.penSeen === prefs.penSeen && next.fingerDraws === prefs.fingerDraws) return
    prefs = next
    options.onChange?.(prefs)
  }
  const decide = (route: PointerRoute, abortLive = false, eraser = false): PointerDecision =>
    eraser ? { route, abortLive, eraser: true } : { route, abortLive }

  return {
    down(pointerId, pointerType, input = {}) {
      if (pointerType === 'pen') {
        pens.add(pointerId)
        update({ ...prefs, penSeen: true })
        if (drawing && drawing.type !== 'touch') return decide('block')
        // a palm that landed first was drawing: the pen wins
        const abortLive = drawing !== null
        const eraser = penErases(input, pointerType)
        drawing = { id: pointerId, type: pointerType, eraser }
        return decide('draw', abortLive, eraser)
      }
      if (pointerType === 'touch') {
        touches.add(pointerId)
        if (pens.size > 0) return decide('block')
        if (!fingerDrawsWith(prefs, input.fingerAlwaysDraws === true)) return decide('pass')
        if (drawing || touches.size > 1) {
          // a second finger: this is a zoom, not a stroke
          const abortLive = drawing !== null
          drawing = null
          return decide('pass', abortLive)
        }
        drawing = { id: pointerId, type: pointerType, eraser: false }
        return decide('draw')
      }
      // mouse (and anything else precise): draws like a pen without changing the prefs
      if (drawing) return decide('block')
      drawing = { id: pointerId, type: pointerType, eraser: false }
      return decide('draw')
    },
    move(pointerId, input) {
      if (!drawing || drawing.id !== pointerId || drawing.type !== 'pen') {
        return { eraser: false, changed: false }
      }
      const eraser = penErases(input, drawing.type)
      const changed = eraser !== drawing.eraser
      drawing.eraser = eraser
      return { eraser, changed }
    },
    up(pointerId) {
      pens.delete(pointerId)
      touches.delete(pointerId)
      if (drawing?.id === pointerId) drawing = null
    },
    penDown: () => pens.size > 0,
    eraser: () => drawing?.eraser === true,
    prefs: () => prefs,
    setFingerDraws(on) {
      update({ ...prefs, fingerDraws: on })
    },
  }
}

// ── finger taps: two fingers undo, three fingers redo ───────────────────────

/** localStorage key of the "undo with finger taps" switch (device only, default on). */
export const FINGER_TAP_PREFS_KEY = 'ieum-mobile-pdf-finger-tap-undo'

/** Whether finger taps undo and redo on this device. Anything unreadable counts as on. */
export function loadFingerTapEnabled(storage: PrefsStorage | null = deviceStorage()): boolean {
  try {
    return storage?.getItem(FINGER_TAP_PREFS_KEY) !== 'false'
  } catch {
    return true
  }
}

export function saveFingerTapEnabled(on: boolean, storage: PrefsStorage | null = deviceStorage()) {
  try {
    storage?.setItem(FINGER_TAP_PREFS_KEY, on ? 'true' : 'false')
  } catch {
    // not remembered: the default (on) comes back next start
  }
}

export interface FingerTapOptions {
  /** From the first finger down to the last finger up (inclusive). */
  readonly maxDurationMs?: number
  /** How far any finger may travel from where it landed (inclusive, CSS px). */
  readonly maxMovePx?: number
  /** Fingers landing this soon after a pen lifted are a palm, not a tap. */
  readonly palmGuardMs?: number
}

export const DEFAULT_FINGER_TAP_OPTIONS: Required<FingerTapOptions> = {
  maxDurationMs: 250,
  maxMovePx: 10,
  palmGuardMs: 300,
}

export type FingerTapAction = 'undo' | 'redo'

/** One pointer event as the recognizer reads it (screen-independent). */
export interface TapPointerSample {
  readonly pointerId: number
  readonly pointerType: string
  readonly x: number
  readonly y: number
  readonly timeMs: number
}

export interface FingerTapRecognizer {
  down(sample: TapPointerSample): void
  move(sample: TapPointerSample): void
  /** Returns the action when the last finger of a valid tap lifts. */
  up(sample: TapPointerSample): FingerTapAction | null
  /**
   * The browser took a pointer away (pointercancel), or, with no id, the host saw the
   * fingers turn into something else (a zoom or a page turn): no tap this time.
   */
  cancel(pointerId?: number): void
}

/**
 * Pure tap logic. A session starts with the first finger down and ends when every finger
 * is up; it is a tap when no finger traveled past `maxMovePx`, the whole session fit in
 * `maxDurationMs`, and no pen touched during it or just before it (`palmGuardMs`).
 * Two fingers undo, three redo; any other count does nothing.
 */
export function createFingerTapRecognizer(options: FingerTapOptions = {}): FingerTapRecognizer {
  const opts = { ...DEFAULT_FINGER_TAP_OPTIONS, ...options }
  const fingers = new Map<number, { x: number; y: number }>()
  const pens = new Set<number>()
  let lastPenUpMs = Number.NEGATIVE_INFINITY
  let session: { startMs: number; count: number; valid: boolean } | null = null

  const moved = (sample: TapPointerSample): boolean => {
    const start = fingers.get(sample.pointerId)
    return !!start && Math.hypot(sample.x - start.x, sample.y - start.y) > opts.maxMovePx
  }
  const penGone = (pointerId: number, timeMs: number) => {
    if (pens.delete(pointerId)) lastPenUpMs = Math.max(lastPenUpMs, timeMs)
  }

  return {
    down(sample) {
      if (sample.pointerType === 'pen') {
        pens.add(sample.pointerId)
        if (session) session.valid = false
        return
      }
      if (sample.pointerType !== 'touch') return
      if (!session) {
        session = {
          startMs: sample.timeMs,
          count: 0,
          valid: pens.size === 0 && sample.timeMs - lastPenUpMs >= opts.palmGuardMs,
        }
      } else if (pens.size > 0) {
        session.valid = false
      }
      fingers.set(sample.pointerId, { x: sample.x, y: sample.y })
      session.count += 1
    },
    move(sample) {
      if (session && moved(sample)) session.valid = false
    },
    up(sample) {
      if (sample.pointerType === 'pen') {
        penGone(sample.pointerId, sample.timeMs)
        return null
      }
      if (!fingers.has(sample.pointerId)) return null
      if (session && moved(sample)) session.valid = false
      fingers.delete(sample.pointerId)
      if (fingers.size > 0 || !session) return null
      const ended = session
      session = null
      if (!ended.valid || sample.timeMs - ended.startMs > opts.maxDurationMs) return null
      if (ended.count === 2) return 'undo'
      if (ended.count === 3) return 'redo'
      return null
    },
    cancel(pointerId) {
      if (pointerId === undefined) {
        if (session) session.valid = false
        return
      }
      if (pens.has(pointerId)) {
        penGone(pointerId, Number.NEGATIVE_INFINITY)
        return
      }
      if (!fingers.delete(pointerId)) return
      if (session) session.valid = false
      if (fingers.size === 0) session = null
    },
  }
}

// ── a finger's press, until a second finger lands ───────────────────────────
// Two fingers zoom, scroll or tap for undo, and they never land together: the first one begins
// what a single finger does. The router tells the layer the second finger lands on, which may be
// another page's, or none (between two pages). So a layer claims its finger here and hears of any
// other finger, or pen, on the pages.

/** Where fingers belong together: the PDF pages, the zoom writing strip, the slide. */
const PAGE_AREA = '.m-pdf-viewport, .m-pdf-zoom-area, .mobile-pptx-stage'

/** How far (CSS px) a finger may move and still be part of a two-finger tap. */
export const FINGER_SLOP_PX = DEFAULT_FINGER_TAP_OPTIONS.maxMovePx

const pageFingers = new Set<number>()
const claims = new Map<number, { readonly taken: () => void; making: boolean }>()
let pageFingersListening = false

function listenPageFingers() {
  if (pageFingersListening || typeof window === 'undefined') return
  pageFingersListening = true
  const listen = { capture: true, passive: true } as const
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return
      if (!(e.target instanceof Element) || !e.target.closest(PAGE_AREA)) return
      if (e.pointerType === 'touch') {
        // a primary touch is the first on the screen: one still listed lost its release
        if (e.isPrimary) pageFingers.clear()
        pageFingers.add(e.pointerId)
      }
      for (const [id, { taken }] of [...claims]) {
        if (id === e.pointerId) continue
        claims.delete(id)
        taken()
      }
    },
    listen,
  )
  const gone = (e: PointerEvent) => void pageFingers.delete(e.pointerId)
  window.addEventListener('pointerup', gone, listen)
  window.addEventListener('pointercancel', gone, listen)
}

/**
 * A finger starts something on a page. `taken` is called once when another finger or a pen comes
 * down on the pages: take back what this one began. Null when another finger is there already
 * (this one starts nothing). Call the returned function when the press ends. A layer whose finger
 * may still turn out to scroll passes `making` false, and calls `fingerMakes` once it does not.
 */
export function claimFinger(
  pointerId: number,
  taken: () => void,
  making = true,
): (() => void) | null {
  for (const id of pageFingers) if (id !== pointerId) return null
  const claim = { taken, making }
  claims.set(pointerId, claim)
  return () => {
    if (claims.get(pointerId) === claim) claims.delete(pointerId)
  }
}

/** The claimed finger does make something now: it is not one that scrolls. */
export function fingerMakes(pointerId: number): void {
  const claim = claims.get(pointerId)
  if (claim) claim.making = true
}

/** A finger makes something on a page (a stroke, an erase, a paint) and is still at it. */
export const fingerClaimed = (): boolean => [...claims.values()].some(({ making }) => making)

export interface AttachFingerTapOptions extends FingerTapOptions {
  readonly onUndo: () => void
  readonly onRedo: () => void
  /** Read when a tap completes; defaults to the device switch (`loadFingerTapEnabled`). */
  readonly enabled?: () => boolean
  /** A pen down on another layer (pass the shared router's `penDown`). */
  readonly isPenDown?: () => boolean
  /** Clock for the time limits; defaults to `performance.now`. */
  readonly now?: () => number
  /** Which finger downs count (a host listening on the whole document keeps only its own area). */
  readonly accept?: (e: PointerEvent) => boolean
}

export interface FingerTapAttachment {
  /** The fingers turned into a zoom or page turn: no tap from this session. */
  cancel(): void
  detach(): void
}

/**
 * Listens on `target` in the capture phase (so children that stop propagation, like a
 * drawing layer, still report) and calls `onUndo` / `onRedo` for finger taps. Passive:
 * it never prevents scrolling or zooming. Returns a function that removes the listeners;
 * the function also carries `cancel()` for hosts that recognize a zoom themselves.
 */
export function attachFingerTapGestures(
  target: EventTarget,
  options: AttachFingerTapOptions,
): (() => void) & FingerTapAttachment {
  const recognizer = createFingerTapRecognizer(options)
  const now = options.now ?? (() => performance.now())
  const enabled = options.enabled ?? (() => loadFingerTapEnabled())
  const sample = (e: PointerEvent): TapPointerSample => ({
    pointerId: e.pointerId,
    pointerType: e.pointerType,
    x: e.clientX,
    y: e.clientY,
    timeMs: now(),
  })
  const onDown = (e: Event) => {
    const ev = e as PointerEvent
    if (options.accept && !options.accept(ev)) return
    recognizer.down(sample(ev))
    // a pen on another layer (or a palm the router already blocked) spoils the taps
    if (ev.pointerType === 'touch' && options.isPenDown?.()) recognizer.cancel()
  }
  const onMove = (e: Event) => recognizer.move(sample(e as PointerEvent))
  const onUp = (e: Event) => {
    const action = recognizer.up(sample(e as PointerEvent))
    if (!action || !enabled()) return
    if (action === 'undo') options.onUndo()
    else options.onRedo()
  }
  const onCancel = (e: Event) => recognizer.cancel((e as PointerEvent).pointerId)
  const listen = { capture: true, passive: true } as const
  target.addEventListener('pointerdown', onDown, listen)
  target.addEventListener('pointermove', onMove, listen)
  target.addEventListener('pointerup', onUp, listen)
  target.addEventListener('pointercancel', onCancel, listen)
  const detach = () => {
    target.removeEventListener('pointerdown', onDown, listen)
    target.removeEventListener('pointermove', onMove, listen)
    target.removeEventListener('pointerup', onUp, listen)
    target.removeEventListener('pointercancel', onCancel, listen)
  }
  return Object.assign(detach, { cancel: () => recognizer.cancel(), detach })
}
