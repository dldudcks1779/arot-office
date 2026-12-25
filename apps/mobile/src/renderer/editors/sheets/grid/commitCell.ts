/**
 * Committing the cell that is being typed in before a save takes the workbook (editHold.ts).
 *
 * `endEditingAsync(true)` closes the cell editor whatever becomes of the text and always answers
 * true: a text that a rule, a gate or a protected sheet refuses is gone, and data validation may take
 * it back after the answer. So the text is written first, by the method the editor itself uses, with
 * the editor open; only when it was taken, and is still what the editor holds, is the editor closed.
 */
import {
  DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY,
  DOCS_NORMAL_EDITOR_UNIT_ID_KEY,
  ICommandService,
  IUniverInstanceService,
  Tools,
} from '@univerjs/core'
import type { DocumentDataModel, IDocumentBody } from '@univerjs/core'
import { ReplaceSnapshotCommand } from '@univerjs/docs-ui'
import { IRenderManagerService } from '@univerjs/engine-render'
import {
  SetRangeValuesCommand,
  SetRangeValuesMutation,
  SetWorksheetActivateCommand,
} from '@univerjs/sheets'
import type { ISetRangeValuesCommandParams, ISetRangeValuesMutationParams } from '@univerjs/sheets'
import { EditingRenderController, IEditorBridgeService } from '@univerjs/sheets-ui'
import type { UniverRuntime } from '../../../../../../sheets/src/renderer/univer-state'
import type { CompositionTracker } from './composition'

/** The cell editor, as far as committing its text needs it. */
export interface CellEditing {
  open(): boolean
  /** The cell being edited and what is typed in it. */
  editing(): string
  /**
   * Writes the text, with the editor open, and tells what it holds then (`editing`): Univer puts the
   * written cell back into it, not always as it was typed. Null: it was refused.
   */
  submit(stop?: Promise<unknown>): Promise<string | null>
  close(): Promise<unknown>
}

/** The cell editor, where a refused value is taken back from under it (validationStop.ts). */
export interface UniverCellEditing extends CellEditing {
  keepTyped(
    place: CellPlace,
    take: () => void,
    composition: Pick<CompositionTracker, 'composing' | 'afterComposition'>,
  ): Promise<void>
  dispose(): void
}

/** More may be typed, or another cell opened, while one is written. */
const MAX_WRITES = 3

/** False: a text is still in the cell editor, which stays open with it. */
export async function commitOpenCell(
  cell: CellEditing,
  composition: Pick<CompositionTracker, 'composing' | 'afterComposition'>,
  /** Ends a wait for a rule's answer: nothing is committed, the editor stays. */
  stop?: Promise<unknown>,
): Promise<boolean> {
  for (let i = 0; i < MAX_WRITES; i += 1) {
    if (!cell.open()) return true
    // a syllable that is being composed is not in the editor's text yet
    const ended = await new Promise<boolean>((resolve) => composition.afterComposition(resolve))
    if (!ended) return false
    if (!cell.open()) return true
    try {
      const written = await cell.submit(stop)
      if (written === null) return false
      // closing drops what was not written
      if (composition.composing || cell.editing() !== written) continue
      await cell.close()
    } catch {
      return false
    }
  }
  return !cell.open()
}

export interface CellPlace {
  readonly unitId: string
  readonly sheetId: string
  readonly row: number
  readonly column: number
}

function commandIsFor(cell: CellPlace, params: Partial<ISetRangeValuesCommandParams>): boolean {
  if ((params.unitId ?? cell.unitId) !== cell.unitId) return false
  if ((params.subUnitId ?? cell.sheetId) !== cell.sheetId) return false
  const { range } = params
  return (
    !range ||
    (range.startRow <= cell.row &&
      cell.row <= range.endRow &&
      range.startColumn <= cell.column &&
      cell.column <= range.endColumn)
  )
}

function mutationIsFor(cell: CellPlace, params: ISetRangeValuesMutationParams): boolean {
  return (
    params.unitId === cell.unitId &&
    params.subUnitId === cell.sheetId &&
    params.cellValue?.[cell.row]?.[cell.column] !== undefined
  )
}

/**
 * Whether what `write` writes to `cell` got into the sheet. The editor's own answer tells of data validation
 * only: a write that a gate cancelled is a success to it.
 */
export async function writeTaken(
  runtime: UniverRuntime,
  cell: CellPlace,
  write: () => Promise<boolean>,
): Promise<boolean> {
  const api = runtime.univerAPI
  let asked = false
  let done = false
  const before = api.addEvent(api.Event.BeforeCommandExecute, (event) => {
    if (event.id !== SetRangeValuesCommand.id) return
    if (commandIsFor(cell, (event.params ?? {}) as Partial<ISetRangeValuesCommandParams>)) {
      asked = true
    }
  })
  const after = api.addEvent(api.Event.CommandExecuted, (event) => {
    if (event.id !== SetRangeValuesMutation.id) return
    if (mutationIsFor(cell, event.params as ISetRangeValuesMutationParams)) done = true
  })
  try {
    return (await write()) && (done || !asked)
  } finally {
    before.dispose()
    after.dispose()
  }
}

