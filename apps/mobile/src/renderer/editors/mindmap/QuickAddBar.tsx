import { useEffect, useState, type RefObject } from 'react'
import type { MapController } from '../../../../../mindmap/src/renderer/map/controller'
import { useMobileLocale } from '../../i18n'

export interface QuickAddBarProps {
  readonly controller: MapController | null
  readonly containerRef: RefObject<HTMLDivElement | null>
  readonly version: number
  readonly visible: boolean
}

interface PillPos {
  readonly left: number
  readonly top: number
}

const PILL_EST_WIDTH = 176
const PILL_EST_HEIGHT = 56
const GAP_PX = 10
const EDGE_PAD_PX = 12

/**
 * Contextual floating quick-add pill (`[+ Child]` `[+ Sibling]`) anchored near the selected topic
 * in edit mode when not typing a title. Clamped inside the canvas bounds.
 */
export function QuickAddBar({ controller, containerRef, version, visible }: QuickAddBarProps) {
  const { t } = useMobileLocale()
  const [pos, setPos] = useState<PillPos | null>(null)

  const selectedIds =
    visible && controller && !controller.editingText && !controller.composing
      ? controller.selectedTopicIds()
      : []
  const topicId = selectedIds.length === 1 ? selectedIds[0]! : null
  const topic = topicId && controller ? controller.topic(topicId) : null

  useEffect(() => {
    if (!visible || !controller || !topicId || controller.editingText || controller.composing) {
      setPos(null)
      return
    }
    const container = containerRef.current
    if (!container) {
      setPos(null)
      return
    }
    let composing = false
    const measure = () => {
      if (composing || controller.editingText || controller.composing) return
      let topicEl: HTMLElement | null
      try {
        topicEl = controller.mind.findEle(topicId)
      } catch {
        topicEl = null
      }
      if (!topicEl) {
        setPos(null)
        return
      }
      const box = container.getBoundingClientRect()
      const rect = topicEl.getBoundingClientRect()
      if (box.width <= 0 || box.height <= 0 || (rect.width === 0 && rect.height === 0)) {
        // In jsdom or unmeasured frames, fall back to a centered bottom-above-bar anchor.
        setPos((prev) =>
          prev?.left === EDGE_PAD_PX && prev?.top === EDGE_PAD_PX
            ? prev
            : { left: EDGE_PAD_PX, top: EDGE_PAD_PX },
        )
        return
      }
      // Hide the pill when the selected topic has been panned or zoomed completely off-screen.
      if (
        rect.right <= box.left ||
        rect.left >= box.right ||
        rect.bottom <= box.top ||
        rect.top >= box.bottom
      ) {
        setPos((prev) => (prev === null ? prev : null))
        return
      }
      const centerX = rect.left - box.left + rect.width / 2
      const maxLeft = Math.max(EDGE_PAD_PX, box.width - PILL_EST_WIDTH - EDGE_PAD_PX)
      const left = Math.min(maxLeft, Math.max(EDGE_PAD_PX, centerX - PILL_EST_WIDTH / 2))
      const belowTop = rect.bottom - box.top + GAP_PX
      const fitsBelow = belowTop + PILL_EST_HEIGHT <= box.height - EDGE_PAD_PX
      const top = fitsBelow
        ? belowTop
        : Math.max(EDGE_PAD_PX, rect.top - box.top - PILL_EST_HEIGHT - GAP_PX)
      setPos((prev) => (prev?.left === left && prev?.top === top ? prev : { left, top }))
    }
    measure()
    const mind = controller.mind
    const bus = mind.bus
    const mapEl = mind.map
    const containerEl = mind.container
    const onCompositionStart = () => {
      composing = true
    }
    const onCompositionEnd = () => {
      composing = false
    }
    bus?.addListener('move', measure)
    bus?.addListener('scale', measure)
    bus?.addListener('linkDiv', measure)
    bus?.addListener('expandNode', measure)
    mapEl?.addEventListener('transitionend', measure)
    containerEl?.addEventListener('scroll', measure, { passive: true })
    containerEl?.addEventListener('compositionstart', onCompositionStart, true)
    containerEl?.addEventListener('compositionend', onCompositionEnd, true)
    window.addEventListener('resize', measure)
    let observer: MutationObserver | null = null
    if (typeof MutationObserver !== 'undefined' && mapEl) {
      observer = new MutationObserver(measure)
      observer.observe(mapEl, { attributes: true, attributeFilter: ['style'] })
    }
    return () => {
      bus?.removeListener('move', measure)
      bus?.removeListener('scale', measure)
      bus?.removeListener('linkDiv', measure)
      bus?.removeListener('expandNode', measure)
      mapEl?.removeEventListener('transitionend', measure)
      containerEl?.removeEventListener('scroll', measure)
      containerEl?.removeEventListener('compositionstart', onCompositionStart, true)
      containerEl?.removeEventListener('compositionend', onCompositionEnd, true)
      window.removeEventListener('resize', measure)
      observer?.disconnect()
    }
  }, [visible, controller, topicId, containerRef, version])

  if (!visible || !controller || !topic || !pos) return null

  return (
    <div
      className="mindmap-quick-add"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      role="toolbar"
      aria-label={t('mindmapAddChild')}
      data-testid="mindmap-quick-add"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className="mindmap-quick-add-btn"
        data-testid="mindmap-quick-child-btn"
        onClick={() => controller.addChild(topic.id)}
      >
        {t('mindmapQuickChild')}
      </button>
      {!topic.isRoot && (
        <button
          type="button"
          className="mindmap-quick-add-btn"
          data-testid="mindmap-quick-sibling-btn"
          onClick={() => controller.addSibling(topic.id)}
        >
          {t('mindmapQuickSibling')}
        </button>
      )}
    </div>
  )
}
