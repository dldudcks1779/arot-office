// @vitest-environment jsdom
/**
 * Issue #1009: a saved workbook paired the new inputs with the formulas'
 * previous results. Every case edits, saves at once, and reads the saved XML.
 */
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => {
  type Handler = (event: { sender: unknown }, ...args: unknown[]) => unknown
  const handlers = new Map<string, Handler>()
  const exposed = new Map<string, unknown>()
  const bridge: { contents: unknown } = { contents: null }
  const temp = process.env.TEMP ?? process.env.TMPDIR ?? '/tmp'
  const module = {
    app: {
      getPath: () => temp,
      getName: () => 'sheets-test',
      getVersion: () => '0',
      getAppPath: () => temp,
      getLocale: () => 'en-US',
      getSystemLocale: () => 'en-US',
      isPackaged: false,
      on: () => {},
      once: () => {},
      whenReady: () => new Promise(() => {}),
    },
    ipcMain: {
      handle: (channel: string, handler: Handler) => handlers.set(channel, handler),
      on: () => {},
      removeHandler: () => {},
    },
    ipcRenderer: {
      invoke: async (channel: string, ...args: unknown[]) => {
        const handler = handlers.get(channel)
        if (!handler) throw new Error(`handler not registered: ${channel}`)
        return handler({ sender: bridge.contents }, ...args)
      },
      on: () => {},
      send: () => {},
      removeListener: () => {},
    },
    contextBridge: {
      exposeInMainWorld: (key: string, api: unknown) => exposed.set(key, api),
    },
    webFrame: {},
    webUtils: {},
    BrowserWindow: class {
      static fromWebContents(): null {
        return null
      }
    },
    WebContentsView: class {
      webContents = (bridge.contents = {
        id: 901,
        isDestroyed: () => false,
        setWindowOpenHandler: () => {},
        loadURL: () => {},
        send: () => {},
        on: () => {},
        once: () => {},
      })
    },
    clipboard: {},
    desktopCapturer: {},
    dialog: { showMessageBox: async () => ({ response: 1 }) },
    net: {},
    screen: {},
    session: {},
    shell: {},
    systemPreferences: {},
    webContents: { getAllWebContents: () => [], fromId: () => null },
  }
  return { handlers, exposed, bridge, module }
})

vi.mock('electron', () => electron.module)
vi.mock('@genoffice/ai-provider/subscription', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@genoffice/ai-provider/subscription')>()),
  ensureSubscriptionIpc: () => ({}),
  sharedSubscriptionStatuses: () => ({}),
}))

import { t } from '../src/renderer/i18n/locale'
import {
  buildWorkbook,
  calculatesOnOpen,
  openForSave,
  savedCell,
  savedFormula,
  type CalculatedBy,
  type FixtureSheet,
  type SaveSession,
} from './save-recalculation-harness'

process.env.XLSX_SIDECAR_PATH ??= join(
  __dirname,
  '..',
  'native',
  'xlsx-engine',
  'target',
  'release',
  process.platform === 'win32' ? 'xlsx-sidecar.exe' : 'xlsx-sidecar',
)

const TIMEOUT = 60_000

/** The reported workbook: a product, and a second sheet that reads it. */
const REPORTED: FixtureSheet[] = [
  ['Input', { A2: 10, B2: 2, C2: { f: 'A2*B2', v: 20 } }],
  ['Check', { A2: { f: 'Input!C2+7', v: 27 }, B2: { f: 'Input!A2', v: 10 } }],
]

let session: SaveSession | null = null
async function open(sheets: readonly FixtureSheet[], by: CalculatedBy): Promise<SaveSession> {
  session = await openForSave(electron as never, await buildWorkbook(sheets), by)
  return session
}

afterEach(async () => {
  vi.useRealTimers()
  await session?.dispose()
  session = null
})

