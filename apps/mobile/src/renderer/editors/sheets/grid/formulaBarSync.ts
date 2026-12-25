import { ICommandService } from '@univerjs/core'
import { ReorderRangeMutation, type IReorderRangeMutationParams } from '@univerjs/sheets'
import { FILTER_MUTATIONS } from '@univerjs/sheets-filter'
import { IEditorBridgeService } from '@univerjs/sheets-ui'
import type { UniverRuntime } from '../../../../../../sheets/src/renderer/univer-state'

/** Sort and filter mutations can leave the selected cell in place without emitting a selection change. */
export function installFormulaBarSync(runtime: UniverRuntime): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const bridge = injector.get(IEditorBridgeService)
  return injector.get(ICommandService).onCommandExecuted((command) => {
    const reorder = command.id === ReorderRangeMutation.id
    if (!reorder && !FILTER_MUTATIONS.has(command.id)) return
    if (bridge.isVisible().visible) return
    const cell = bridge.getEditLocation()
    const params = command.params as Partial<IReorderRangeMutationParams> | undefined
    if (!cell || params?.unitId !== cell.unitId || params?.subUnitId !== cell.sheetId) return

    const range = reorder ? params.range : undefined
    if (
      range &&
      (cell.row < range.startRow ||
        cell.row > range.endRow ||
        cell.column < range.startColumn ||
        cell.column > range.endColumn)
    ) {
      return
    }
    bridge.refreshEditCellState()
  })
}
