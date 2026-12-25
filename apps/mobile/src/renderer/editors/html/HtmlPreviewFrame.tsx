import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { IconWebDragGrip } from '../../components/icons/web'
import { iconPx, useFloatingReporter, useFloatingRow } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { attachPinchZoom } from '../pinchZoom'
import { findInRenderedText, paintFindHighlights } from '../markdownFind'
import { attachForwardedWheelScroll } from '../wheelScroll'
import mobileFontCss from '../../assets/fonts/fonts.css?inline'
import { readElementSnapshot, type ComputedSnapshot } from './htmlComputedStyle'
import {
  DRAG_START_PX,
  computeAutoScrollDelta,
  computeDragGripPosition,
  resolveDropTarget,
  resolveSelectableTarget,
  type DropTarget,
} from './htmlDragDrop'
import { PREVIEW_SANDBOX, SID_ATTR } from './htmlPreview'
import { watchPreviewEnd } from './previewEnd'

const XLINK_NS = 'http://www.w3.org/1999/xlink'
const STRUCTURAL_TAGS = new Set(['html', 'head', 'body'])

function hasNavigationTarget(element: Element): boolean {
  for (let cur: Element | null = element; cur; cur = cur.parentElement) {
    const tag = cur.localName.toLowerCase()
    if (
      tag === 'a' ||
      tag === 'area' ||
      cur.hasAttribute('href') ||
      cur.hasAttribute('xlink:href') ||
      cur.hasAttributeNS(XLINK_NS, 'href')
    ) {
      if (
        cur.hasAttribute('href') ||
        cur.hasAttribute('xlink:href') ||
        cur.hasAttributeNS(XLINK_NS, 'href')
      ) {
        return true
      }
    }
  }
  return false
}

/**
 * The parent's guards on the frame document: a link press (HTML, SVG `xlink:href`, MathML
 * `[href]`, click or auxclick) never moves the frame (v1: links are not followed), and forms
 * cannot submit (the sandbox does not grant form submission; the submit is stopped here as well).
 * `onElementPress` gets the element id under a press; tapping `html`/`head`/`body` background
 * clears the selection (null). Returns the function that removes the guards.
 */
const TOUCH_TAP_SLOP_PX = 10
const TOUCH_TAP_MAX_MS = 500
const TOUCH_CLICK_DEDUPE_MS = 500

