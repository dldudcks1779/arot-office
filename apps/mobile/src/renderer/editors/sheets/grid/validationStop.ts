/**
 * A typed value that a data-validation rule of the "stop" kind refuses is taken back, as on the desktop.
 * Univer's mobile validation UI registers no such check; the desktop's (`DataValidationRejectInputController`,
 * not exported by Univer 0.25.1) is repeated here, with the rule's own message as the phone's notice
 * in place of the desktop's dialog.
 *
 * The rule answers after the value was written, and other edits may come in between. Univer rolls a
 * refused write back only while it is the last edit; here the write's own undo mutations are taken out of
 * its undo entry (alone, or merged into a batch) wherever that entry is by then, and run, so that Univer's
 * rollback finds nothing left to do. Until the answer the workbook takes no edit (mobileGrid.ts: the same
 * guard as a save's) and a save waits (`settled`), with no time limit: a rule whose formula waits for the
 * formula engine answers when that has computed. A wait that the person stops (`abandon`) lets the edits
 * go on; an answer that comes later is told, and takes nothing back. A rule that fails is no refusal, as
 * on the desktop.
 */
import {
  DataValidationErrorStyle,
  ICommandService,
  IUndoRedoService,
  IUniverInstanceService,
  UniverInstanceType,
  sequenceExecute,
  Tools,
  type ICellData,
  type IMutationInfo,
  type Workbook,
} from '@univerjs/core'
import { DataValidatorRegistryService } from '@univerjs/data-validation'
import {
  SetRangeValuesCommand,
  SheetInterceptorService,
  VALIDATE_CELL,
  type ISheetLocation,
} from '@univerjs/sheets'
import { SheetDataValidationModel, getCellValueOrigin } from '@univerjs/sheets-data-validation'
import { excelAcceptsEntry } from '../../../../../../sheets/src/renderer/data-validation-defaults'
import type {
  LazyWorkbookState,
  UniverRuntime,
} from '../../../../../../sheets/src/renderer/univer-state'
import { takeBackEdit } from '../journal/undoRestore'
import type { CellPlace } from './commitCell'
import { withRuleTakeBack } from './viewModeGuard'

export interface ValidationStop {
  /**
   * After the answers that are still out; false when one of them refused a value, or when `stop`
   * came first.
   */
  settled(stop?: Promise<unknown>): Promise<boolean>
  /** Whether an answer is still out. */
  waiting(): boolean
  /** Stops waiting: the answers still out are only told when they come. */
  abandon(): void
  dispose(): void
}

export interface ValidationStopOptions {
  readonly notify: (message: string) => void
  /** In place of Univer's sentence for a rule without its own, which it has no words for in `lang`. */
  readonly fallback?: () => string | null
  /** Takes the cell's value back (`take`) without the loss of what is typed in its open editor. */
  readonly keepTyped?: (place: CellPlace, take: () => void) => Promise<void>
  /** The workbook's load state: whether a list rule's source range is resident to judge by. */
  readonly workbookState?: () => LazyWorkbookState | null
}

interface UndoItem {
  readonly id?: string
  readonly undoMutations: IMutationInfo[]
  readonly redoMutations: IMutationInfo[]
}

/** The stacks themselves (the service gives no access to an entry that is not the last). */
interface UndoStacks {
  readonly _undoStacks?: ReadonlyMap<string, UndoItem[]>
  readonly _redoStacks?: ReadonlyMap<string, UndoItem[]>
  _updateStatus?(): void
}

interface Write {
  readonly place: CellPlace
  /** The undo entry the write's mutations are in, alone or with a batch's; null when it has none. */
  readonly item: UndoItem | null
  readonly undo: readonly IMutationInfo[]
  readonly redo: readonly IMutationInfo[]
  /** The value written, as the rule is to judge it: the cell may have another by the time it does. */
  readonly value: { raw: ICellData | null; shown: ICellData | null }
}

/** Marks the questions this module asks (Univer asks the same validators for its own drawing). */
export const ASKED_ON_WRITE = 'askedOnWrite'

