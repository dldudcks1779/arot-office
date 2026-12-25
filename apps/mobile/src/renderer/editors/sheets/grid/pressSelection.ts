/**
 * Keeps a range selection through a long press inside it (cell menu, spec 2.8-1).
 *
 * Univer's mobile selection selects the pressed cell while the finger is still down
 * (MobileSheetsSelectionRenderService: "pointerup or long press"), so a long press inside
 * H1:H6 used to leave only H4 selected: the menu then acted on one cell, and fill had
 * nothing to fill. The gesture layer captures the selection when a press lands inside it
 * and puts it back when the long press opens the menu, and once more after Univer has
 * handled the press.
 */
import { ICommandService, IUniverInstanceService } from '@univerjs/core'
import {
  SelectionMoveType,
  SetSelectionsOperation,
  SheetsSelectionsService,
  getSheetCommandTarget,
  type ISelectionWithStyle,
} from '@univerjs/sheets'
import type { UniverRuntime } from '../../../../../../sheets/src/renderer/univer-state'

export interface PressSelection {
  readonly unitId: string
  readonly subUnitId: string
  readonly selections: readonly ISelectionWithStyle[]
}

const rangeKey = (selections: readonly ISelectionWithStyle[]): string =>
  selections
    .map(({ range }) => `${range.startRow}:${range.endRow}:${range.startColumn}:${range.endColumn}`)
    .join('|')

/** The current selection of the active sheet, or null when there is none. */
export function capturePressSelection(runtime: UniverRuntime): PressSelection | null {
  const injector = runtime.univer.__getInjector()
  const target = getSheetCommandTarget(injector.get(IUniverInstanceService))
  if (!target) return null
  const selections = injector.get(SheetsSelectionsService).getCurrentSelections()
  if (selections.length === 0) return null
  return {
    unitId: target.unitId,
    subUnitId: target.subUnitId,
    selections: selections.map((selection) => ({
      ...selection,
      range: { ...selection.range },
      primary: selection.primary ? { ...selection.primary } : selection.primary,
    })),
  }
}

/**
 * Puts the captured selection back if the same sheet is still shown and the selection has
 * changed since. Returns whether it did.
 */
export function restorePressSelection(runtime: UniverRuntime, kept: PressSelection): boolean {
  const injector = runtime.univer.__getInjector()
  const target = getSheetCommandTarget(injector.get(IUniverInstanceService))
  if (!target || target.unitId !== kept.unitId || target.subUnitId !== kept.subUnitId) {
    return false
  }
  const now = injector.get(SheetsSelectionsService).getCurrentSelections()
  if (rangeKey(now) === rangeKey(kept.selections)) return false
  injector.get(ICommandService).syncExecuteCommand(SetSelectionsOperation.id, {
    unitId: kept.unitId,
    subUnitId: kept.subUnitId,
    type: SelectionMoveType.ONLY_SET,
    selections: kept.selections.map((selection) => ({ ...selection })),
  })
  return true
}
