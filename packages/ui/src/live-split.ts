/**
 * 창 나누기 for an editor whose document is a DOM tree (docs/plans/live-split.md, decision 0228):
 * one document, one caret, one undo history, two panes to look at it.
 *
 * The editor's own scroll box stays the one being edited. Beside it sits a mirror: a second scroll
 * box holding a copy of what the editor's box holds, copied again whenever that changes. A press
 * in the mirror makes it the edited pane: the two boxes trade places and scroll positions, and the
 * caret goes where the press was. To the user the pane they clicked simply took the caret.
 *
 * The mirror is a copy, not a second editor: nothing in it is editable or focusable, and it never
 * changes the document.
 */

export type LiveSplitOrientation = 'side' | 'stack'

/** The divider between the panes, px. */
export const LIVE_SPLIT_DIVIDER_PX = 6
/** A pane never gets narrower than this share while the divider is dragged. */
const MIN_SHARE = 0.08
/** Letting the divider go this close to an edge closes the pane on that side. */
const CLOSE_SHARE = 0.04
/** The copy is made once the editor has been quiet this long, ms. */
const QUIET_MS = 150
/**
 * While the editor keeps changing (typing on), a copy is still made at least this often, ms; a
 * copy that takes long stretches it to a few times its own cost, so a very long document is not
 * copied between every few keys.
 */
const MAX_WAIT_MS = 1000

/** How long to wait for quiet before copying anyway, given what the last copy cost (pure). */
export function liveSplitMaxWait(lastCopyMs: number): number {
  return Math.max(MAX_WAIT_MS, Math.round(lastCopyMs * 6))
}

export interface LiveSplitOptions {
  /** the flex box holding the editor's scroll box; the mirror and the divider are added to it */
  area: HTMLElement
  /** the editor's scroll box: the edited pane */
  real: HTMLElement
  orientation: LiveSplitOrientation
  /**
   * put the caret at a point of the edited pane after a press in the mirror moved it there;
   * the default puts the DOM selection there and focuses the editable element under it
   */
  placeCaret?: (x: number, y: number) => void
  /** called when the divider closed a pane, so the owner can drop its split state */
  onClosed?: () => void
}

/**
 * Where the divider was let go, as the first pane's share: a share to keep, or which pane to close
 * when it went to an edge (pure).
 */
export function liveSplitDividerOutcome(share: number): { keep: number } | { close: 0 | 1 } {
  if (!Number.isFinite(share)) return { keep: 0.5 }
  if (share <= CLOSE_SHARE) return { close: 0 }
  if (share >= 1 - CLOSE_SHARE) return { close: 1 }
  return { keep: Math.min(1 - MIN_SHARE, Math.max(MIN_SHARE, share)) }
}

/** The flex order and size of the two panes and the divider (pure). */
export function liveSplitLayout(ratio: number, activeSlot: 0 | 1) {
  const first = `calc((100% - ${LIVE_SPLIT_DIVIDER_PX}px) * ${ratio})`
  const second = `calc((100% - ${LIVE_SPLIT_DIVIDER_PX}px) * ${1 - ratio})`
  return {
    real: { order: activeSlot === 0 ? '1' : '3', basis: activeSlot === 0 ? first : second },
    mirror: { order: activeSlot === 0 ? '3' : '1', basis: activeSlot === 0 ? second : first },
    divider: { order: '2' },
  }
}