export function installValidationStop(
  runtime: UniverRuntime,
  options: ValidationStopOptions,
): ValidationStop {
  const injector = runtime.univer.__getInjector()
  const model = injector.get(SheetDataValidationModel)
  const validators = injector.get(DataValidatorRegistryService)
  const commands = injector.get(ICommandService)
  const instances = injector.get(IUniverInstanceService)
  const undoRedo = injector.get(IUndoRedoService) as unknown as UndoStacks
  /** Answers that are out, and their cells. */
  const pending = new Map<Promise<boolean>, Write>()
  const abandoned = new WeakSet<Write>()
  let refusals = 0
  let disposed = false

  const sheetOf = ({ unitId, sheetId }: CellPlace) =>
    instances.getUnit<Workbook>(unitId, UniverInstanceType.UNIVER_SHEET)?.getSheetBySheetId(sheetId)

  const stackOf = (unitId: string) => undoRedo._undoStacks?.get(unitId)
  /** The cell editor's write, before it runs: Univer asks the rules in the same turn after it. */
  let writing: {
    id: string
    item: UndoItem | undefined
    undo: number
    redo: number
    firstUndo: IMutationInfo | undefined
  } | null = null
  const before = commands.beforeCommandExecuted((info) => {
    if (info.id !== SetRangeValuesCommand.id) return
    const params = info.params as { unitId?: string; redoUndoId?: string }
    writing = null
    if (!params.redoUndoId || !params.unitId) return
    const item = stackOf(params.unitId)?.at(-1)
    writing = {
      id: params.redoUndoId,
      item,
      undo: item?.undoMutations.length ?? 0,
      redo: item?.redoMutations.length ?? 0,
      firstUndo: item?.undoMutations[0],
    }
  })

  function writeAt({ unitId, subUnitId, row, col, worksheet }: ISheetLocation): Write {
    const place = { unitId, sheetId: subUnitId, row, column: col }
    const value = {
      raw: Tools.deepClone(worksheet.getCellRaw(row, col) ?? null),
      shown: Tools.deepClone(worksheet.getCellValueOnly(row, col) ?? null),
    }
    const top = stackOf(unitId)?.at(-1)
    if (!top || !writing) return { place, item: null, undo: [], redo: [], value }
    // a batch (an AI run) takes the write's mutations into its own entry
    const merged = top === writing.item
    if (!merged && top.id !== writing.id) return { place, item: null, undo: [], redo: [], value }
    // a batch puts a step's undo before the earlier steps' (installReversedUndoBatches)
    const inFront = merged && writing.undo > 0 && top.undoMutations[0] !== writing.firstUndo
    return {
      place,
      value,
      item: top,
      undo: inFront
        ? top.undoMutations.slice(0, top.undoMutations.length - writing.undo)
        : top.undoMutations.slice(merged ? writing.undo : 0),
      redo: top.redoMutations.slice(merged ? writing.redo : 0),
    }
  }

  const without = (list: IMutationInfo[], gone: readonly IMutationInfo[]) => {
    for (const mutation of gone) {
      const at = list.indexOf(mutation)
      if (at >= 0) list.splice(at, 1)
    }
  }

  function takeBack({ place, item, undo, redo }: Write): void {
    if (disposed || !item || !sheetOf(place)) return
    const stack = stackOf(place.unitId)
    const redoStack = undoRedo._redoStacks?.get(place.unitId)
    const at = stack ? stack.indexOf(item) : -1
    const undone = redoStack ? redoStack.indexOf(item) : -1
    without(item.redoMutations, redo)
    without(item.undoMutations, undo)
    // what is left is a batch's: Univer's rollback of the write would take all of it
    ;(item as { id?: string }).id = undefined
    if (stack && at >= 0) {
      takeBackEdit(runtime, item, place, () => {
        withRuleTakeBack(() => sequenceExecute([...undo], commands))
      })
      if (item.redoMutations.length === 0 && item.undoMutations.length === 0) stack.splice(at, 1)
    } else if (redoStack && undone >= 0 && item.redoMutations.length === 0) {
      // undone already: not in the sheet, and no redo brings it
      redoStack.splice(undone, 1)
    }
    undoRedo._updateStatus?.()
  }

  async function accepts(
    earlier: Promise<boolean> | null | undefined | void,
    { row, col, unitId, subUnitId }: ISheetLocation,
    write: Write,
  ): Promise<boolean> {
    if ((await earlier) === false) return false
    const ruleId = model.getRuleIdByLocation(unitId, subUnitId, row, col)
    const rule = ruleId ? model.getRuleById(unitId, subUnitId, ruleId) : undefined
    const validator = rule && validators.getValidatorItem(rule.type)
    if (!rule || !validator || rule.errorStyle !== DataValidationErrorStyle.STOP) return true
    let valid: boolean
    try {
      // asked here, not through Univer's cache of answers, which keeps "being judged" for a rule that fails
      const workbook = instances.getUnit<Workbook>(unitId, UniverInstanceType.UNIVER_SHEET)
      const worksheet = workbook?.getSheetBySheetId(subUnitId)
      if (!workbook || !worksheet || disposed) return true
      const { raw, shown } = write.value
      // what Excel takes and Univer's validators would not (the desktop's entry check)
      const state = options.workbookState?.() ?? null
      if (excelAcceptsEntry(rule, raw, { workbook, sheetId: subUnitId, state })) return true
      valid = await validator.validator(
        {
          value: getCellValueOrigin(raw),
          unitId,
          subUnitId,
          row,
          column: col,
          worksheet,
          workbook,
          interceptValue: getCellValueOrigin(shown),
          t: raw?.t,
          [ASKED_ON_WRITE]: true,
        } as never,
        rule,
      )
    } catch (error) {
      console.warn('[sheets] data validation', error)
      return true
    }
    if (valid || disposed) return true
    const own = rule.showErrorMessage && rule.error
    const message =
      (own ? null : (options.fallback?.() ?? null)) ??
      validator.getRuleFinalError(rule, { row, col, unitId, subUnitId })
    if (abandoned.has(write)) {
      // nobody waits for it any more, and the cell may have been edited since: told only (false would
      // have Univer roll the write back), with the cell it is about
      options.notify(`${Tools.chatAtABC(col)}${row + 1}: ${message}`)
      return true
    }
    refusals += 1
    const take = () => takeBack(write)
    if (options.keepTyped) await options.keepTyped(write.place, take)
    else take()
    options.notify(message)
    return false
  }

  const removeInterceptor = injector
    .get(SheetInterceptorService)
    .writeCellInterceptor.intercept(VALIDATE_CELL, {
      handler: (earlier, location, next) => {
        const write = writeAt(location)
        const answer = accepts(earlier, location, write).finally(() => {
          pending.delete(answer)
        })
        pending.set(answer, write)
        return next(answer)
      },
    })

  return {
    async settled(stop) {
      const was = refusals
      let stopped = false
      void stop?.then(() => {
        stopped = true
      })
      // awake for each answer, and for Stop
      while (pending.size > 0 && !stopped) {
        const woken = [...pending.keys(), ...(stop ? [stop] : [])]
        await Promise.race(woken.map((each) => each.catch(() => undefined)))
      }
      return refusals === was && !stopped
    },
    waiting: () => pending.size > 0,
    abandon() {
      for (const write of pending.values()) abandoned.add(write)
      pending.clear()
    },
    dispose() {
      disposed = true
      before.dispose()
      removeInterceptor()
    },
  }
}