describe.each<CalculatedBy>(['grid', 'closure', 'sidecar'])(
  'results saved right after an edit, calculated by the %s',
  (by) => {
    it(
      'holds the new results on the edited sheet and on the sheet nobody looked at',
      async () => {
        const book = await open(REPORTED, by)
        book.type('Input', 'A2', 15)
        book.type('Input', 'B2', 3)
        expect(await book.save()).toMatchObject({ ok: true })
        const bytes = book.bytes()
        expect(await savedCell(bytes, 1, 'A2')).toBe('15')
        expect(await savedCell(bytes, 1, 'C2')).toBe('45')
        expect(await savedCell(bytes, 2, 'A2')).toBe('52')
        expect(await savedCell(bytes, 2, 'B2')).toBe('15')
        expect(book.messages.at(-1)).toBe(t('appSaved'))
      },
      TIMEOUT,
    )

    it(
      'keeps the types of results: booleans, texts and errors',
      async () => {
        const book = await open(
          [
            [
              'Data',
              {
                A1: 1,
                B1: { f: 'OR(A1>3,A1<0)', v: false },
                C1: { f: 'IF(B1,"high","low")', v: 'low' },
                D1: { f: '10/(A1-5)', v: -2.5 },
              },
            ],
          ],
          by,
        )
        book.type('Data', 'A1', 5)
        await book.save()
        const bytes = book.bytes()
        expect(await savedCell(bytes, 1, 'B1')).toBe('b:1')
        expect(await savedCell(bytes, 1, 'C1')).toBe('str:high')
        expect(await savedCell(bytes, 1, 'D1')).toBe('e:#DIV/0!')
      },
      TIMEOUT,
    )

    it(
      'writes the result of a formula typed this session',
      async () => {
        const book = await open(REPORTED, by)
        book.type('Input', 'A2', 4)
        book.type('Input', 'D2', '=C2*100')
        await book.save()
        expect(await savedCell(book.bytes(), 1, 'D2')).toBe('800')
      },
      TIMEOUT,
    )

    it(
      'leaves alone every result the edit does not reach, even one the engine disagrees with',
      async () => {
        const book = await open(
          [
            ['Input', { A1: 1, B1: { f: 'A1+1', v: 2 }, A9: 5, B9: { f: 'A9+1', v: 999 } }],
            ['Other', { A1: 7, B1: { f: 'A1*2', v: 888 } }],
          ],
          by,
        )
        book.type('Input', 'A1', 2)
        await book.save()
        expect(book.sent).toEqual([[{ sheetId: 'sheet-1', row: 0, column: 1, value: 3 }]])
        const bytes = book.bytes()
        expect(await savedCell(bytes, 1, 'B9')).toBe('999')
        expect(await savedCell(bytes, 2, 'B1')).toBe('888')
      },
      TIMEOUT,
    )

    it(
      'sends no results with a change of format only',
      async () => {
        const book = await open([['Data', { A1: 1, B1: { f: 'A1+1', v: 999 } }]], by)
        const { recordNeutralStyleEdit } = await import('../src/renderer/edit-journal')
        recordNeutralStyleEdit(book.state.editJournal, 'sheet-1', 0, 0, { bold: true })
        await book.save()
        expect(book.sent).toEqual([[]])
        expect(await savedCell(book.bytes(), 1, 'B1')).toBe('999')
      },
      TIMEOUT,
    )
  },
)

describe('the recalculation answer', () => {
  it(
    'takes boolean results along with the others',
    async () => {
      const book = await open(
        [['Data', { A1: 1, B1: { f: 'A1>3', v: false }, C1: { f: 'A1*2', v: 2 } }]],
        'sidecar',
      )
      const { cells } = await book.api.recalcWorkbook({
        sessionId: book.state.file.sessionId,
        edits: [{ sheetId: 'sheet-1', row: 0, column: 0, input: '5' }],
        reads: [
          { sheetId: 'sheet-1', range: { startRow: 0, endRow: 0, startColumn: 1, endColumn: 2 } },
        ],
      })
      expect(cells).toMatchObject([
        { column: 1, boolean: true, isFormula: true },
        { column: 2, number: 10, isFormula: true },
      ])
    },
    TIMEOUT,
  )
})

