/**
 * 창 나누기 (Hancom Hangul's 창 나누기; docs/plans/live-split.md): one document, one caret, one
 * undo history, two places to look at it. Each pane scrolls on its own; an edit in either shows
 * in both at once, so a block cut on page 1 in one pane and pasted on page 2 in the other is one
 * edit of one document.
 *
 * The studio is built around a single view: one scroll container, one virtual scroll, one input
 * handler reading both. Rather than teach some 270 places in it about a second view, the split
 * keeps that view exactly as it is and adds a mirror beside it:
 *
 * - The real view (the studio's own `#scroll-container`) is always the one being edited. It holds
 *   the caret, the selection, the overlays, the keyboard.
 * - The mirror is a plain scroll box that draws the pages the real view has laid out, at the same
 *   zoom, from the same document (`renderPageToCanvas`), and draws them again whenever the
 *   document or its layout changes.
 * - Pressing a mouse button in the mirror makes it the edited pane: the two boxes trade their
 *   places in the grid and their scroll positions, so the real view now stands where the mirror
 *   was and shows what it showed, and the press is handed to the real view at the same point.
 *   To the user the pane they clicked simply took the caret.
 *
 * Nothing here touches the document model or how it is saved.
 */

/** Module specifier the studio-split-window patch imports; build-studio.mjs aliases it. */
export const SPLIT_WINDOW_MODULE = '@ieum/split-window'

export const SPLIT_SIDE = 'ieum:split-window-side'
export const SPLIT_STACK = 'ieum:split-window-stack'
export const SPLIT_OFF = 'ieum:split-window-off'

/** The divider between the panes, px. */
export const DIVIDER_PX = 6
/** A pane is never narrower than this share of the area while the divider is dragged. */
const MIN_SHARE = 0.08
/** Letting the divider go this close to an edge closes the pane on that side. */
const CLOSE_SHARE = 0.04
/** After a page is drawn, draw it once more when its pictures have had time to decode. */
const SETTLE_MS = 400

const STYLE_ID = 'ieum-split-window-style'

/** The menu items: [command, after, Korean, English]. A separator goes before the first. */
export const SPLIT_MENU_ITEMS = [
  [SPLIT_SIDE, 'view:grid-settings', '창 나누기: 좌우로', 'Split Window Side by Side'],
  [SPLIT_STACK, SPLIT_SIDE, '창 나누기: 위아래로', 'Split Window Top and Bottom'],
  [SPLIT_OFF, SPLIT_STACK, '창 나누기 풀기', 'Remove Split'],
]

/**
 * Where each part of the editor area goes for a split (pure). `ratio` is the first pane's share
 * (left or top); `activeSlot` is the pane (0 first, 1 second) the real view stands in.
 */
export function splitPlacement(orientation, ratio, activeSlot) {
  const a = Math.round(ratio * 1000) / 10
  const b = Math.round((1 - ratio) * 1000) / 10
  if (orientation === 'side') {
    const active = activeSlot === 0 ? '2' : '4'
    const other = activeSlot === 0 ? '4' : '2'
    return {
      columns: `20px minmax(0, ${a}fr) ${DIVIDER_PX}px minmax(0, ${b}fr) auto`,
      rows: '20px minmax(0, 1fr)',
      place: {
        corner: ['1', '1'],
        hRuler: [active, '1'],
        vRuler: ['1', '2'],
        real: [active, '2'],
        mirror: [other, '2'],
        filler: [other, '1'],
        divider: ['3', '1 / span 2'],
        side: ['5', '1 / span 2'],
      },
    }
  }
  const active = activeSlot === 0 ? '2' : '4'
  const other = activeSlot === 0 ? '4' : '2'
  return {
    columns: '20px minmax(0, 1fr) auto',
    rows: `20px minmax(0, ${a}fr) ${DIVIDER_PX}px minmax(0, ${b}fr)`,
    place: {
      corner: ['1', '1'],
      hRuler: ['2', '1'],
      vRuler: ['1', active],
      real: ['2', active],
      mirror: ['2', other],
      filler: ['1', other],
      divider: ['1 / span 2', '3'],
      side: ['3', '1 / -1'],
    },
  }
}

/**
 * Where the divider was let go, as the first pane's share: a share to keep, or which pane to close
 * when it went to an edge (pure).
 */
