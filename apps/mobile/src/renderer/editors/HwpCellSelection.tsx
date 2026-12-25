import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { Lang } from '@genoffice/i18n'
import {
  SelectionHandles,
  SelectionLayer,
  SelectionMenu,
  useFloatingReporter,
  type SelectionEdgeName,
  type SelectionMenuAction,
} from '../ds'
import { translateHwpTable } from '../i18n/hwpTable'
import { useBackLayer } from '../shell/backStack'
import { selectionAutoScrollSpeed } from './hwpPageSelectionModel'
import {
  cellSelectionHandles,
  cellSelectionMenuAnchor,
  type MobileTableActionRequest,
  type MobileTableActionResult,
  type MobileTableState,
} from './hwpTableModel'
import './HwpTableSheet.css'

interface Props {
  readonly frame: HTMLIFrameElement | null
  readonly enabled: boolean
  readonly editable: boolean
  readonly state: MobileTableState | null
  readonly sheetOpen: boolean
  readonly splitOpen: boolean
  readonly lang: Lang
  readonly invoke: (request: MobileTableActionRequest) => Promise<MobileTableActionResult | null>
  readonly onMerge: () => void
  readonly onOpenTools: () => void
  readonly onOpenSplit: () => void
  readonly onExit: () => void
}

interface HandleDrag {
  id: number
  edge: SelectionEdgeName
  clientX: number
  clientY: number
  surface: HTMLElement
  lastFrame: number
  scrollRemainder: number
  needsHit: boolean
  pending: boolean
}

const TAP_MOVE_LIMIT_PX = 10

/**
 * Touch cell-block overlay for HWP page view: renders 48px corner handles, extends
 * the block when tapping another cell, exits on outside tap or Back, and shows a
 * compact SelectionMenu while the table sheet is closed.
 */
