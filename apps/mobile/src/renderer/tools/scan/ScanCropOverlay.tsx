/**
 * Interactive 4-corner perspective re-crop overlay on the untouched original source image
 * (spec section 6.2).
 *
 * Displays four draggable handles over the original image, shows a magnified loupe above the
 * active corner while dragging, and supports keyboard nudging for accessibility.
 */
import type { ScanQuad } from '@genoffice/mobile-bridge/scan'
import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { Button } from '../../ds'
import { useMobileLocale, type MobileStringKey } from '../../i18n'

export type CropCornerKey = 'topLeft' | 'topRight' | 'bottomRight' | 'bottomLeft'

const CORNERS: readonly { readonly key: CropCornerKey; readonly labelKey: MobileStringKey }[] = [
  { key: 'topLeft', labelKey: 'scanCropCornerTopLeft' },
  { key: 'topRight', labelKey: 'scanCropCornerTopRight' },
  { key: 'bottomRight', labelKey: 'scanCropCornerBottomRight' },
  { key: 'bottomLeft', labelKey: 'scanCropCornerBottomLeft' },
]

export const FULL_FRAME_QUAD: ScanQuad = {
  topLeft: { x: 0, y: 0 },
  topRight: { x: 1, y: 0 },
  bottomRight: { x: 1, y: 1 },
  bottomLeft: { x: 0, y: 1 },
}

const MIN_QUAD_AREA = 0.01
/** Matches `scan-engine`'s `validate_quad` double-signed-area and edge cross-product thresholds. */
const MIN_QUAD_AREA2 = 1e-5
const STRICT_CONVEX_CROSS_EPS = 1e-7

function roundCoord(v: number): number {
  return Math.round(Math.max(0, Math.min(1, v)) * 10000) / 10000
}

function quadArea(q: ScanQuad): number {
  const pts = [q.topLeft, q.topRight, q.bottomRight, q.bottomLeft]
  let sum = 0
  for (let i = 0; i < 4; i++) {
    const a = pts[i]!
    const b = pts[(i + 1) % 4]!
    sum += a.x * b.y - b.x * a.y
  }
  return Math.abs(sum) / 2
}

/**
 * Mirrors `scan-engine/src/geometry.rs::validate_quad`:
 * finite corners in [0, 1], non-degenerate area (`|area2| >= 1e-5`), and strict convexity
 * (all four consecutive edge cross products share the same non-zero sign outside `±1e-7`).
 */
export function isStrictlyConvexQuad(q: ScanQuad): boolean {
  const pts = [q.topLeft, q.topRight, q.bottomRight, q.bottomLeft]
  for (const p of pts) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return false
    if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return false
  }
  let area2 = 0
  for (let i = 0; i < 4; i++) {
    const a = pts[i]!
    const b = pts[(i + 1) % 4]!
    area2 += a.x * b.y - b.x * a.y
  }
  if (Math.abs(area2) < MIN_QUAD_AREA2) return false

  let allPos = true
  let allNeg = true
  for (let i = 0; i < 4; i++) {
    const p0 = pts[i]!
    const p1 = pts[(i + 1) % 4]!
    const p2 = pts[(i + 2) % 4]!
    const cross = (p1.x - p0.x) * (p2.y - p1.y) - (p1.y - p0.y) * (p2.x - p1.x)
    if (!(cross > STRICT_CONVEX_CROSS_EPS)) allPos = false
    if (!(cross < -STRICT_CONVEX_CROSS_EPS)) allNeg = false
  }
  return allPos || allNeg
}

/**
 * Updates one corner of `quad`, clamping coordinates into [0, 1] and enforcing the same strict
 * convexity and non-degeneracy checks as `scan-engine`'s `validate_quad` (keeping the dragged
 * corner at its last valid position when a candidate is concave, collinear, self-intersecting,
 * or below the minimum interactive handle gap/area).
 */
export function clampQuadPoint(
  quad: ScanQuad,
  corner: CropCornerKey,
  rawX: number,
  rawY: number,
): ScanQuad {
  if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return quad
  const x = roundCoord(rawX)
  const y = roundCoord(rawY)
  const candidate: ScanQuad = {
    ...quad,
    [corner]: { x, y },
  }
  const minGap = 0.05
  const validOrder =
    candidate.topLeft.x + minGap <= candidate.topRight.x &&
    candidate.bottomLeft.x + minGap <= candidate.bottomRight.x &&
    candidate.topLeft.y + minGap <= candidate.bottomLeft.y &&
    candidate.topRight.y + minGap <= candidate.bottomRight.y
  if (!validOrder || quadArea(candidate) < MIN_QUAD_AREA || !isStrictlyConvexQuad(candidate)) {
    return quad
  }
  return candidate
}

export interface ScanCropOverlayProps {
  readonly imageUrl: string
  readonly imageWidth: number
  readonly imageHeight: number
  readonly initialQuad: ScanQuad
  readonly disabled?: boolean
  readonly onApply: (quad: ScanQuad) => void
  readonly onCancel: () => void
}

