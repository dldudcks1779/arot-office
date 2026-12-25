// Writing with a pen straight from view mode (spec S4 "writing from view mode"): a pen that comes
// down on a page switches the document to edit mode with the last writing tool and writes from that
// very point. The press is held here until it is clear what it is:
//
// - it moves past a small slop: a stroke. Edit mode is asked for, every sample is kept, and once
//   the tool's page surface is drawn the samples are played to it as the pen's own events (same
//   pointer id, places, pressures and times), so the first stroke is written whole. Later events
//   reach the surface directly (it captures the pointer); any that land elsewhere are passed on.
// - it lifts without moving: a link is followed, a memo pin opens its memo, on a form field edit
//   mode opens with the field; a tap the page itself answers (a highlight that opens its memo) is
//   that; anywhere else it is a dot.
// - it stays still for the long-press time: the text selection looks for a word under it. A word
//   makes it a text selection (nothing is written); no word lets it go on as a stroke.
//
// While the pen is held, other touches (a resting palm) neither scroll, zoom nor select, and the
// pen's own touch sequence does not scroll the page (spec S16 6).
//
// The pen's side button erases only in edit mode (decision 0259 item 34): a pen that comes down
// with it held is left alone, and one pressed while the press is still only a press gives it up.
import {
  isPenEraserSignal,
  nativePenEraserActive,
  withNativePenEraser,
} from '../../shared/penInput'
import type { PdfPenDirect } from '../view/PdfViewer'
import { PDF_TEXT_HOLD_MS } from '../view/PdfTextSelection'

/** How far (CSS px) a pen may move and still be a press, not a stroke. */
export const PEN_DIRECT_SLOP_PX = 6
/** After the long-press time, how long to wait for the text selection's answer. */
export const PEN_DIRECT_ANSWER_MS = 600
/** How long edit mode may take to draw the tool's surface before the press is given up. */
export const PEN_DIRECT_SWITCH_MS = 2000

/** The writing tools a pen starts in view mode (the last one used; spec S4). */
export type PenDirectTool = 'pen' | 'handHighlighter' | 'highlighter'

/** What view mode says about a pen on a page right now. */
export type PenDirectVerdict = 'write' | 'signed' | 'off'

export interface PenDirectEnv {
  /** 'write': this pen writes; 'signed': a certificate-signed file (notice, then like a finger). */
  verdict(pageIndex: number): PenDirectVerdict
  /** A pen touched a certificate-signed file (the env says it once). */
  signedNotice(): void
  /** Switch to edit mode with the writing tool on; returns the tool. */
  startWriting(): PenDirectTool
  /** Switch to edit mode with no tool, to open a form field. */
  startForm(): void
  /** The first stroke reached the writing surface. */
  wrote(): void
  /** Timers (tests pass their own); default the window's. */
  readonly setTimeout?: (run: () => void, ms: number) => unknown
  readonly clearTimeout?: (handle: unknown) => void
}

type PressTarget =
  /** What a short press clicks: a link, or the pin of a memo. */
  | { readonly kind: 'link'; readonly el: HTMLElement }
  | { readonly kind: 'form'; readonly el: HTMLElement }
  | null

/** One kept pointer event, its place relative to the page box at the time. */
interface Sample {
  readonly type: string
  readonly dx: number
  readonly dy: number
  readonly pressure: number
  readonly tiltX: number
  readonly tiltY: number
  readonly twist: number
  readonly width: number
  readonly height: number
  readonly button: number
  readonly buttons: number
  readonly timeStamp: number
  /** The app reported the side button held at that moment (Android). */
  readonly nativeEraser: boolean
}

type Phase = 'press' | 'held' | 'switching' | 'form' | 'writing'

interface Press {
  readonly pointerId: number
  readonly pageIndex: number
  readonly page: HTMLElement
  readonly target: PressTarget
  readonly startX: number
  readonly startY: number
  readonly startMs: number
  /** Page box top-left at the press (to keep the page under the pen across the switch). */
  readonly pageLeft: number
  readonly pageTop: number
  phase: Phase
  /** The text selection's answer after the long-press time. */
  answer: 'wait' | 'word' | 'none'
  moved: boolean
  lifted: boolean
  tool: PenDirectTool | null
  surface: Element | null
  readonly samples: Sample[]
  timer: unknown
  /** Puts the page column's height back (`holdScroll`), or null. */
  letGo: (() => void) | null
}

