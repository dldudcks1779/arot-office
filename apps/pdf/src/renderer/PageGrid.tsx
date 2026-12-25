import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, MouseEvent, ReactElement, ReactNode, RefObject } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { Lang } from '@genoffice/i18n'
import { createZoomWheelClassifier } from '@genoffice/ui'
import { Icon } from './icons'
import { useVisibleSet } from './PdfPage'
import { PdfThumb } from './PdfThumb'
import { pageTargets } from './page-selection'
import { useDragEdgeScroll } from './thumb-drag-scroll'
import type { PageSize } from './view-config'
import {
  PAGE_GRID_SIZE_MAX,
  PAGE_GRID_SIZE_MIN,
  clampPageGridSize,
  pageGridBoxWidth,
  pageGridColumns,
  pageGridContentWidth,
  pageGridDropSide,
  pageGridNextIndex,
  pageGridTrackWidth,
  savePageGridSize,
  stepPageGridSize,
} from './page-grid-layout'
import { pageGridText } from './i18n/strings-page-grid'
import './page-grid.css'

export const IconPageGrid = (): ReactElement => (
  <Icon>
    <rect x="4.5" y="4.5" width="6.5" height="6.5" rx="1" />
    <rect x="13" y="4.5" width="6.5" height="6.5" rx="1" />
    <rect x="4.5" y="13" width="6.5" height="6.5" rx="1" />
    <rect x="13" y="13" width="6.5" height="6.5" rx="1" />
  </Icon>
)

export interface PageGridProps {
  gridRef: RefObject<HTMLDivElement | null>
  doc: PDFDocumentProxy
  lang: Lang
  visList: readonly number[]
  currentPage: number
  pickedPages: readonly number[]
  readOnly: boolean
  nightMode: boolean
  tileSize: number
  onTileSizeChange: (next: number) => void
  isBlankPage: (origIdx: number) => boolean
  dispSize: (origIdx: number) => PageSize
  rotDelta: (origIdx: number) => number
  renderPageOverlay?: (origIdx: number, contentW: number) => ReactNode
  dragFrom: number | null
  dragOver: number | null
  onDragFromChange: (v: number | null) => void
  onDragOverChange: (v: number | null) => void
  onDropPages: (from: number, to: number) => void
  onSelectTile: (origIdx: number, visIdx: number, mods: { shift: boolean; toggle: boolean }) => void
  onOpenPage: (pageNo: number) => void
  onClose: () => void
  onTileContextMenu: (e: MouseEvent, origIdx: number) => void
  onGapContextMenu: (e: MouseEvent, afterOrigIdx: number | null) => void
}

/**
 * Full-viewport multi-column page overview. Only tiles intersecting the
 * scrollable viewport (plus a small 200px vertical margin) hold live PDF.js
 * canvases; offscreen tiles release their pixel buffers via PdfThumb.
 */