export function dividerOutcome(share) {
  if (!Number.isFinite(share)) return { keep: 0.5 }
  if (share <= CLOSE_SHARE) return { close: 0 }
  if (share >= 1 - CLOSE_SHARE) return { close: 1 }
  return { keep: Math.min(1 - MIN_SHARE, Math.max(MIN_SHARE, share)) }
}

/** The pages a box shows (pure): the virtual scroll's answer for the box's own scroll and size. */
export function mirrorVisiblePages(virtualScroll, box) {
  if (!virtualScroll || typeof virtualScroll.getVisiblePages !== 'function') return []
  return virtualScroll.getVisiblePages(
    box.scrollTop,
    box.clientHeight,
    box.scrollLeft,
    box.clientWidth,
  )
}

const CSS = `
#editor-area.ieum-split > .ieum-split-mirror {
  position: relative;
  overflow: auto;
  background: var(--doc-workspace);
  outline: none;
}
.ieum-split-mirror-content {
  position: relative;
  margin: 0 auto;
}
.ieum-split-mirror-content > .ieum-split-overlays {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
}
.ieum-split-mirror-content > canvas {
  position: absolute;
  z-index: 0;
  background: var(--doc-paper);
  box-shadow: 0 0 0 1px var(--ui-border-strong), 0 1px 4px var(--overlay-bg);
}
#editor-area.ieum-split > .ieum-split-filler {
  background: var(--ruler-bg);
  border-bottom: 1px solid var(--ui-border-strong);
}
#editor-area.ieum-split.ieum-split-stack > .ieum-split-filler {
  border-bottom: none;
  border-right: 1px solid var(--ui-border-strong);
}
#editor-area.ieum-split > .ieum-split-divider {
  background: var(--ui-border-strong);
  cursor: col-resize;
  touch-action: none;
}
#editor-area.ieum-split.ieum-split-stack > .ieum-split-divider {
  cursor: row-resize;
}
#editor-area.ieum-split > .ieum-split-divider:hover,
#editor-area.ieum-split > .ieum-split-divider.ieum-dragging {
  background: var(--focus-ring);
}
`

function ensureStyle(doc) {
  if (doc.getElementById(STYLE_ID)) return
  const style = doc.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  doc.head.appendChild(style)
}

/**
 * Whether an element of the edited view's scroll content is drawn over the pages and belongs in
 * the mirror too (pure): the selection, cell blocks, field markers, object frames, memo anchors,
 * the app's change marks. Not the pages (anything holding a canvas), their placeholders, nor the
 * caret, which only the edited pane shows.
 */
export function overlayToMirror(el) {
  if (!el || el.tagName === 'CANVAS') return false
  const cls = el.classList
  if (
    cls?.contains('page-placeholder') ||
    cls?.contains('caret') ||
    cls?.contains('caret-composition')
  ) {
    return false
  }
  if (typeof el.querySelector === 'function' && el.querySelector('canvas')) return false
  return true
}

