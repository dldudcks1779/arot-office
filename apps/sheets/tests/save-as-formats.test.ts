// Modified for arot-office from IeumOffice / GenOffice (Apache-2.0).
/**
 * Save As keeps the workbook editable. PDF and other exports are separate.
 * The spreadsheet engine, archive writer and PDF renderer are stubs.
 * The files on disk, recovery store and IPC handlers are real.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRecoveryStore } from '@genoffice/electron-utils'
import { setUiLang } from '@genoffice/i18n'
import { IPC_CHANNELS } from '../src/shared/ipc-channels'
import { workbookSaveResultSchema } from '../src/shared/desktop-api'
import { legacyCopyName } from '../src/main/recovery-policy'
import {
  resolveSheetsSaveAsPick,
  SaveAsExportTargets,
  sheetsSaveAsFilters,
  sheetsSaveAsSuggestion,
} from '../src/main/save-as-formats'

type Handler = (event: { sender: FakeContents }, ...args: unknown[]) => unknown

interface FakeContents {
  id: number
  listeners: Map<string, ((...args: unknown[]) => void)[]>
  destroyed: boolean
  isDestroyed(): boolean
  isCrashed(): boolean
  send(): void
  on(event: string, fn: (...args: unknown[]) => void): void
  once(event: string, fn: (...args: unknown[]) => void): void
  removeListener(): void
  setWindowOpenHandler(): void
  loadURL(): Promise<void>
}

const handlers = new Map<string, Handler>()
let nextContentsId = 1900

function fakeContents(): FakeContents {
  const contents: FakeContents = {
    id: ++nextContentsId,
    listeners: new Map(),
    destroyed: false,
    isDestroyed: () => contents.destroyed,
    isCrashed: () => false,
    send: () => {},
    on(event, fn) {
      contents.listeners.set(event, [...(contents.listeners.get(event) ?? []), fn])
    },
    once(event, fn) {
      contents.on(event, fn)
    },
    removeListener: () => {},
    setWindowOpenHandler: () => {},
    loadURL: () => Promise.resolve(),
  }
  return contents
}

/** where the fake Save As dialog saves, and the options it was shown */
const saveDialogAnswer = { value: '' }
const saveDialogs: {
  defaultPath?: string
  filters?: { name: string; extensions: string[] }[]
}[] = []
/** the warning boxes the save handler showed */
const messageBoxes: {
  type?: string
  message?: string
  detail?: string
  buttons?: string[]
  cancelId?: number
}[] = []
/** the button index the fake message box answers with */
const messageBoxAnswer = { value: 0 }

it('uses the modern workbook format even when a legacy name is typed', () => {
  expect(resolveSheetsSaveAsPick('/d/a.XLS', false, false)).toEqual({
    kind: 'workbook',
    path: '/d/a.xlsx',
  })
  expect(resolveSheetsSaveAsPick('/d/a.xls.xlsx', false, true).path).toBe('/d/a.xlsx')
})
const userDataDirRef = { value: '' }

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => (name === 'userData' ? userDataDirRef.value : tmpdir()),
    getName: () => 'sheets-test',
    getVersion: () => '0',
    getAppPath: () => tmpdir(),
    getLocale: () => 'en-US',
    getSystemLocale: () => 'en-US',
    isPackaged: false,
    on: () => {},
    once: () => {},
    quit: () => {},
    whenReady: () => new Promise(() => {}),
  },
  ipcMain: {
    handle: (channel: string, fn: Handler) => handlers.set(channel, fn),
    on: () => {},
    removeHandler: () => {},
  },
  BrowserWindow: class {
    static fromWebContents(): null {
      return null
    }
  },
  WebContentsView: class {
    webContents = fakeContents()
  },
  desktopCapturer: {},
  dialog: {
    showMessageBox: async (...args: unknown[]) => {
      messageBoxes.push(args.at(-1) as (typeof messageBoxes)[number])
      return { response: messageBoxAnswer.value }
    },
    showSaveDialog: async (...args: unknown[]) => {
      saveDialogs.push(args.at(-1) as (typeof saveDialogs)[number])
      return { canceled: !saveDialogAnswer.value, filePath: saveDialogAnswer.value || undefined }
    },
  },
  net: {},
  screen: {},
  session: {},
  shell: { showItemInFolder: () => {} },
  systemPreferences: {},
  webContents: { getAllWebContents: () => [], fromId: () => null },
}))