export function PageGrid({
  gridRef,
  doc,
  lang,
  visList,
  currentPage,
  pickedPages,
  readOnly,
  nightMode,
  tileSize,
  onTileSizeChange,
  isBlankPage,
  dispSize,
  rotDelta,
  renderPageOverlay,
  dragFrom,
  dragOver,
  onDragFromChange,
  onDragOverChange,
  onDropPages,
  onSelectTile,
  onOpenPage,
  onClose,
  onTileContextMenu,
  onGapContextMenu,
}: PageGridProps): ReactElement {
  const scrollAreaRef = useRef<HTMLDivElement>(null)
  const tileSizeRef = useRef(tileSize)
  tileSizeRef.current = tileSize
  const draggingSliderRef = useRef(false)
  const [committedTileSize, setCommittedTileSize] = useState(() => clampPageGridSize(tileSize))
  const wheelClassifierRef = useRef<ReturnType<typeof createZoomWheelClassifier> | null>(null)

  const { visible: visibleTiles, setItemRef: setTileRef } = useVisibleSet(
    scrollAreaRef,
    visList.length,
    '200px 0px',
    true,
  )

  const dragScroll = useDragEdgeScroll(scrollAreaRef, '.pdf-grid-toolbar')

  // Debounce canvas re-rastering on wheel/button/keyboard size changes so rapid resizing
  // CSS-scales smoothly and only rasters visible tiles once movement settles.
  useEffect(() => {
    if (draggingSliderRef.current) return
    const clamped = clampPageGridSize(tileSize)
    if (clamped === committedTileSize) return
    const timer = window.setTimeout(() => {
      setCommittedTileSize(clamped)
      savePageGridSize(clamped)
    }, 150)
    return () => window.clearTimeout(timer)
  }, [tileSize, committedTileSize])

  const commitSliderSize = () => {
    draggingSliderRef.current = false
    const clamped = clampPageGridSize(tileSizeRef.current)
    setCommittedTileSize(clamped)
    savePageGridSize(clamped)
  }

  // Bring the current page into view and focus it once when the grid opens so
  // Enter, arrow keys, Delete and Ctrl+C/X/V work immediately.
  const initialPageRef = useRef(currentPage)
  const initialCountRef = useRef(visList.length)
  useEffect(() => {
    const idx = Math.min(
      Math.max(0, initialPageRef.current - 1),
      Math.max(0, initialCountRef.current - 1),
    )
    const tile = scrollAreaRef.current?.querySelector<HTMLElement>(`[data-idx="${idx}"]`)
    if (!tile) return
    tile.scrollIntoView({ block: 'center' })
    tile.focus({ preventScroll: true })
  }, [])

  // Ctrl/Cmd + wheel (and trackpad pinch) adjusts grid tile size
  useEffect(() => {
    const el = scrollAreaRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      wheelClassifierRef.current ??= createZoomWheelClassifier()
      const intent = wheelClassifierRef.current.feed(e, e.timeStamp)
      if (!intent) return
      const next = stepPageGridSize(tileSizeRef.current, intent === 'zoom-in' ? 1 : -1)
      if (next !== tileSizeRef.current) onTileSizeChange(next)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [onTileSizeChange])

  const draggedOrigIndices =
    dragFrom !== null && visList[dragFrom] !== undefined
      ? pageTargets(pickedPages, visList[dragFrom]!)
      : []

  const trackW = pageGridTrackWidth(tileSize)
  const listStyle = { '--grid-track-w': `${trackW}px` } as CSSProperties

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null
    if (target && (target.tagName === 'INPUT' || target.tagName === 'BUTTON')) return
    if (e.ctrlKey || e.metaKey || e.altKey) return

    const focusedTile = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(
      '.pdf-grid-item',
    )
    const focusedIdx =
      focusedTile && scrollAreaRef.current?.contains(focusedTile)
        ? Number(focusedTile.dataset.idx)
        : currentPage - 1

    if (e.key === 'Enter') {
      if (visList.length === 0) return
      e.preventDefault()
      const pageNo = Math.min(Math.max(1, focusedIdx + 1), visList.length)
      onOpenPage(pageNo)
      return
    }

    const scrollEl = scrollAreaRef.current
    if (!scrollEl) return
    const cols = pageGridColumns(scrollEl.clientWidth, tileSize)
    const nextIdx = pageGridNextIndex(focusedIdx, visList.length, cols, e.key)
    if (nextIdx === null) return
    e.preventDefault()
    const origIdx = visList[nextIdx]
    if (origIdx === undefined) return
    onSelectTile(origIdx, nextIdx, { shift: e.shiftKey, toggle: false })
    const nextTile = scrollEl.querySelector<HTMLElement>(`[data-idx="${nextIdx}"]`)
    nextTile?.focus({ preventScroll: true })
    nextTile?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <div
      ref={gridRef}
      className={`pdf-grid${nightMode ? ' pdf-night' : ''}`}
      role="region"
      aria-label={pageGridText(lang, 'pageGrid')}
      onKeyDown={handleKeyDown}
    >
      <div className="pdf-grid-toolbar">
        <div className="pdf-grid-toolbar-left">
          <span className="pdf-grid-title">{pageGridText(lang, 'pageGrid')}</span>
          <span className="pdf-grid-meta">
            {pageGridText(lang, 'pageGridCount', { total: visList.length })}
          </span>
          {pickedPages.length > 1 && (
            <span className="pdf-grid-sel-badge">
              {pageGridText(lang, 'pageGridSelected', { count: pickedPages.length })}
            </span>
          )}
        </div>
        <div className="pdf-grid-toolbar-right">
          <div className="pdf-grid-size-controls">
            <button
              type="button"
              className="pdf-grid-size-btn"
              disabled={tileSize <= PAGE_GRID_SIZE_MIN}
              aria-label={pageGridText(lang, 'pageGridSmaller')}
              data-tip={pageGridText(lang, 'pageGridSmaller')}
              onClick={() => onTileSizeChange(stepPageGridSize(tileSize, -1))}
            >
              −
            </button>
            <input
              className="pdf-grid-size-slider"
              type="range"
              min={PAGE_GRID_SIZE_MIN}
              max={PAGE_GRID_SIZE_MAX}
              step={10}
              value={clampPageGridSize(tileSize)}
              aria-label={pageGridText(lang, 'pageGridSizeLabel')}
              onPointerDown={() => {
                draggingSliderRef.current = true
              }}
              onPointerUp={commitSliderSize}
              onPointerCancel={commitSliderSize}
              onBlur={commitSliderSize}
              onChange={(e) => onTileSizeChange(clampPageGridSize(Number(e.target.value)))}
            />
            <button
              type="button"
              className="pdf-grid-size-btn"
              disabled={tileSize >= PAGE_GRID_SIZE_MAX}
              aria-label={pageGridText(lang, 'pageGridLarger')}
              data-tip={pageGridText(lang, 'pageGridLarger')}
              onClick={() => onTileSizeChange(stepPageGridSize(tileSize, 1))}
            >
              +
            </button>
          </div>
          <button
            type="button"
            className="pdf-grid-close-btn"
            aria-label={pageGridText(lang, 'pageGridClose')}
            data-tip={pageGridText(lang, 'pageGridClose')}
            onClick={onClose}
          >
            {pageGridText(lang, 'pageGridClose')}
          </button>
        </div>
      </div>

      <div
        ref={scrollAreaRef}
        className="pdf-grid-scroll"
        onDragEnter={(e) => {
          if (dragFrom !== null) dragScroll.track(e.clientY)
        }}
        onDragOver={(e) => {
          if (dragFrom !== null) dragScroll.track(e.clientY)
        }}
        onDragLeave={(e) => dragScroll.leave(e.clientX, e.clientY)}
        onDrop={dragScroll.stop}
        onDragEnd={dragScroll.stop}
        onContextMenu={(e) => {
          if (readOnly) return
          const target = e.target as HTMLElement | null
          if (target?.closest('.pdf-grid-item')) return
          e.preventDefault()
          let after = -1
          for (const el of e.currentTarget.querySelectorAll<HTMLElement>('.pdf-grid-item')) {
            const r = el.getBoundingClientRect()
            if (r.bottom < e.clientY || (r.top <= e.clientY && r.left < e.clientX)) {
              after = Number(el.dataset.idx)
            }
          }
          onGapContextMenu(e, visList[after] ?? null)
        }}
      >
        <div className="pdf-grid-list" style={listStyle}>
          {visList.map((origIdx, v) => {
            const size = dispSize(origIdx)
            const boxW = pageGridBoxWidth(tileSize, size.width, size.height)
            const contentW = pageGridContentWidth(boxW)
            const rasterBoxW = pageGridBoxWidth(committedTileSize, size.width, size.height)
            const rasterW = pageGridContentWidth(rasterBoxW)
            const isActive = currentPage === v + 1
            const isSelected = pickedPages.includes(origIdx)
            const dropSide =
              dragOver === v ? pageGridDropSide(dragFrom, v, draggedOrigIndices, origIdx) : null
            const isVisible = visibleTiles.has(v)

            return (
              <div
                key={origIdx}
                ref={setTileRef(v)}
                data-idx={v}
                data-page={origIdx}
                tabIndex={isActive ? 0 : -1}
                role="button"
                aria-label={pageGridText(lang, 'pageGridPageLabel', { page: v + 1 })}
                aria-current={isActive ? 'page' : undefined}
                aria-pressed={isSelected || isActive}
                className={`pdf-grid-item${isActive ? ' pdf-grid-item-active' : ''}${
                  isSelected ? ' pdf-grid-item-selected' : ''
                }${dropSide === 'before' ? ' pdf-grid-item-dropbefore' : ''}${
                  dropSide === 'after' ? ' pdf-grid-item-dropafter' : ''
                }`}
                draggable={!readOnly}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move'
                  onDragFromChange(v)
                }}
                onDragOver={(e) => {
                  if (dragFrom === null) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  onDragOverChange(v)
                }}
                onDragLeave={(e) => {
                  if (e.relatedTarget && e.currentTarget.contains(e.relatedTarget as Node)) return
                  if (dragOver === v) onDragOverChange(null)
                }}
                onDrop={(e) => {
                  if (dragFrom === null) return
                  e.preventDefault()
                  dragScroll.stop()
                  onDropPages(dragFrom, v)
                  onDragFromChange(null)
                  onDragOverChange(null)
                }}
                onDragEnd={() => {
                  dragScroll.stop()
                  onDragFromChange(null)
                  onDragOverChange(null)
                }}
                onClick={(e) => {
                  onSelectTile(origIdx, v, {
                    shift: e.shiftKey,
                    toggle: e.ctrlKey || e.metaKey,
                  })
                  e.currentTarget.focus({ preventScroll: true })
                }}
                onDoubleClick={(e) => {
                  if (e.shiftKey || e.ctrlKey || e.metaKey) return
                  onOpenPage(v + 1)
                }}
                onContextMenu={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  onTileContextMenu(e, origIdx)
                }}
              >
                <div
                  className="pdf-grid-box"
                  style={{
                    width: boxW,
                    aspectRatio: `${size.width} / ${size.height}`,
                  }}
                >
                  {!isBlankPage(origIdx) && (
                    <PdfThumb
                      doc={doc}
                      pageNo={origIdx + 1}
                      rotationDelta={rotDelta(origIdx)}
                      visible={isVisible}
                      rasterW={rasterW}
                      nightMode={nightMode}
                    />
                  )}
                  {isVisible && renderPageOverlay?.(origIdx, contentW)}
                </div>
                <span className="pdf-grid-item-no">{v + 1}</span>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
