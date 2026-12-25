import { useEffect, useMemo, useRef, useState } from 'react'
import 'mind-elixir/style.css'
import '../../../../../mindmap/src/renderer/map.css'
import { openExternalUrl } from '@genoffice/mobile-bridge/home'
import {
  MapController,
  type MapHost,
  type MapNotice,
  type MapStrings,
} from '../../../../../mindmap/src/renderer/map/controller'
import { openableLink } from '../../../../../mindmap/src/shared/links'
import { useFloatingReporter } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { attachLineModeWheelPan } from '../wheelScroll'
import type { MindmapDocumentController } from './document'
import { buildMapStrings } from './strings'

export interface MindmapCanvasProps {
  readonly doc: MindmapDocumentController
  readonly activeSheetKey: string
  readonly editable: boolean
  readonly onCanvasTap?: () => void
}

interface SheetCanvasProps {
  readonly doc: MindmapDocumentController
  readonly sheetKey: string
  readonly active: boolean
  readonly editable: boolean
  readonly strings: MapStrings
  readonly onNotice: (notice: MapNotice) => void
  readonly onOpenLink: (url: string) => void
  readonly onTapBlank: () => void
  readonly onZoomGesture: (active: boolean) => void
}

function SheetCanvas({
  doc,
  sheetKey,
  active,
  editable,
  strings,
  onNotice,
  onOpenLink,
  onTapBlank,
  onZoomGesture,
}: SheetCanvasProps) {
  const hostElRef = useRef<HTMLDivElement | null>(null)
  const controllerRef = useRef<MapController | null>(null)
  const editableRef = useRef(editable)
  const callbacksRef = useRef({ onNotice, onOpenLink, onTapBlank, onZoomGesture })
  const initialStringsRef = useRef(strings)
  const pendingStringsRef = useRef<MapStrings | null>(null)
  const pendingShownRef = useRef(false)
  editableRef.current = editable
  callbacksRef.current = { onNotice, onOpenLink, onTapBlank, onZoomGesture }

  // Mount once per sheet key so per-sheet history and zoom survive sheet switches.
  useEffect(() => {
    const el = hostElRef.current
    if (!el) return
    const host: MapHost = {
      confirmDelete: (count) => doc.confirmHiddenDelete(count),
      openLink: (url) => callbacksRef.current.onOpenLink(url),
      onRequest: (kind, topicId) => doc.requestTopicSheet(kind, topicId, !editableRef.current),
      onStateChange: () => doc.notifyMapState(),
      onNotice: (notice) => callbacksRef.current.onNotice(notice),
    }
    const controller = new MapController({
      el,
      session: doc.session,
      sheetKey,
      strings: initialStringsRef.current,
      host,
      editable: editableRef.current,
      contextMenu: false,
      topicResize: false,
      multiSelect: false,
    })
    controllerRef.current = controller
    doc.registerController(sheetKey, controller)
    let scaleTimer: ReturnType<typeof setTimeout> | null = null
    const flushDeferred = (force = false) => {
      if (!force && (doc.isComposing(controller) || controller.composing)) return
      if (pendingStringsRef.current) {
        const nextStrings = pendingStringsRef.current
        pendingStringsRef.current = null
        controller.setStrings(nextStrings)
      }
      if (pendingShownRef.current) {
        pendingShownRef.current = false
        controller.onShown()
      }
    }
    const onScale = () => {
      if (doc.isComposing(controller) || controller.composing) return
      callbacksRef.current.onZoomGesture(true)
      if (scaleTimer) clearTimeout(scaleTimer)
      scaleTimer = setTimeout(() => {
        scaleTimer = null
        callbacksRef.current.onZoomGesture(false)
      }, 180)
    }
    const onOperation = (op: { name?: string }) => {
      if (op.name !== 'beginEdit') return
      doc.setComposing(controller, false)
      const box = controller.mind.nodes.querySelector<HTMLElement>('#input-box')
      if (!box) return
      // mind-elixir selects #input-box contents via Selection.addRange without calling focus();
      // explicitly focus once on open so Android WebView attaches its InputConnection reliably.
      if (box.getAttribute('tabindex') === null) box.tabIndex = -1
      if (document.activeElement !== box) {
        box.focus({ preventScroll: true })
      }
    }
    // Held here: closing the document destroys the map, and its own fields, before this unmounts.
    const { bus, container } = controller.mind
    const isInputBoxTarget = (target: EventTarget | null): boolean => {
      const el =
        target instanceof Element ? target : target instanceof Node ? target.parentElement : null
      return el?.closest('#input-box') !== null
    }
    const onCompositionStart = (event: Event) => {
      if (isInputBoxTarget(event.target)) doc.setComposing(controller, true)
    }
    const onCompositionEnd = (event: Event) => {
      if (!isInputBoxTarget(event.target)) return
      doc.setComposing(controller, false)
      flushDeferred(true)
    }
    const onInputBlur = (event: Event) => {
      if (!isInputBoxTarget(event.target)) return
      doc.setComposing(controller, false)
      flushDeferred(true)
    }
    const disposeLineWheel = attachLineModeWheelPan(container, (dx, dy) =>
      controller.mind.move(dx, dy),
    )
    bus.addListener('scale', onScale)
    bus.addListener('operation', onOperation)
    container.addEventListener('compositionstart', onCompositionStart, true)
    container.addEventListener('compositionend', onCompositionEnd)
    container.addEventListener('blur', onInputBlur, true)
    return () => {
      if (scaleTimer) {
        clearTimeout(scaleTimer)
        scaleTimer = null
      }
      bus.removeListener('scale', onScale)
      bus.removeListener('operation', onOperation)
      container.removeEventListener('compositionstart', onCompositionStart, true)
      container.removeEventListener('compositionend', onCompositionEnd)
      container.removeEventListener('blur', onInputBlur, true)
      disposeLineWheel()
      doc.setComposing(controller, false)
      doc.unregisterController(sheetKey, controller)
      controller.destroy()
      controllerRef.current = null
    }
    // Intentionally keyed only by doc and sheetKey; editable/strings sync in effects below.
  }, [doc, sheetKey])

  useEffect(() => {
    controllerRef.current?.setEditable(editable)
  }, [editable])

  useEffect(() => {
    if (strings === initialStringsRef.current) return
    initialStringsRef.current = strings
    const controller = controllerRef.current
    if (!controller) return
    if (doc.isComposing(controller) || controller.composing) {
      pendingStringsRef.current = strings
      return
    }
    controller.setStrings(strings)
  }, [doc, strings])

  useEffect(() => {
    if (!active) return
    const controller = controllerRef.current
    if (!controller) return
    if (doc.isComposing(controller) || controller.composing) {
      pendingShownRef.current = true
      return
    }
    controller.onShown()
  }, [doc, active])

  // Detect single tap on blank canvas to toggle floating tools in view mode (or controls in present).
  useEffect(() => {
    const el = hostElRef.current
    if (!el) return
    let startX = 0
    let startY = 0
    let moved = false
    const activePointers = new Set<number>()

    const onDown = (e: PointerEvent) => {
      activePointers.add(e.pointerId)
      if (activePointers.size >= 2) {
        callbacksRef.current.onZoomGesture(true)
        moved = true
        return
      }
      startX = e.clientX
      startY = e.clientY
      moved = false
    }
    const onMove = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) moved = true
    }
    const onUp = (e: PointerEvent) => {
      const wasPinching = activePointers.size >= 2
      activePointers.delete(e.pointerId)
      if (wasPinching && activePointers.size < 2) {
        callbacksRef.current.onZoomGesture(false)
      }
      if (moved || activePointers.size > 0) return
      const target = e.target instanceof Element ? e.target : null
      if (!target) return
      if (target.closest('me-tpc, me-epd, .svg-label, .mm-chip-link, .mm-chip-note, #input-box')) {
        return
      }
      callbacksRef.current.onTapBlank()
    }
    const onCancel = (e: PointerEvent) => {
      const wasPinching = activePointers.size >= 2
      activePointers.delete(e.pointerId)
      if (wasPinching && activePointers.size < 2) {
        callbacksRef.current.onZoomGesture(false)
      }
      moved = true
    }

    el.addEventListener('pointerdown', onDown, true)
    el.addEventListener('pointermove', onMove, true)
    el.addEventListener('pointerup', onUp, true)
    el.addEventListener('pointercancel', onCancel, true)
    return () => {
      el.removeEventListener('pointerdown', onDown, true)
      el.removeEventListener('pointermove', onMove, true)
      el.removeEventListener('pointerup', onUp, true)
      el.removeEventListener('pointercancel', onCancel, true)
    }
  }, [])

  return (
    <div
      ref={hostElRef}
      className="mm-card mindmap-sheet-canvas"
      hidden={!active}
      data-sheet-key={sheetKey}
      data-testid={active ? 'mindmap-active-canvas' : undefined}
    />
  )
}