/** the preset path each PDF export was handed (undefined = it would open its own dialog) */
const pdfExports = vi.hoisted(() => [] as (string | undefined)[])

vi.mock('../src/main/pdf-export', () => ({
  exportPdf: async (_event: unknown, _request: unknown, presetPath?: string) => {
    pdfExports.push(presetPath)
    return presetPath === undefined ? { canceled: true } : { canceled: false, path: presetPath }
  },
  printWorkbook: async () => ({ ok: false }),
}))

let openCount = 0

vi.mock('../src/main/xlsx-sidecar-client', () => ({
  XlsxSidecarClient: class {
    start(): void {}
    onProcessExit(): void {}
    async close(): Promise<void> {}
    async open(path: string): Promise<unknown> {
      return {
        sessionId: `00000000-0000-4000-9000-${String(++openCount).padStart(12, '0')}`,
        name: basename(path),
        entryCount: 3,
        sheets: [
          {
            id: 'sheet-1',
            name: 'Data',
            rowCount: 20,
            columnCount: 10,
            columnWidths: [],
            defaultRowHeight: 15,
            defaultColumnWidth: 8.43,
            freeze: null,
            hidden: false,
            tabColor: null,
            showGridLines: true,
            tables: [],
            comments: [],
            pivotRanges: [],
          },
        ],
        activeTab: 0,
        styles: [],
        dxfStyles: [],
        visuals: [],
        definedNames: [],
      }
    }
  },
}))

// the archive writer is stubbed: it lands the bytes it read plus a mark
vi.mock('@genoffice/xlsx-gateway/gateway/xlsx-package-io', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  saveWorkbookViaSidecar: async (request: { sourcePath: string; targetPath: string }) => {
    const bytes = await readFile(request.sourcePath)
    await writeFile(request.targetPath, Buffer.concat([bytes, Buffer.from('-saved')]))
    return { touchedEntries: [], removedEntries: [], addedEntries: [] }
  },
}))

vi.mock('@genoffice/ai-provider/subscription', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@genoffice/ai-provider/subscription')>()),
  ensureSubscriptionIpc: () => ({}),
  sharedSubscriptionStatuses: () => ({}),
}))

import {
  createSheetsView,
  markSheetsUnsavedNew,
  queueWorkbookForView,
  resetSheetsShuttingDown,
  sheetsPendingEditCount,
} from '../src/main/sheets-main'

let dir: string

function newTab(): FakeContents {
  return createSheetsView({ includeAiHandlers: false }).webContents as unknown as FakeContents
}

function call(contents: FakeContents, channel: string, ...args: unknown[]): Promise<unknown> {
  const fn = handlers.get(channel)
  if (!fn) throw new Error(`handler not registered: ${channel}`)
  return Promise.resolve(fn({ sender: contents }, ...args))
}

function writeWorkbook(name: string, bytes = 'original-bytes'): string {
  const path = join(dir, name)
  writeFileSync(path, Buffer.from(bytes))
  return path
}

async function openWorkbook(
  contents: FakeContents,
  path: string,
): Promise<{ sessionId: string; path: string }> {
  // the way a shell-routed open reaches the tab: the crash re-open channel
  // only continues a workbook this view already has open (path grants)
  queueWorkbookForView(contents as never, path)
  return (await call(contents, IPC_CHANNELS.selectWorkbook)) as {
    sessionId: string
    path: string
  }
}

function saveRequest(sessionId: string, mode: 'save' | 'save-as'): unknown {
  return {
    sessionId,
    mode,
    edits: [{ sheetId: 'sheet-1', row: 0, column: 0, writeValue: true, value: 'edited' }],
    structuralOps: [],
    chartEdits: [],
    visualEdits: [],
    visualAdditions: [],
    tableAdditions: [],
    pivotAdditions: [],
    sheetOps: [],
    sheetOrder: [],
    filterStates: [],
    hyperlinkEdits: [],
    cfStates: [],
    dvStates: [],
    pageSetupStates: [],
    noteStates: [],
    formulaValues: [],
    pivotCacheRefreshPaths: [],
    pivotRefreshUpdates: [],
    sheetProtections: [],
    sparklineAdditions: [],
    definedNamesState: null,
  }
}

