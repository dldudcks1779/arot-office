// Edits while a workbook is saved, with the desktop's own save (save-actions.ts `handleSave`) on a
// real Univer: it opens the saved file in place of the edited one and carries only cell edits over,
// so nothing may be edited between its snapshot and that.
import { SetRangeValuesCommand, InsertRowCommand, AddWorksheetMergeCommand } from '@univerjs/sheets'
import { UndoCommand } from '@univerjs/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import type { WorkbookFile } from '../../sheets/src/shared/desktop-api'
import { journalSize } from '../../sheets/src/renderer/edit-journal'
import type { EditorHost } from '../src/renderer/editors/editorKind'
import { createEditHold } from '../src/renderer/editors/sheets/grid/editHold'
import { createLazyWorkbookState } from '../src/renderer/editors/sheets/grid/lazyWorkbook'
import type { MobileGrid } from '../src/renderer/editors/sheets/grid/mobileGrid'
import { pcUniverSync } from '../src/renderer/editors/sheets/grid/pcGridModules'
import { installViewModeGuard } from '../src/renderer/editors/sheets/grid/viewModeGuard'
import { createSheetsSaveActions } from '../src/renderer/editors/sheets/save/documentSlot'
import { sheetsSessions } from '../src/renderer/editors/sheets/session'
import { boot, settle } from './helpers/sheetsToolbarBoot'

type SaveAnswer = { canceled: boolean; file?: WorkbookFile }

const runtimes: Array<{ dispose(): void }> = []
let originalApi: unknown

function start() {
  const app = boot()
  runtimes.push(app.univer)
  const { runtime, lazyWorkbookRef } = app
  const file = lazyWorkbookRef.current!.file
  const marks: boolean[] = []
  const toasts: string[] = []
  const requests: Array<{ edits: unknown[]; structuralOps: unknown[] }> = []
  /** Answers the write that is under way. */
  let answer: (result: SaveAnswer | Error) => void = () => {}
  ;(window as unknown as { desktopApi: unknown }).desktopApi = {
    saveWorkbookEdits: (request: { edits: unknown[]; structuralOps: unknown[] }) => {
      requests.push(request)
      return new Promise((resolve, reject) => {
        answer = (result) => (result instanceof Error ? reject(result) : resolve(result))
      })
    },
    writeWorkbookRecovery: async () => ({ ok: true }),
  }
  const commits: string[] = []
  /** What becomes of the cell that is being typed in. */
  const cell = { commit: async (): Promise<boolean> => true, notice: null as string | null }
  const edits = createEditHold(async () => {
    commits.push('commit')
    return cell.commit()
  })
  installViewModeGuard(runtime, {
    initialView: false,
    contextMenu: null,
    held: () => edits.held(),
    onHeld: () => toasts.push('held'),
  })
  const grid = {
    runtime,
    lazyWorkbookRef,
    edits,
    takeNotice: () => {
      const taken = cell.notice
      cell.notice = null
      return taken
    },
    async load(next: WorkbookFile) {
      // as openLazyWorkbookOnPhone: the file as it was saved
      pcUniverSync.clearLazyState(lazyWorkbookRef.current)
      lazyWorkbookRef.current = createLazyWorkbookState(next)
      pcUniverSync.loadWorkbookSkeleton(runtime, next)
      await settle()
    },
  } as unknown as MobileGrid
  const session = {
    sessionId: 'doc',
    docKey: 'key',
    name: 'book.xlsx',
    ext: 'xlsx',
    format: 'xlsx',
    writable: true,
    ephemeral: false,
  }
  const document = { ...session, converted: false }
  const host = {
    client: {} as MobileClient,
    markDirty: (dirty: boolean) => marks.push(dirty),
    updateSession: (meta: { dirty: boolean }) => marks.push(meta.dirty),
    setNotice: () => {},
    showToast: (input: string | { message: string }) =>
      toasts.push(typeof input === 'string' ? input : input.message),
    contentChanged: () => {},
    refreshHome: async () => {},
    openSession: async () => {},
    translate: (key: string) => key,
    windowClass: () => 'compact',
  } as unknown as EditorHost
  const actions = createSheetsSaveActions({
    host,
    opened: { file, document, unlocked: false, close: async () => {} } as never,
    grid: { grid, handle: null },
  })
  const doc = { session, dirty: true, encrypted: false, distribution: false, isUntitled: false }
  const sheet = () => runtime.univerAPI.getActiveWorkbook()!.getActiveSheet()
  let saves = 0
  return {
    ...app,
    marks,
    toasts,
    requests,
    commits,
    cell,
    edits,
    grid,
    pending: () => journalSize(lazyWorkbookRef.current!.editJournal),
    value: (row: number) => sheet().getRange(row, 0).getValue(),
    type: (row: number, text: string) => {
      const unitId = runtime.univerAPI.getActiveWorkbook()!.getId()
      return runtime.univerAPI.executeCommand(SetRangeValuesCommand.id, {
        unitId,
        subUnitId: 'sheet-1',
        range: { startRow: row, endRow: row, startColumn: 0, endColumn: 0 },
        value: { v: text },
      })
    },
    command: (id: string, params: object) =>
      runtime.univerAPI.executeCommand(id, {
        unitId: runtime.univerAPI.getActiveWorkbook()!.getId(),
        subUnitId: 'sheet-1',
        ...params,
      }),
    save: (as = false) => actions.save!(doc as never, as),
    /** The bytes of the save are taken, and the write is under way. */
    taken: (count = 1) => vi.waitFor(() => expect(requests).toHaveLength(count), 10_000),
    recovery: () => actions.writeRecovery!(doc as never),
    share: () => actions.share(doc as never),
    /** The write ends: the file is there with another content hash. */
    written: async () => {
      saves += 1
      answer({ canceled: false, file: { ...file, sha256: `saved-${saves}` } })
      await settle()
    },
    fails: async () => {
      answer(new Error('no room'))
      await settle()
    },
    cancelled: async () => {
      answer({ canceled: true })
      await settle()
    },
  }
}