/** The second pane: the real view's pages, drawn again into a box of its own. */
class MirrorView {
  constructor(doc, wasm, getInputHandler, realContainer) {
    this.doc = doc
    this.wasm = wasm
    this.getInputHandler = getInputHandler
    this.realContainer = realContainer
    this.el = doc.createElement('div')
    this.el.className = 'ieum-split-mirror'
    this.el.setAttribute('role', 'region')
    this.el.tabIndex = -1
    this.content = doc.createElement('div')
    this.content.className = 'ieum-split-mirror-content'
    this.el.appendChild(this.content)
    /** page → { canvas, zoom, dpr, fresh } */
    this.pages = new Map()
    this.frame = 0
    this.settleTimer = 0
    this.lastZoom = null
    this.disposed = false
    this.overlays = doc.createElement('div')
    this.overlays.className = 'ieum-split-overlays'
    this.content.appendChild(this.overlays)
    this.overlaysDirty = true
    this.el.addEventListener('scroll', () => this.schedule(), { passive: true })
    const RO = doc.defaultView?.ResizeObserver
    this.resize = RO ? new RO(() => this.schedule()) : null
    this.resize?.observe(this.el)
    // the edited view's selection, memo anchors and AI marks live in its scroll content, in the
    // same coordinates as the mirror's: copy them over whenever they change
    const MO = doc.defaultView?.MutationObserver
    const realContent = realContainer.querySelector('#scroll-content')
    this.watch = MO && realContent ? new MO(() => this.markOverlays()) : null
    this.watch?.observe(realContent, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden'],
    })
  }

  markOverlays() {
    this.overlaysDirty = true
    this.schedule()
  }

  /** Copies what the edited view draws over its pages, all but the pages and the caret. */
  syncOverlays() {
    this.overlaysDirty = false
    const realContent = this.realContainer.querySelector('#scroll-content')
    this.overlays.replaceChildren()
    if (!realContent) return
    for (const child of realContent.children) {
      if (!overlayToMirror(child)) continue
      const copy = child.cloneNode(true)
      for (const el of [copy, ...copy.querySelectorAll('[id]')]) el.removeAttribute?.('id')
      this.overlays.appendChild(copy)
    }
  }

  /** The document or its layout changed: every page is drawn again. */
  invalidate() {
    for (const entry of this.pages.values()) entry.fresh = false
    this.schedule()
    const win = this.doc.defaultView
    if (!win) return
    win.clearTimeout(this.settleTimer)
    this.settleTimer = win.setTimeout(() => {
      for (const entry of this.pages.values()) entry.fresh = false
      this.schedule()
    }, SETTLE_MS)
  }

  schedule() {
    if (this.disposed || this.frame) return
    const win = this.doc.defaultView
    if (!win) return
    this.frame = win.requestAnimationFrame(() => {
      this.frame = 0
      this.paint()
    })
  }

  paint() {
    if (this.disposed) return
    const ih = this.getInputHandler()
    const vs = ih?.virtualScroll
    const vm = ih?.viewportManager
    if (!vs || !vm) return
    const zoom = vm.getZoom()
    // keep the reading place when the zoom changes under it
    if (this.lastZoom !== null && this.lastZoom !== zoom && this.lastZoom > 0) {
      const k = zoom / this.lastZoom
      this.el.scrollTop *= k
      this.el.scrollLeft *= k
    }
    this.lastZoom = zoom
    const realContent = this.realContainer.querySelector('#scroll-content')
    this.content.style.width = realContent?.style.width || `${vs.getTotalWidth?.() ?? 0}px`
    this.content.style.height = realContent?.style.height || `${vs.getTotalHeight?.() ?? 0}px`
    // like the studio, centre a page wider than the box whenever the box or the pages change width
    const widths = `${this.el.clientWidth}:${this.content.style.width}`
    if (widths !== this.lastWidths) {
      this.lastWidths = widths
      this.el.scrollLeft = Math.max(0, (this.el.scrollWidth - this.el.clientWidth) / 2)
    }
    const dpr = this.doc.defaultView?.devicePixelRatio || 1
    const visible = new Set(mirrorVisiblePages(vs, this.el))
    for (const [page, entry] of this.pages) {
      if (visible.has(page)) continue
      entry.canvas.remove()
      this.pages.delete(page)
    }
    for (const page of visible) {
      let entry = this.pages.get(page)
      if (!entry) {
        const canvas = this.doc.createElement('canvas')
        canvas.dataset.page = String(page)
        this.content.appendChild(canvas)
        entry = { canvas, zoom: 0, dpr: 0, fresh: false }
        this.pages.set(page, entry)
      }
      const { canvas } = entry
      canvas.style.top = `${vs.getPageOffset(page)}px`
      const left = vs.getPageLeft(page)
      if (left >= 0) {
        canvas.style.left = `${left}px`
        canvas.style.transform = 'none'
      } else {
        canvas.style.left = '50%'
        canvas.style.transform = 'translateX(-50%)'
      }
      canvas.style.width = `${vs.getPageWidth(page)}px`
      canvas.style.height = `${vs.getPageHeight(page)}px`
      if (entry.fresh && entry.zoom === zoom && entry.dpr === dpr) continue
      try {
        this.wasm.renderPageToCanvas(page, canvas, zoom * dpr)
        entry.zoom = zoom
        entry.dpr = dpr
        entry.fresh = true
      } catch (err) {
        // a page that went away in the edit; the next layout refresh settles it
        console.warn('[split-window] page draw failed:', err)
      }
    }
    if (this.overlaysDirty) this.syncOverlays()
  }

  dispose() {
    this.disposed = true
    this.watch?.disconnect()
    const win = this.doc.defaultView
    if (win) {
      if (this.frame) win.cancelAnimationFrame(this.frame)
      win.clearTimeout(this.settleTimer)
    }
    this.resize?.disconnect()
    this.el.remove()
    this.pages.clear()
  }
}

