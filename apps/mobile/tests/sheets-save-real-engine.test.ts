// The phone's save path against the real engine: the desktop sidecar
// executable (the same engine crate the phone links) answers the engine
// lines, and a folder on disk plays the T1 work folder. Runs when
// IEUM_XLSX_SIDECAR_EXE names a built `xlsx-sidecar` (as the engine-lib
// comparison tests do); skipped otherwise.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { IUndoRedoService } from '@univerjs/core'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { MobileDocSession, MobileTransport } from '@genoffice/mobile-bridge/transport'
import { saveWorkbookViaSidecar } from '@genoffice/xlsx-gateway/gateway/xlsx-package-io'
import { buildEditFixture } from '../../sheets/tests/fixture-builder'
import {
  MobileWorkbookSessions,
  callSheetsEngine,
  createMobileDesktopApi,
  installMobileDesktopApi,
  openMobileWorkbook,
} from '../src/renderer/editors/sheets/desktop-api'
import { createLazyWorkbookState } from '../src/renderer/editors/sheets/grid/lazyWorkbook'
import { pcUniverSync } from '../src/renderer/editors/sheets/grid/pcGridModules'
import { createMobileArchiveClient } from '../src/renderer/editors/sheets/save/archiveClient'
import { saveMobileWorkbook } from '../src/renderer/editors/sheets/save/saveWorkbook'
import { ensureWorkFolder } from '../src/renderer/editors/sheets/save/workFolder'
import { mobileVfs } from '../src/renderer/editors/sheets/node-shims/vfs'
import { valueEdit, emptySaveRequest } from './helpers/sheetsSaveRequest'
import { bootGrid, type GridKind } from './helpers/sheetsGridBoot'
import { boot, saveRequest } from './helpers/sheetsToolbarBoot'
import { TYPED } from './helpers/sheetsTypedValues'
import { PICTURE_PARTS, buildPictureFixture } from './helpers/sheetsPictureFixture'

const exe = process.env.IEUM_XLSX_SIDECAR_EXE
const available = exe !== undefined && existsSync(exe)

/** One sidecar process answering protocol lines (as the desktop client drives it). */
function startSidecar(path: string) {
  const child: ChildProcessWithoutNullStreams = spawn(path, [], { stdio: 'pipe' })
  const waiting = new Map<string, (line: string) => void>()
  let pending = ''
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk: string) => {
    pending += chunk
    for (let index = pending.indexOf('\n'); index >= 0; index = pending.indexOf('\n')) {
      const line = pending.slice(0, index)
      pending = pending.slice(index + 1)
      const id = (JSON.parse(line) as { requestId: string }).requestId
      waiting.get(id)?.(line)
      waiting.delete(id)
    }
  })
  return {
    request(line: string): Promise<string> {
      const id = (JSON.parse(line) as { requestId: string }).requestId
      return new Promise((resolve) => {
        waiting.set(id, resolve)
        child.stdin.write(`${line}\n`)
      })
    },
    stop: () => child.kill(),
  }
}

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