describe('a new workbook, saved at once', () => {
  const EMPTY: FixtureSheet[] = [['Sheet1', {}]]
  /** Far below the 30 s a save gives up after: an ordinary save never comes near it. */
  const SOON = 10_000

  it(
    'keeps the shifted formulas of a tiled paste, with their results',
    async () => {
      const book = await open(EMPTY, 'grid')
      book.type('Sheet1', 'A1', 10)
      book.type('Sheet1', 'C1', '=A1&"-x"')
      // row 3's formula follows row 2's: the paste gives its id and no text
      book.paste('Sheet1', {
        A2: { v: 11 },
        A3: { v: 12 },
        C2: { f: '=A2&"-x"', si: 'pasted' },
        C3: { si: 'pasted' },
      })
      const started = Date.now()
      expect(await book.save()).toMatchObject({ ok: true })
      expect(Date.now() - started).toBeLessThan(SOON)
      const bytes = book.bytes()
      expect(await savedFormula(bytes, 1, 'C2')).toBe('A2&"-x"')
      expect(await savedFormula(bytes, 1, 'C3')).toBe('A3&"-x"')
      expect(await savedCell(bytes, 1, 'C1')).toBe('str:10-x')
      expect(await savedCell(bytes, 1, 'C2')).toBe('str:11-x')
      expect(await savedCell(bytes, 1, 'C3')).toBe('str:12-x')
      expect(book.messages.at(-1)).toBe(t('appSaved'))
    },
    TIMEOUT,
  )

  it.each<[string, (book: SaveSession) => unknown]>([
    ['text without any formula', () => {}],
    [
      'an undone formula',
      async (book) => {
        book.type('Sheet1', 'C1', '=A1*2')
        await book.runtime.univerAPI.undo()
      },
    ],
    [
      'an undone and redone formula',
      async (book) => {
        book.type('Sheet1', 'C1', '=A1*2')
        await book.runtime.univerAPI.undo()
        await book.runtime.univerAPI.redo()
      },
    ],
    [
      'a deleted formula',
      (book) => {
        book.type('Sheet1', 'C1', '=1+1')
        book.type('Sheet1', 'C1', null)
      },
    ],
    [
      'a circular reference',
      (book) => {
        book.type('Sheet1', 'C1', '=D1+1')
        book.type('Sheet1', 'D1', '=C1+1')
      },
    ],
  ])(
    'does not wait long after %s',
    async (_what, edit) => {
      const book = await open(EMPTY, 'grid')
      book.type('Sheet1', 'A1', 10)
      await edit(book)
      const started = Date.now()
      expect(await book.save()).toMatchObject({ ok: true })
      expect(Date.now() - started).toBeLessThan(SOON)
      expect(book.messages.at(-1)).toBe(t('appSaved'))
    },
    TIMEOUT,
  )
})

describe('changes other than typed cells', () => {
  it(
    'a removed row leaves the shrunk sum with its new result, at its new place',
    async () => {
      const book = await open(
        [
          ['Data', { A1: 1, A2: 2, A3: 3, A5: { f: 'SUM(A1:A3)', v: 6 } }],
          ['Check', { A1: { f: 'Data!A5*2', v: 12 } }],
        ],
        'grid',
      )
      const { recordStructuralOp } = await import('../src/renderer/edit-journal')
      const sheet = book.runtime.univerAPI.getActiveWorkbook()!.getSheetByName('Data')!
      sheet.deleteRows(2, 1)
      recordStructuralOp(book.state.editJournal, 'sheet-1', {
        kind: 'remove-rows',
        index: 2,
        count: 1,
      })
      await book.save()
      const bytes = book.bytes()
      expect(await savedCell(bytes, 1, 'A4')).toBe('3')
      expect(await savedCell(bytes, 2, 'A1')).toBe('6')
    },
    TIMEOUT,
  )

  it(
    'a sheet added and a sheet renamed this session get their results too',
    async () => {
      const book = await open(REPORTED, 'grid')
      const { recordSheetInsert } = await import('../src/renderer/edit-journal')
      const workbook = book.runtime.univerAPI.getActiveWorkbook()!
      const added = workbook.create('New', 10, 5)
      recordSheetInsert(book.state.editJournal, added.getSheetId(), 'New')
      workbook.getSheetByName('Check')!.setName('Checked')
      book.state.editJournal.sheets.renamed.set('sheet-2', 'Checked')
      book.type('Input', 'A2', 15)
      book.type('New', 'A1', '=Checked!A2*2')
      expect(await book.save()).toMatchObject({ ok: true })
      const bytes = book.bytes()
      expect(await savedCell(bytes, 2, 'A2')).toBe('37')
      expect(await savedCell(bytes, 3, 'A1')).toBe('74')
    },
    TIMEOUT,
  )

  it(
    'a formula the file held no result for gets one',
    async () => {
      const book = await open([['Data', { A1: 1, A2: 2, B2: { f: 'A2*3' } }]], 'grid')
      book.type('Data', 'A1', 9)
      await book.save()
      expect(await savedCell(book.bytes(), 1, 'B2')).toBe('6')
    },
    TIMEOUT,
  )
})