export function univerCellEditing(runtime: UniverRuntime): UniverCellEditing {
  const workbook = () => runtime.univerAPI.getActiveWorkbook()
  const state = () => runtime.univer.__getInjector().get(IEditorBridgeService).getEditCellState()
  const document = () =>
    runtime.univer
      .__getInjector()
      .get(IUniverInstanceService)
      .getUnit<DocumentDataModel>(DOCS_NORMAL_EDITOR_UNIT_ID_KEY)
  const isOpen = () => workbook()?.isCellEditing() === true
  const editing = () => {
    const cell = state()
    if (!isOpen() || !cell) return ''
    const { body, drawingsOrder } = document()?.getSnapshot() ?? {}
    const { unitId, sheetId, row, column } = cell
    return JSON.stringify([unitId, sheetId, row, column, body, drawingsOrder])
  }
  /** Which opening of the editor this is. */
  let opening = 0
  const opened = runtime.univerAPI.addEvent(runtime.univerAPI.Event.SheetEditStarted, () => {
    opening += 1
  })
  /** What `submit` hands over, until its answer: the typed text, and the editor right after the write. */
  let submitted: { opening: number; typed: IDocumentBody | undefined; held: string } | null = null
  const at = (place: CellPlace) => {
    const cell = state()
    return (
      isOpen() &&
      cell?.unitId === place.unitId &&
      cell.sheetId === place.sheetId &&
      cell.row === place.row &&
      cell.column === place.column
    )
  }
  const putText = (body: IDocumentBody) => {
    const injector = runtime.univer.__getInjector()
    const end = Math.max(0, body.dataStream.length - 2)
    for (const unitId of [DOCS_NORMAL_EDITOR_UNIT_ID_KEY, DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY]) {
      const snapshot = injector
        .get(IUniverInstanceService)
        .getUnit<DocumentDataModel>(unitId)
        ?.getSnapshot()
      if (!snapshot || JSON.stringify(snapshot.body) === JSON.stringify(body)) continue
      injector.get(ICommandService).syncExecuteCommand(ReplaceSnapshotCommand.id, {
        unitId,
        snapshot: { ...snapshot, body },
        textRanges: [{ startOffset: end, endOffset: end, collapsed: true }],
      })
    }
  }
  return {
    open: isOpen,
    editing,
    async submit(stop) {
      const injector = runtime.univer.__getInjector()
      const before = state()
      if (!before) return null
      // As the editor does on its way out: the sheet of the cell first (a formula may be typed
      // while another sheet is shown), and no empty text over a picture in the cell.
      if (workbook()?.getActiveSheet()?.getSheetId() !== before.sheetId) {
        await injector.get(ICommandService).executeCommand(SetWorksheetActivateCommand.id, {
          unitId: before.unitId,
          subUnitId: before.sheetId,
        })
      }
      // another cell may be edited by now
      const cell = state()
      const text = document()
      if (!cell || !text) return null
      const { unitId, sheetId, row, column } = cell
      const controller = injector
        .get(IRenderManagerService)
        .getRenderById(unitId)
        ?.with(EditingRenderController)
      if (!controller) return null
      const picture = cell.documentLayoutObject.documentModel?.getSnapshot().drawingsOrder
      const empty = text.getSnapshot().body?.dataStream.length === 2
      if (empty && picture && picture.length > 0) return editing()
      const typedBody = Tools.deepClone(text.getSnapshot().body)
      const session = opening
      let held = ''
      const writing = writeTaken(runtime, { unitId, sheetId, row, column }, () => {
        const submitting = controller.submitCellData(text)
        // the cell is written by now; what comes after is typed
        held = editing()
        submitted = { opening: session, typed: typedBody, held }
        return submitting
      }).finally(() => {
        submitted = null
      })
      const taken = await (stop ? Promise.race([writing, stop.then(() => false)]) : writing)
      return taken ? held : null
    },
    async keepTyped(place, take, composition) {
      // Univer puts the cell as it is into its open editor, which a composition does not survive
      if (at(place) && composition.composing) {
        await new Promise<void>((resolve) => composition.afterComposition(() => resolve()))
      }
      if (!at(place)) {
        take()
        return
      }
      // The typed text is gone from the editor, and the next save would go on without it: it is put back, to
      // be corrected. What was typed since then goes first; a newly opened editor that was left alone
      // follows the cell.
      const now = Tools.deepClone(document()?.getSnapshot().body)
      const same = submitted?.opening === opening && submitted.held === editing()
      const dirty = runtime.univer.__getInjector().get(IEditorBridgeService).getEditorDirty()
      const text = same
        ? submitted?.typed
        : submitted?.opening === opening || dirty
          ? now
          : undefined
      take()
      if (text && at(place)) putText(text)
    },
    dispose: () => opened.dispose(),
    close: async () => workbook()?.endEditingAsync(false),
  }
}
