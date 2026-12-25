/**
 * Interactive spread split-line adjustment overlay over the untouched original source image
 * (spec section 6.2).
 *
 * Renders the vertical/tilted spine split line with top, center, and bottom draggable handles
 * (48px touch targets + keyboard nudging), clamping coordinates strictly inside (0, 1).
 */
import type { ScanSplitLine } from '@genoffice/mobile-bridge/scan'
import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { Button } from '../../ds'
import { useMobileLocale } from '../../i18n'

export type SplitHandleKey = 'top' | 'center' | 'bottom'

export const DEFAULT_SPLIT_LINE: ScanSplitLine = {
  topX: 0.5,
  bottomX: 0.5,
}

const MIN_SPLIT_X = 0.1
const MAX_SPLIT_X = 0.9

function clampSplitCoord(raw: number): number {
  if (!Number.isFinite(raw)) return 0.5
  const clamped = Math.max(MIN_SPLIT_X, Math.min(MAX_SPLIT_X, raw))
  return Math.round(clamped * 10000) / 10000
}

/** Clamps both endpoints of a split line strictly within `[0.1, 0.9]` inside `(0, 1)`. */
export function clampSplitLine(line: ScanSplitLine): ScanSplitLine {
  return {
    topX: clampSplitCoord(line.topX),
    bottomX: clampSplitCoord(line.bottomX),
  }
}

function shiftSplitLine(line: ScanSplitLine, deltaX: number): ScanSplitLine {
  const minDelta = Math.max(MIN_SPLIT_X - line.topX, MIN_SPLIT_X - line.bottomX)
  const maxDelta = Math.min(MAX_SPLIT_X - line.topX, MAX_SPLIT_X - line.bottomX)
  const clampedDelta = Math.max(minDelta, Math.min(maxDelta, deltaX))
  return clampSplitLine({
    topX: line.topX + clampedDelta,
    bottomX: line.bottomX + clampedDelta,
  })
}

export interface ScanSplitLineOverlayProps {
  readonly imageUrl: string
  readonly imageWidth: number
  readonly imageHeight: number
  readonly initialSplit: ScanSplitLine | null | undefined
  readonly disabled?: boolean
  readonly onApply: (split: ScanSplitLine) => void
  readonly onCancel: () => void
}