describe.skipIf(!available)('the phone save path on the real engine', () => {
  let root: string
  let sidecar: ReturnType<typeof startSidecar>
  const originals = new Map<string, Uint8Array>()
  let counter = 0

  const client: { transport: MobileTransport } = {
    transport: {
      async invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
        const inside = (value: unknown) => {
          const path = String(value)
          if (!path.startsWith(`${root}/`)) throw new Error(`outside the work folder: ${path}`)
          return path
        }
        switch (command) {
          case 'mobile_sheets_request':
            return JSON.parse(await sidecar.request(String(args.line))) as T
          case 'mobile_sheets_copy_session_to_temp': {
            const path = `${root}/f-${(counter += 1)}.${String(args.ext)}`
            const bytes = originals.get(String(args.sessionId))!
            writeFileSync(path, bytes)
            return { path, size: bytes.byteLength } as T
          }
          case 'mobile_sheets_temp_new_path':
            return { path: `${root}/f-${(counter += 1)}.${String(args.ext)}` } as T
          case 'mobile_sheets_temp_root':
            return { path: root } as T
          case 'mobile_sheets_temp_mkdir':
            mkdirSync(inside(args.path), { recursive: true })
            return { ok: true } as T
          case 'mobile_sheets_temp_rename':
            renameSync(inside(args.from), inside(args.to))
            return { ok: true } as T
          case 'mobile_sheets_temp_copy':
            copyFileSync(inside(args.from), inside(args.to))
            return { ok: true } as T
          case 'mobile_sheets_temp_stat': {
            const path = inside(args.path)
            if (!existsSync(path)) return null as T
            const info = statSync(path)
            return { size: info.size, isFile: info.isFile(), isDir: info.isDirectory() } as T
          }
          case 'mobile_sheets_temp_read_raw':
            return new Uint8Array(readFileSync(inside(args.path))).buffer as T
          case 'mobile_sheets_temp_write_text':
            writeFileSync(inside(args.path), String(args.text))
            return { ok: true } as T
          case 'mobile_sheets_temp_append_text':
            appendFileSync(inside(args.path), String(args.text))
            return { ok: true } as T
          case 'mobile_sheets_temp_write_bytes':
            writeFileSync(inside(args.path), Buffer.from(String(args.bytesBase64), 'base64'))
            return { ok: true } as T
          case 'mobile_sheets_temp_append_bytes':
            appendFileSync(inside(args.path), Buffer.from(String(args.bytesBase64), 'base64'))
            return { ok: true } as T
          case 'mobile_sheets_temp_delete':
            rmSync(inside(args.path), { recursive: true, force: true })
            return { ok: true } as T
          case 'mobile_sheets_save_to_original': {
            const bytes = new Uint8Array(readFileSync(inside(args.path)))
            originals.set(String(args.sessionId), bytes)
            return { ok: true, size: bytes.byteLength } as T
          }
          default:
            throw new Error(`test device: ${command}`)
        }
      },
      async listen() {
        return () => {}
      },
    },
  }

  const document = (ext: string): MobileDocSession => ({
    sessionId: 'doc-1',
    docKey: 'key-1',
    name: `book.${ext}`,
    ext,
    format: ext as MobileDocSession['format'],
    writable: true,
    ephemeral: false,
  })

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'ieum-sheets-save-')).replace(/\\/g, '/')
    sidecar = startSidecar(exe!)
  })

  afterAll(() => {
    sidecar?.stop()
    if (root) rmSync(root, { recursive: true, force: true })
  })

  async function manifest(path: string) {
    return (await callSheetsEngine(client, 'archive_manifest', { path })) as {
      entries: { name: string; crc32: number; compressedSize: number }[]
    }
  }

  it('saves an edit: only the reported entries change, the result reopens, the next save chains on it', async () => {
    const original = new Uint8Array(await buildEditFixture())
    originals.set('doc-1', original)
    const sessions = new MobileWorkbookSessions()
    const file = await openMobileWorkbook(client, sessions, {
      session: document('xlsx'),
      locale: 'en',
    })
    const outcome = await saveMobileWorkbook(
      { client, sessions, locale: 'en' },
      valueEdit(file.sessionId, file.sheets[0]!.id, 0, 0, 'World'),
    )
    expect(outcome.touchedEntries).toEqual(['xl/workbook.xml', 'xl/worksheets/sheet1.xml'])
    const before = `${root}/before.xlsx`
    const after = `${root}/after.xlsx`
    writeFileSync(before, original)
    writeFileSync(after, originals.get('doc-1')!)
    const was = new Map((await manifest(before)).entries.map((entry) => [entry.name, entry]))
    for (const entry of (await manifest(after)).entries) {
      if (outcome.touchedEntries.includes(entry.name)) continue
      // Untouched entries are the original's compressed bytes (same CRC and size).
      expect(entry).toEqual(was.get(entry.name))
    }
    const second = await saveMobileWorkbook(
      { client, sessions, locale: 'en' },
      valueEdit(outcome.file.sessionId, outcome.file.sheets[0]!.id, 1, 0, 'Second'),
    )
    expect(second.wroteOriginal).toBe(true)
    const zip = await JSZip.loadAsync(originals.get('doc-1')!)
    const sheet = await zip.file('xl/worksheets/sheet1.xml')!.async('text')
    expect(sheet).toContain('World')
    expect(sheet).toContain('Second')
    await callSheetsEngine(client, 'close', { sessionId: second.file.sessionId })
  })

  it('writes the selected public font name as a style-only edit in XLSX', async () => {
    originals.set('doc-1', new Uint8Array(await buildEditFixture()))
    const sessions = new MobileWorkbookSessions()
    const file = await openMobileWorkbook(client, sessions, {
      session: document('xlsx'),
      locale: 'en',
    })
    const request = valueEdit(file.sessionId, file.sheets[0]!.id, 0, 0, 'not written')
    const result = await saveMobileWorkbook(
      { client, sessions, locale: 'en' },
      {
        ...request,
        edits: request.edits.map((edit) => ({
          ...edit,
          writeValue: false,
          style: { fontFamily: '나눔고딕' },
        })),
      },
    )
    try {
      const saved = await JSZip.loadAsync(originals.get('doc-1')!)
      expect(await saved.file('xl/styles.xml')!.async('text')).toContain('val="나눔고딕"')
      const sheet = await saved.file('xl/worksheets/sheet1.xml')!.async('text')
      expect(sheet).toMatch(/<c\b[^>]*\br="A1"[^>]*\bs="[1-9]\d*"/)
      expect(sheet).not.toContain('not written')
    } finally {
      await callSheetsEngine(client, 'close', { sessionId: result.file.sessionId })
    }
  })

  it('an unchanged save gives the original back byte for byte', async () => {
    const original = new Uint8Array(await buildEditFixture())
    originals.set('doc-1', original)
    const sessions = new MobileWorkbookSessions()
    const file = await openMobileWorkbook(client, sessions, {
      session: document('xlsx'),
      locale: 'en',
    })
    const outcome = await saveMobileWorkbook(
      { client, sessions, locale: 'en' },
      emptySaveRequest(file.sessionId),
    )
    expect(outcome.unchanged).toBe(true)
    expect(sha(originals.get('doc-1')!)).toBe(sha(original))
    await callSheetsEngine(client, 'close', { sessionId: outcome.file.sessionId })
  })

  it('saves filter criteria and hidden rows and restores both from the written XLSX', async () => {
    const original = await JSZip.loadAsync(await buildEditFixture())
    const part = 'xl/worksheets/sheet1.xml'
    original.file(
      part,
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
        <row r="1"><c r="A1" t="inlineStr"><is><t>Region</t></is></c></row>
        <row r="2"><c r="A2" t="inlineStr"><is><t>North</t></is></c><c r="B2"><v>30</v></c></row>
        <row r="3"><c r="A3" t="inlineStr"><is><t>South</t></is></c><c r="B3"><v>10</v></c></row>
        <row r="4"><c r="A4" t="inlineStr"><is><t>North</t></is></c><c r="B4"><v>20</v></c></row>
      </sheetData></worksheet>`,
    )
    originals.set('doc-1', await original.generateAsync({ type: 'uint8array' }))
    const sessions = new MobileWorkbookSessions()
    installMobileDesktopApi(createMobileDesktopApi(client, sessions))
    const open = () =>
      openMobileWorkbook(client, sessions, { session: document('xlsx'), locale: 'en' })
    const { runtime, lazyWorkbookRef, uninstall, univer } = boot()
    const load = async (file: Awaited<ReturnType<typeof open>>) => {
      pcUniverSync.clearLazyState(lazyWorkbookRef.current)
      const state = createLazyWorkbookState(file)
      lazyWorkbookRef.current = state
      pcUniverSync.loadWorkbookSkeleton(runtime, file)
      const sheet = runtime.univerAPI.getActiveWorkbook()!.getActiveSheet()
      await pcUniverSync.loadVisibleRange(runtime, lazyWorkbookRef, sheet, () => undefined)
      state.flags.preloadComplete = true
      return sheet
    }
    try {
      const sheet = await load(await open())
      expect(sheet.getRange('A3').getValue()).toBe('South')
      const filter = sheet.getRange('A1:B4').createFilter()!
      filter.setColumnFilterCriteria(0, { colId: 0, filters: { filters: ['North'] } })
      expect(filter.getFilteredOutRows()).toEqual([2])

      const outcome = await saveMobileWorkbook(
        { client, sessions, locale: 'en' },
        await saveRequest(runtime, lazyWorkbookRef),
      )
      const saved = await JSZip.loadAsync(originals.get('doc-1')!)
      const xml = await saved.file(part)!.async('text')
      expect(xml).toContain('<autoFilter ref="A1:B4">')
      expect(xml).toContain('<filter val="North"/>')
      expect(xml).toMatch(/<row r="3"[^>]* hidden="1"/)
      await callSheetsEngine(client, 'close', { sessionId: outcome.file.sessionId })

      const reopened = await open()
      const savedSheet = await load(reopened)
      await vi.waitFor(() => expect(savedSheet.getFilter()?.getFilteredOutRows()).toEqual([2]), {
        timeout: 10_000,
      })
      expect(savedSheet.getSheet().getRowFiltered(2)).toBe(true)
      savedSheet.getFilter()!.removeColumnFilterCriteria(0)
      expect(savedSheet.getSheet().getRowFiltered(2)).toBe(false)
      await callSheetsEngine(client, 'close', { sessionId: reopened.sessionId })
    } finally {
      Reflect.deleteProperty(window, 'desktopApi')
      uninstall()
      univer.dispose()
    }
  }, 120_000)

  it('writes what is typed as the desktop does', async () => {
    const part = 'xl/worksheets/sheet1.xml'
    const typed = async (kind: GridKind) => {
      const zip = await JSZip.loadAsync(await buildEditFixture())
      zip.file(
        part,
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
          <row r="1"><c r="A1"><v>5</v></c></row><row r="60"><c r="A60"><v>1</v></c></row>
        </sheetData></worksheet>`,
      )
      originals.set('doc-1', await zip.generateAsync({ type: 'uint8array' }))
      const sessions = new MobileWorkbookSessions()
      installMobileDesktopApi(createMobileDesktopApi(client, sessions))
      const file = await openMobileWorkbook(client, sessions, {
        session: document('xlsx'),
        locale: 'en',
      })
      const grid = await bootGrid(kind, file, { stream: true })
      try {
        // over the number the file has, then each text in a cell of its own
        await grid.type(0, 0, '77')
        for (const [index, { text }] of TYPED.entries()) await grid.type(index + 1, 0, text)
        const outcome = await saveMobileWorkbook(
          { client, sessions, locale: 'en' },
          await saveRequest(grid.runtime, grid.lazyWorkbookRef),
        )
        await callSheetsEngine(client, 'close', { sessionId: outcome.file.sessionId })
      } finally {
        Reflect.deleteProperty(window, 'desktopApi')
        grid.dispose()
      }
      const saved = await JSZip.loadAsync(originals.get('doc-1')!)
      const sheet = await saved.file(part)!.async('text')
      const styles = await saved.file('xl/styles.xml')!.async('text')
      const cells = new Map<string, string>()
      for (const [cell, ref] of sheet.matchAll(/<c r="(A\d+)"[^>]*(?:\/>|>.*?<\/c>)/g)) {
        cells.set(ref!, cell)
      }
      return { cells, styles }
    }
    const phone = await typed('phone')
    const pc = await typed('pc')
    if (process.env.IEUM_TYPED_TABLE) {
      const rows = TYPED.map(({ text }, index) => {
        const ref = `A${index + 2}`
        return [text, pc.cells.get(ref), phone.cells.get(ref)].join(' | ')
      })
      writeFileSync(process.env.IEUM_TYPED_TABLE, `${rows.join('\n')}\n\n${phone.styles}`)
    }
    expect(phone.cells.get('A1')).toMatch(/^<c r="A1"[^>]*><v>77<\/v><\/c>$/)
    expect(phone.cells.get('A1')).not.toContain('t=')
    expect(Object.fromEntries(phone.cells)).toEqual(Object.fromEntries(pc.cells))
    expect(phone.styles).toBe(pc.styles)
  }, 180_000)

  it("keeps to the file's own protection and validation", async () => {
    const { installProtectionGuard } =
      await import('../src/renderer/editors/sheets/grid/protectionGuard')
    const { installValidationStop } =
      await import('../src/renderer/editors/sheets/grid/validationStop')
    const refusedBy = async (rules: string, edits: readonly [number, number, string][]) => {
      const zip = await JSZip.loadAsync(await buildEditFixture())
      zip.file(
        'xl/worksheets/sheet1.xml',
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
          <row r="1"><c r="A1"><v>5</v></c></row>
        </sheetData>${rules}</worksheet>`,
      )
      originals.set('doc-1', await zip.generateAsync({ type: 'uint8array' }))
      const sessions = new MobileWorkbookSessions()
      installMobileDesktopApi(createMobileDesktopApi(client, sessions))
      const file = await openMobileWorkbook(client, sessions, {
        session: document('xlsx'),
        locale: 'en',
      })
      const grid = await bootGrid('phone', file, { stream: true })
      const notices: string[] = []
      const notify = (message: string) => notices.push(message)
      const protection = installProtectionGuard(grid.runtime, {
        getState: () => grid.state,
        isViewMode: () => false,
        notify,
      })
      const validation = installValidationStop(grid.runtime, { notify })
      try {
        for (const [row, column, text] of edits) await grid.type(row, column, text)
        const { edits: sent } = await saveRequest(grid.runtime, grid.lazyWorkbookRef)
        await callSheetsEngine(client, 'close', { sessionId: file.sessionId })
        return { notices, sent: sent.map(({ row, column, value }) => [row, column, value]) }
      } finally {
        Reflect.deleteProperty(window, 'desktopApi')
        protection.dispose()
        validation.dispose()
        grid.dispose()
      }
    }
    const protectedSheet = await refusedBy(
      '<sheetProtection sheet="1" objects="1" scenarios="1"/><protectedRanges><protectedRange name="open" sqref="B3:B4"/></protectedRanges>',
      [
        [0, 0, '77'],
        [2, 1, '12'],
      ],
    )
    expect(protectedSheet.notices).toHaveLength(1)
    expect(protectedSheet.sent).toEqual([[2, 1, 12]])
    const rule = (errorStyle: string) =>
      `<dataValidations count="1"><dataValidation type="whole" operator="between" ${errorStyle} allowBlank="1" showErrorMessage="1" error="1 to 10" sqref="B1:B8"><formula1>1</formula1><formula2>10</formula2></dataValidation></dataValidations>`
    const stopped = await refusedBy(rule('errorStyle="stop"'), [
      [0, 1, '999'],
      [1, 1, '7'],
    ])
    expect(stopped.notices).toEqual(['1 to 10'])
    expect(stopped.sent).toEqual([[1, 1, 7]])
    const warned = await refusedBy(rule('errorStyle="warning"'), [[0, 1, '999']])
    expect(warned).toEqual({ notices: [], sent: [[0, 1, 999]] })
  }, 180_000)

  it('leaves a cell as the file has it after a refused or an undone edit', async () => {
    const { installProtectionGuard } =
      await import('../src/renderer/editors/sheets/grid/protectionGuard')
    const { installValidationStop } =
      await import('../src/renderer/editors/sheets/grid/validationStop')
    const part = 'xl/worksheets/sheet1.xml'
    // s="1" is bold: column B, row 5, the empty cell D1; A1 is a plain number
    const sheetXml = (rules: string) =>
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="2" max="2" width="12" style="1"/></cols><sheetData><row r="1"><c r="A1"><v>5</v></c><c r="D1" s="1"/></row><row r="5" s="1" customFormat="1"><c r="A5"><v>5</v></c></row></sheetData>${rules}</worksheet>`
    const STOP =
      '<dataValidations count="1"><dataValidation type="whole" operator="between" errorStyle="stop" allowBlank="1" showErrorMessage="1" error="1 to 10" sqref="A1:D9"><formula1>1</formula1><formula2>10</formula2></dataValidation></dataValidations>'
    const PROTECTED = '<sheetProtection sheet="1" objects="1" scenarios="1"/>'
    const places = [
      ['a styled column', 2, 1],
      ['a styled row', 4, 2],
      ['a styled cell', 0, 3],
      ['a plain cell', 2, 2],
      ['a number', 0, 0],
      ['a number in a styled row', 4, 0],
    ] as const
    for (const [rules, undo] of [
      [STOP, false],
      [PROTECTED, false],
      ['', true],
    ] as const) {
      const zip = await JSZip.loadAsync(await buildEditFixture())
      zip.file(part, sheetXml(rules))
      originals.set('doc-1', await zip.generateAsync({ type: 'uint8array' }))
      const sessions = new MobileWorkbookSessions()
      installMobileDesktopApi(createMobileDesktopApi(client, sessions))
      const open = () =>
        openMobileWorkbook(client, sessions, { session: document('xlsx'), locale: 'en' })
      const file = await open()
      const grid = await bootGrid('phone', file, { stream: true })
      const notices: string[] = []
      const notify = (message: string) => notices.push(message)
      const protection = installProtectionGuard(grid.runtime, {
        getState: () => grid.state,
        isViewMode: () => false,
        notify,
      })
      const validation = installValidationStop(grid.runtime, { notify })
      const shown = () =>
        places.map(([, row, column]) => [
          grid.sheet.getRange(row, column).getDisplayValue(),
          grid.sheet.getSheet().getComposedCellStyle(row, column).bl,
          grid.sheet.getRange(row, column).getNumberFormat(),
        ])
      const before = shown()
      const settled = () => new Promise((resolve) => setTimeout(resolve, 30))
      try {
        for (const [, row, column] of places) {
          // a percentage brings its number format along
          for (const text of ['999', '999%']) {
            await grid.type(row, column, text)
            if (undo) await grid.runtime.univerAPI.undo()
            await settled()
          }
        }
        expect(notices).toHaveLength(undo ? 0 : places.length * 2)
        expect(shown()).toEqual(before)
        // one edit, so that the engine writes the sheet
        if (rules === PROTECTED) protection.dispose()
        await grid.type(8, 5, '1')
        const request = await saveRequest(grid.runtime, grid.lazyWorkbookRef)
        expect(request.edits.map(({ row, column }) => [row, column])).toEqual([[8, 5]])
        const outcome = await saveMobileWorkbook({ client, sessions, locale: 'en' }, request)
        await callSheetsEngine(client, 'close', { sessionId: outcome.file.sessionId })
      } finally {
        protection.dispose()
        validation.dispose()
        grid.dispose()
      }
      const saved = await JSZip.loadAsync(originals.get('doc-1')!)
      const rows = (xml: string) => xml.match(/<row .*<\/row>/s)![0]
      const xml = await saved.file(part)!.async('text')
      expect(rows(xml).replace(/<row r="9".*<\/row>/s, '')).toBe(rows(sheetXml(rules)))
      expect(xml).toContain('<col min="2" max="2" width="12" style="1"/>')
      // and it looks so when it is opened again
      const reopened = await open()
      const again = await bootGrid('phone', reopened, { stream: true })
      try {
        expect(
          places.map(([, row, column]) => [
            again.sheet.getRange(row, column).getDisplayValue(),
            again.sheet.getSheet().getComposedCellStyle(row, column).bl,
            again.sheet.getRange(row, column).getNumberFormat(),
          ]),
        ).toEqual(before)
      } finally {
        await callSheetsEngine(client, 'close', { sessionId: reopened.sessionId })
        again.dispose()
      }
      Reflect.deleteProperty(window, 'desktopApi')
    }
  }, 300_000)

  it('saves what the screen shows, and undo after a save changes nothing (the phone keeps no undo across a save)', async () => {
    const part = 'xl/worksheets/sheet1.xml'
    const zip = await JSZip.loadAsync(await buildEditFixture())
    zip.file(
      part,
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="2" max="2" width="12" style="1"/></cols><sheetData><row r="1"><c r="A1"><v>5</v></c><c r="D1" s="1"><v>4</v></c></row></sheetData></worksheet>`,
    )
    originals.set('doc-1', await zip.generateAsync({ type: 'uint8array' }))
    const sessions = new MobileWorkbookSessions()
    installMobileDesktopApi(createMobileDesktopApi(client, sessions))
    const open = () =>
      openMobileWorkbook(client, sessions, { session: document('xlsx'), locale: 'en' })
    const grid = await bootGrid('phone', await open(), { stream: true })
    const reload = async (file: Awaited<ReturnType<typeof open>>) => {
      // as the phone does after a save: the saved file in place of the edited one
      pcUniverSync.clearLazyState(grid.lazyWorkbookRef.current)
      const state = createLazyWorkbookState(file)
      grid.lazyWorkbookRef.current = state
      pcUniverSync.loadWorkbookSkeleton(grid.runtime, file)
      const sheet = grid.runtime.univerAPI.getActiveWorkbook()!.getActiveSheet()
      await pcUniverSync.loadVisibleRange(grid.runtime, grid.lazyWorkbookRef, sheet, () => {})
      state.flags.preloadComplete = true
      return sheet
    }
    const look = (sheet: ReturnType<typeof grid.workbook.getActiveSheet>) =>
      [0, 1, 2, 3].flatMap((row) =>
        [0, 1, 2, 3].map((column) => [
          sheet.getRange(row, column).getDisplayValue(),
          sheet.getRange(row, column).getNumberFormat(),
        ]),
      )
    const save = async () => {
      const request = await saveRequest(grid.runtime, grid.lazyWorkbookRef)
      const outcome = await saveMobileWorkbook({ client, sessions, locale: 'en' }, request)
      return reload(outcome.file)
    }
    const undo = async (times: number) => {
      for (let i = 0; i < times; i += 1) await grid.runtime.univerAPI.undo()
    }
    try {
      let sheet = grid.workbook.getActiveSheet()
      const typeAt = async (row: number, column: number, text: string) => {
        const live = grid.runtime.univerAPI.getActiveWorkbook()!.getActiveSheet()
        live.setActiveRange(live.getRange(row, column))
        await grid.type(row, column, text)
      }
      await typeAt(0, 0, '12%')
      await typeAt(0, 3, '50%')
      await typeAt(1, 1, '1,234')
      sheet.getRange('A3:B3').merge()
      sheet.insertRowBefore(2)
      // an AI batch
      const service = grid.injector.get(IUndoRedoService)
      const batch = service.__tempBatchingUndoRedo(grid.workbook.getId())
      sheet.getRange('C1:C2').setValues([[7], ['x']])
      batch.dispose()
      sheet = await save()
      const afterFirst = look(sheet)
      await undo(6)
      const shown = look(grid.runtime.univerAPI.getActiveWorkbook()!.getActiveSheet())
      sheet = await save()
      await undo(2)
      await typeAt(0, 0, '25%')
      await undo(1)
      const shownLast = look(grid.runtime.univerAPI.getActiveWorkbook()!.getActiveSheet())
      sheet = await save()
      const reopened = await reload(await open())
      expect(look(reopened)).toEqual(shownLast)
      // undo after a save does nothing on the phone
      expect(shown).toEqual(afterFirst)
    } finally {
      Reflect.deleteProperty(window, 'desktopApi')
      grid.dispose()
    }
  }, 180_000)

  it('keeps the pictures: showing them adds nothing to a save, and an edit leaves their parts as they were', async () => {
    const { installSheetPictures } =
      await import('../src/renderer/editors/sheets/grid/sheetPictures')
    const { CanvasFloatDomService } = await import('@univerjs/ui')
    const original = await buildPictureFixture()
    originals.set('doc-1', original)
    const sessions = new MobileWorkbookSessions()
    installMobileDesktopApi(createMobileDesktopApi(client, sessions))
    const file = await openMobileWorkbook(client, sessions, {
      session: document('xlsx'),
      locale: 'en',
    })
    const pictureIds = (opened: typeof file) => ({
      floating: opened.visuals.map(({ kind, sheetId, anchor }) => ({ kind, sheetId, anchor })),
      inCell: opened.sheets.map((sheet) =>
        sheet.cellImages.map(({ row, column }) => [row, column]),
      ),
    })
    expect(pictureIds(file).floating.map((visual) => visual.kind)).toEqual(['image'])
    expect(pictureIds(file).inCell).toEqual([[[7, 1]]])
    const grid = await bootGrid('phone', file, { stream: true })
    const pictures = installSheetPictures(grid.runtime, grid.lazyWorkbookRef)
    try {
      pictures.queue()
      await vi.waitFor(
        () => expect(grid.injector.get(CanvasFloatDomService).domLayers).toHaveLength(2),
        { timeout: 10_000 },
      )
      // the bytes come from the engine the phone links
      const media = await window.desktopApi.readWorkbookMedia({
        sessionId: file.sessionId,
        visualId: file.visuals[0]!.id,
      })
      expect(media.mediaType).toBe('image/png')
      // nothing to save: the unchanged save is the original, byte for byte
      const outcome = await saveMobileWorkbook(
        { client, sessions, locale: 'en' },
        await saveRequest(grid.runtime, grid.lazyWorkbookRef),
      )
      expect(outcome.unchanged).toBe(true)
      expect(sha(originals.get('doc-1')!)).toBe(sha(original))
      await callSheetsEngine(client, 'close', { sessionId: outcome.file.sessionId })
    } finally {
      pictures.dispose()
      Reflect.deleteProperty(window, 'desktopApi')
      grid.dispose()
    }

    // an edit: the cells' part changes, the pictures' parts do not, and they open again the same
    const edited = await openMobileWorkbook(client, sessions, {
      session: document('xlsx'),
      locale: 'en',
    })
    const saved = await saveMobileWorkbook(
      { client, sessions, locale: 'en' },
      valueEdit(edited.sessionId, edited.sheets[0]!.id, 0, 0, 'Edited'),
    )
    for (const part of PICTURE_PARTS) expect(saved.touchedEntries).not.toContain(part)
    const before = `${root}/pictures-before.xlsx`
    const after = `${root}/pictures-after.xlsx`
    writeFileSync(before, original)
    writeFileSync(after, originals.get('doc-1')!)
    const was = new Map((await manifest(before)).entries.map((entry) => [entry.name, entry]))
    const now = new Map((await manifest(after)).entries.map((entry) => [entry.name, entry]))
    for (const part of PICTURE_PARTS) expect(now.get(part), part).toEqual(was.get(part))
    await callSheetsEngine(client, 'close', { sessionId: saved.file.sessionId })
    const reopened = await openMobileWorkbook(client, new MobileWorkbookSessions(), {
      session: document('xlsx'),
      locale: 'en',
    })
    expect(pictureIds(reopened)).toEqual(pictureIds(file))
    await callSheetsEngine(client, 'close', { sessionId: reopened.sessionId })
  }, 180_000)

  it('why the unchanged save skips the engine: an empty plan through save_archive rewrites the zip directory', async () => {
    const source = `${root}/empty-source.xlsx`
    const target = `${root}/empty-target.xlsx`
    const original = new Uint8Array(await buildEditFixture())
    writeFileSync(source, original)
    await ensureWorkFolder(client)
    const result = await saveWorkbookViaSidecar({
      client: createMobileArchiveClient(client, mobileVfs),
      sourcePath: source,
      targetPath: target,
      edits: [],
    })
    // Planning an empty request still marks the workbook for recalculation
    // (fullCalcOnLoad), so its bytes differ: the phone copies the snapshot instead.
    const saved = new Uint8Array(readFileSync(target))
    expect(result.touchedEntries).toEqual(['xl/workbook.xml'])
    expect(sha(saved)).not.toBe(sha(original))
  })
})