const SURFACES: Readonly<Record<PenDirectTool, string>> = {
  pen: '.m-pdf-ink-write',
  handHighlighter: '.m-pdf-ink-write',
  // the text highlighter starts a stroke only once it knows the page's text
  highlighter: '.m-pdf-annot-surface[data-mode="paint"][data-runs="ready"]',
}

function inside(el: Element, x: number, y: number): boolean {
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
}

/** What a short press opens in view mode by a click: links and memo pins. */
const CLICK_TARGETS = '.m-pdf-link, .m-pdf-annot-pin'

/** The side button (or eraser end) is held, as the web or the Android app says it. */
const erases = (event: PointerEvent) => isPenEraserSignal(event) || nativePenEraserActive()

/**
 * Lets the page column scroll `room` px further than its content, so a page that edit mode pushed
 * down can be scrolled back under the pen even when the document is shorter than the screen.
 * Returns what takes the extra height away (the browser then clamps the scroll).
 */
function holdScroll(page: HTMLElement, scroller: HTMLElement, room: number): (() => void) | null {
  const column = page.closest<HTMLElement>('.m-pdf-pages')
  if (!column) return null
  const before = column.style.height
  const held = `${Math.ceil(column.offsetHeight + scroller.clientHeight + room)}px`
  column.style.height = held
  return () => {
    // a new layout (a changed zoom) has set its own height meanwhile
    if (column.style.height === held) column.style.height = before
  }
}

/** The link, memo pin or form field under a point (fields take no presses in view mode). */
function targetAt(page: HTMLElement, event: PointerEvent): PressTarget {
  const hit = event.target instanceof Element ? event.target : null
  const link =
    hit?.closest<HTMLElement>(CLICK_TARGETS) ??
    [...page.querySelectorAll<HTMLElement>(CLICK_TARGETS)].find((el) =>
      inside(el, event.clientX, event.clientY),
    )
  if (link) return { kind: 'link', el: link }
  const field = [...page.querySelectorAll<HTMLElement>('.m-pdf-form-field')].find((el) =>
    inside(el, event.clientX, event.clientY),
  )
  return field ? { kind: 'form', el: field } : null
}

function samplesOf(event: PointerEvent): PointerEvent[] {
  if (event.type !== 'pointermove') return [event]
  const coalesced = event.getCoalescedEvents?.() ?? []
  return coalesced.length > 0 ? coalesced : [event]
}

export interface PenDirectWriter extends PdfPenDirect {
  /** Edit mode drew: hand the kept press to the tool's surface (call after every render). */
  flush(): void
  /** A press is being held or written. */
  busy(): boolean
  dispose(): void
}