export function ScanCropOverlay({
  imageUrl,
  imageWidth,
  imageHeight,
  initialQuad,
  disabled = false,
  onApply,
  onCancel,
}: ScanCropOverlayProps) {
  const { t } = useMobileLocale()
  const stageRef = useRef<HTMLDivElement | null>(null)
  const [quad, setQuad] = useState<ScanQuad>(initialQuad)
  const [activeCorner, setActiveCorner] = useState<CropCornerKey | null>(null)

  const updateFromClient = (corner: CropCornerKey, clientX: number, clientY: number) => {
    const stage = stageRef.current
    if (!stage) return
    const rect = stage.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const nx = (clientX - rect.left) / rect.width
    const ny = (clientY - rect.top) / rect.height
    setQuad((prev) => clampQuadPoint(prev, corner, nx, ny))
  }

  const handlePointerDown = (corner: CropCornerKey, e: PointerEvent<HTMLButtonElement>) => {
    if (disabled) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    setActiveCorner(corner)
  }

  const handlePointerMove = (corner: CropCornerKey, e: PointerEvent<HTMLButtonElement>) => {
    if (disabled || activeCorner !== corner) return
    e.preventDefault()
    updateFromClient(corner, e.clientX, e.clientY)
  }

  const handlePointerUp = (corner: CropCornerKey, e: PointerEvent<HTMLButtonElement>) => {
    if (activeCorner === corner) {
      e.currentTarget.releasePointerCapture?.(e.pointerId)
      setActiveCorner(null)
    }
  }

  const handleKeyDown = (corner: CropCornerKey, e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    const step = e.shiftKey ? 0.05 : 0.01
    let dx = 0
    let dy = 0
    if (e.key === 'ArrowLeft') dx = -step
    else if (e.key === 'ArrowRight') dx = step
    else if (e.key === 'ArrowUp') dy = -step
    else if (e.key === 'ArrowDown') dy = step
    else return
    e.preventDefault()
    setQuad((prev) => {
      const cur = prev[corner]
      return clampQuadPoint(prev, corner, cur.x + dx, cur.y + dy)
    })
  }

  const polyPoints = [
    `${quad.topLeft.x * 100},${quad.topLeft.y * 100}`,
    `${quad.topRight.x * 100},${quad.topRight.y * 100}`,
    `${quad.bottomRight.x * 100},${quad.bottomRight.y * 100}`,
    `${quad.bottomLeft.x * 100},${quad.bottomLeft.y * 100}`,
  ].join(' ')

  const activePoint = activeCorner ? quad[activeCorner] : null
  const aspectStyle: CSSProperties =
    imageWidth > 0 && imageHeight > 0 ? { aspectRatio: `${imageWidth} / ${imageHeight}` } : {}

  // Place the loupe in the upper corner opposite the active handle so the finger never blocks it.
  const loupeSideClass =
    activePoint && activePoint.x < 0.5 ? 'scan-crop-loupe-right' : 'scan-crop-loupe-left'

  return (
    <div className="scan-crop-workspace" data-testid="scan-crop-overlay">
      <div className="scan-crop-stage-wrap">
        <div ref={stageRef} className="scan-crop-stage" style={aspectStyle}>
          <img
            src={imageUrl}
            alt=""
            className="scan-crop-source-img"
            draggable={false}
            data-testid="scan-crop-source-img"
          />
          <svg
            className="scan-crop-svg"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <polygon className="scan-crop-polygon" points={polyPoints} />
          </svg>

          {CORNERS.map(({ key, labelKey }) => {
            const pt = quad[key]
            const isDragging = activeCorner === key
            return (
              <button
                key={key}
                type="button"
                className="scan-crop-handle"
                aria-label={t(labelKey)}
                aria-pressed={isDragging}
                disabled={disabled}
                style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%` }}
                data-testid={`scan-crop-handle-${key}`}
                onPointerDown={(e) => handlePointerDown(key, e)}
                onPointerMove={(e) => handlePointerMove(key, e)}
                onPointerUp={(e) => handlePointerUp(key, e)}
                onPointerCancel={(e) => handlePointerUp(key, e)}
                onKeyDown={(e) => handleKeyDown(key, e)}
              >
                <span className="scan-crop-handle-dot" aria-hidden="true" />
              </button>
            )
          })}

          {activePoint && (
            <div
              className={`scan-crop-loupe ${loupeSideClass}`}
              aria-hidden="true"
              data-testid="scan-crop-loupe"
            >
              <div
                className="scan-crop-loupe-img"
                style={{
                  backgroundImage: `url("${imageUrl}")`,
                  backgroundPosition: `${activePoint.x * 100}% ${activePoint.y * 100}%`,
                }}
              />
              <span className="scan-crop-loupe-crosshair" />
            </div>
          )}
        </div>
      </div>

      <div className="scan-crop-actions">
        <Button
          variant="secondary"
          disabled={disabled}
          onClick={onCancel}
          data-testid="scan-crop-cancel"
        >
          {t('scanNoticeCancel')}
        </Button>
        <Button
          variant="primary"
          disabled={disabled}
          onClick={() => onApply(quad)}
          data-testid="scan-crop-apply"
        >
          {t('scanCropApply')}
        </Button>
      </div>
    </div>
  )
}
