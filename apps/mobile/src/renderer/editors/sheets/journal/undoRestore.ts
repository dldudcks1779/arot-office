/**
 * The journal entries of cells after an undo, or after a typed value was taken back (a validation
 * rule): what they were before the edit, exactly.
 *
 * The desktop's listener records Univer's own undo instead, and that loses cell looks in the saved
 * file: a cell that had no style of its own is sent as reset to the default one (a styled column or row
 * shows through no more), and a number format set by the typed text stays on a cell that has one.
 *
 * Only where it is certain: the edit was recorded in the journal that is still the live one, and no
 * other edit touched the entry since. Anything else stays as the desktop records it.
 */
import { ICommandService, IUndoRedoService, UndoCommand } from '@univerjs/core'
import { journalSize, type EditJournal } from '../../../../../../sheets/src/renderer/edit-journal'
import { undoStackItems } from '../../../../../../sheets/src/renderer/undo-carry'
import {
  journalSuppression,
  type LazyWorkbookState,
  type UniverRuntime,
} from '../../../../../../sheets/src/renderer/univer-state'
import { pcAppConstants } from './pcJournalModules'

type Cells = EditJournal['cells']
type Entry = Cells extends Map<string, Map<string, infer E>> ? E : never

interface Snapshot {
  readonly journal: EditJournal
  readonly cells: Map<string, { before: Entry | undefined; after: Entry | undefined }>
}

/** Larger edits (a big paste) are left as the desktop records them. */
const MAX_CELLS = 5_000

const keyOf = (sheetId: string, row: number, column: number) => `${sheetId}\n${row}:${column}`

function entryAt(journal: EditJournal, key: string): Entry | undefined {
  const [sheetId, cell] = key.split('\n') as [string, string]
  return journal.cells.get(sheetId)?.get(cell)
}

function putEntry(journal: EditJournal, key: string, entry: Entry | undefined): void {
  const [sheetId, cell] = key.split('\n') as [string, string]
  let cells = journal.cells.get(sheetId)
  if (entry) {
    if (!cells) journal.cells.set(sheetId, (cells = new Map()))
    cells.set(cell, entry)
    return
  }
  cells?.delete(cell)
  if (cells?.size === 0) journal.cells.delete(sheetId)
}

interface RangeLike {
  readonly startRow: number
  readonly endRow: number
  readonly startColumn: number
  readonly endColumn: number
}

/** The cells a journaled mutation writes; null when there are too many. */
function cellsOf(id: string, params: Record<string, unknown>): string[] | null {
  const sheetId = params.subUnitId
  if (typeof sheetId !== 'string') return []
  const keys: string[] = []
  if (id === pcAppConstants.SET_RANGE_VALUES_MUTATION) {
    for (const [row, columns] of Object.entries((params.cellValue ?? {}) as object)) {
      for (const column of Object.keys((columns ?? {}) as object)) {
        keys.push(keyOf(sheetId, Number(row), Number(column)))
        if (keys.length > MAX_CELLS) return null
      }
    }
    return keys
  }
  const ranges =
    id === pcAppConstants.SET_NUMFMT_MUTATION
      ? Object.values((params.values ?? {}) as Record<string, { ranges: RangeLike[] }>).flatMap(
          (group) => group.ranges,
        )
      : ((params.ranges ?? []) as RangeLike[])
  for (const range of ranges) {
    const size =
      (range.endRow - range.startRow + 1) * (range.endColumn - range.startColumn + 1) + keys.length
    if (!(size <= MAX_CELLS)) return null
    for (let row = range.startRow; row <= range.endRow; row += 1) {
      for (let column = range.startColumn; column <= range.endColumn; column += 1) {
        keys.push(keyOf(sheetId, row, column))
      }
    }
  }
  return keys
}

interface UndoItem {
  readonly redoMutations: readonly { readonly params?: unknown }[]
}

/** A cell, as the journal keys it. */
export interface CellKey {
  readonly sheetId: string
  readonly row: number
  readonly column: number
}

const taking = new WeakMap<UniverRuntime, (item: object, key: string, undo: () => void) => void>()

/** Runs `undo`, the part of `item` that undoes `place`, and puts the cell's journal entry back. */
export function takeBackEdit(
  runtime: UniverRuntime,
  item: object,
  place: CellKey,
  undo: () => void,
): void {
  const take = taking.get(runtime)
  if (take) take(item, keyOf(place.sheetId, place.row, place.column), undo)
  else undo()
}