export function createPenDirectWriter(env: PenDirectEnv): PenDirectWriter {
  const setTimer = env.setTimeout ?? ((run: () => void, ms: number) => setTimeout(run, ms))
  const clearTimer =
    env.clearTimeout ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>))
  /** Events this writer dispatched itself (never kept or passed on again). */
  const replayed = new WeakSet<Event>()
  let press: Press | null = null

  const keep = (p: Press, event: PointerEvent) => {
    const box = p.page.getBoundingClientRect()
    for (const e of samplesOf(event)) {
      p.samples.push({
        type: event.type,
        dx: e.clientX - box.left,
        dy: e.clientY - box.top,
        pressure: e.pressure,
        tiltX: e.tiltX ?? 0,
        tiltY: e.tiltY ?? 0,
        twist: e.twist ?? 0,
        width: e.width ?? 1,
        height: e.height ?? 1,
        button: event.button,
        buttons: event.buttons,
        timeStamp: e.timeStamp,
        nativeEraser: nativePenEraserActive(),
      })
      if (Math.hypot(e.clientX - p.startX, e.clientY - p.startY) > PEN_DIRECT_SLOP_PX) {
        p.moved = true
      }
    }
  }

  const stopTimer = (p: Press) => {
    if (p.timer !== null) clearTimer(p.timer)
    p.timer = null
  }

  /** Plays one kept or later event to the surface as the pen's own. */
  const play = (surface: Element, init: PointerEventInit & { type: string }, timeStamp: number) => {
    const { type, ...rest } = init
    const event = new PointerEvent(type, { bubbles: true, cancelable: true, ...rest })
    // the stroke keeps the pen's own timing (the smoother reads it)
    Object.defineProperty(event, 'timeStamp', { value: timeStamp })
    replayed.add(event)
    surface.dispatchEvent(event)
  }

  const end = (gone = false) => {
    const p = press
    if (!p) return
    stopTimer(p)
    press = null
    window.removeEventListener('pointerdown', onOtherDown, true)
    window.removeEventListener('pointermove', onMove, true)
    window.removeEventListener('pointerup', onUp, true)
    window.removeEventListener('pointercancel', onUp, true)
    window.removeEventListener('touchstart', onTouch, true)
    window.removeEventListener('touchmove', onTouch, true)
    const { letGo } = p
    if (!letGo) return
    p.letGo = null
    // the surface still measures the page for the lift that is being dispatched now
    if (gone) letGo()
    else setTimer(letGo, 0)
  }

  const beginWriting = (p: Press) => {
    stopTimer(p)
    p.phase = 'switching'
    p.tool = env.startWriting()
    p.timer = setTimer(() => {
      if (press === p && p.phase === 'switching') end()
    }, PEN_DIRECT_SWITCH_MS)
  }

  const openForm = (p: Press) => {
    stopTimer(p)
    p.phase = 'form'
    env.startForm()
    p.timer = setTimer(() => {
      if (press === p && p.phase === 'form') end()
    }, PEN_DIRECT_SWITCH_MS)
  }

  /** The press stays still past the long-press time: the text selection decides. */
  const onHeld = (p: Press) => {
    p.timer = null
    if (press !== p || p.phase !== 'press') return
    p.phase = 'held'
    p.timer = setTimer(() => answer(p, false), PEN_DIRECT_ANSWER_MS)
  }

  const answer = (p: Press, word: boolean) => {
    if (press !== p || p.phase !== 'held' || p.answer !== 'wait') return
    stopTimer(p)
    if (word) {
      // a text selection: the pen picks text, it does not write
      p.answer = 'word'
      end()
      return
    }
    p.answer = 'none'
    if (p.moved) beginWriting(p)
  }

  // ── the pen's own events while it is held here ────────────────────────────

  const onMove = (event: PointerEvent) => {
    const p = press
    if (!p || event.pointerId !== p.pointerId || replayed.has(event)) return
    if (p.phase === 'writing') {
      if (p.surface && !(event.target instanceof Node && p.surface.contains(event.target))) {
        play(p.surface, liveInit(event), event.timeStamp)
      }
      return
    }
    if (p.phase === 'form') return
    if (p.phase !== 'switching' && erases(event)) {
      // still view mode: the side button does nothing there, so this press is not a stroke
      end()
      return
    }
    keep(p, event)
    if (!p.moved) return
    if (p.phase === 'press') beginWriting(p)
    else if (p.phase === 'held' && p.answer === 'none') beginWriting(p)
  }

  const onUp = (event: PointerEvent) => {
    const p = press
    if (!p || event.pointerId !== p.pointerId || replayed.has(event)) return
    if (p.phase === 'writing') {
      if (p.surface && !(event.target instanceof Node && p.surface.contains(event.target))) {
        play(p.surface, liveInit(event), event.timeStamp)
      }
      end()
      return
    }
    if (p.phase === 'form') {
      p.lifted = true
      return
    }
    if (event.type === 'pointercancel' || (p.phase !== 'switching' && erases(event))) {
      // the browser took the pen over, or its side button is held: nothing is written
      end()
      return
    }
    keep(p, event)
    p.lifted = true
    if (p.phase === 'switching') return
    const quick = event.timeStamp - p.startMs < PDF_TEXT_HOLD_MS && p.phase === 'press'
    if (p.target && !p.moved) {
      if (quick && p.target.kind === 'link') {
        // a short press follows a link or opens a memo (the press itself made no click: its
        // touch was held)
        const link = p.target.el
        end()
        link.click()
      } else if (quick) {
        openForm(p)
      } else {
        end()
      }
      return
    }
    if (p.phase === 'held' && p.answer !== 'none') {
      end()
      return
    }
    // a pen put down and lifted: a dot (spec S4 "dots"), unless the page answers this very event
    // (it says so by preventing its default), which it only hears after this listener
    stopTimer(p)
    p.timer = setTimer(() => {
      if (event.defaultPrevented) end()
      else beginWriting(p)
    }, 0)
  }

  /** Another pointer while the pen is held: a palm does nothing. */
  const onOtherDown = (event: PointerEvent) => {
    const p = press
    if (!p || event.pointerId === p.pointerId || replayed.has(event)) return
    if (event.pointerType === 'pen') return
    event.preventDefault()
    event.stopPropagation()
  }

  /** No touch scrolls or zooms while the pen is held (its own sequence included). */
  const onTouch = (event: TouchEvent) => {
    if (!press) return
    if (event.cancelable) event.preventDefault()
    event.stopPropagation()
  }

  const liveInit = (event: PointerEvent): PointerEventInit & { type: string } => ({
    type: event.type,
    pointerId: event.pointerId,
    pointerType: event.pointerType,
    isPrimary: event.isPrimary,
    clientX: event.clientX,
    clientY: event.clientY,
    pressure: event.pressure,
    tiltX: event.tiltX,
    tiltY: event.tiltY,
    twist: event.twist,
    width: event.width,
    height: event.height,
    button: event.button,
    buttons: event.buttons,
  })

  // ── handing the press over to edit mode ───────────────────────────────────

  const handOver = (p: Press) => {
    if (!p.page.isConnected || !p.tool) {
      end()
      return
    }
    const surface = p.page.querySelector(SURFACES[p.tool])
    if (!surface) return
    stopTimer(p)
    // edit mode may have grown a bar above the pages: scroll so the page stays under the pen
    const scroller = p.page.closest<HTMLElement>('.m-pdf-scroll')
    const now = p.page.getBoundingClientRect()
    if (scroller) {
      scroller.scrollTop += now.top - p.pageTop
      scroller.scrollLeft += now.left - p.pageLeft
      // a document that fits the screen cannot scroll: until the pen lifts it may, or the rest of
      // the stroke would land a bar's height away from its beginning
      const left = p.page.getBoundingClientRect().top - p.pageTop
      if (left > 0.5 && !p.lifted) {
        p.letGo = holdScroll(p.page, scroller, left)
        scroller.scrollTop += left
      }
    }
    const box = p.page.getBoundingClientRect()
    p.surface = surface
    p.phase = 'writing'
    for (const s of p.samples) {
      const init = {
        type: s.type,
        pointerId: p.pointerId,
        pointerType: 'pen',
        isPrimary: true,
        clientX: box.left + s.dx,
        clientY: box.top + s.dy,
        pressure: s.pressure,
        tiltX: s.tiltX,
        tiltY: s.tiltY,
        twist: s.twist,
        width: s.width,
        height: s.height,
        button: s.button,
        buttons: s.buttons,
      }
      withNativePenEraser(s.nativeEraser, () => play(surface, init, s.timeStamp))
      // the surface may have ended the press itself (a refused page, a cancelled stroke)
      if (press !== p) return
    }
    env.wrote()
    if (p.lifted) end()
  }

  const openField = (p: Press) => {
    const field = p.target?.el
    if (!field || !field.isConnected) {
      end()
      return
    }
    if ((field as HTMLButtonElement).disabled) return
    end()
    field.click()
  }

  return {
    pageDown(event, page, pageIndex) {
      if (event.pointerType !== 'pen' || press || replayed.has(event)) return
      // the main tip only: a side button or an eraser end does what a finger does
      if (event.button !== 0 || erases(event)) return
      const verdict = env.verdict(pageIndex)
      if (verdict === 'signed') env.signedNotice()
      if (verdict !== 'write') return
      // no scrolling and no compatibility mouse events for this pen
      event.preventDefault()
      const box = page.getBoundingClientRect()
      const p: Press = {
        pointerId: event.pointerId,
        pageIndex,
        page,
        target: targetAt(page, event),
        startX: event.clientX,
        startY: event.clientY,
        startMs: event.timeStamp,
        pageLeft: box.left,
        pageTop: box.top,
        phase: 'press',
        answer: 'wait',
        moved: false,
        lifted: false,
        tool: null,
        surface: null,
        samples: [],
        timer: null,
        letGo: null,
      }
      press = p
      keep(p, event)
      window.addEventListener('pointerdown', onOtherDown, true)
      window.addEventListener('pointermove', onMove, true)
      window.addEventListener('pointerup', onUp, true)
      window.addEventListener('pointercancel', onUp, true)
      window.addEventListener('touchstart', onTouch, { capture: true, passive: false })
      window.addEventListener('touchmove', onTouch, { capture: true, passive: false })
      p.timer = setTimer(() => onHeld(p), PDF_TEXT_HOLD_MS)
    },
    holdResult(pointerId, word) {
      const p = press
      if (p && p.pointerId === pointerId) answer(p, word)
    },
    flush() {
      const p = press
      if (!p) return
      if (p.phase === 'switching') handOver(p)
      else if (p.phase === 'form') openField(p)
    },
    busy: () => press !== null,
    dispose: () => end(true),
  }
}