/** Hosts one `MapController` per visited sheet, reusing PC `map.css` and `mind-elixir`. */
export function MindmapCanvas({ doc, activeSheetKey, editable, onCanvasTap }: MindmapCanvasProps) {
  const { t } = useMobileLocale()
  const floating = useFloatingReporter()
  const tabs = doc.session.tabs()
  const [visited, setVisited] = useState<string[]>(() =>
    activeSheetKey ? [activeSheetKey] : tabs[0] ? [tabs[0].key] : [],
  )

  useEffect(() => {
    if (!activeSheetKey) return
    setVisited((prev) => (prev.includes(activeSheetKey) ? prev : [...prev, activeSheetKey]))
  }, [activeSheetKey])

  const liveKeys = new Set(tabs.map((tab) => tab.key))
  const mountedKeys = visited.filter((key) => liveKeys.has(key))
  if (activeSheetKey && liveKeys.has(activeSheetKey) && !mountedKeys.includes(activeSheetKey)) {
    mountedKeys.push(activeSheetKey)
  }

  const strings = useMemo(() => buildMapStrings(t), [t])

  const handleNotice = (notice: MapNotice) => {
    if (notice.code === 'painter-nothing-selected') {
      doc.host.showToast(t('mindmapPainterNothing'))
    } else if (notice.code === 'painter-wrong-kind') {
      const key =
        notice.held === 'topic'
          ? 'mindmapPainterTopicOnly'
          : notice.held === 'relationship'
            ? 'mindmapPainterRelationshipOnly'
            : notice.held === 'summary'
              ? 'mindmapPainterSummaryOnly'
              : 'mindmapPainterBoundaryOnly'
      doc.host.showToast(t(key))
    } else if (notice.code === 'boundary-refused') {
      if (notice.reason === 'nothing-selected') {
        doc.host.showToast(t('mindmapSelectTopicFirst'))
      } else if (notice.reason === 'different-parents' || notice.reason === 'central-mixed') {
        doc.host.showToast(t('mindmapBoundarySameParent'))
      } else if (notice.reason === 'both-sides') {
        doc.host.showToast(t('mindmapBoundarySameSide'))
      }
    }
  }

  const handleOpenLink = (url: string) => {
    const safe = openableLink(url)
    if (!safe) {
      doc.host.showToast(t('mindmapLinkNotOpened'))
      return
    }
    void openExternalUrl(doc.host.client, safe).catch(() => {
      doc.host.showToast(t('mindmapLinkNotOpened'))
    })
  }

  const handleTapBlank = () => {
    if (!editable) floating.blankTap()
    onCanvasTap?.()
  }

  const handleZoomGesture = (active: boolean) => {
    floating.zooming(active)
  }

  return (
    <div className="mindmap-canvas-wrap" data-testid="mindmap-canvas-wrap">
      {mountedKeys.map((key) => (
        <SheetCanvas
          key={key}
          doc={doc}
          sheetKey={key}
          active={key === activeSheetKey}
          editable={editable}
          strings={strings}
          onNotice={handleNotice}
          onOpenLink={handleOpenLink}
          onTapBlank={handleTapBlank}
          onZoomGesture={handleZoomGesture}
        />
      ))}
    </div>
  )
}