function pdfRequest(saveAsPath?: string): unknown {
  return {
    fileName: 'book.pdf',
    html: '<html></html>',
    landscape: false,
    pageSize: 'A4',
    margins: { top: 0.75, bottom: 0.75, left: 0.7, right: 0.7 },
    scale: 1,
    ...(saveAsPath === undefined ? {} : { saveAsPath }),
  }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'genoffice-sheets-save-as-'))
  userDataDirRef.value = mkdtempSync(join(tmpdir(), 'genoffice-sheets-save-as-user-'))
  saveDialogs.length = 0
  saveDialogAnswer.value = ''
  messageBoxes.length = 0
  messageBoxAnswer.value = 0
  pdfExports.length = 0
  setUiLang('en')
  resetSheetsShuttingDown()
})

afterEach(() => {
  resetSheetsShuttingDown()
  rmSync(dir, { recursive: true, force: true })
  rmSync(userDataDirRef.value, { recursive: true, force: true })
})

describe('Legacy multi-format helpers (separate from the workbook tab dialog)', () => {
  const label = (key: string) => `<${key}>`

  it('offers the workbook first, then CSV, ODS and PDF copies', () => {
    expect(sheetsSaveAsFilters(false, true, label)).toEqual([
      { name: '<filterXlsx>', extensions: ['xlsx'] },
      { name: '<filterCsv>', extensions: ['csv'] },
      { name: '<filterOds>', extensions: ['ods'] },
      { name: '<filterPdfActiveSheet>', extensions: ['pdf'] },
    ])
  })

  it('keeps a macro workbook on .xlsm and adds ODS and PDF copies', () => {
    expect(sheetsSaveAsFilters(true, true, label)).toEqual([
      { name: '<filterXlsm>', extensions: ['xlsm'] },
      { name: '<filterOds>', extensions: ['ods'] },
      { name: '<filterPdfActiveSheet>', extensions: ['pdf'] },
    ])
  })

  it('offers no copies outside an explicit Save As (a first Save)', () => {
    expect(sheetsSaveAsFilters(false, false, label)).toEqual([
      { name: '<filterXlsx>', extensions: ['xlsx'] },
      { name: '<filterCsv>', extensions: ['csv'] },
    ])
    expect(sheetsSaveAsFilters(true, false, label)).toEqual([
      { name: '<filterXlsm>', extensions: ['xlsm'] },
    ])
  })

  it('suggests the name without its workbook extension', () => {
    expect(sheetsSaveAsSuggestion('/d/Budget.xlsx')).toBe('/d/Budget')
    expect(sheetsSaveAsSuggestion('/d/Macro.XLSM')).toBe('/d/Macro')
    expect(sheetsSaveAsSuggestion('/d/v1.2 notes')).toBe('/d/v1.2 notes')
  })

  it('reads the pick from the extension; a bare name defaults to the workbook format', () => {
    expect(resolveSheetsSaveAsPick('/d/a.pdf', false, true)).toEqual({
      kind: 'pdf',
      path: '/d/a.pdf',
    })
    expect(resolveSheetsSaveAsPick('/d/a.PDF', true, true)).toEqual({
      kind: 'pdf',
      path: '/d/a.PDF',
    })
    expect(resolveSheetsSaveAsPick('/d/a.ods', false, true)).toEqual({
      kind: 'ods',
      path: '/d/a.ods',
    })
    expect(resolveSheetsSaveAsPick('/d/a.ODS', true, true)).toEqual({
      kind: 'ods',
      path: '/d/a.ODS',
    })
    expect(resolveSheetsSaveAsPick('/d/a.csv', false, true)).toEqual({
      kind: 'csv',
      path: '/d/a.csv',
    })
    expect(resolveSheetsSaveAsPick('/d/a.xlsx', false, true)).toEqual({
      kind: 'workbook',
      path: '/d/a.xlsx',
    })
    // dialogs that do not append the chosen filter's extension (e.g. some Linux
    // desktops) return a bare name: default to the workbook's own format
    expect(resolveSheetsSaveAsPick('/d/a', false, true)).toEqual({
      kind: 'workbook',
      path: '/d/a.xlsx',
    })
    expect(resolveSheetsSaveAsPick('/d/a', true, true)).toEqual({
      kind: 'workbook',
      path: '/d/a.xlsm',
    })
    // a dot in a folder name or a non-copy dot in the file name still appends
    // the workbook extension
    expect(resolveSheetsSaveAsPick('/d/v1.2 notes/Budget', false, true)).toEqual({
      kind: 'workbook',
      path: '/d/v1.2 notes/Budget.xlsx',
    })
    expect(resolveSheetsSaveAsPick('C:\\docs\\Budget', false, true)).toEqual({
      kind: 'workbook',
      path: 'C:\\docs\\Budget.xlsx',
    })
    expect(resolveSheetsSaveAsPick('/d/v1.2 notes', false, true)).toEqual({
      kind: 'workbook',
      path: '/d/v1.2 notes.xlsx',
    })
    // CSV is not offered for a macro workbook: the typed name stays a workbook name
    expect(resolveSheetsSaveAsPick('/d/a.csv', true, true)).toEqual({
      kind: 'workbook',
      path: '/d/a.csv.xlsm',
    })
    // nor is PDF on a first Save: a typed .pdf stays a workbook name, as before
    expect(resolveSheetsSaveAsPick('/d/a.pdf', false, false)).toEqual({
      kind: 'workbook',
      path: '/d/a.pdf.xlsx',
    })
    // nor ODS: a copy pick only exists on the explicit Save As
    expect(resolveSheetsSaveAsPick('/d/a.ods', false, false)).toEqual({
      kind: 'workbook',
      path: '/d/a.ods.xlsx',
    })
    // outside an explicit Save As no copies are offered, so a bare name stays
    // the workbook and keeps its added extension
    expect(resolveSheetsSaveAsPick('/d/a', false, false)).toEqual({
      kind: 'workbook',
      path: '/d/a.xlsx',
    })
    expect(resolveSheetsSaveAsPick('C:\\docs\\Budget', true, false)).toEqual({
      kind: 'workbook',
      path: 'C:\\docs\\Budget.xlsm',
    })
  })

  it('accepts an authorized export target once, for its own tab only', () => {
    const targets = new SaveAsExportTargets()
    targets.authorize(1, '/d/a.pdf')
    expect(targets.take(2, '/d/a.pdf')).toBe(false)
    expect(targets.take(1, '/d/b.pdf')).toBe(false)
    expect(targets.take(1, '/d/a.pdf')).toBe(true)
    expect(targets.take(1, '/d/a.pdf')).toBe(false)
  })

  it('round-trips a PDF pick through the save result schema', () => {
    expect(
      workbookSaveResultSchema.parse({ canceled: true, pdfSaveAsPath: '/tmp/book.pdf' }),
    ).toEqual({ canceled: true, pdfSaveAsPath: '/tmp/book.pdf' })
  })

  it('round-trips an ODS pick through the save result schema', () => {
    expect(
      workbookSaveResultSchema.parse({ canceled: true, odsSaveAsPath: '/tmp/book.ods' }),
    ).toEqual({ canceled: true, odsSaveAsPath: '/tmp/book.ods' })
  })
})

