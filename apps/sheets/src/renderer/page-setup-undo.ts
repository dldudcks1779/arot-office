import { CommandType, ICommandService, IUndoRedoService } from '@univerjs/core'

import { recordPageSetup, type PageSetupJournalState } from './edit-journal'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

export const PAGE_SETUP_UNDO_COMMAND_ID = 'sheets.mutation.page-setup-edit'

export interface PageSetupUndoParams {
  readonly sheetId: string
  /// Session id active when the edit was made; same-session undo restores
  /// `journalBefore` verbatim so unmodified sheets drop back to clean state.
  readonly originSessionId: string
  /// Complete pre-edit journal entry for `sheetId` (null when absent).
  readonly journalBefore: PageSetupJournalState | null
  /// Effective values of the edited fields prior to the edit, applied when
  /// undoing after a Save/reopen swapped the workbook session.
  readonly effectiveBefore: PageSetupJournalState
  /// Patch applied when redoing the edit.
  readonly after: PageSetupJournalState
  readonly direction: 'undo' | 'redo'
}

type PageSetupUndoHandler = (params: PageSetupUndoParams) => boolean

const handlers = new WeakMap<object, PageSetupUndoHandler>()
const registeredRuntimes = new WeakSet<object>()

export function clonePageSetupState(state: PageSetupJournalState): PageSetupJournalState {
  return {
    ...state,
    ...(state.header ? { header: { ...state.header } } : {}),
    ...(state.footer ? { footer: { ...state.footer } } : {}),
    ...(state.rowBreaks !== undefined ? { rowBreaks: [...state.rowBreaks] } : {}),
    ...(state.colBreaks !== undefined ? { colBreaks: [...state.colBreaks] } : {}),
  }
}

/**
 * Applies a page-setup undo or redo mutation to the live workbook session's
 * edit journal. Pure with respect to `state` so it can be unit-tested directly.
 */
export function applyPageSetupUndoMutation(
  state: LazyWorkbookState,
  params: PageSetupUndoParams,
): boolean {
  if (params.direction === 'undo') {
    if (state.file.sessionId === params.originSessionId) {
      if (params.journalBefore === null || Object.keys(params.journalBefore).length === 0) {
        state.editJournal.pageSetup.delete(params.sheetId)
      } else {
        state.editJournal.pageSetup.set(params.sheetId, clonePageSetupState(params.journalBefore))
      }
      return true
    }
    recordPageSetup(state.editJournal, params.sheetId, clonePageSetupState(params.effectiveBefore))
    return true
  }
  recordPageSetup(state.editJournal, params.sheetId, clonePageSetupState(params.after))
  return true
}

/**
 * Adds a page-setup edit (page breaks, print area, scale) to Univer's undo
 * stack using plain data params so undo-carry can preserve it across Save.
 */
export function pushPageSetupUndo(
  runtime: UniverRuntime,
  payload: Omit<PageSetupUndoParams, 'direction'>,
  handler: PageSetupUndoHandler,
): void {
  const unitId = runtime.univerAPI.getActiveWorkbook()?.getId()
  if (!unitId) return
  const maybeUniver = runtime.univer as unknown as {
    __getInjector?: () => { get<T>(token: unknown): T }
  }
  if (typeof maybeUniver?.__getInjector !== 'function') return
  const injector = maybeUniver.__getInjector()
  handlers.set(runtime, handler)
  if (!registeredRuntimes.has(runtime)) {
    registeredRuntimes.add(runtime)
    injector
      .get<{
        registerCommand(command: {
          id: string
          type: unknown
          handler: (accessor: unknown, params?: PageSetupUndoParams) => boolean
        }): unknown
      }>(ICommandService)
      .registerCommand({
        id: PAGE_SETUP_UNDO_COMMAND_ID,
        type: CommandType.MUTATION,
        handler: (_accessor, params) => {
          const current = handlers.get(runtime)
          return params !== undefined && current !== undefined ? current(params) : false
        },
      })
  }
  const plain: Omit<PageSetupUndoParams, 'direction'> = {
    sheetId: payload.sheetId,
    originSessionId: payload.originSessionId,
    journalBefore:
      payload.journalBefore === null ? null : clonePageSetupState(payload.journalBefore),
    effectiveBefore: clonePageSetupState(payload.effectiveBefore),
    after: clonePageSetupState(payload.after),
  }
  injector
    .get<{
      pushUndoRedo(item: {
        unitID: string
        undoMutations: { id: string; params: PageSetupUndoParams }[]
        redoMutations: { id: string; params: PageSetupUndoParams }[]
      }): void
    }>(IUndoRedoService)
    .pushUndoRedo({
      unitID: unitId,
      undoMutations: [{ id: PAGE_SETUP_UNDO_COMMAND_ID, params: { ...plain, direction: 'undo' } }],
      redoMutations: [{ id: PAGE_SETUP_UNDO_COMMAND_ID, params: { ...plain, direction: 'redo' } }],
    })
}