export function attachFrameGuards(
  frameDocument: Document,
  onElementPress?: (sid: number | null) => void,
): () => void {
  let activeTap: {
    readonly id: number
    readonly x: number
    readonly y: number
    readonly startAt: number
    readonly target: EventTarget | null
  } | null = null
  let lastTouchSelectAt = 0

  const elementFromTarget = (target: EventTarget | null): Element | null =>
    target && (target as Node).nodeType === 1
      ? (target as Element)
      : ((target as Node | null)?.parentElement ?? null)

  const reportPress = (element: Element | null) => {
    if (!onElementPress) return
    const targetEl = resolveSelectableTarget(element, frameDocument)
    const owner = targetEl?.closest(`[${SID_ATTR}]`) ?? null
    const tag = owner?.localName.toLowerCase() ?? ''
    if (!owner || STRUCTURAL_TAGS.has(tag)) {
      onElementPress(null)
      return
    }
    const sid = Number(owner.getAttribute(SID_ATTR))
    onElementPress(Number.isFinite(sid) ? sid : null)
  }

  const onClick = (event: MouseEvent) => {
    const element = elementFromTarget(event.target)
    if (element && hasNavigationTarget(element)) event.preventDefault()
    if (event.type === 'click' && onElementPress) {
      if (lastTouchSelectAt && Date.now() - lastTouchSelectAt <= TOUCH_CLICK_DEDUPE_MS) {
        lastTouchSelectAt = 0
        return
      }
      reportPress(element)
    }
  }

  // On iOS WKWebView, tapping non-interactive elements (e.g. <p>, <h1>) inside a
  // sandboxed iframe often skips synthetic `click` synthesis when the listener is
  // attached only to `document`. Track clean single-finger taps directly.
  const onTouchStart = (event: Event) => {
    const touchEvent = event as TouchEvent
    if (!onElementPress || !touchEvent.touches || touchEvent.touches.length !== 1) {
      activeTap = null
      return
    }
    const touch = touchEvent.touches[0]
    if (!touch) {
      activeTap = null
      return
    }
    activeTap = {
      id: touch.identifier,
      x: touch.clientX,
      y: touch.clientY,
      startAt: Date.now(),
      target: event.target,
    }
  }

  const onTouchMove = (event: Event) => {
    if (!activeTap) return
    const touchEvent = event as TouchEvent
    const list = touchEvent.touches
    if (!list || list.length !== 1) {
      activeTap = null
      return
    }
    const touch = Array.from(list).find((t) => t.identifier === activeTap?.id)
    if (
      !touch ||
      Math.hypot(touch.clientX - activeTap.x, touch.clientY - activeTap.y) > TOUCH_TAP_SLOP_PX
    ) {
      activeTap = null
    }
  }

  const onTouchEnd = (event: Event) => {
    const tap = activeTap
    activeTap = null
    if (!tap || !onElementPress) return
    const touchEvent = event as TouchEvent
    if (touchEvent.touches && touchEvent.touches.length > 0) return
    const changed = touchEvent.changedTouches
      ? Array.from(touchEvent.changedTouches).find((t) => t.identifier === tap.id)
      : undefined
    if (!changed) return
    if (Math.hypot(changed.clientX - tap.x, changed.clientY - tap.y) > TOUCH_TAP_SLOP_PX) return
    if (Date.now() - tap.startAt > TOUCH_TAP_MAX_MS) return
    lastTouchSelectAt = Date.now()
    reportPress(elementFromTarget(tap.target))
  }

  const onTouchCancel = () => {
    activeTap = null
  }

  const onSubmit = (event: Event) => event.preventDefault()
  frameDocument.addEventListener('click', onClick, true)
  frameDocument.addEventListener('auxclick', onClick, true)
  frameDocument.addEventListener('submit', onSubmit, true)
  frameDocument.addEventListener('touchstart', onTouchStart, { capture: true, passive: true })
  frameDocument.addEventListener('touchmove', onTouchMove, { capture: true, passive: true })
  frameDocument.addEventListener('touchend', onTouchEnd, { capture: true, passive: true })
  frameDocument.addEventListener('touchcancel', onTouchCancel, { capture: true, passive: true })
  return () => {
    frameDocument.removeEventListener('click', onClick, true)
    frameDocument.removeEventListener('auxclick', onClick, true)
    frameDocument.removeEventListener('submit', onSubmit, true)
    frameDocument.removeEventListener('touchstart', onTouchStart, true)
    frameDocument.removeEventListener('touchmove', onTouchMove, true)
    frameDocument.removeEventListener('touchend', onTouchEnd, true)
    frameDocument.removeEventListener('touchcancel', onTouchCancel, true)
  }
}

/**
 * Probes whether the browser actually invokes parent-attached DOM listeners on
 * a sandboxed iframe document without scripts. Chromium/Android returns true;
 * Apple WebKit (iOS WKWebView) silently suppresses listeners on script-disabled
 * documents, so edit-mode selection falls back to a parent-document hit layer.
 */
export function frameDocumentFiresEvents(frameDocument: Document): boolean {
  let fired = false
  const probe = () => {
    fired = true
  }
  frameDocument.addEventListener('ieum-event-probe', probe, { once: true })
  try {
    frameDocument.dispatchEvent(new Event('ieum-event-probe'))
  } catch {
    return false
  } finally {
    frameDocument.removeEventListener('ieum-event-probe', probe)
  }
  return fired
}

/**
 * Resolves the selectable element id inside `frame` beneath a parent-viewport
 * point `(clientX, clientY)` using synchronous same-origin hit testing.
 */
export function resolveElementAtFramePoint(
  frame: HTMLIFrameElement,
  clientX: number,
  clientY: number,
): number | null {
  const frameDocument = frame.contentDocument
  if (!frameDocument || typeof frameDocument.elementFromPoint !== 'function') return null
  const frameRect = frame.getBoundingClientRect()
  const fx = clientX - frameRect.left - frame.clientLeft
  const fy = clientY - frameRect.top - frame.clientTop
  const raw = frameDocument.elementFromPoint(fx, fy)
  const targetEl = resolveSelectableTarget(raw, frameDocument)
  const owner = targetEl?.closest(`[${SID_ATTR}]`) ?? null
  const tag = owner?.localName.toLowerCase() ?? ''
  if (!owner || STRUCTURAL_TAGS.has(tag)) return null
  const sid = Number(owner.getAttribute(SID_ATTR))
  return Number.isFinite(sid) ? sid : null
}