describe('Save As in the workbook tab', () => {
  it('offers only XLSX and preserves restored edits and the recovery copy on cancel', async () => {
    const path = writeWorkbook('Budget.xlsx')
    const store = createRecoveryStore({ userDataDir: userDataDirRef.value })
    const identity = { kind: 'sheets' as const, filePath: path }
    await store.writeCopy(identity, Buffer.from('restored-work'))
    const tab = newTab()
    const opened = await openWorkbook(tab, path)
    expect(opened).toMatchObject({ path, restoredFromRecovery: true })
    const result = await call(
      tab,
      IPC_CHANNELS.saveWorkbook,
      saveRequest(opened.sessionId, 'save-as'),
    )

    expect(result).toEqual({ canceled: true })
    expect(saveDialogs.at(-1)?.defaultPath).toBe(path)
    expect(saveDialogs.at(-1)?.filters?.map((filter) => filter.extensions)).toEqual([['xlsx']])
    expect(sheetsPendingEditCount(tab.id)).toBeGreaterThan(0)
    expect(readFileSync(path, 'utf8')).toBe('original-bytes')
    expect(readFileSync(store.copyPath(identity), 'utf8')).toBe('restored-work')

    // Subsequent recovery and plain Save still belong to the original path.
    const recovery = (await call(
      tab,
      IPC_CHANNELS.writeWorkbookRecovery,
      saveRequest(opened.sessionId, 'save'),
    )) as { ok: boolean }
    expect(recovery.ok).toBe(true)
    const copy = join(userDataDirRef.value, 'sheets-autosave', legacyCopyName(path))
    expect(readFileSync(copy, 'utf8')).toBe('restored-work-saved')
    const saved = (await call(
      tab,
      IPC_CHANNELS.saveWorkbook,
      saveRequest(opened.sessionId, 'save'),
    )) as { canceled: boolean; file?: { path: string } }
    expect(saved.canceled).toBe(false)
    expect(saved.file?.path).toBe(path)
    expect(readFileSync(path, 'utf8')).toBe('restored-work-saved')
    expect(readFileSync(path + '.bak', 'utf8')).toBe('original-bytes')
    expect(existsSync(copy)).toBe(false)
  })

  it('a typed PDF name only saves an XLSX and does not authorize a PDF export', async () => {
    const path = writeWorkbook('Budget.xlsx')
    const tab = newTab()
    const opened = await openWorkbook(tab, path)
    const target = join(dir, 'Budget.pdf')
    saveDialogAnswer.value = target

    const saved = await call(
      tab,
      IPC_CHANNELS.saveWorkbook,
      saveRequest(opened.sessionId, 'save-as'),
    )
    expect(saved).toMatchObject({ canceled: false, file: { path: target + '.xlsx' } })
    expect(saved).not.toHaveProperty('pdfSaveAsPath')
    expect(readFileSync(target + '.xlsx', 'utf8')).toBe('original-bytes-saved')
    expect(readFileSync(path, 'utf8')).toBe('original-bytes')
    expect(existsSync(target)).toBe(false)
    await expect(call(tab, IPC_CHANNELS.exportPdf, pdfRequest(target))).rejects.toThrow(
      'export target was not authorized',
    )
    expect(pdfExports).toEqual([])

    // Export still works independently and asks for its own target.
    expect(await call(tab, IPC_CHANNELS.exportPdf, pdfRequest())).toEqual({ canceled: true })
    expect(pdfExports).toEqual([undefined])
  })

  it('refuses a PDF path no Save As dialog returned for this tab', async () => {
    const path = writeWorkbook('Budget.xlsx')
    const tab = newTab()
    const other = newTab()
    const opened = await openWorkbook(tab, path)
    await openWorkbook(other, writeWorkbook('Other.xlsx'))
    const target = join(dir, 'Budget.pdf')
    saveDialogAnswer.value = target
    await call(tab, IPC_CHANNELS.saveWorkbook, saveRequest(opened.sessionId, 'save-as'))

    await expect(call(other, IPC_CHANNELS.exportPdf, pdfRequest(target))).rejects.toThrow(
      'export target was not authorized',
    )
    await expect(
      call(tab, IPC_CHANNELS.exportPdf, pdfRequest(join(dir, 'elsewhere.pdf'))),
    ).rejects.toThrow('export target was not authorized')
    expect(pdfExports).toEqual([])
  })

  it('an extensionless pick saves in the workbook format (.xlsx) without warning', async () => {
    const path = writeWorkbook('Budget.xlsx')
    const tab = newTab()
    const opened = await openWorkbook(tab, path)
    // some Linux dialogs do not append the chosen filter's extension
    saveDialogAnswer.value = join(dir, 'Copy')

    const saved = (await call(
      tab,
      IPC_CHANNELS.saveWorkbook,
      saveRequest(opened.sessionId, 'save-as'),
    )) as { canceled: boolean; file?: { path: string } }

    expect(saved.canceled).toBe(false)
    expect(saved.file?.path).toBe(join(dir, 'Copy.xlsx'))
    expect(messageBoxes).toHaveLength(0)
    expect(readFileSync(join(dir, 'Copy.xlsx'), 'utf8')).toBe('original-bytes-saved')
    expect(readFileSync(path, 'utf8')).toBe('original-bytes')
    expect(sheetsPendingEditCount(tab.id)).toBe(0)
  })

  it('an extensionless pick on a macro workbook saves as .xlsm without warning', async () => {
    const path = writeWorkbook('Macro.xlsm')
    const tab = newTab()
    const opened = await openWorkbook(tab, path)
    saveDialogAnswer.value = join(dir, 'MacroCopy')

    const saved = (await call(
      tab,
      IPC_CHANNELS.saveWorkbook,
      saveRequest(opened.sessionId, 'save-as'),
    )) as { canceled: boolean; file?: { path: string } }

    expect(saved.canceled).toBe(false)
    expect(saved.file?.path).toBe(join(dir, 'MacroCopy.xlsm'))
    expect(messageBoxes).toHaveLength(0)
    expect(readFileSync(join(dir, 'MacroCopy.xlsm'), 'utf8')).toBe('original-bytes-saved')
    expect(readFileSync(path, 'utf8')).toBe('original-bytes')
    expect(sheetsPendingEditCount(tab.id)).toBe(0)
  })

  it('returning the current name without its suffix saves cleanly to .xlsx', async () => {
    const path = writeWorkbook('Budget.xlsx')
    const tab = newTab()
    const opened = await openWorkbook(tab, path)
    // The dialog may return a bare name even when offered the full path.
    saveDialogAnswer.value = join(dir, 'Budget')

    const saved = (await call(
      tab,
      IPC_CHANNELS.saveWorkbook,
      saveRequest(opened.sessionId, 'save-as'),
    )) as { canceled: boolean; file?: { path: string } }

    expect(saved.canceled).toBe(false)
    expect(saved.file?.path).toBe(path)
    expect(messageBoxes).toHaveLength(0)
    expect(readFileSync(path, 'utf8')).toBe('original-bytes-saved')
    expect(readFileSync(path + '.bak', 'utf8')).toBe('original-bytes')
    expect(readdirSync(dir).sort()).toEqual(['Budget.xlsx', 'Budget.xlsx.bak'])
  })

  it('an added extension that lands on another file asks before replacing it', async () => {
    const path = writeWorkbook('Budget.xlsx')
    const other = writeWorkbook('Report.xlsx')
    const tab = newTab()
    const opened = await openWorkbook(tab, path)
    // the dialog only checked "Report", which does not exist
    saveDialogAnswer.value = join(dir, 'Report')
    messageBoxAnswer.value = 1

    const result = await call(
      tab,
      IPC_CHANNELS.saveWorkbook,
      saveRequest(opened.sessionId, 'save-as'),
    )

    expect(result).toEqual({ canceled: true })
    expect(messageBoxes).toHaveLength(1)
    expect(messageBoxes[0]).toMatchObject({
      type: 'warning',
      message: '"Report.xlsx" already exists.',
      buttons: ['Replace', 'Cancel'],
      cancelId: 1,
    })
    expect(messageBoxes[0]?.detail).toContain('.xlsx')
    expect(readFileSync(other, 'utf8')).toBe('original-bytes')
    expect(readFileSync(path, 'utf8')).toBe('original-bytes')
  })

  it('choosing Replace writes over the other file', async () => {
    const path = writeWorkbook('Budget.xlsx')
    const other = writeWorkbook('Report.xlsx')
    const tab = newTab()
    const opened = await openWorkbook(tab, path)
    saveDialogAnswer.value = join(dir, 'Report')
    messageBoxAnswer.value = 0

    const saved = (await call(
      tab,
      IPC_CHANNELS.saveWorkbook,
      saveRequest(opened.sessionId, 'save-as'),
    )) as { canceled: boolean; file?: { path: string } }

    expect(messageBoxes).toHaveLength(1)
    expect(saved.canceled).toBe(false)
    expect(saved.file?.path).toBe(other)
    expect(readFileSync(other, 'utf8')).toBe('original-bytes-saved')
    expect(readFileSync(path, 'utf8')).toBe('original-bytes')
  })

  it('a typed extension leaves the replace question to the dialog', async () => {
    const path = writeWorkbook('Budget.xlsx')
    const other = writeWorkbook('Report.xlsx')
    const tab = newTab()
    const opened = await openWorkbook(tab, path)
    // the dialog itself confirmed replacing Report.xlsx
    saveDialogAnswer.value = other

    const saved = (await call(
      tab,
      IPC_CHANNELS.saveWorkbook,
      saveRequest(opened.sessionId, 'save-as'),
    )) as { canceled: boolean; file?: { path: string } }

    expect(messageBoxes).toHaveLength(0)
    expect(saved.file?.path).toBe(other)
    expect(readFileSync(other, 'utf8')).toBe('original-bytes-saved')
  })

  it.each(['ods', 'csv'])('a typed .%s name preserves the export and saves XLSX', async (ext) => {
    const path = writeWorkbook('Budget.xlsx')
    const tab = newTab()
    const opened = await openWorkbook(tab, path)
    const target = writeWorkbook('Budget.' + ext, 'previous-export')
    saveDialogAnswer.value = target

    const result = await call(
      tab,
      IPC_CHANNELS.saveWorkbook,
      saveRequest(opened.sessionId, 'save-as'),
    )

    expect(result).toMatchObject({ canceled: false, file: { path: target + '.xlsx' } })
    expect(result).not.toHaveProperty('odsSaveAsPath')
    expect(readFileSync(target, 'utf8')).toBe('previous-export')
    expect(readFileSync(target + '.xlsx', 'utf8')).toBe('original-bytes-saved')
    expect(readFileSync(path, 'utf8')).toBe('original-bytes')
    expect(messageBoxes).toHaveLength(0)
  })

  it('the workbook pick still saves and moves the session to the new file', async () => {
    const path = writeWorkbook('Budget.xlsx')
    const tab = newTab()
    const opened = await openWorkbook(tab, path)
    saveDialogAnswer.value = join(dir, 'Copy.xlsx')

    const saved = (await call(
      tab,
      IPC_CHANNELS.saveWorkbook,
      saveRequest(opened.sessionId, 'save-as'),
    )) as { canceled: boolean; file?: { path: string } }

    expect(saved.canceled).toBe(false)
    expect(saved.file?.path).toBe(join(dir, 'Copy.xlsx'))
    expect(readFileSync(join(dir, 'Copy.xlsx'), 'utf8')).toBe('original-bytes-saved')
    expect(readFileSync(path, 'utf8')).toBe('original-bytes')
    expect(sheetsPendingEditCount(tab.id)).toBe(0)
    expect(messageBoxes).toHaveLength(0)
  })

  it('offers only .xlsm for a macro workbook even when a PDF name is typed', async () => {
    const path = writeWorkbook('Macro.xlsm')
    const tab = newTab()
    const opened = await openWorkbook(tab, path)
    saveDialogAnswer.value = join(dir, 'Macro.pdf')

    const result = await call(
      tab,
      IPC_CHANNELS.saveWorkbook,
      saveRequest(opened.sessionId, 'save-as'),
    )

    expect(saveDialogs.at(-1)?.defaultPath).toBe(path)
    expect(saveDialogs.at(-1)?.filters?.map((filter) => filter.extensions)).toEqual([['xlsm']])
    const copy = join(dir, 'Macro.pdf.xlsm')
    expect(result).toMatchObject({ canceled: false, file: { path: copy } })
    expect(result).not.toHaveProperty('pdfSaveAsPath')
    expect(readFileSync(copy, 'utf8')).toBe('original-bytes-saved')
    expect(existsSync(join(dir, 'Macro.pdf'))).toBe(false)
    expect(pdfExports).toEqual([])
  })

  it('the first Save of a new workbook offers only XLSX and keeps its suggestion', async () => {
    // a new workbook runs from a backing file in a temp folder until its first Save
    const tempDir = mkdtempSync(join(tmpdir(), 'genoffice-sheets-save-as-new-'))
    try {
      const backing = join(tempDir, 'New Spreadsheet.xlsx')
      writeFileSync(backing, 'blank')
      const suggested = join(dir, 'New Spreadsheet.xlsx')
      markSheetsUnsavedNew(backing, suggested, tempDir)
      const tab = newTab()
      queueWorkbookForView(tab as never, backing)
      const opened = (await call(tab, IPC_CHANNELS.selectWorkbook)) as { sessionId: string }
      saveDialogAnswer.value = suggested

      const saved = (await call(
        tab,
        IPC_CHANNELS.saveWorkbook,
        saveRequest(opened.sessionId, 'save'),
      )) as { canceled: boolean }

      expect(saveDialogs.at(-1)?.defaultPath).toBe(suggested)
      expect(saveDialogs.at(-1)?.filters?.map((filter) => filter.extensions)).toEqual([['xlsx']])
      expect(saved.canceled).toBe(false)
      expect(existsSync(suggested)).toBe(true)
    } finally {
      rmSync(tempDir, { recursive: true, force: true })
    }
  })
})