/** Makes a copy of the editor's content inert: no ids, nothing editable or focusable. */
export function inertCopy(node: Element): Element {
  const copy = node.cloneNode(true) as Element
  for (const el of [copy, ...Array.from(copy.querySelectorAll('*'))]) {
    el.removeAttribute('id')
    if (el.hasAttribute('contenteditable')) el.setAttribute('contenteditable', 'false')
    if (el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1')
    // a copy of the focused editor must not look focused
    el.classList.remove('ProseMirror-focused')
  }
  return copy
}

function defaultPlaceCaret(doc: Document, x: number, y: number, real: HTMLElement): void {
  const target = doc.elementFromPoint(x, y)
  const editable =
    (target?.closest('[contenteditable="true"]') as HTMLElement | null) ??
    (real.querySelector('[contenteditable="true"]') as HTMLElement | null)
  editable?.focus({ preventScroll: true })
  const range = (
    doc as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }
  ).caretRangeFromPoint?.(x, y)
  if (!range || !editable?.contains(range.startContainer)) return
  const selection = doc.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

export class LiveSplit {
  readonly mirror: HTMLElement
  private readonly divider: HTMLElement
  private readonly doc: Document
  private readonly options: LiveSplitOptions
  private orientation: LiveSplitOrientation
  private ratio = 0.5
  private activeSlot: 0 | 1 = 0
  private frame = 0
  private copyCost = 0
  private pendingSince = 0
  private timer = 0
  private watch: MutationObserver | null = null
  private cleanups: (() => void)[] = []
  private closed = false

  constructor(options: LiveSplitOptions) {
    this.options = options
    this.orientation = options.orientation
    this.doc = options.real.ownerDocument
    const mirror = options.real.cloneNode(false) as HTMLElement
    mirror.removeAttribute('id')
    mirror.classList.add('live-split-mirror')
    mirror.setAttribute('aria-hidden', 'true')
    mirror.tabIndex = -1
    this.mirror = mirror
    const divider = this.doc.createElement('div')
    divider.className = 'live-split-divider'
    divider.setAttribute('role', 'separator')
    this.divider = divider
    // the mirror comes after the editor's box, so a lookup of the first match finds the editor
    options.real.after(mirror, divider)
    options.area.classList.add('live-split')
    this.layout()
    this.copyNow()
    mirror.scrollTop = options.real.scrollTop
    mirror.scrollLeft = options.real.scrollLeft

    const MO = this.doc.defaultView?.MutationObserver
    if (MO) {
      this.watch = new MO(() => this.schedule())
      this.watch.observe(options.real, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
      })
    }
    this.listen(mirror, 'mousedown', (e) => this.takeOver(e as MouseEvent), true)
    this.listen(mirror, 'wheel', (e) => this.wheel(e as WheelEvent), { passive: false })
    this.listen(divider, 'pointerdown', (e) => this.dragDivider(e as PointerEvent))
    this.listen(divider, 'dblclick', () => {
      this.ratio = 0.5
      this.layout()
    })
  }

  get isOpen(): boolean {
    return !this.closed
  }

  setOrientation(orientation: LiveSplitOrientation): void {
    this.orientation = orientation
    this.layout()
  }

  /**
   * Copy the editor's content again once it is quiet (also done on every change it sees): typing
   * is never held up by a copy, and a long burst still shows in the copy now and then.
   */
  schedule(): void {
    if (this.closed || this.frame) return
    const win = this.doc.defaultView
    if (!win) return
    const now = Date.now()
    if (!this.pendingSince) this.pendingSince = now
    if (this.timer) win.clearTimeout(this.timer)
    const overdue = now - this.pendingSince >= liveSplitMaxWait(this.copyCost)
    const run = () => {
      this.timer = 0
      this.frame = win.requestAnimationFrame(() => {
        this.frame = 0
        this.pendingSince = 0
        this.copyNow()
      })
    }
    if (overdue) run()
    else this.timer = win.setTimeout(run, QUIET_MS)
  }

  private listen(
    target: EventTarget,
    type: string,
    handler: (e: Event) => void,
    options?: boolean | AddEventListenerOptions,
  ) {
    target.addEventListener(type, handler, options)
    this.cleanups.push(() => target.removeEventListener(type, handler, options))
  }

  private copyNow(): void {
    if (this.closed) return
    const started = performance.now()
    const top = this.mirror.scrollTop
    const left = this.mirror.scrollLeft
    const copies = Array.from(this.options.real.children).map((child) => inertCopy(child))
    this.mirror.replaceChildren(...copies)
    // canvases copy empty: draw what the editor's show
    const from = this.options.real.querySelectorAll('canvas')
    const to = this.mirror.querySelectorAll('canvas')
    from.forEach((source, i) => {
      const target = to[i]
      if (!target || !source.width || !source.height) return
      try {
        target.width = source.width
        target.height = source.height
        target.getContext('2d')?.drawImage(source, 0, 0)
      } catch {
        // a canvas that cannot be read stays blank in the mirror
      }
    })
    this.mirror.scrollTop = top
    this.mirror.scrollLeft = left
    this.copyCost = performance.now() - started
  }

  private layout(): void {
    const { area, real } = this.options
    area.classList.toggle('live-split-side', this.orientation === 'side')
    area.classList.toggle('live-split-stack', this.orientation === 'stack')
    area.style.flexDirection = this.orientation === 'side' ? 'row' : 'column'
    const { real: r, mirror: m, divider: d } = liveSplitLayout(this.ratio, this.activeSlot)
    for (const [el, place] of [
      [real, r],
      [this.mirror, m],
    ] as const) {
      el.style.order = place.order
      el.style.flex = `0 0 ${place.basis}`
      el.style.minWidth = '0'
      el.style.minHeight = '0'
    }
    this.divider.style.order = d.order
    this.divider.style.flex = `0 0 ${LIVE_SPLIT_DIVIDER_PX}px`
    this.divider.style.cursor = this.orientation === 'side' ? 'col-resize' : 'row-resize'
  }

  /** Trade places with the mirror: the editor's box goes where the mirror was and shows its view. */
  private swap(): void {
    const { real } = this.options
    const mine = { top: real.scrollTop, left: real.scrollLeft }
    const theirs = { top: this.mirror.scrollTop, left: this.mirror.scrollLeft }
    this.activeSlot = this.activeSlot === 0 ? 1 : 0
    this.layout()
    // apply the new sizes now, so the scroll positions land on boxes of their final size
    void this.options.area.offsetWidth
    real.scrollTop = theirs.top
    real.scrollLeft = theirs.left
    this.mirror.scrollTop = mine.top
    this.mirror.scrollLeft = mine.left
  }

  private takeOver(event: MouseEvent): void {
    const box = this.mirror
    const rect = box.getBoundingClientRect()
    // a press on the mirror's own scroll bar scrolls it and nothing else
    if (
      event.clientX - rect.left >= box.clientWidth ||
      event.clientY - rect.top >= box.clientHeight
    ) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    this.swap()
    const place = this.options.placeCaret
    if (place) place(event.clientX, event.clientY)
    else defaultPlaceCaret(this.doc, event.clientX, event.clientY, this.options.real)
  }

  /** Ctrl+wheel over the mirror zooms like it does over the editor; plain wheel scrolls it. */
  private wheel(event: WheelEvent): void {
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    event.stopPropagation()
    this.swap()
    const WheelEventCtor = this.doc.defaultView?.WheelEvent ?? WheelEvent
    this.options.real.dispatchEvent(
      new WheelEventCtor('wheel', {
        bubbles: true,
        cancelable: true,
        clientX: event.clientX,
        clientY: event.clientY,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        deltaX: event.deltaX,
        deltaY: event.deltaY,
        deltaMode: event.deltaMode,
      }),
    )
  }

  private dragDivider(event: PointerEvent): void {
    if (event.button !== 0) return
    event.preventDefault()
    const divider = this.divider
    divider.classList.add('dragging')
    divider.setPointerCapture?.(event.pointerId)
    const share = (e: PointerEvent) => {
      const r = this.options.area.getBoundingClientRect()
      if (this.orientation === 'side') {
        const span = r.width - LIVE_SPLIT_DIVIDER_PX
        return span > 0 ? (e.clientX - r.left - LIVE_SPLIT_DIVIDER_PX / 2) / span : 0.5
      }
      const span = r.height - LIVE_SPLIT_DIVIDER_PX
      return span > 0 ? (e.clientY - r.top - LIVE_SPLIT_DIVIDER_PX / 2) / span : 0.5
    }
    const move = (e: PointerEvent) => {
      this.ratio = Math.min(1 - MIN_SHARE / 2, Math.max(MIN_SHARE / 2, share(e)))
      this.layout()
    }
    const up = (e: PointerEvent) => {
      divider.classList.remove('dragging')
      divider.removeEventListener('pointermove', move)
      divider.removeEventListener('pointerup', up)
      divider.removeEventListener('pointercancel', up)
      const outcome = liveSplitDividerOutcome(share(e))
      if ('keep' in outcome) {
        this.ratio = outcome.keep
        this.layout()
        return
      }
      // the pane pushed to the edge closes; when that is the editor's, it first takes the other
      // pane's place, so what stays on screen is what the other pane showed
      if (outcome.close === this.activeSlot) this.swap()
      this.close()
      this.options.onClosed?.()
    }
    divider.addEventListener('pointermove', move)
    divider.addEventListener('pointerup', up)
    divider.addEventListener('pointercancel', up)
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    const win = this.doc.defaultView
    if (win) {
      if (this.frame) win.cancelAnimationFrame(this.frame)
      if (this.timer) win.clearTimeout(this.timer)
    }
    this.watch?.disconnect()
    for (const cleanup of this.cleanups) cleanup()
    this.cleanups = []
    this.mirror.remove()
    this.divider.remove()
    const { area, real } = this.options
    area.classList.remove('live-split', 'live-split-side', 'live-split-stack')
    area.style.flexDirection = ''
    for (const prop of ['order', 'flex', 'minWidth', 'minHeight'] as const) real.style[prop] = ''
  }
}
