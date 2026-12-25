/**
 * Reliable trackpad and mouse-wheel scrolling for Univer's mobile sheet grid.
 *
 * Univer's `SheetsScrollRenderController._wheelEventListener` has two desktop-only
 * assumptions that break on iPadOS / mobile:
 * - it ignores `WheelEvent.deltaMode` (`DOM_DELTA_LINE` / `DOM_DELTA_PAGE`);
 * - it drops every wheel event whenever `FOCUSING_SHEET` is false (for example
 *   when `disableAutoFocus: true` is active or focus moved out of the canvas).
 *
 * This capture-phase listener intercepts non-zoom wheel events targeting the sheet
 * canvas, normalizes deltas to CSS pixels, applies Univer's cross-axis lock and
 * zoom scaling, and dispatches `SetScrollRelativeCommand` so both the viewport and
 * `floatingReports` stay in sync.
 */
import { ICommandService, IUniverInstanceService, UniverInstanceType } from '@univerjs/core'
import { IRenderManagerService } from '@univerjs/engine-render'
import { SetScrollRelativeCommand } from '@univerjs/sheets-ui'
import type { UniverRuntime } from '../../../../../../sheets/src/renderer/univer-state'
import { normalizeWheelDelta } from '../../wheelScroll'

/** Matches Univer's `SheetsScrollRenderController` cross-axis lock ratio. */
const WHEEL_CROSS_AXIS_LOCK_RATIO = 2

function isSheetCanvasTarget(target: EventTarget | null): target is HTMLCanvasElement {
  return target instanceof HTMLCanvasElement
}

export function computeSheetWheelOffset(
  event: {
    readonly deltaX: number
    readonly deltaY: number
    readonly deltaMode?: number
    readonly shiftKey?: boolean
  },
  scale: { readonly scaleX: number; readonly scaleY: number },
  viewport?: { readonly width?: number; readonly height?: number },
): { readonly offsetX: number; readonly offsetY: number } {
  const { dx, dy } = normalizeWheelDelta(event, viewport)
  const scaleX = Math.abs(scale.scaleX) || 1
  const scaleY = Math.abs(scale.scaleY) || 1

  if (event.shiftKey) {
    const primary = dy !== 0 ? dy : dx
    return { offsetX: primary / scaleX, offsetY: 0 }
  }

  let offsetX = dx / scaleX
  let offsetY = dy / scaleY
  const absX = Math.abs(offsetX)
  const absY = Math.abs(offsetY)
  if (absY >= absX * WHEEL_CROSS_AXIS_LOCK_RATIO) {
    offsetX = 0
  } else if (absX >= absY * WHEEL_CROSS_AXIS_LOCK_RATIO) {
    offsetY = 0
  }
  return { offsetX, offsetY }
}

export function installSheetWheelScroll(element: HTMLElement, runtime: UniverRuntime): () => void {
  let pendingX = 0
  let pendingY = 0
  let flushing = false
  let disposed = false

  const flush = (commandService: ICommandService, scene: { makeDirty(state?: boolean): void }) => {
    if (flushing || disposed) return
    flushing = true
    const step = () => {
      if (disposed) {
        pendingX = 0
        pendingY = 0
        flushing = false
        return
      }
      const offsetX = pendingX
      const offsetY = pendingY
      pendingX = 0
      pendingY = 0
      if (offsetX === 0 && offsetY === 0) {
        flushing = false
        return
      }
      Promise.resolve(
        commandService.executeCommand(SetScrollRelativeCommand.id, { offsetX, offsetY }),
      )
        .catch(() => {})
        .finally(() => {
          scene.makeDirty(true)
          if (!disposed && (pendingX !== 0 || pendingY !== 0)) {
            step()
          } else {
            flushing = false
          }
        })
    }
    step()
  }

  const onWheel = (event: WheelEvent) => {
    // Preserve Ctrl/Meta+wheel zoom (including trackpad pinch-to-zoom).
    if (event.ctrlKey || event.metaKey) return
    // Let DOM overlays (formula bar, filter dropdowns, inputs) scroll natively.
    if (!isSheetCanvasTarget(event.target)) return

    let injector: ReturnType<UniverRuntime['univer']['__getInjector']>
    try {
      injector = runtime.univer.__getInjector()
    } catch {
      return
    }
    const workbook = injector
      .get(IUniverInstanceService)
      .getCurrentUnitOfType(UniverInstanceType.UNIVER_SHEET)
    if (!workbook) return

    const render = injector.get(IRenderManagerService).getRenderById(workbook.getUnitId())
    const scene = render?.scene
    if (!scene) return

    const { offsetX, offsetY } = computeSheetWheelOffset(
      event,
      { scaleX: scene.scaleX, scaleY: scene.scaleY },
      { width: event.target.clientWidth, height: event.target.clientHeight },
    )
    if (offsetX === 0 && offsetY === 0) return

    event.preventDefault()
    event.stopPropagation()

    pendingX += offsetX
    pendingY += offsetY
    flush(injector.get(ICommandService), scene)
  }

  element.addEventListener('wheel', onWheel, { capture: true, passive: false })
  return () => {
    disposed = true
    pendingX = 0
    pendingY = 0
    element.removeEventListener('wheel', onWheel, { capture: true })
  }
}