export function HwpCellSelection({
  frame,
  enabled,
  editable,
  state,
  sheetOpen,
  splitOpen,
  lang,
  invoke,
  onMerge,
  onOpenTools,
  onOpenSplit,
  onExit,
}: Props) {
  const active = Boolean(enabled && editable && state?.inCellSelectionMode)
  const [draggingEdge, setDraggingEdge] = useState<SelectionEdgeName | null>(null)
  const [menuSize, setMenuSize] = useState({ width: 0, height: 48 })
  const menuRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<HandleDrag | null>(null)
  const dragFrameRef = useRef(0)

  // Register Back below the split sheet and table sheet so Back follows:
  // split sheet -> table sheet -> clear cell selection -> exit edit mode.
  useBackLayer(active && !sheetOpen && !splitOpen, onExit)

  const floating = useFloatingReporter()
  useEffect(() => {
    if (!active) return
    floating.selecting(true)
    return () => floating.selecting(false)
  }, [active, floating])

  // Tap another cell in the same table to extend the selection; scroll/resize updates bounds.
  useEffect(() => {
    const doc = frame?.contentDocument
    const surface = doc?.getElementById('scroll-container')
    const content = doc?.getElementById('scroll-content')
    if (!active || !doc || !surface) return

    let refreshFrame = 0
    const refresh = () => {
      if (dragRef.current || refreshFrame) return
      refreshFrame = requestAnimationFrame(() => {
        refreshFrame = 0
        if (!dragRef.current) void invoke({ action: 'layout' }).catch(() => {})
      })
    }

    let tap: { id: number; x: number; y: number; moved: boolean } | null = null
    const onDown = (event: globalThis.PointerEvent) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return
      tap = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
    }
    const onMove = (event: globalThis.PointerEvent) => {
      if (!tap || tap.id !== event.pointerId || tap.moved) return
      if (Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > TAP_MOVE_LIMIT_PX) {
        tap.moved = true
      }
    }
    const onUp = (event: globalThis.PointerEvent) => {
      if (!tap || tap.id !== event.pointerId) return
      const current = tap
      tap = null
      if (current.moved || event.type === 'pointercancel') return
      event.preventDefault()
      event.stopImmediatePropagation()
      void invoke({ action: 'extendCellAt', edge: 'tap', x: event.clientX, y: event.clientY })
        .then((res) => {
          if (res && !res.ok && res.reason === 'outside_table') {
            onExit()
          }
        })
        .catch(() => {})
    }

    const onScroll = () => {
      if (dragRef.current) {
        dragRef.current.needsHit = true
        return
      }
      refresh()
    }

    surface.addEventListener('pointerdown', onDown, true)
    surface.addEventListener('pointermove', onMove, true)
    surface.addEventListener('pointerup', onUp, true)
    surface.addEventListener('pointercancel', onUp, true)
    surface.addEventListener('scroll', onScroll, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(refresh)
    observer?.observe(surface)
    if (content) observer?.observe(content)
    return () => {
      surface.removeEventListener('pointerdown', onDown, true)
      surface.removeEventListener('pointermove', onMove, true)
      surface.removeEventListener('pointerup', onUp, true)
      surface.removeEventListener('pointercancel', onUp, true)
      surface.removeEventListener('scroll', onScroll)
      observer?.disconnect()
      cancelAnimationFrame(refreshFrame)
      cancelAnimationFrame(dragFrameRef.current)
      dragFrameRef.current = 0
      dragRef.current = null
      setDraggingEdge(null)
    }
  }, [active, frame, invoke, onExit])

  const showMenu = active && !sheetOpen && !splitOpen && draggingEdge === null
  useEffect(() => {
    const menu = menuRef.current
    if (!showMenu || !menu) return
    const measure = () => {
      const { offsetWidth: width, offsetHeight: height } = menu
      setMenuSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      )
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(menu)
    return () => observer?.disconnect()
  }, [showMenu, lang, state?.hasMultiCellSelection])

  if (!active || !frame || !state) return null

  const t = (key: Parameters<typeof translateHwpTable>[1]) => translateHwpTable(lang, key)
  const width = frame.clientWidth || 390
  const height = frame.clientHeight || 640
  const points = cellSelectionHandles(state.selectionBounds, width, height, draggingEdge)
  const handles = points.map((p) => ({
    edge: p.edge,
    x: p.x,
    y: p.y,
    label: p.edge === 'start' ? t('handleStart') : t('handleEnd'),
    testId: `hwp-cell-handle-${p.edge}`,
  }))

  const sendDrag = (current: HandleDrag) => {
    const rect = frame.getBoundingClientRect()
    const x = Math.max(0, Math.min(width - 1, current.clientX - rect.left))
    const y = Math.max(0, Math.min(height - 1, current.clientY - rect.top))
    return invoke({ action: 'extendCellAt', edge: current.edge, x, y })
  }

  const tickDrag = (now: number) => {
    dragFrameRef.current = 0
    const current = dragRef.current
    if (!current) return
    const { surface } = current
    const y =
      current.clientY - frame.getBoundingClientRect().top - surface.getBoundingClientRect().top
    const speed = selectionAutoScrollSpeed(y, surface.clientHeight)
    const elapsed = Math.min(now - current.lastFrame, 32)
    current.lastFrame = now
    if (speed) {
      const before = surface.scrollTop
      const delta = current.scrollRemainder + (speed * elapsed) / 1000
      const pixels = Math.trunc(delta)
      current.scrollRemainder = delta - pixels
      if (pixels) surface.scrollTop = before + pixels
      if (surface.scrollTop !== before) current.needsHit = true
    } else {
      current.scrollRemainder = 0
    }
    if (current.needsHit && !current.pending) {
      current.needsHit = false
      current.pending = true
      void sendDrag(current)
        .catch(() => {})
        .finally(() => {
          current.pending = false
        })
    }
    if (speed || current.needsHit) dragFrameRef.current = requestAnimationFrame(tickDrag)
  }

  const onGrab = (event: PointerEvent<HTMLButtonElement>, edge: SelectionEdgeName) => {
    const surface = frame.contentDocument?.getElementById('scroll-container')
    if (dragRef.current || !surface) return
    event.preventDefault()
    dragRef.current = {
      id: event.pointerId,
      edge,
      clientX: event.clientX,
      clientY: event.clientY,
      surface,
      lastFrame: performance.now(),
      scrollRemainder: 0,
      needsHit: false,
      pending: false,
    }
    setDraggingEdge(edge)
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const onDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const current = dragRef.current
    if (!current || current.id !== event.pointerId) return
    current.clientX = event.clientX
    current.clientY = event.clientY
    current.needsHit = true
    if (!dragFrameRef.current) dragFrameRef.current = requestAnimationFrame(tickDrag)
  }

  const onRelease = (event: PointerEvent<HTMLButtonElement>) => {
    const current = dragRef.current
    if (!current || current.id !== event.pointerId) return
    dragRef.current = null
    cancelAnimationFrame(dragFrameRef.current)
    dragFrameRef.current = 0
    setDraggingEdge(null)
    if (event.type === 'pointerup') {
      current.clientX = event.clientX
      current.clientY = event.clientY
      void sendDrag(current).catch(() => {})
    }
  }

  const menuAnchor = showMenu
    ? cellSelectionMenuAnchor(state.selectionBounds, width, height, menuSize.height)
    : null
  const menuInset = 8 + (menuSize.width || Math.min(width - 16, 320)) / 2
  const menuActions: SelectionMenuAction[] = []
  if (state.hasMultiCellSelection) {
    menuActions.push({
      id: 'merge',
      label: t('menuMerge'),
      onPress: onMerge,
      testId: 'hwp-cell-menu-merge',
    })
  }
  menuActions.push(
    {
      id: 'split',
      label: t('menuSplit'),
      onPress: onOpenSplit,
      testId: 'hwp-cell-menu-split',
    },
    {
      id: 'tools',
      label: t('menuTools'),
      onPress: onOpenTools,
      testId: 'hwp-cell-menu-tools',
    },
    {
      id: 'clear',
      label: t('menuClear'),
      onPress: onExit,
      testId: 'hwp-cell-menu-clear',
    },
  )

  return (
    <SelectionLayer className="mobile-hwp-cell-handle-layer" testId="hwp-cell-selection">
      <SelectionHandles handles={handles} onGrab={onGrab} onDrag={onDrag} onRelease={onRelease} />
      {menuAnchor && (
        <SelectionMenu
          ref={menuRef}
          label={t('menuLabel')}
          x={Math.max(menuInset, Math.min(width - menuInset, menuAnchor.x))}
          y={menuAnchor.top}
          actions={menuActions}
          testId="hwp-cell-selection-menu"
        />
      )}
    </SelectionLayer>
  )
}