beforeEach(() => {
  originalApi = (window as unknown as { desktopApi?: unknown }).desktopApi
})
afterEach(() => {
  ;(window as unknown as { desktopApi?: unknown }).desktopApi = originalApi
  for (const univer of runtimes.splice(0)) univer.dispose()
  for (const id of sheetsSessions.ids()) sheetsSessions.delete(id)
  vi.restoreAllMocks()
})

const row = { startRow: 3, endRow: 3, startColumn: 0, endColumn: 7 }

describe('a workbook that is being saved', () => {
  it('takes no edit that the saved file would not have', async () => {
    const app = start()
    await app.type(0, 'ONE')
    const saving = app.save()
    await app.taken()
    expect(app.edits.held()).toBe(true)
    await app.type(1, 'LATE').catch(() => false)
    await app.command(InsertRowCommand.id, { range: row, direction: 0 }).catch(() => false)
    await app.command(AddWorksheetMergeCommand.id, { selections: [row] }).catch(() => false)
    await app.command(UndoCommand.id, {}).catch(() => false)
    expect(app.pending()).toBe(1)
    expect(app.value(0)).toBe('ONE')
    expect(app.value(1)).toBeFalsy()
    expect(app.toasts).toContain('held')
    await app.written()
    expect(await saving).toBe(true)
    expect(app.marks.at(-1)).toBe(false)
    // and it is edited again, into the next save
    expect(app.edits.held()).toBe(false)
    expect(app.pending()).toBe(0)
    await app.type(1, 'TWO')
    await app.command(InsertRowCommand.id, { range: row, direction: 0 })
    expect(app.pending()).toBeGreaterThan(1)
    const again = app.save()
    await app.taken(2)
    expect(app.requests[1].edits).toHaveLength(1)
    expect(app.requests[1].structuralOps).toHaveLength(1)
    await app.written()
    expect(await again).toBe(true)
  })

  it('commits the cell that is being typed in first', async () => {
    const app = start()
    await app.type(0, 'ONE')
    const saving = app.save()
    await app.taken()
    expect(app.commits).toEqual(['commit'])
    await app.written()
    await saving
  })

  it.each([
    ['is refused', async (): Promise<boolean> => false],
    [
      'fails',
      async (): Promise<boolean> => {
        throw new Error('no')
      },
    ],
  ] as const)('is not saved when the cell being typed in %s', async (_how, commit) => {
    const app = start()
    await app.type(0, 'ONE')
    const marked = app.marks.length
    app.cell.commit = commit
    expect(await app.save()).toBe(false)
    expect(app.requests).toEqual([])
    expect(app.toasts).toEqual(['sheetsSaveFailed'])
    expect(app.marks.slice(marked)).toEqual([])
    expect(app.pending()).toBe(1)
    // and goes on being edited
    expect(app.edits.held()).toBe(false)
    await app.type(1, 'TWO')
    expect(app.pending()).toBe(2)
    app.cell.commit = async () => true
    const again = app.save()
    await app.taken()
    expect(app.requests[0].edits).toHaveLength(2)
    await app.written()
    expect(await again).toBe(true)
  })

  it('says what refused the cell being typed in', async () => {
    const app = start()
    await app.type(0, 'ONE')
    app.cell.notice = 'a notice of before'
    app.cell.commit = async () => {
      app.cell.notice = 'From 1 to 10.'
      return false
    }
    expect(await app.save()).toBe(false)
    expect(app.toasts).toEqual(['From 1 to 10. (sheetsSaveFailed)'])
    app.cell.commit = async () => false
    await app.save()
    expect(app.toasts.at(-1)).toBe('sheetsSaveFailed')
  })

  it.each(['fails', 'cancelled'] as const)('is edited again when the save %s', async (how) => {
    const app = start()
    await app.type(0, 'ONE')
    const marked = app.marks.length
    const saving = app.save()
    await app.taken()
    await app[how]()
    expect(await saving).toBe(false)
    expect(app.marks.slice(marked)).not.toContain(false)
    expect(app.edits.held()).toBe(false)
    await app.type(1, 'TWO')
    expect(app.pending()).toBe(2)
    const again = app.save()
    await app.taken(2)
    expect(app.requests[1].edits).toHaveLength(2)
    await app.written()
    expect(await again).toBe(true)
    expect(app.marks.at(-1)).toBe(false)
  })

  it('lets a recovery copy be written without stopping the edits', async () => {
    const app = start()
    await app.type(0, 'ONE')
    await app.recovery()
    expect(app.edits.held()).toBe(false)
    expect(app.commits).toEqual([])
    expect(app.pending()).toBe(1)
  })
})

describe('edits of several steps', () => {
  it('are not cut by a save, and wait for the one under way', async () => {
    const edits = createEditHold(async () => true)
    const log: string[] = []
    let step = () => {}
    const first = edits.run(async () => {
      log.push('first begins')
      await new Promise<void>((resolve) => {
        step = resolve
      })
      log.push('first ends')
    })
    const holding = edits.hold()
    await settle()
    expect(edits.held()).toBe(false)
    step()
    await first
    const release = (await holding)!
    expect(edits.held()).toBe(true)
    const second = edits.run(async () => {
      log.push('second')
    })
    await settle()
    expect(log).toEqual(['first begins', 'first ends'])
    release()
    await second
    expect(log.at(-1)).toBe('second')
    expect(edits.held()).toBe(false)
  })

  it('that fail do not stop the next save', async () => {
    const edits = createEditHold(async () => true)
    await expect(
      edits.run(async () => {
        throw new Error('no')
      }),
    ).rejects.toThrow('no')
    ;(await edits.hold())!()
    expect(edits.held()).toBe(false)
  })
})