describe('a recalculation that cannot be had', () => {
  it(
    'does not keep the save: the old cache stays, nothing is sent as new, and the user is told',
    async () => {
      const book = await open(REPORTED, 'sidecar')
      ;(book.api as { recalcWorkbook: unknown }).recalcWorkbook = () => new Promise(() => {})
      book.type('Input', 'A2', 15)
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
      const saving = book.save()
      await vi.advanceTimersByTimeAsync(31_000)
      vi.useRealTimers()
      expect(await saving).toMatchObject({ ok: true })
      expect(book.sent).toEqual([[]])
      expect(await savedCell(book.bytes(), 1, 'A2')).toBe('15')
      expect(await savedCell(book.bytes(), 1, 'C2')).toBe('20')
      expect(await calculatesOnOpen(book.bytes())).toBe(true)
      expect(book.messages.at(-1)).toBe(t('appSavedFormulasStale'))
    },
    TIMEOUT,
  )

  it(
    'a workbook whose full load failed saves without the long wait',
    async () => {
      const book = await open(REPORTED, 'grid')
      book.type('Input', 'A2', 15)
      book.state.flags.preloadComplete = false
      const started = Date.now()
      expect(await book.save()).toMatchObject({ ok: true })
      expect(Date.now() - started).toBeLessThan(15_000)
      expect(book.sent).toEqual([[]])
      expect(book.messages.at(-1)).toBe(t('appSavedFormulasStale'))
    },
    TIMEOUT,
  )

  it(
    'an engine that rejects the workbook does not fail the save',
    async () => {
      const book = await open(REPORTED, 'sidecar')
      ;(book.api as { recalcWorkbook: unknown }).recalcWorkbook = async () => {
        throw new Error('The formula engine could not process this workbook.')
      }
      book.type('Input', 'A2', 15)
      expect(await book.save()).toMatchObject({ ok: true })
      expect(book.sent).toEqual([[]])
      expect(book.messages.at(-1)).toBe(t('appSavedFormulasStale'))
    },
    TIMEOUT,
  )

  it(
    'waits out a recalculation that is already running',
    async () => {
      const book = await open(REPORTED, 'sidecar')
      const recalc = book.api.recalcWorkbook.bind(book.api)
      let busy = 2
      ;(book.api as { recalcWorkbook: unknown }).recalcWorkbook = (request: never) => {
        if ((busy -= 1) >= 0) {
          return Promise.reject(new Error('Formula engine is busy with another recalculation.'))
        }
        return recalc(request)
      }
      book.type('Input', 'A2', 15)
      await book.save()
      expect(await savedCell(book.bytes(), 2, 'A2')).toBe('37')
    },
    TIMEOUT,
  )
})

describe('a cell typed while the save waits for results', () => {
  it(
    'saves results that match the cells it saves',
    async () => {
      const book = await open(REPORTED, 'sidecar')
      const recalc = book.api.recalcWorkbook.bind(book.api)
      let typed = false
      ;(book.api as { recalcWorkbook: unknown }).recalcWorkbook = async (request: never) => {
        const result = await recalc(request)
        if (!typed) {
          typed = true
          book.type('Input', 'B2', 5)
        }
        return result
      }
      book.type('Input', 'A2', 15)
      await book.save()
      const bytes = book.bytes()
      expect(await savedCell(bytes, 1, 'B2')).toBe('5')
      expect(await savedCell(bytes, 1, 'C2')).toBe('75')
      expect(await savedCell(bytes, 2, 'A2')).toBe('82')
    },
    TIMEOUT,
  )
})

describe('the sheet on screen follows edits made on another one', () => {
  it(
    'recalculates again when it is shown',
    async () => {
      const book = await open(REPORTED, 'sidecar')
      const { queueFormulaRecalc, loadVisibleRange } = await import('../src/renderer/univer-sync')
      const workbook = book.runtime.univerAPI.getActiveWorkbook()!
      const ref = { current: book.state }
      const show = async (name: string): Promise<void> => {
        const sheet = workbook.getSheetByName(name)!
        workbook.setActiveSheet(sheet)
        await loadVisibleRange(book.runtime, ref, sheet, () => {})
      }
      const checkValue = () => book.state.recalc.overlay.get('sheet-2')?.get('1:0')?.v
      await show('Check')
      queueFormulaRecalc(book.runtime, ref, () => {})
      await vi.waitUntil(() => checkValue() === 27, { timeout: 20_000 })
      await show('Input')
      book.type('Input', 'A2', 15)
      const idle = () => !book.state.recalc.running && book.state.recalc.timer === null
      await vi.waitUntil(idle, { timeout: 20_000 })
      await show('Check')
      await vi.waitUntil(() => checkValue() === 37, { timeout: 20_000 })
      expect(book.shown('Check', 'A2')).toBe(37)
    },
    TIMEOUT,
  )
})
