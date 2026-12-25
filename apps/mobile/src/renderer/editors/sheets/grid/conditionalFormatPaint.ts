/**
 * A workbook's own conditional formats must paint on the phone's grid: the fill
 * a "highlight cells" rule matches, a colour scale's colour, a data bar, an
 * icon set.
 *
 * In Univer 0.25.1 the mobile conditional-format UI plugin
 * (`UniverSheetsConditionalFormattingMobileUIPlugin`) only registers
 * `SheetsCfRenderController` with its injector and never builds it. The desktop
 * plugin builds it in `onStarting` (`touchDependencies`), so the desktop paints
 * and the phone does not. That controller is what puts a cell-content style
 * interceptor in place, so on the phone a file's rules are loaded into the
 * model, listed by our own panel, and never drawn (reported 2026-12-20:
 * 조건부 서식 색상이 보이지 않는다).
 *
 * The controller class is not exported, so this installs the same interceptor
 * from the public services the controller composes from, with the handler
 * written the way Univer writes it
 * (`sheets-conditional-formatting-ui`, `cf.render.controller.ts`).
 *
 * Display only: the cell handed to the renderer carries the composed style while
 * the cell's stored `s` (and so the saved file) keeps the file's own
 * formatting. Nothing here writes to the workbook model.
 */
import { InterceptorEffectEnum, IUniverInstanceService, UniverInstanceType } from '@univerjs/core'
import type { ICellData, ICellDataForSheetInterceptor } from '@univerjs/core'
import { IRenderManagerService } from '@univerjs/engine-render'
import { INTERCEPTOR_POINT, SheetInterceptorService } from '@univerjs/sheets'
import {
  ConditionalFormattingRuleModel,
  ConditionalFormattingService,
  ConditionalFormattingViewModel,
  DEFAULT_PADDING,
  DEFAULT_WIDTH,
} from '@univerjs/sheets-conditional-formatting'
import { SheetSkeletonManagerService } from '@univerjs/sheets-ui'

import type { UniverRuntime } from '../../../../../../sheets/src/renderer/univer-state'

/** The cell as Univer's renderer reads it, with what the rules add. */
type PaintedCell = ICellData & {
  fontRenderExtension?: { isSkip?: boolean; leftOffset?: number }
  dataBar?: unknown
  iconSet?: unknown
}

export function installConditionalFormatPaint(runtime: UniverRuntime): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const interceptors = injector.get(SheetInterceptorService)
  const formatting = injector.get(ConditionalFormattingService)
  const rules = injector.get(ConditionalFormattingRuleModel)
  const viewModel = injector.get(ConditionalFormattingViewModel)
  const instances = injector.get(IUniverInstanceService)
  const renders = injector.get(IRenderManagerService)

  // Univer's controller packs a frame's worth of rule changes (`bufferTime(16)`) into one skeleton
  // rebuild. A zero-delay timer does the same without RxJS (this app has no rxjs dependency of its
  // own): a file's rules all arrive in one burst, and the burst repaints once.
  const repaint = () => {
    const workbook = instances.getCurrentUnitOfType(UniverInstanceType.UNIVER_SHEET)
    if (!workbook) return
    const render = renders.getRenderById(workbook.getUnitId())
    render?.with(SheetSkeletonManagerService).reCalculate()
    render?.mainComponent?.makeDirty()
  }
  let pending: ReturnType<typeof setTimeout> | null = null
  const scheduleRepaint = () => {
    if (pending !== null) return
    pending = setTimeout(() => {
      pending = null
      repaint()
    }, 0)
  }

  const disposables: Array<{ dispose?(): void; unsubscribe?(): void }> = [
    rules.$ruleChange.subscribe(scheduleRepaint),
    viewModel.markDirty$.subscribe(scheduleRepaint),
    interceptors.intercept(INTERCEPTOR_POINT.CELL_CONTENT, {
      effect: InterceptorEffectEnum.Style,
      // With the number format, as Univer's own controller is.
      priority: 10,
      handler: (cell, context, next) => {
        // Most workbooks have no rule on most sheets: answer before the view model builds a cache
        // key and searches its range tree.
        if (!rules.getSubunitRules(context.unitId, context.subUnitId)?.length) return next(cell)
        const result = formatting.composeStyle(
          context.unitId,
          context.subUnitId,
          context.row,
          context.col,
        )
        if (!result) return next(cell)
        const styles = context.workbook.getStyles()
        const base = ((typeof cell?.s === 'string' ? styles.get(cell.s) : cell?.s) ??
          {}) as ICellData['s']
        const painted = (cell === context.rawData ? { ...context.rawData } : cell) as PaintedCell
        if (result.style) painted.s = { ...(base as object), ...result.style } as ICellData['s']
        if (!painted.fontRenderExtension) {
          painted.fontRenderExtension = {}
          if (result.isShowValue !== undefined)
            painted.fontRenderExtension.isSkip = !result.isShowValue
        }
        if (result.dataBar) painted.dataBar = result.dataBar
        if (result.iconSet) {
          painted.iconSet = result.iconSet
          painted.fontRenderExtension.leftOffset = DEFAULT_PADDING + DEFAULT_WIDTH
        }
        return next(painted as ICellDataForSheetInterceptor)
      },
    }),
  ]
  let disposed = false
  return {
    dispose() {
      if (disposed) return
      disposed = true
      // The pending repaint would otherwise outlive the grid and redraw a disposed render.
      if (pending !== null) {
        clearTimeout(pending)
        pending = null
      }
      for (const disposable of disposables) {
        if (disposable.dispose) disposable.dispose()
        else disposable.unsubscribe?.()
      }
    },
  }
}