/** The events after which the mirror draws its pages again. */
export const MIRROR_REFRESH_EVENTS = [
  'document-changed',
  'document-page-invalidated',
  'document-layout-refreshed',
  'document-view-changed',
  'document-view-loaded',
  'zoom-changed',
  'zoom-raster-ready',
  'page-view-settings-changed',
  'viewport-resize',
  'renderer-selection-changed',
  'grid-view-changed',
]

const MOUSE_INIT_KEYS = [
  'screenX',
  'screenY',
  'clientX',
  'clientY',
  'ctrlKey',
  'shiftKey',
  'altKey',
  'metaKey',
  'button',
  'buttons',
  'detail',
]

/** The split of one editor page; at most one exists. */
class SplitWindow {
  constructor(doc, services) {
    this.doc = doc
    this.services = services
    this.area = doc.getElementById('editor-area')
    this.real = doc.getElementById('scroll-container')
    this.parts = {
      corner: doc.getElementById('ruler-corner'),
      hRuler: doc.getElementById('h-ruler'),
      vRuler: doc.getElementById('v-ruler'),
      side: doc.getElementById('side-panel-host'),
    }
    this.orientation = 'side'
    this.ratio = 0.5
    this.activeSlot = 0
    this.mirror = null
    this.unsubscribers = []
    this.cleanups = []
  }

  get on() {
    return this.mirror !== null
  }

  open(orientation) {
    if (!this.area || !this.real) return false
    const ih = this.services.getInputHandler?.()
    if (!ih?.virtualScroll) return false
    if (this.on) {
      if (this.orientation === orientation) return true
      this.orientation = orientation
      this.layout()
      this.mirror.invalidate()
      return true
    }
    ensureStyle(this.doc)
    this.orientation = orientation
    this.ratio = 0.5
    this.activeSlot = 0
    const mirror = new MirrorView(
      this.doc,
      this.services.wasm,
      () => this.services.getInputHandler?.(),
      this.real,
    )
    const filler = this.doc.createElement('div')
    filler.className = 'ieum-split-filler'
    const divider = this.doc.createElement('div')
    divider.className = 'ieum-split-divider'
    divider.setAttribute('role', 'separator')
    this.filler = filler
    this.divider = divider
    this.mirror = mirror
    this.area.append(mirror.el, filler, divider)
    this.area.classList.add('ieum-split')
    this.layout()
    // the mirror starts where the real view is; the real view settles its own scroll once it has
    // measured its narrower box, so follow it until the mirror is scrolled by hand
    let placed = null
    const follow = () => {
      if (!this.mirror || this.mirror !== mirror || mirror.movedByHand) return
      // anything else that scrolled the mirror meanwhile (a key, a script) ends the following
      if (placed && (mirror.el.scrollTop !== placed.top || mirror.el.scrollLeft !== placed.left)) {
        mirror.movedByHand = true
        return
      }
      mirror.el.scrollTop = this.real.scrollTop
      mirror.el.scrollLeft = this.real.scrollLeft
      placed = { top: mirror.el.scrollTop, left: mirror.el.scrollLeft }
    }
    follow()
    const win = this.doc.defaultView
    win?.requestAnimationFrame(follow)
    win?.setTimeout(follow, 250)
    win?.setTimeout(follow, 600)
    for (const type of ['wheel', 'pointerdown', 'keydown']) {
      this.listen(
        mirror.el,
        type,
        () => {
          mirror.movedByHand = true
        },
        { capture: true, passive: true },
      )
    }

    const bus = this.services.eventBus
    for (const name of MIRROR_REFRESH_EVENTS) {
      const off = bus?.on?.(name, () => this.mirror?.invalidate())
      if (typeof off === 'function') this.unsubscribers.push(off)
    }
    this.listen(mirror.el, 'mousedown', (e) => this.takeOver(e), true)
    this.listen(mirror.el, 'wheel', (e) => this.wheel(e), { passive: false })
    this.listen(divider, 'pointerdown', (e) => this.dragDivider(e))
    this.listen(divider, 'dblclick', () => {
      this.ratio = 0.5
      this.layout()
    })
    mirror.invalidate()
    return true
  }

  listen(target, type, handler, options) {
    target.addEventListener(type, handler, options)
    this.cleanups.push(() => target.removeEventListener(type, handler, options))
  }

