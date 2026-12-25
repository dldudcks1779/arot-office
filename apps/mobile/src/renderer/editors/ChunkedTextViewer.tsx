import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { MobileTextChunkSource } from '@genoffice/mobile-bridge/markdown'
import { isMobileCommandError } from '@genoffice/mobile-bridge/transport'
import { Button, useFloatingReporter, useFloatingSurface } from '../ds'
import { isVisuallyEmptyText } from './markdownLimits'
import { attachPinchZoom } from './pinchZoom'

const MD_ZOOM_MIN = 0.8
const MD_ZOOM_MAX = 2.4
const OVERSCAN_CHUNKS = 2
const MAX_CACHED_CHUNKS = 32
/** Keep total virtual scroll height below Chromium's ~16M px layout coordinate ceiling. */
const MAX_VIRTUAL_CANVAS_PX = 8_000_000

export interface ChunkedTextViewerProps {
  readonly source: MobileTextChunkSource
  readonly zoomScale?: number
  readonly displayFontFamily?: string
  readonly onZoomChange?: (next: number) => void
  readonly emptyText?: string
  readonly loadFailedText?: string
  readonly retryLabel?: string
}

interface VisibleWindow {
  readonly start: number
  readonly end: number
  readonly firstVisible: number
  readonly topOffset: number
}

/**
 * Formats a decoded chunk for block rendering inside a continuous surface: when a non-final chunk
 * ends with a single line break (because its boundary snapped cleanly to `\n`), strip that one
 * trailing `\n` since the block boundary itself supplies the line break.
 */
function formatChunkForDisplay(text: string, isLastChunk: boolean): string {
  if (!isLastChunk && text.endsWith('\n')) {
    const trimmed = text.slice(0, -1)
    return trimmed.length === 0 ? '\u200B' : trimmed
  }
  return text
}

/**
 * Virtualized read-only viewer for large Markdown and plain-text files.
 * Keeps only chunks near the viewport in the DOM and evicts distant chunks from memory so
 * multi-tens-of-megabytes files (and long single-line files) scroll smoothly with low PSS.
 */