export function installUndoRestore(
  runtime: UniverRuntime,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  onRestored: (pending: number) => void,
): () => void {
  const C = pcAppConstants
  const injector = runtime.univer.__getInjector()
  const commands = injector.get(ICommandService)
  const snapshots = new WeakMap<object, Snapshot>()
  const journal = () => lazyWorkbookRef.current?.editJournal
  const stack = () => undoStackItems(runtime) as readonly UndoItem[]
  let known: ReadonlySet<UndoItem> = new Set()
  /** Entries as they were before the mutations of the command that runs, and those mutations. */
  let before = new Map<string, Entry | undefined>()
  let mutations = new Set<unknown>()
  let tooMany = false
  const forget = () => {
    before = new Map()
    mutations = new Set()
    tooMany = false
  }
  let undoing: { item: UndoItem; keys: string[] } | null = null
  let takingBack = false

  /** What an undo of `item` may restore: the entries nothing else has touched. */
  function restorable(item: UndoItem | undefined) {
    const snapshot = item && snapshots.get(item)
    const live = journal()
    if (!item || !snapshot || !live || snapshot.journal !== live) return null
    const keys = [...snapshot.cells]
      .filter(([key, { after }]) => entryAt(live, key) === after)
      .map(([key]) => key)
    return { item, keys }
  }

  function restore({ item, keys }: { item: UndoItem; keys: readonly string[] }): void {
    const snapshot = snapshots.get(item)
    const live = journal()
    if (!snapshot || !live || snapshot.journal !== live) return
    for (const key of keys) putEntry(live, key, snapshot.cells.get(key)!.before)
    snapshots.delete(item)
    onRestored(journalSize(live))
  }

  const beforeCommand = commands.beforeCommandExecuted((info, options) => {
    if (info.id === UndoCommand.id) {
      const undone = (undoing = restorable(stack().at(-1)))
      // when it is cancelled, nothing comes
      setTimeout(() => {
        if (undoing === undone) undoing = null
      })
      return
    }
    if (
      info.id !== C.SET_RANGE_VALUES_MUTATION &&
      info.id !== C.SET_NUMFMT_MUTATION &&
      info.id !== C.REMOVE_NUMFMT_MUTATION
    ) {
      return
    }
    const live = journal()
    if (!live || undoing || takingBack || journalSuppression.active || tooMany) return
    if ((options as { fromFormula?: boolean } | undefined)?.fromFormula) return
    const keys = cellsOf(info.id, (info.params ?? {}) as Record<string, unknown>)
    if (before.size === 0 && mutations.size === 0) queueMicrotask(forget)
    if (keys === null) {
      tooMany = true
      return
    }
    mutations.add(info.params)
    for (const key of keys) if (!before.has(key)) before.set(key, entryAt(live, key))
  })

  const executed = commands.onCommandExecuted((info) => {
    if (info.id === UndoCommand.id) undoing = null
  })

  const status = injector.get(IUndoRedoService).undoRedoStatus$.subscribe(() => {
    const items = stack()
    const was = known
    known = new Set(items)
    if (undoing) {
      if (!known.has(undoing.item)) {
        const undone = undoing
        undoing = null
        restore(undone)
      }
      return
    }
    const top = items.at(-1)
    const live = journal()
    if (!top || !live || before.size === 0) return
    if (!top.redoMutations.some(({ params }) => mutations.has(params))) return
    // steps of one batch share an item
    const earlier = was.has(top) ? snapshots.get(top) : undefined
    if (tooMany || (was.has(top) && earlier?.journal !== live)) {
      snapshots.delete(top)
      forget()
      return
    }
    const cells: Snapshot['cells'] = earlier?.cells ?? new Map()
    for (const [key, entry] of before) {
      const held = cells.get(key)
      // something else wrote the cell between two steps of the batch
      if (held && held.after !== entry) cells.delete(key)
      else cells.set(key, { before: held ? held.before : entry, after: entryAt(live, key) })
    }
    if (cells.size > MAX_CELLS) snapshots.delete(top)
    else snapshots.set(top, { journal: live, cells })
    forget()
  })

  /** Moves the entry of `key` from `older`'s snapshot to the result. */
  const takeKey = (older: object, key: string) => {
    const snapshot = snapshots.get(older)
    const cell = snapshot?.cells.get(key)
    snapshot?.cells.delete(key)
    return snapshot && cell ? { journal: snapshot.journal, cell } : null
  }
  taking.set(runtime, (item, key, undo) => {
    const live = journal()
    const taken = takeKey(item, key)
    const restorable =
      taken && live && taken.journal === live && entryAt(live, key) === taken.cell.after
    takingBack = true
    try {
      undo()
    } finally {
      takingBack = false
    }
    if (restorable && live) {
      putEntry(live, key, taken.cell.before)
      onRestored(journalSize(live))
    }
  })

  return () => {
    beforeCommand.dispose()
    executed.dispose()
    status.unsubscribe()
    taking.delete(runtime)
  }
}