  layout() {
    const { columns, rows, place } = splitPlacement(this.orientation, this.ratio, this.activeSlot)
    this.area.classList.toggle('ieum-split-stack', this.orientation === 'stack')
    this.area.style.gridTemplateColumns = columns
    this.area.style.gridTemplateRows = rows
    const put = (el, [column, row]) => {
      if (!el) return
      el.style.gridColumn = column
      el.style.gridRow = row
    }
    put(this.parts.corner, place.corner)
    put(this.parts.hRuler, place.hRuler)
    put(this.parts.vRuler, place.vRuler)
    put(this.parts.side, place.side)
    put(this.real, place.real)
    put(this.mirror?.el, place.mirror)
    put(this.filler, place.filler)
    put(this.divider, place.divider)
  }

  /** Trade places with the mirror: the real view goes where the mirror was and shows its pages. */
  swap() {
    const vm = this.services.getInputHandler?.()?.viewportManager
    const real = { top: this.real.scrollTop, left: this.real.scrollLeft }
    const box = this.mirror.el
    const other = { top: box.scrollTop, left: box.scrollLeft }
    this.activeSlot = 1 - this.activeSlot
    this.layout()
    // apply the grid now, so the scroll positions land on boxes of their new size
    void this.area.offsetWidth
    if (vm?.setScrollTop) {
      vm.setScrollTop(other.top)
      vm.setScrollLeft(other.left)
    } else {
      this.real.scrollTop = other.top
      this.real.scrollLeft = other.left
    }
    box.scrollTop = real.top
    box.scrollLeft = real.left
    this.mirror.invalidate()
  }

  /** A press in the mirror: it becomes the edited pane and the real view takes the press. */
  takeOver(event) {
    const box = this.mirror.el
    // a press on the mirror's own scroll bar scrolls it and nothing else
    const rect = box.getBoundingClientRect()
    if (
      event.clientX - rect.left >= box.clientWidth ||
      event.clientY - rect.top >= box.clientHeight
    ) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    this.swap()
    const target = this.doc.elementFromPoint(event.clientX, event.clientY)
    if (!target || !this.real.contains(target)) {
      this.real.focus?.()
      return
    }
    const init = { bubbles: true, cancelable: true, view: this.doc.defaultView }
    for (const key of MOUSE_INIT_KEYS) init[key] = event[key]
    const MouseEventCtor = this.doc.defaultView?.MouseEvent ?? globalThis.MouseEvent
    target.dispatchEvent(new MouseEventCtor('mousedown', init))
  }

  /** Ctrl+wheel over the mirror zooms like it does over the real view; plain wheel scrolls it. */
  wheel(event) {
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    event.stopPropagation()
    this.swap()
    const WheelEventCtor = this.doc.defaultView?.WheelEvent ?? globalThis.WheelEvent
    const init = { bubbles: true, cancelable: true, view: this.doc.defaultView }
    for (const key of [...MOUSE_INIT_KEYS, 'deltaX', 'deltaY', 'deltaZ', 'deltaMode']) {
      init[key] = event[key]
    }
    this.real.dispatchEvent(new WheelEventCtor('wheel', init))
  }

  dragDivider(event) {
    if (event.button !== 0) return
    event.preventDefault()
    const divider = this.divider
    divider.classList.add('ieum-dragging')
    divider.setPointerCapture?.(event.pointerId)
    const share = (e) => {
      const r = this.area.getBoundingClientRect()
      if (this.orientation === 'side') {
        // the panes sit between the 20px vertical ruler and the side panel
        const sideWidth =
          this.parts.side && !this.parts.side.hidden ? this.parts.side.offsetWidth : 0
        const span = r.width - 20 - DIVIDER_PX - sideWidth
        return span > 0 ? (e.clientX - r.left - 20 - DIVIDER_PX / 2) / span : 0.5
      }
      const span = r.height - 20 - DIVIDER_PX
      return span > 0 ? (e.clientY - r.top - 20 - DIVIDER_PX / 2) / span : 0.5
    }
    const move = (e) => {
      this.ratio = Math.min(1 - MIN_SHARE / 2, Math.max(MIN_SHARE / 2, share(e)))
      this.layout()
    }
    const up = (e) => {
      divider.classList.remove('ieum-dragging')
      divider.removeEventListener('pointermove', move)
      divider.removeEventListener('pointerup', up)
      divider.removeEventListener('pointercancel', up)
      const outcome = dividerOutcome(share(e))
      if ('keep' in outcome) {
        this.ratio = outcome.keep
        this.layout()
        return
      }
      // the pane pushed to the edge closes; if that is the real view's, it first takes the
      // other pane's place so what stays on screen is what the other pane showed
      if (outcome.close === this.activeSlot) this.swap()
      this.close()
    }
    divider.addEventListener('pointermove', move)
    divider.addEventListener('pointerup', up)
    divider.addEventListener('pointercancel', up)
  }

