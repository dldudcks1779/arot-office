/**
 * Sheet protection on the phone: the desktop's own guard (apps/sheets/src/renderer/sheet-protection.ts)
 * on the phone's grid, with its notices. Locked cells refuse an edit, the commands the sheet does not
 * allow are refused, unlocked cells and the sheet's allowed ranges stay editable, for the cell editor,
 * the toolbar and the AI alike.
 *
 * The guard knows a command by its id. Two places where that does not reach on the phone:
 * - cut and the number formats have other ids in Univer 0.25.1 than the guard's list names
 *   (`COMMAND_ALIASES`);
 * - a paste is judged by the cells it lands on (the clipboard's `onBeforePaste`), whichever way it came
 *   (Univer's long-press menu pastes by an id the guard does not know, a keyboard without a range).
 */
import { ISheetClipboardService } from '@univerjs/sheets-ui'
import { CutCommand } from '@univerjs/ui'
import {
  AddDecimalCommand,
  SetCurrencyCommand,
  SetNumfmtCommand,
  SetPercentCommand,
  SubtractDecimalCommand,
} from '@univerjs/sheets-numfmt'
import { installSheetProtectionGuard } from '../../../../../../sheets/src/renderer/sheet-protection'
import type {
  LazyWorkbookState,
  UniverRuntime,
} from '../../../../../../sheets/src/renderer/univer-state'

/** Univer's id of a command → the id the desktop's guard lists for it. */
export const COMMAND_ALIASES: ReadonlyMap<string, string> = new Map([
  [CutCommand.id, 'sheet.command.cut'],
  ['sheet.command.move-conditional-rule', 'sheet.command.set-conditional-rule'],
  ['sheet.command.insert-range-move-right', 'sheet.command.insert-range-move-right-confirm'],
  ['sheet.command.insert-range-move-down', 'sheet.command.insert-range-move-down-confirm'],
  ['sheet.command.delete-range-move-left', 'sheet.command.delete-range-move-left-confirm'],
  ['sheet.command.delete-range-move-up', 'sheet.command.delete-range-move-up-confirm'],
  ...[
    SetNumfmtCommand.id,
    SetCurrencyCommand.id,
    SetPercentCommand.id,
    AddDecimalCommand.id,
    SubtractDecimalCommand.id,
  ].map((id): [string, string] => [id, 'sheet.command.set-numfmt']),
])

/** The id the guard lists for a paste. */
const PASTE = 'sheet.command.paste'

interface CommandEvent {
  id: string
  params?: unknown
  cancel?: boolean
}

/** Contiguous runs of a sorted index list. */
function runs(indices: readonly number[]): Array<readonly [start: number, end: number]> {
  const found: Array<[number, number]> = []
  for (const index of indices) {
    const last = found.at(-1)
    if (last && index === last[1] + 1) last[1] = index
    else found.push([index, index])
  }
  return found
}

export interface ProtectionGuard {
  /** Why a command is refused (the notice, not shown), null when it is not. `id` as the guard lists it. */
  refusal(id: string, params: object): string | null
  dispose(): void
}

export function installProtectionGuard(
  runtime: UniverRuntime,
  deps: {
    readonly getState: () => LazyWorkbookState | null
    /** View mode refuses every edit by itself, without a notice of this kind. */
    readonly isViewMode: () => boolean
    readonly notify: (message: string) => void
  },
): ProtectionGuard {
  const api = runtime.univerAPI
  let judge: (event: CommandEvent) => void = () => undefined
  let silenced: string[] | null = null
  const guard = installSheetProtectionGuard(
    {
      univer: runtime.univer,
      univerAPI: {
        Event: api.Event,
        getActiveWorkbook: () => api.getActiveWorkbook(),
        addEvent: (name: string, handler: (event: CommandEvent) => void) => {
          judge = handler
          return api.addEvent(name as typeof api.Event.BeforeCommandExecute, (event) => {
            if (deps.isViewMode()) return
            const alias = COMMAND_ALIASES.get(event.id)
            if (alias === undefined) {
              handler(event)
              return
            }
            const aliased: CommandEvent = { id: alias, params: event.params }
            handler(aliased)
            if (aliased.cancel) event.cancel = true
          })
        },
      },
    } as unknown as UniverRuntime,
    {
      getState: deps.getState,
      notify: (message) => {
        if (silenced) silenced.push(message)
        else deps.notify(message)
      },
    },
  )
  const paste = runtime.univer
    .__getInjector()
    .get(ISheetClipboardService)
    .addClipboardHook({
      id: 'ieum-sheet-protection',
      onBeforePaste: ({ subUnitId, range }) => {
        if (deps.isViewMode()) return true
        const columns = runs(range.cols)
        const ranges = runs(range.rows).flatMap(([startRow, endRow]) =>
          columns.map(([startColumn, endColumn]) => ({ startRow, endRow, startColumn, endColumn })),
        )
        const event: CommandEvent = { id: PASTE, params: { subUnitId, ranges } }
        judge(event)
        return event.cancel !== true
      },
    })
  return {
    refusal(id, params) {
      const event: CommandEvent = { id, params }
      silenced = []
      try {
        judge(event)
        return event.cancel ? (silenced[0] ?? '') : null
      } finally {
        silenced = null
      }
    },
    dispose() {
      paste.dispose()
      guard.dispose()
    },
  }
}