export function ChunkedTextViewer({
  source,
  zoomScale = 1,
  displayFontFamily,
  onZoomChange,
  emptyText,
  loadFailedText,
  retryLabel,
}: ChunkedTextViewerProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLDivElement | null>(null)
  const sliceNodesRef = useRef<Map<number, HTMLElement>>(new Map())
  const zoomScaleRef = useRef(zoomScale)
  zoomScaleRef.current = zoomScale
  const onZoomChangeRef = useRef(onZoomChange)
  onZoomChangeRef.current = onZoomChange

  const floating = useFloatingReporter()
  useFloatingSurface(viewportRef, {}, true)

  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    return attachPinchZoom(el, {
      getScale: () => zoomScaleRef.current,
      min: MD_ZOOM_MIN,
      max: MD_ZOOM_MAX,
      onPreview: (next) => {
        zoomScaleRef.current = next
        onZoomChangeRef.current?.(next)
      },
      onCommit: (next) => {
        zoomScaleRef.current = next
        onZoomChangeRef.current?.(next)
      },
      onGestureStart: () => floating.zooming(true),
      onGestureEnd: () => floating.zooming(false),
    })
  }, [floating])

  const defaultHeight = useMemo(
    () =>
      Math.max(
        24,
        Math.min(2400, Math.floor(MAX_VIRTUAL_CANVAS_PX / Math.max(1, source.chunkCount))),
      ),
    [source.chunkCount],
  )

  const heightsRef = useRef<Map<number, number>>(new Map())
  const heightDeltaSumRef = useRef(0)
  const cacheRef = useRef<Map<number, string>>(new Map())
  const failedRef = useRef<Set<number>>(new Set())
  const inFlightRef = useRef<Set<number>>(new Set())
  const generationRef = useRef(0)
  const [cacheVersion, setCacheVersion] = useState(0)
  const [totalHeight, setTotalHeight] = useState(() => source.chunkCount * defaultHeight)
  const [windowState, setWindowState] = useState<VisibleWindow>(() => ({
    start: 0,
    end: Math.min(source.chunkCount - 1, OVERSCAN_CHUNKS + 2),
    firstVisible: 0,
    topOffset: 0,
  }))
  const windowRef = useRef(windowState)
  windowRef.current = windowState

  // Reset per-document caches whenever a different source opens, and invalidate on unmount.
  useEffect(() => {
    generationRef.current += 1
    heightsRef.current = new Map()
    heightDeltaSumRef.current = 0
    cacheRef.current = new Map()
    failedRef.current = new Set()
    inFlightRef.current = new Set()
    setTotalHeight(source.chunkCount * defaultHeight)
    const initial: VisibleWindow = {
      start: 0,
      end: Math.min(source.chunkCount - 1, OVERSCAN_CHUNKS + 2),
      firstVisible: 0,
      topOffset: 0,
    }
    windowRef.current = initial
    setWindowState(initial)
    setCacheVersion((v) => v + 1)
    if (viewportRef.current) viewportRef.current.scrollTop = 0
    return () => {
      generationRef.current += 1
    }
  }, [source, defaultHeight])

  // Clear measured heights when zoom or font changes so layout re-measures cleanly.
  useEffect(() => {
    heightsRef.current = new Map()
    heightDeltaSumRef.current = 0
    setTotalHeight(source.chunkCount * defaultHeight)
  }, [zoomScale, displayFontFamily, source.chunkCount, defaultHeight])

  const heightOf = useCallback(
    (idx: number) => heightsRef.current.get(idx) ?? defaultHeight,
    [defaultHeight],
  )

  const computeWindow = useCallback(
    (scrollTop: number, viewportHeight: number): VisibleWindow => {
      const count = source.chunkCount
      if (count <= 0) return { start: 0, end: -1, firstVisible: 0, topOffset: 0 }
      const targetTop = Math.max(0, scrollTop)
      const targetBottom = targetTop + Math.max(viewportHeight, 600)

      let y = 0
      let firstVisible = 0
      while (firstVisible < count - 1) {
        const h = heightOf(firstVisible)
        if (y + h > targetTop) break
        y += h
        firstVisible += 1
      }

      let lastVisible = firstVisible
      let bottomY = y + heightOf(firstVisible)
      while (lastVisible < count - 1 && bottomY < targetBottom) {
        lastVisible += 1
        bottomY += heightOf(lastVisible)
      }

      const start = Math.max(0, firstVisible - OVERSCAN_CHUNKS)
      const end = Math.min(count - 1, lastVisible + OVERSCAN_CHUNKS)

      let topOffset = y
      for (let i = firstVisible - 1; i >= start; i -= 1) {
        topOffset -= heightOf(i)
      }
      return { start, end, firstVisible, topOffset: Math.max(0, topOffset) }
    },
    [heightOf, source.chunkCount],
  )

  const syncWindow = useCallback(() => {
    const el = viewportRef.current
    const next = computeWindow(el?.scrollTop ?? 0, el?.clientHeight ?? 800)
    const prev = windowRef.current
    if (
      prev.start !== next.start ||
      prev.end !== next.end ||
      prev.firstVisible !== next.firstVisible ||
      Math.abs(prev.topOffset - next.topOffset) >= 1
    ) {
      windowRef.current = next
      setWindowState(next)
    }
  }, [computeWindow])

  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    let rafId = 0
    const onScroll = () => {
      if (rafId) return
      rafId = requestAnimationFrame(() => {
        rafId = 0
        syncWindow()
      })
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    syncWindow()
    return () => {
      el.removeEventListener('scroll', onScroll)
      if (rafId) cancelAnimationFrame(rafId)
    }
  }, [syncWindow])

  const loadChunk = useCallback(
    (idx: number) => {
      if (cacheRef.current.has(idx) || inFlightRef.current.has(idx)) return
      const gen = generationRef.current
      failedRef.current.delete(idx)
      inFlightRef.current.add(idx)

      const evictIfNeeded = () => {
        if (cacheRef.current.size <= MAX_CACHED_CHUNKS) return
        const cur = windowRef.current
        const center = (cur.start + cur.end) / 2
        const entries = [...cacheRef.current.keys()].sort(
          (a, b) => Math.abs(b - center) - Math.abs(a - center),
        )
        for (const key of entries) {
          if (cacheRef.current.size <= MAX_CACHED_CHUNKS) break
          if (key >= cur.start && key <= cur.end) continue
          cacheRef.current.delete(key)
        }
      }

      void source.readChunk(idx).then(
        (text) => {
          inFlightRef.current.delete(idx)
          if (generationRef.current !== gen) return
          failedRef.current.delete(idx)
          cacheRef.current.set(idx, text)
          evictIfNeeded()
          setCacheVersion((v) => v + 1)
        },
        (err) => {
          inFlightRef.current.delete(idx)
          if (generationRef.current !== gen) return
          failedRef.current.add(idx)
          console.error('[mobile markdown] failed to read text chunk', {
            idx,
            error: isMobileCommandError(err)
              ? `${err.code}/${err.messageKey}`
              : err instanceof Error
                ? err.name
                : typeof err,
          })
          setCacheVersion((v) => v + 1)
        },
      )
    },
    [source],
  )

  const retryChunk = useCallback(
    (idx: number) => {
      failedRef.current.delete(idx)
      setCacheVersion((v) => v + 1)
      loadChunk(idx)
    },
    [loadChunk],
  )

  // Fetch any missing chunks in the active window (skipping failed chunks until user retries).
  useEffect(() => {
    const { start, end } = windowState
    for (let idx = start; idx <= end; idx += 1) {
      if (failedRef.current.has(idx)) continue
      loadChunk(idx)
    }
  }, [windowState, loadChunk])

  // Measure rendered slices after each paint so totalHeight and chunk offsets reflect real text.
  // Anchor scrollTop when overscan slices above the first visible slice change height so jumping
  // to the middle or tail of a 40 MB file stays locked on the target chunk.
  useLayoutEffect(() => {
    let changed = false
    let aboveDelta = 0
    const firstVisible = windowRef.current.firstVisible
    for (const [idx, node] of sliceNodesRef.current.entries()) {
      if (!cacheRef.current.has(idx) && !failedRef.current.has(idx)) continue
      const measured = Math.max(24, Math.ceil(node.getBoundingClientRect().height))
      const prev = heightsRef.current.get(idx) ?? defaultHeight
      if (Math.abs(measured - prev) >= 1) {
        const delta = measured - prev
        heightsRef.current.set(idx, measured)
        heightDeltaSumRef.current += delta
        if (idx < firstVisible) aboveDelta += delta
        changed = true
      }
    }
    if (changed) {
      const nextTotal = Math.max(
        defaultHeight,
        source.chunkCount * defaultHeight + heightDeltaSumRef.current,
      )
      if (canvasRef.current) canvasRef.current.style.height = `${nextTotal}px`
      if (aboveDelta !== 0 && viewportRef.current && viewportRef.current.scrollTop > 0) {
        viewportRef.current.scrollTop = Math.max(0, viewportRef.current.scrollTop + aboveDelta)
      }
      setTotalHeight(nextTotal)
      syncWindow()
    }
  }, [cacheVersion, windowState, defaultHeight, source.chunkCount, syncWindow])

  const contentStyle = useMemo(
    () => ({
      fontSize: zoomScale === 1 ? undefined : `calc(var(--m-text-body) * ${zoomScale})`,
    }),
    [zoomScale],
  )
  const previewStyle = displayFontFamily
    ? { ...contentStyle, fontFamily: displayFontFamily }
    : contentStyle

  const visibleIndices = useMemo(() => {
    const out: number[] = []
    for (let i = windowState.start; i <= windowState.end; i += 1) out.push(i)
    return out
  }, [windowState.start, windowState.end])

  // Single-chunk visually empty check (only when the whole file is 1 chunk and loaded).
  const firstChunk = cacheRef.current.get(0)
  const showEmpty =
    emptyText !== undefined &&
    source.chunkCount === 1 &&
    firstChunk !== undefined &&
    isVisuallyEmptyText(firstChunk)

  return (
    <div
      ref={viewportRef}
      className="mobile-md-viewport"
      data-editor="markdown"
      data-mode="view"
      data-chunked="true"
      data-chunk-count={String(source.chunkCount)}
      data-encoding={source.encoding}
      data-zoom={String(zoomScale)}
      data-testid="chunked-text-viewport"
    >
      <article className="mobile-markdown-preview mobile-chunked-preview" style={previewStyle}>
        {showEmpty ? (
          <p className="mobile-md-empty" data-testid="markdown-empty">
            {emptyText}
          </p>
        ) : (
          <div className="mobile-plain-text-view mobile-chunked-surface" style={previewStyle}>
            <div
              ref={canvasRef}
              className="mobile-chunked-canvas"
              style={{ height: `${totalHeight}px` }}
            >
              <div
                className="mobile-chunked-window"
                style={{ transform: `translateY(${windowState.topOffset}px)` }}
              >
                {visibleIndices.map((idx) => {
                  const text = cacheRef.current.get(idx)
                  const failed = text === undefined && failedRef.current.has(idx)
                  if (failed) {
                    return (
                      <div
                        key={idx}
                        ref={(node) => {
                          if (node) sliceNodesRef.current.set(idx, node)
                          else sliceNodesRef.current.delete(idx)
                        }}
                        role="alert"
                        data-chunk-index={String(idx)}
                        data-loaded="false"
                        data-chunk-error="true"
                        className="mobile-chunked-error"
                      >
                        <span>{loadFailedText ?? 'Could not load this section.'}</span>
                        <Button
                          variant="secondary"
                          data-chunk-retry={String(idx)}
                          onClick={() => retryChunk(idx)}
                        >
                          {retryLabel ?? 'Retry'}
                        </Button>
                      </div>
                    )
                  }
                  const display =
                    text !== undefined
                      ? formatChunkForDisplay(text, idx === source.chunkCount - 1)
                      : '…'
                  return (
                    <div
                      key={idx}
                      ref={(node) => {
                        if (node) sliceNodesRef.current.set(idx, node)
                        else sliceNodesRef.current.delete(idx)
                      }}
                      data-chunk-index={String(idx)}
                      data-loaded={text !== undefined ? 'true' : 'false'}
                      className={
                        text !== undefined
                          ? 'mobile-chunked-slice'
                          : 'mobile-chunked-slice mobile-chunked-slice-placeholder'
                      }
                    >
                      {display}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )}
      </article>
    </div>
  )
}