  close() {
    if (!this.on) return
    for (const off of this.unsubscribers) off()
    this.unsubscribers = []
    for (const cleanup of this.cleanups) cleanup()
    this.cleanups = []
    this.mirror.dispose()
    this.mirror = null
    this.filler?.remove()
    this.divider?.remove()
    this.filler = null
    this.divider = null
    this.area.classList.remove('ieum-split', 'ieum-split-stack')
    this.area.style.gridTemplateColumns = ''
    this.area.style.gridTemplateRows = ''
    for (const el of [
      this.parts.corner,
      this.parts.hRuler,
      this.parts.vRuler,
      this.parts.side,
      this.real,
    ]) {
      if (!el) continue
      el.style.gridColumn = ''
      el.style.gridRow = ''
    }
    this.activeSlot = 0
    // the real view is the whole area again: let the studio measure it
    this.services.getInputHandler?.()?.viewportManager?.updateViewportSize?.()
  }
}

let current = null

function splitOf(doc, services) {
  if (!current || current.doc !== doc) current = new SplitWindow(doc, services)
  else current.services = services
  return current
}

/** Whether the page is split now; the command list and the host read it. */
export function splitWindowOpen() {
  return current?.on === true
}

/** The commands, labelled in the studio's language (Korean, or English for any other). */
export function splitWindowCommands(locale) {
  const ko = locale === 'ko'
  const label = Object.fromEntries(SPLIT_MENU_ITEMS.map(([id, , k, e]) => [id, ko ? k : e]))
  const doc = () => globalThis.document
  return [
    {
      id: SPLIT_SIDE,
      label: label[SPLIT_SIDE],
      canExecute: (ctx) => ctx.hasDocument,
      execute(services) {
        splitOf(doc(), services).open('side')
      },
    },
    {
      id: SPLIT_STACK,
      label: label[SPLIT_STACK],
      canExecute: (ctx) => ctx.hasDocument,
      execute(services) {
        splitOf(doc(), services).open('stack')
      },
    },
    {
      id: SPLIT_OFF,
      label: label[SPLIT_OFF],
      canExecute: () => splitWindowOpen(),
      execute() {
        current?.close()
      },
    },
  ]
}

/** Puts the three items into the View menu, after the grid items, behind a separator. */
export function installSplitWindowMenuItems(doc, locale) {
  const ko = locale === 'ko'
  SPLIT_MENU_ITEMS.forEach(([id, after, nameKo, nameEn], index) => {
    const anchor = doc.querySelector(`.md-item[data-cmd="${after}"]`)
    if (!anchor || doc.querySelector(`.md-item[data-cmd="${id}"]`)) return
    const item = doc.createElement('div')
    item.className = 'md-item'
    item.dataset.cmd = id
    const icon = doc.createElement('span')
    icon.className = 'md-icon'
    const label = doc.createElement('span')
    label.className = 'md-label'
    label.textContent = ko ? nameKo : nameEn
    item.append(icon, label)
    anchor.after(item)
    if (index === 0) {
      const sep = doc.createElement('div')
      sep.className = 'md-sep'
      anchor.after(sep)
    }
  })
}

/**
 * The window function the app calls when the shell's split view is asked to split this one
 * document (`__ieumSplitWindow('side' | 'stack' | 'off')`); true when it was done.
 */
export function installSplitWindowHost(win, dispatcher) {
  win.__ieumSplitWindow = (orientation) => {
    const id =
      orientation === 'side' ? SPLIT_SIDE : orientation === 'stack' ? SPLIT_STACK : SPLIT_OFF
    try {
      const ran = dispatcher.dispatch(id)
      return ran !== false && (id === SPLIT_OFF ? !splitWindowOpen() : splitWindowOpen())
    } catch {
      return false
    }
  }
}