export function ScanSplitLineOverlay({
  imageUrl,
  imageWidth,
  imageHeight,
  initialSplit,
  disabled = false,
  onApply,
  onCancel,
}: ScanSplitLineOverlayProps) {
  const { t } = useMobileLocale()
  const stageRef = useRef<HTMLDivElement | null>(null)
  const dragOriginRef = useRef<{
    readonly startNx: number
    readonly startLine: ScanSplitLine
  } | null>(null)
  const [split, setSplit] = useState<ScanSplitLine>(() =>
    initialSplit ? clampSplitLine(initialSplit) : DEFAULT_SPLIT_LINE,
  )
  const [activeHandle, setActiveHandle] = useState<SplitHandleKey | null>(null)

  const normalizedXFromClient = (clientX: number): number | null => {
    const stage = stageRef.current
    if (!stage) return null
    const rect = stage.getBoundingClientRect()
    if (rect.width <= 0) return null
    return (clientX - rect.left) / rect.width
  }

  const handlePointerDown = (handle: SplitHandleKey, e: PointerEvent<HTMLButtonElement>) => {
    if (disabled) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const nx = normalizedXFromClient(e.clientX)
    if (nx !== null) {
      dragOriginRef.current = { startNx: nx, startLine: split }
    }
    setActiveHandle(handle)
  }

  const handlePointerMove = (handle: SplitHandleKey, e: PointerEvent<HTMLButtonElement>) => {
    if (disabled || activeHandle !== handle) return
    e.preventDefault()
    const nx = normalizedXFromClient(e.clientX)
    if (nx === null) return
    if (handle === 'top') {
      setSplit((prev) => clampSplitLine({ topX: nx, bottomX: prev.bottomX }))
    } else if (handle === 'bottom') {
      setSplit((prev) => clampSplitLine({ topX: prev.topX, bottomX: nx }))
    } else if (dragOriginRef.current) {
      const delta = nx - dragOriginRef.current.startNx
      setSplit(shiftSplitLine(dragOriginRef.current.startLine, delta))
    }
  }

  const handlePointerUp = (handle: SplitHandleKey, e: PointerEvent<HTMLButtonElement>) => {
    if (activeHandle === handle) {
      e.currentTarget.releasePointerCapture?.(e.pointerId)
      dragOriginRef.current = null
      setActiveHandle(null)
    }
  }

  const handleKeyDown = (handle: SplitHandleKey, e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    const step = e.shiftKey ? 0.05 : 0.01
    let delta = 0
    if (e.key === 'ArrowLeft') delta = -step
    else if (e.key === 'ArrowRight') delta = step
    else return
    e.preventDefault()
    setSplit((prev) => {
      if (handle === 'top') {
        return clampSplitLine({ topX: prev.topX + delta, bottomX: prev.bottomX })
      }
      if (handle === 'bottom') {
        return clampSplitLine({ topX: prev.topX, bottomX: prev.bottomX + delta })
      }
      return shiftSplitLine(prev, delta)
    })
  }

  const centerX = (split.topX + split.bottomX) / 2
  const aspectStyle: CSSProperties =
    imageWidth > 0 && imageHeight > 0 ? { aspectRatio: `${imageWidth} / ${imageHeight}` } : {}
  const isCentered = Math.abs(split.topX - 0.5) < 0.001 && Math.abs(split.bottomX - 0.5) < 0.001

  return (
    <div className="scan-split-workspace" data-testid="scan-split-overlay">
      <div className="scan-split-stage-wrap">
        <div ref={stageRef} className="scan-split-stage" style={aspectStyle}>
          <img
            src={imageUrl}
            alt=""
            className="scan-split-source-img"
            draggable={false}
            data-testid="scan-split-source-img"
          />
          <svg
            className="scan-split-svg"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <line
              className="scan-split-line"
              x1={split.topX * 100}
              y1={0}
              x2={split.bottomX * 100}
              y2={100}
            />
          </svg>

          <button
            type="button"
            className="scan-split-handle"
            aria-label={t('scanBookSplitHandleTop')}
            aria-pressed={activeHandle === 'top'}
            disabled={disabled}
            style={{ left: `${split.topX * 100}%`, top: '0%' }}
            data-testid="scan-split-handle-top"
            onPointerDown={(e) => handlePointerDown('top', e)}
            onPointerMove={(e) => handlePointerMove('top', e)}
            onPointerUp={(e) => handlePointerUp('top', e)}
            onPointerCancel={(e) => handlePointerUp('top', e)}
            onKeyDown={(e) => handleKeyDown('top', e)}
          >
            <span className="scan-split-handle-dot" aria-hidden="true" />
          </button>

          <button
            type="button"
            className="scan-split-handle"
            aria-label={t('scanBookSplitHandleCenter')}
            aria-pressed={activeHandle === 'center'}
            disabled={disabled}
            style={{ left: `${centerX * 100}%`, top: '50%' }}
            data-testid="scan-split-handle-center"
            onPointerDown={(e) => handlePointerDown('center', e)}
            onPointerMove={(e) => handlePointerMove('center', e)}
            onPointerUp={(e) => handlePointerUp('center', e)}
            onPointerCancel={(e) => handlePointerUp('center', e)}
            onKeyDown={(e) => handleKeyDown('center', e)}
          >
            <span className="scan-split-handle-center-bar" aria-hidden="true" />
          </button>

          <button
            type="button"
            className="scan-split-handle"
            aria-label={t('scanBookSplitHandleBottom')}
            aria-pressed={activeHandle === 'bottom'}
            disabled={disabled}
            style={{ left: `${split.bottomX * 100}%`, top: '100%' }}
            data-testid="scan-split-handle-bottom"
            onPointerDown={(e) => handlePointerDown('bottom', e)}
            onPointerMove={(e) => handlePointerMove('bottom', e)}
            onPointerUp={(e) => handlePointerUp('bottom', e)}
            onPointerCancel={(e) => handlePointerUp('bottom', e)}
            onKeyDown={(e) => handleKeyDown('bottom', e)}
          >
            <span className="scan-split-handle-dot" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="scan-split-actions">
        <Button
          variant="ghost"
          disabled={disabled || isCentered}
          onClick={() => setSplit(DEFAULT_SPLIT_LINE)}
          data-testid="scan-split-reset"
        >
          {t('scanBookSplitReset')}
        </Button>
        <div className="scan-split-actions-right">
          <Button
            variant="secondary"
            disabled={disabled}
            onClick={onCancel}
            data-testid="scan-split-cancel"
          >
            {t('scanNoticeCancel')}
          </Button>
          <Button
            variant="primary"
            disabled={disabled}
            onClick={() => onApply(clampSplitLine(split))}
            data-testid="scan-split-apply"
          >
            {t('scanBookSplitApply')}
          </Button>
        </div>
      </div>
    </div>
  )
}