/** Where the selection box goes, in the overlay layer's coordinates (px). */
export interface SelectionBox {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/**
 * The box of the element `sid` in the frame, measured from outside: the element's rectangle in
 * the frame's viewport plus where the frame sits in `layer`. Only reads the frame document.
 */
export function measureSelection(
  frame: HTMLIFrameElement,
  layer: HTMLElement,
  sid: number,
): SelectionBox | null {
  const frameDocument = frame.contentDocument
  if (!frameDocument || !Number.isInteger(sid)) return null
  const element = frameDocument.querySelector(`[${SID_ATTR}="${sid}"]`)
  if (!element) return null
  const rect = element.getBoundingClientRect()
  const frameRect = frame.getBoundingClientRect()
  const layerRect = layer.getBoundingClientRect()
  return {
    left: rect.left + frameRect.left + frame.clientLeft - layerRect.left,
    top: rect.top + frameRect.top + frame.clientTop - layerRect.top,
    width: rect.width,
    height: rect.height,
  }
}

function sameBox(a: SelectionBox | null, b: SelectionBox | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height
}

interface HiddenBox extends SelectionBox {
  readonly sid: number
}

function sameBoxes(a: readonly HiddenBox[], b: readonly HiddenBox[]): boolean {
  return a.length === b.length && a.every((box, i) => box.sid === b[i]!.sid && sameBox(box, b[i]!))
}

const NO_SIDS: readonly number[] = []

/** Imperative bridge for in-place style updates, computed snapshots and scroll-to-element. */
export interface HtmlPreviewHandle {
  /** Mirrors a start-tag attribute edit onto the live frame element without reloading `srcDoc`. */
  syncAttr(sid: number, name: string, value: string | null): boolean
  /** Reads the live computed snapshot of `sid` from the frame document. */
  readSnapshot(sid: number): ComputedSnapshot | null
  /** Scrolls the element `sid` into view (immediately or right after the next frame load). */
  scrollToElement(sid: number): void
  /** Finds and highlights `query` inside the preview frame and scrolls to it. */
  scrollToText(query: string, occurrence?: number): void
}

export interface HtmlPreviewFrameProps {
  /** The preview copy (CSP and element ids), never the saved text. */
  readonly srcDoc: string
  readonly title: string
  readonly onElementPress?: (sid: number | null) => void
  /** The selected element (edit mode): drawn as a box over the frame, not inside it. */
  readonly selectedSid?: number | null
  /** The elements hidden from the AI (spec 5.6): marked in the same layer, never in the frame. */
  readonly hiddenSids?: readonly number[]
  /** Show the 48px drag grip on the selected element (edit mode, style sheet closed). */
  readonly showDragGrip?: boolean
  /** Called when the user drops the dragged element before/after a target element. */
  readonly onElementDrop?: (sid: number, position: 'before' | 'after', refSid: number) => void
  /** Emits the selected element's computed snapshot whenever selection, load or styles change. */
  readonly onSnapshotChange?: (snapshot: ComputedSnapshot | null) => void
  readonly handleRef?: MutableRefObject<HtmlPreviewHandle | null>
}

interface ActiveDrag {
  readonly pointerId: number
  readonly sid: number
  readonly startX: number
  readonly startY: number
  readonly started: boolean
  readonly lastClientX: number
  readonly lastClientY: number
}

interface OverlayDropIndicator {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
  readonly horizontal: boolean
  readonly badgeLeft: number
  readonly badgeTop: number
}

function toOverlayDropIndicator(
  target: DropTarget,
  frame: HTMLIFrameElement,
  layer: HTMLElement,
): OverlayDropIndicator {
  const frameRect = frame.getBoundingClientRect()
  const layerRect = layer.getBoundingClientRect()
  const ox = frameRect.left + frame.clientLeft - layerRect.left
  const oy = frameRect.top + frame.clientTop - layerRect.top
  const r = target.rect
  if (target.horizontal) {
    const lineLeft = ox + (target.position === 'before' ? r.left : r.left + r.width) - 2
    const lineTop = oy + r.top
    return {
      left: lineLeft,
      top: lineTop,
      width: 4,
      height: Math.max(4, r.height),
      horizontal: true,
      badgeLeft: Math.max(8, Math.min(layerRect.width - 96, lineLeft - 36)),
      badgeTop: Math.max(8, lineTop - 30),
    }
  }
  const lineLeft = ox + r.left
  const lineTop = oy + (target.position === 'before' ? r.top : r.top + r.height) - 2
  const lineW = Math.max(4, r.width)
  return {
    left: lineLeft,
    top: lineTop,
    width: lineW,
    height: 4,
    horizontal: false,
    badgeLeft: Math.max(8, Math.min(layerRect.width - 96, lineLeft + lineW - 88)),
    badgeTop: Math.min(Math.max(8, lineTop + 8), Math.max(8, layerRect.height - 32)),
  }
}

/**
 * The document in a frame that cannot run scripts (spec 5.2). Fits the screen width. The
 * selection (spec 5.3) and drag grip / drop line (V6) live in a layer above the frame; the frame
 * document itself is never changed for overlays.
 */
export function HtmlPreviewFrame({
  srcDoc,
  title,
  onElementPress,
  selectedSid = null,
  hiddenSids = NO_SIDS,
  showDragGrip = false,
  onElementDrop,
  onSnapshotChange,
  handleRef,
}: HtmlPreviewFrameProps) {
  const { t } = useMobileLocale()
  const reporter = useFloatingReporter()
  const { reservedPx } = useFloatingRow()
  const [frameDoc, setFrameDoc] = useState<Document | null>(null)
  const frameRef = useRef<HTMLIFrameElement | null>(null)
  const layerRef = useRef<HTMLDivElement | null>(null)
  const detachRef = useRef<(() => void) | null>(null)
  const onElementPressRef = useRef(onElementPress)
  onElementPressRef.current = onElementPress
  const onElementDropRef = useRef(onElementDrop)
  onElementDropRef.current = onElementDrop
  const onSnapshotChangeRef = useRef(onSnapshotChange)
  onSnapshotChangeRef.current = onSnapshotChange
  const selectedSidRef = useRef(selectedSid)
  selectedSidRef.current = selectedSid
  const hiddenSidsRef = useRef(hiddenSids)
  hiddenSidsRef.current = hiddenSids
  const [box, setBox] = useState<SelectionBox | null>(null)
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  })
  const [hiddenBoxes, setHiddenBoxes] = useState<readonly HiddenBox[]>([])

  // Scroll preservation across srcDoc reloads and scroll-to-element after move/duplicate
  const savedScrollRef = useRef<{ x: number; y: number } | null>(null)
  const pendingScrollSidRef = useRef<number | null>(null)
  const pendingScrollTextRef = useRef<{ query: string; occurrence: number } | null>(null)
  const prevSrcDocRef = useRef(srcDoc)

  // Drag state
  const dragRef = useRef<ActiveDrag | null>(null)
  const dropTargetRef = useRef<DropTarget | null>(null)
  const autoScrollRafRef = useRef<number>(0)
  const [dragging, setDragging] = useState(false)
  const [dropIndicator, setDropIndicator] = useState<OverlayDropIndicator | null>(null)

  const emitSnapshot = useCallback(() => {
    const sid = selectedSidRef.current
    const frame = frameRef.current
    const doc = frame?.contentDocument
    const win = doc?.defaultView
    if (sid === null || !doc || !win) {
      onSnapshotChangeRef.current?.(null)
      return
    }
    const el = doc.querySelector(`[${SID_ATTR}="${sid}"]`)
    onSnapshotChangeRef.current?.(el ? readElementSnapshot(el, win) : null)
  }, [])

  const measure = useCallback(() => {
    const sid = selectedSidRef.current
    const frame = frameRef.current
    const layer = layerRef.current
    if (layer) {
      const lr = layer.getBoundingClientRect()
      setStageSize((prev) =>
        prev.width === lr.width && prev.height === lr.height
          ? prev
          : { width: lr.width, height: lr.height },
      )
    }
    const next = sid !== null && frame && layer ? measureSelection(frame, layer, sid) : null
    setBox((prev) => (sameBox(prev, next) ? prev : next))
    const hidden: HiddenBox[] = []
    if (frame && layer) {
      for (const hiddenSid of hiddenSidsRef.current) {
        const measured = measureSelection(frame, layer, hiddenSid)
        if (measured) hidden.push({ ...measured, sid: hiddenSid })
      }
    }
    setHiddenBoxes((prev) => (sameBoxes(prev, hidden) ? prev : hidden))
  }, [])

  // Capture scroll position before srcDoc reloads the iframe
  useLayoutEffect(() => {
    if (prevSrcDocRef.current === srcDoc) return
    prevSrcDocRef.current = srcDoc
    const doc = frameRef.current?.contentDocument
    const scroller = doc?.scrollingElement ?? doc?.documentElement
    if (scroller) {
      savedScrollRef.current = { x: scroller.scrollLeft, y: scroller.scrollTop }
    }
  }, [srcDoc])

  // Expose imperative handle for in-place attribute sync, snapshot read and scroll-to-element
  useEffect(() => {
    if (!handleRef) return
    handleRef.current = {
      syncAttr(sid, name, value) {
        const doc = frameRef.current?.contentDocument
        if (!doc) return false
        const el = doc.querySelector(`[${SID_ATTR}="${sid}"]`)
        if (!el) return false
        if (value === null) el.removeAttribute(name)
        else el.setAttribute(name, value)
        measure()
        emitSnapshot()
        return true
      },
      readSnapshot(sid) {
        const doc = frameRef.current?.contentDocument
        const win = doc?.defaultView
        if (!doc || !win) return null
        const el = doc.querySelector(`[${SID_ATTR}="${sid}"]`)
        return el ? readElementSnapshot(el, win) : null
      },
      scrollToElement(sid) {
        pendingScrollSidRef.current = sid
        const doc = frameRef.current?.contentDocument
        const el = doc?.querySelector(`[${SID_ATTR}="${sid}"]`)
        if (el) {
          el.scrollIntoView?.({ block: 'nearest' })
          measure()
        }
      },
      scrollToText(query, occurrence = 0) {
        pendingScrollTextRef.current = { query, occurrence }
        const doc = frameRef.current?.contentDocument
        if (doc?.body) {
          const ranges = findInRenderedText(doc.body, query)
          if (ranges.length > 0) {
            pendingScrollTextRef.current = null
            const idx = Math.min(Math.max(0, occurrence), ranges.length - 1)
            const win = doc.defaultView
            if (win) paintFindHighlights(win, ranges, idx)
            ranges[idx]?.startContainer.parentElement?.scrollIntoView?.({ block: 'center' })
          }
        }
      },
    }
    return () => {
      handleRef.current = null
    }
  }, [handleRef, measure, emitSnapshot])

  useEffect(() => {
    if (!frameDoc || onElementPress) return
    const end = reservedPx ? watchPreviewEnd(frameDoc, reservedPx, measure) : null
    const detach = reporter.attach(frameDoc, {
      nested: true,
      isBlank: (el) => !hasNavigationTarget(el),
      progress: (scroller) => ({
        offset: scroller.scrollTop,
        max:
          scroller === (frameDoc.scrollingElement ?? frameDoc.documentElement) &&
          end?.originalMax() === 0
            ? 0
            : Math.max(0, scroller.scrollHeight - scroller.clientHeight),
      }),
    })
    return () => {
      detach()
      end?.dispose()
    }
  }, [frameDoc, measure, onElementPress, reporter, reservedPx])

  const attachedDocRef = useRef<Document | null>(null)
  const htmlZoomRef = useRef(1)
  const hitLayerRef = useRef<HTMLDivElement | null>(null)
  const [needsParentHitLayer, setNeedsParentHitLayer] = useState(false)
  const hitGestureRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    lastX: number
    lastY: number
    moved: boolean
    multiTouch: boolean
  } | null>(null)
  const activeHitPointersRef = useRef(new Set<number>())

  const attachCurrentDocument = useCallback(() => {
    const frame = frameRef.current
    const frameDocument = frame?.contentDocument
    if (!frameDocument) {
      detachRef.current?.()
      detachRef.current = null
      setFrameDoc(null)
      setNeedsParentHitLayer(false)
      measure()
      emitSnapshot()
      return
    }
    if (attachedDocRef.current === frameDocument) {
      measure()
      emitSnapshot()
      return
    }
    detachRef.current?.()
    detachRef.current = null
    attachedDocRef.current = frameDocument
    // The preview has its own font set. The authored HTML keeps only the font family.
    const fontStyle = frameDocument.createElement('style')
    fontStyle.textContent = mobileFontCss
    frameDocument.head?.prepend(fontStyle)
    setFrameDoc(frameDocument)
    setNeedsParentHitLayer(!frameDocumentFiresEvents(frameDocument))
    frameDocument.documentElement.style.touchAction = 'pan-x pan-y'
    const applyHtmlZoom = (scale: number) => {
      htmlZoomRef.current = scale
      frameDocument.documentElement.style.zoom = scale === 1 ? '' : String(scale)
      measure()
    }
    if (htmlZoomRef.current !== 1) {
      frameDocument.documentElement.style.zoom = String(htmlZoomRef.current)
    }
    const detachGuards = attachFrameGuards(frameDocument, (sid) => onElementPressRef.current?.(sid))
    const detachPinch = attachPinchZoom(frameDocument, {
      getScale: () => htmlZoomRef.current,
      min: 0.5,
      max: 3,
      onPreview: applyHtmlZoom,
      onCommit: applyHtmlZoom,
      onGestureStart: () => reporter.zooming(true),
      onGestureEnd: () => reporter.zooming(false),
    })
    const frameWindow = frameDocument.defaultView
    frameDocument.addEventListener('scroll', measure, true)
    frameWindow?.addEventListener('resize', measure)
    detachRef.current = () => {
      fontStyle.remove()
      detachPinch()
      detachGuards()
      frameDocument.removeEventListener('scroll', measure, true)
      frameWindow?.removeEventListener('resize', measure)
      if (attachedDocRef.current === frameDocument) attachedDocRef.current = null
    }

    // Restore scroll or scroll to newly moved/duplicated element
    const targetSid = pendingScrollSidRef.current
    const targetText = pendingScrollTextRef.current
    if (targetSid !== null) {
      pendingScrollSidRef.current = null
      savedScrollRef.current = null
      const targetEl = frameDocument.querySelector(`[${SID_ATTR}="${targetSid}"]`)
      targetEl?.scrollIntoView?.({ block: 'nearest' })
    } else if (targetText && frameDocument.body) {
      pendingScrollTextRef.current = null
      const ranges = findInRenderedText(frameDocument.body, targetText.query)
      if (ranges.length > 0) {
        const idx = Math.min(Math.max(0, targetText.occurrence), ranges.length - 1)
        if (frameWindow) paintFindHighlights(frameWindow, ranges, idx)
        ranges[idx]?.startContainer.parentElement?.scrollIntoView?.({ block: 'center' })
      }
    } else if (savedScrollRef.current) {
      const { x, y } = savedScrollRef.current
      savedScrollRef.current = null
      const scroller = frameDocument.scrollingElement ?? frameDocument.documentElement
      if (scroller) {
        scroller.scrollLeft = x
        scroller.scrollTop = y
      }
      frameWindow?.scrollTo?.(x, y)
    }
    measure()
    emitSnapshot()
  }, [measure, emitSnapshot, reporter])

  const onLoad = useCallback(() => {
    attachCurrentDocument()
  }, [attachCurrentDocument])

  useEffect(() => {
    attachCurrentDocument()
    const doc = frameRef.current?.contentDocument
    if (!doc || doc.readyState === 'complete') return
    doc.addEventListener('DOMContentLoaded', attachCurrentDocument, { once: true })
    return () => {
      doc.removeEventListener('DOMContentLoaded', attachCurrentDocument)
    }
  }, [srcDoc, attachCurrentDocument])

  useEffect(() => {
    measure()
    emitSnapshot()
  }, [selectedSid, hiddenSids, measure, emitSnapshot])

  useEffect(() => {
    const frame = frameRef.current
    window.addEventListener('resize', measure)
    const observer =
      typeof ResizeObserver === 'undefined' || !frame ? null : new ResizeObserver(() => measure())
    if (observer && frame) observer.observe(frame)
    return () => {
      window.removeEventListener('resize', measure)
      observer?.disconnect()
    }
  }, [measure])

  // ---- Drag-to-move from the 48px drag grip (Q1 B) ----
  const stopAutoScroll = useCallback(() => {
    if (autoScrollRafRef.current && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(autoScrollRafRef.current)
    }
    autoScrollRafRef.current = 0
  }, [])

  const updateDropForPointer = useCallback((clientX: number, clientY: number) => {
    const active = dragRef.current
    const frame = frameRef.current
    const layer = layerRef.current
    const doc = frame?.contentDocument
    if (!active || !active.started || !frame || !layer || !doc) return
    const dragEl = doc.querySelector(`[${SID_ATTR}="${active.sid}"]`)
    if (!dragEl) return
    const frameRect = frame.getBoundingClientRect()
    const fx = clientX - frameRect.left - frame.clientLeft
    const fy = clientY - frameRect.top - frame.clientTop
    const target = resolveDropTarget(doc, dragEl, fx, fy)
    dropTargetRef.current = target
    setDropIndicator(target ? toOverlayDropIndicator(target, frame, layer) : null)
  }, [])

  const startAutoScrollLoop = useCallback(() => {
    if (autoScrollRafRef.current || typeof requestAnimationFrame !== 'function') return
    const tick = () => {
      autoScrollRafRef.current = 0
      const active = dragRef.current
      const frame = frameRef.current
      const doc = frame?.contentDocument
      if (!active || !active.started || !frame || !doc) return
      const fr = frame.getBoundingClientRect()
      const delta = computeAutoScrollDelta(active.lastClientY, fr.top, fr.bottom)
      if (delta !== 0) {
        const scroller = doc.scrollingElement ?? doc.documentElement
        if (scroller) scroller.scrollTop += delta
        measure()
        updateDropForPointer(active.lastClientX, active.lastClientY)
      }
      autoScrollRafRef.current = requestAnimationFrame(tick)
    }
    autoScrollRafRef.current = requestAnimationFrame(tick)
  }, [measure, updateDropForPointer])

  const finishDrag = useCallback(
    (commit: boolean) => {
      stopAutoScroll()
      const active = dragRef.current
      const target = dropTargetRef.current
      dragRef.current = null
      dropTargetRef.current = null
      setDragging(false)
      setDropIndicator(null)
      if (commit && active?.started && target) {
        onElementDropRef.current?.(active.sid, target.position, target.refSid)
      }
    },
    [stopAutoScroll],
  )

  useEffect(
    () => () => {
      stopAutoScroll()
      detachRef.current?.()
      detachRef.current = null
    },
    [stopAutoScroll],
  )

  const onGripPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (selectedSid === null) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    dragRef.current = {
      pointerId: event.pointerId,
      sid: selectedSid,
      startX: event.clientX,
      startY: event.clientY,
      started: false,
      lastClientX: event.clientX,
      lastClientY: event.clientY,
    }
    dropTargetRef.current = null
  }

  const onGripPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const active = dragRef.current
    if (!active || active.pointerId !== event.pointerId) return
    event.preventDefault()
    const dist = Math.hypot(event.clientX - active.startX, event.clientY - active.startY)
    const started = active.started || dist >= DRAG_START_PX
    dragRef.current = {
      ...active,
      started,
      lastClientX: event.clientX,
      lastClientY: event.clientY,
    }
    if (started) {
      if (!active.started) {
        setDragging(true)
        startAutoScrollLoop()
      }
      updateDropForPointer(event.clientX, event.clientY)
    }
  }

  const onGripPointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const active = dragRef.current
    if (!active || active.pointerId !== event.pointerId) return
    event.preventDefault()
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture?.(event.pointerId)
    }
    finishDrag(true)
  }

  const onGripPointerCancel = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const active = dragRef.current
    if (!active || active.pointerId !== event.pointerId) return
    finishDrag(false)
  }

  const showParentHitLayer = needsParentHitLayer && Boolean(onElementPress)

  useEffect(() => {
    const hitLayer = hitLayerRef.current
    if (!showParentHitLayer || !hitLayer) return
    const applyHtmlZoom = (scale: number) => {
      htmlZoomRef.current = scale
      const doc = frameRef.current?.contentDocument
      if (doc) doc.documentElement.style.zoom = scale === 1 ? '' : String(scale)
      measure()
    }
    const disposePinch = attachPinchZoom(hitLayer, {
      getScale: () => htmlZoomRef.current,
      min: 0.5,
      max: 3,
      onPreview: applyHtmlZoom,
      onCommit: applyHtmlZoom,
      onGestureStart: () => reporter.zooming(true),
      onGestureEnd: () => reporter.zooming(false),
    })
    // Forward trackpad and mouse wheel events through the parent hit layer on iOS WKWebView
    // where the overlay covers the sandboxed preview iframe in edit mode.
    const disposeWheel = attachForwardedWheelScroll(
      hitLayer,
      () => {
        const doc = frameRef.current?.contentDocument
        return doc?.scrollingElement ?? doc?.documentElement ?? null
      },
      measure,
    )
    return () => {
      disposeWheel()
      disposePinch()
    }
  }, [showParentHitLayer, measure, reporter])

  const onHitLayerPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!onElementPressRef.current) return
    activeHitPointersRef.current.add(event.pointerId)
    if (activeHitPointersRef.current.size > 1) {
      if (hitGestureRef.current) hitGestureRef.current.multiTouch = true
      return
    }
    hitGestureRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      moved: false,
      multiTouch: false,
    }
  }

  const onHitLayerPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = hitGestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId || gesture.multiTouch) return
    const dist = Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY)
    if (!gesture.moved && dist > TOUCH_TAP_SLOP_PX) {
      gesture.moved = true
    }
    if (gesture.moved) {
      const doc = frameRef.current?.contentDocument
      const scroller = doc?.scrollingElement ?? doc?.documentElement
      if (scroller) {
        scroller.scrollLeft += gesture.lastX - event.clientX
        scroller.scrollTop += gesture.lastY - event.clientY
        measure()
      }
    }
    gesture.lastX = event.clientX
    gesture.lastY = event.clientY
  }

  const onHitLayerPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    activeHitPointersRef.current.delete(event.pointerId)
    const gesture = hitGestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return
    hitGestureRef.current = null
    if (gesture.moved || gesture.multiTouch) return
    const frame = frameRef.current
    if (!frame || !onElementPressRef.current) return
    onElementPressRef.current(resolveElementAtFramePoint(frame, event.clientX, event.clientY))
  }

  const onHitLayerPointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    activeHitPointersRef.current.delete(event.pointerId)
    if (hitGestureRef.current?.pointerId === event.pointerId) {
      hitGestureRef.current = null
    }
  }

  const gripBox =
    (showDragGrip || dragging) && selectedSid !== null && box
      ? computeDragGripPosition(box, {
          width: stageSize.width || window.innerWidth,
          height: stageSize.height || window.innerHeight,
        })
      : null

  return (
    <div className="web-html-stage">
      <iframe
        ref={frameRef}
        className="web-html-frame"
        title={title}
        sandbox={PREVIEW_SANDBOX}
        srcDoc={srcDoc}
        onLoad={onLoad}
        data-testid="web-html-preview"
      />
      <div ref={layerRef} className="web-html-overlay">
        {showParentHitLayer && (
          <div
            ref={hitLayerRef}
            className="web-html-hit-layer"
            data-testid="web-html-hit-layer"
            aria-hidden="true"
            onPointerDown={onHitLayerPointerDown}
            onPointerMove={onHitLayerPointerMove}
            onPointerUp={onHitLayerPointerUp}
            onPointerCancel={onHitLayerPointerCancel}
          />
        )}
        {hiddenBoxes.map((hidden) => (
          <div
            key={hidden.sid}
            className="web-html-hidden"
            data-testid="web-html-hidden"
            data-sid={hidden.sid}
            aria-hidden="true"
            style={{
              transform: `translate(${hidden.left}px, ${hidden.top}px)`,
              width: `${hidden.width}px`,
              height: `${hidden.height}px`,
            }}
          />
        ))}
        {selectedSid !== null && box && !dragging && (
          <div
            className="web-html-selection"
            data-testid="web-html-selection"
            data-sid={selectedSid}
            aria-hidden="true"
            style={{
              transform: `translate(${box.left}px, ${box.top}px)`,
              width: `${box.width}px`,
              height: `${box.height}px`,
            }}
          />
        )}
        {selectedSid !== null && box && dragging && (
          <div
            className="web-html-drag-source"
            data-testid="web-html-drag-source"
            aria-hidden="true"
            style={{
              transform: `translate(${box.left}px, ${box.top}px)`,
              width: `${box.width}px`,
              height: `${box.height}px`,
            }}
          />
        )}
        {dropIndicator && (
          <>
            <div
              className="web-html-drop-line"
              data-testid="web-html-drop-line"
              data-horizontal={dropIndicator.horizontal ? 'true' : 'false'}
              aria-hidden="true"
              style={{
                transform: `translate(${dropIndicator.left}px, ${dropIndicator.top}px)`,
                width: `${dropIndicator.width}px`,
                height: `${dropIndicator.height}px`,
              }}
            />
            <div
              className="web-html-drop-badge"
              data-testid="web-html-drop-badge"
              aria-hidden="true"
              style={{
                transform: `translate(${dropIndicator.badgeLeft}px, ${dropIndicator.badgeTop}px)`,
              }}
            >
              {t('webHtmlDropHere')}
            </div>
          </>
        )}
        {gripBox && (
          <button
            type="button"
            className={dragging ? 'web-html-drag-grip is-dragging' : 'web-html-drag-grip'}
            aria-label={t('webHtmlDragHandle')}
            title={t('webHtmlDragHandle')}
            data-testid="web-html-drag-grip"
            style={{
              transform: `translate(${gripBox.left}px, ${gripBox.top}px)`,
              width: `${gripBox.width}px`,
            }}
            onPointerDown={onGripPointerDown}
            onPointerMove={onGripPointerMove}
            onPointerUp={onGripPointerUp}
            onPointerCancel={onGripPointerCancel}
          >
            <span className="web-html-drag-grip-pill">
              <IconWebDragGrip size={iconPx('s')} />
              <span>{t('webHtmlDragGripShort')}</span>
            </span>
          </button>
        )}
      </div>
    </div>
  )
}
