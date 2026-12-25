// PC save parity test for conditional formatting (V5) on the real Rust engine:
// compares saved XML (<conditionalFormatting> in sheet1.xml and <dxfs> in
// styles.xml) byte-for-byte between the mobile CF model path and the desktop
// path across all 4 OOXML rule types (highlight, data bar, color scale, icon
// set), plus update, priority move, delete, undo, reopen roundtrip, and x14
// extension preservation / twin removal.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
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
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  CFNumberOperator,
  CFRuleType,
  CFValueType,
  IIconSetType,
  UniverSheetsConditionalFormattingPlugin,
} from '@univerjs/sheets-conditional-formatting'
import '@univerjs/sheets-conditional-formatting/facade'
import type { MobileDocSession, MobileTransport } from '@genoffice/mobile-bridge/transport'
import { saveWorkbookViaSidecar } from '@genoffice/xlsx-gateway/gateway/xlsx-package-io'
import { setModuleLang, t } from '../../sheets/src/renderer/i18n/locale'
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
import { getX14CfIds } from '../src/renderer/editors/sheets/journal/x14Cf'
import { mobileVfs } from '../src/renderer/editors/sheets/node-shims/vfs'
import { createMobileArchiveClient } from '../src/renderer/editors/sheets/save/archiveClient'
import { saveMobileWorkbook } from '../src/renderer/editors/sheets/save/saveWorkbook'
import { ensureWorkFolder } from '../src/renderer/editors/sheets/save/workFolder'
import {
  addCfRule,
  buildRuleFromDraft,
  clearRangeCfRules,
  clearSheetCfRules,
  createDefaultDraft,
  deleteCfRule,
  isRuleEditable,
  moveCfRule,
  readSheetCfRules,
  updateCfRule,
} from '../src/renderer/editors/sheets/toolbar/cfModel'
import { boot, saveRequest } from './helpers/sheetsToolbarBoot'

// Real desktop CF helpers loaded via Vite glob (same boundary as pcGridModules.ts).
interface PcCfSyncModule {
  applyAiConditionalFormat(
    worksheet: ReturnType<
      NonNullable<
        ReturnType<ReturnType<typeof boot>['runtime']['univerAPI']['getActiveWorkbook']>
      >['getActiveSheet']
    >,
    op: {
      readonly op: 'add_conditional_format'
      readonly sheetId: string
      readonly range: string
      readonly rule: Record<string, unknown>
    },
  ): void
  collectCfStates(
    runtime: ReturnType<typeof boot>['runtime'],
    state: NonNullable<ReturnType<typeof boot>['lazyWorkbookRef']['current']>,
  ): {
    sheetId: string
    rules: {
      ranges: { startRow: number; endRow: number; startColumn: number; endColumn: number }[]
      stopIfTrue: boolean
      rule: Record<string, unknown>
    }[]
  }[]
}

const pcCfSync = Object.values(
  import.meta.glob<PcCfSyncModule>('../../sheets/src/renderer/univer-sync.ts', { eager: true }),
)[0]!

const exe = process.env.IEUM_XLSX_SIDECAR_EXE
const available = exe !== undefined && existsSync(exe)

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

describe.skipIf(!available)('conditional formatting PC save parity on the real engine', () => {
  let root: string
  let sidecar: ReturnType<typeof startSidecar>
  const originals = new Map<string, Uint8Array>()
  let counter = 0

  const client: { transport: MobileTransport } = {
    transport: {
      async invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
        const inside = (value: unknown) => {
          const path = String(value)
          if (!path.startsWith(`${root}/`)) throw new Error(`outside work folder: ${path}`)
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

  const doc = (): MobileDocSession => ({
    sessionId: 'doc-cf',
    docKey: 'key-cf',
    name: 'cf-book.xlsx',
    ext: 'xlsx',
    format: 'xlsx',
    writable: true,
    ephemeral: false,
  })

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'ieum-sheets-cf-')).replace(/\\/g, '/')
    sidecar = startSidecar(exe!)
  })

  afterAll(() => {
    sidecar?.stop()
    if (root) rmSync(root, { recursive: true, force: true })
  })

  async function runScenario(
    sheetXml: string,
    mutate: (ctx: {
      runtime: ReturnType<typeof boot>['runtime']
      sheetId: string
      unitId: string
      messages: string[]
      lazyWorkbookRef: ReturnType<typeof boot>['lazyWorkbookRef']
    }) => Promise<void>,
  ) {
    setModuleLang('en')
    const zip = await JSZip.loadAsync(await buildEditFixture())
    zip.file('xl/worksheets/sheet1.xml', sheetXml)
    originals.set('doc-cf', await zip.generateAsync({ type: 'uint8array' }))
    const sessions = new MobileWorkbookSessions()
    installMobileDesktopApi(createMobileDesktopApi(client, sessions))
    const open = () => openMobileWorkbook(client, sessions, { session: doc(), locale: 'en' })
    const booted = boot()
    booted.univer.registerPlugin(UniverSheetsConditionalFormattingPlugin)
    const load = async (file: Awaited<ReturnType<typeof open>>) => {
      pcUniverSync.clearLazyState(booted.lazyWorkbookRef.current)
      const state = createLazyWorkbookState(file)
      booted.lazyWorkbookRef.current = state
      pcUniverSync.loadWorkbookSkeleton(booted.runtime, file)
      const sheet = booted.runtime.univerAPI.getActiveWorkbook()!.getActiveSheet()
      await pcUniverSync.loadVisibleRange(
        booted.runtime,
        booted.lazyWorkbookRef,
        sheet,
        () => undefined,
      )
      state.flags.preloadComplete = true
      return sheet
    }
    try {
      const sheet = await load(await open())
      const unitId = booted.runtime.univerAPI.getActiveWorkbook()!.getId()
      const sheetId = sheet.getSheetId()
      await mutate({
        runtime: booted.runtime,
        sheetId,
        unitId,
        messages: booted.messages,
        lazyWorkbookRef: booted.lazyWorkbookRef,
      })
      const req = await saveRequest(booted.runtime, booted.lazyWorkbookRef)
      const outcome = await saveMobileWorkbook({ client, sessions, locale: 'en' }, req)
      await callSheetsEngine(client, 'close', { sessionId: outcome.file.sessionId })

      const savedBytes = originals.get('doc-cf')!
      const savedZip = await JSZip.loadAsync(savedBytes)
      const savedSheetXml = await savedZip.file('xl/worksheets/sheet1.xml')!.async('text')
      const savedStylesXml = await savedZip.file('xl/styles.xml')!.async('text')

      // Reopen saved file in a fresh session and read rules back through the engine.
      const reopened = await open()
      const reopenedSheet = await load(reopened)
      const reopenedRules = readSheetCfRules(booted.runtime, reopenedSheet.getSheetId())
      await callSheetsEngine(client, 'close', { sessionId: reopened.sessionId })
      return { savedSheetXml, savedStylesXml, reopenedRules, messages: booted.messages }
    } finally {
      Reflect.deleteProperty(window, 'desktopApi')
      booted.uninstall()
      booted.univer.dispose()
    }
  }

  /**
   * Real desktop reference save path: runs `mutate` against a fresh workbook,
   * snapshots CF rules with PC `collectCfStates`, and writes the `.xlsx`
   * directly through `@genoffice/xlsx-gateway` `saveWorkbookViaSidecar`
   * (bypassing mobile `saveRequest` and `saveMobileWorkbook`).
   */
  async function runPcReferenceScenario(
    sheetXml: string,
    mutate: (ctx: {
      runtime: ReturnType<typeof boot>['runtime']
      sheet: ReturnType<
        NonNullable<
          ReturnType<ReturnType<typeof boot>['runtime']['univerAPI']['getActiveWorkbook']>
        >['getActiveSheet']
      >
      sheetId: string
      unitId: string
    }) => Promise<void>,
  ) {
    setModuleLang('en')
    const zip = await JSZip.loadAsync(await buildEditFixture())
    zip.file('xl/worksheets/sheet1.xml', sheetXml)
    const sourceBytes = await zip.generateAsync({ type: 'uint8array' })
    originals.set('doc-cf', sourceBytes)
    const sessions = new MobileWorkbookSessions()
    installMobileDesktopApi(createMobileDesktopApi(client, sessions))
    const opened = await openMobileWorkbook(client, sessions, { session: doc(), locale: 'en' })
    const booted = boot()
    booted.univer.registerPlugin(UniverSheetsConditionalFormattingPlugin)
    try {
      pcUniverSync.clearLazyState(booted.lazyWorkbookRef.current)
      const state = createLazyWorkbookState(opened)
      booted.lazyWorkbookRef.current = state
      pcUniverSync.loadWorkbookSkeleton(booted.runtime, opened)
      const sheet = booted.runtime.univerAPI.getActiveWorkbook()!.getActiveSheet()
      await pcUniverSync.loadVisibleRange(
        booted.runtime,
        booted.lazyWorkbookRef,
        sheet,
        () => undefined,
      )
      state.flags.preloadComplete = true
      const unitId = booted.runtime.univerAPI.getActiveWorkbook()!.getId()
      const sheetId = sheet.getSheetId()
      await mutate({ runtime: booted.runtime, sheet, sheetId, unitId })

      const cfStates = pcCfSync.collectCfStates(booted.runtime, state).map((entry) => ({
        sheetName: state.file.sheets.find((s) => s.id === entry.sheetId)!.name,
        rules: entry.rules,
      }))
      const sourcePath = `${root}/pc-src-${(counter += 1)}.xlsx`
      const targetPath = `${root}/pc-out-${(counter += 1)}.xlsx`
      writeFileSync(sourcePath, sourceBytes)
      await ensureWorkFolder(client)
      await saveWorkbookViaSidecar({
        client: createMobileArchiveClient(client, mobileVfs),
        sourcePath,
        targetPath,
        edits: [],
        cfStates,
      })
      const savedZip = await JSZip.loadAsync(new Uint8Array(readFileSync(targetPath)))
      const savedSheetXml = await savedZip.file('xl/worksheets/sheet1.xml')!.async('text')
      const savedStylesXml = await savedZip.file('xl/styles.xml')!.async('text')
      await callSheetsEngine(client, 'close', { sessionId: opened.sessionId })
      return { savedSheetXml, savedStylesXml }
    } finally {
      Reflect.deleteProperty(window, 'desktopApi')
      booted.uninstall()
      booted.univer.dispose()
    }
  }

  const baseSheetXml = `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
    <row r="1"><c r="A1"><v>10</v></c><c r="B1"><v>20</v></c><c r="C1"><v>30</v></c><c r="D1"><v>40</v></c></row>
    <row r="2"><c r="A2"><v>50</v></c><c r="B2"><v>60</v></c><c r="C2"><v>70</v></c><c r="D2"><v>80</v></c></row>
    <row r="3"><c r="A3"><v>90</v></c><c r="B3"><v>100</v></c><c r="C3"><v>110</v></c><c r="D3"><v>120</v></c></row>
  </sheetData></worksheet>`

  it('produces identical sheet XML and dxf styles to PC applyAiConditionalFormat + collectCfStates + saveWorkbookViaSidecar for highlight, dataBar, and colorScale', async () => {
    const mobile = await runScenario(baseSheetXml, async ({ runtime, sheetId }) => {
      const hl = buildRuleFromDraft(
        {
          ...createDefaultDraft('A1:A3'),
          type: CFRuleType.highlightCell,
          highlightSubType: 'number',
          numberOperator: CFNumberOperator.greaterThan,
          value1: '40',
          fillColor: '#FFC7CE',
          textColor: '#9C0006',
          bold: true,
          stopIfTrue: false,
        },
        30,
        10,
      )!
      const bar = buildRuleFromDraft(
        {
          ...createDefaultDraft('B1:B3'),
          type: CFRuleType.dataBar,
          dataBarColor: '#638EC6',
          dataBarShowValue: true,
        },
        30,
        10,
      )!
      const scale = buildRuleFromDraft(
        {
          ...createDefaultDraft('C1:C3'),
          type: CFRuleType.colorScale,
          colorScaleThreeStop: true,
        },
        30,
        10,
      )!
      expect(await addCfRule(runtime, sheetId, hl)).toBe(true)
      expect(await addCfRule(runtime, sheetId, bar)).toBe(true)
      expect(await addCfRule(runtime, sheetId, scale)).toBe(true)
    })

    // True PC reference: creates rules via apps/sheets applyAiConditionalFormat
    // and saves via collectCfStates + saveWorkbookViaSidecar.
    const pc = await runPcReferenceScenario(baseSheetXml, async ({ sheet, sheetId }) => {
      pcCfSync.applyAiConditionalFormat(sheet, {
        op: 'add_conditional_format',
        sheetId,
        range: 'A1:A3',
        rule: {
          kind: 'number',
          operator: 'greaterThan',
          value: 40,
          format: { fillColor: '#FFC7CE', fontColor: '#9C0006', bold: true },
        },
      })
      pcCfSync.applyAiConditionalFormat(sheet, {
        op: 'add_conditional_format',
        sheetId,
        range: 'B1:B3',
        rule: { kind: 'dataBar', color: '#638EC6' },
      })
      pcCfSync.applyAiConditionalFormat(sheet, {
        op: 'add_conditional_format',
        sheetId,
        range: 'C1:C3',
        rule: {
          kind: 'colorScale',
          minColor: '#63BE7B',
          midColor: '#FFEB84',
          maxColor: '#F8696B',
        },
      })
    })

    expect(mobile.savedSheetXml).toBe(pc.savedSheetXml)
    expect(mobile.savedStylesXml).toBe(pc.savedStylesXml)
    expect(mobile.savedSheetXml).toContain('type="cellIs"')
    expect(mobile.savedSheetXml).toContain('<dataBar>')
    expect(mobile.savedSheetXml).toContain('<colorScale>')
    expect(mobile.reopenedRules).toHaveLength(3)
  }, 180_000)

  it('produces identical XML to Univer CF facade builder + PC collectCfStates/saveWorkbookViaSidecar for iconSet (5Rating reversed), stopIfTrue, and showValue=0 dataBar', async () => {
    // applyAiConditionalFormat does not cover iconSet, stopIfTrue, or showValue=0
    // (PC creates those via Univer's desktop CF panel / facade builder).
    const mobile = await runScenario(baseSheetXml, async ({ runtime, sheetId }) => {
      const hl = buildRuleFromDraft(
        {
          ...createDefaultDraft('A1:A3'),
          type: CFRuleType.highlightCell,
          highlightSubType: 'number',
          numberOperator: CFNumberOperator.greaterThan,
          value1: '40',
          fillColor: '#FFC7CE',
          textColor: '#9C0006',
          bold: true,
          stopIfTrue: true,
        },
        30,
        10,
      )!
      const bar = buildRuleFromDraft(
        {
          ...createDefaultDraft('B1:B3'),
          type: CFRuleType.dataBar,
          dataBarColor: '#638EC6',
          dataBarShowValue: false,
        },
        30,
        10,
      )!
      const icons = buildRuleFromDraft(
        {
          ...createDefaultDraft('D1:D3'),
          type: CFRuleType.iconSet,
          iconSetType: IIconSetType.fiveRating,
          iconSetReverse: true,
          iconSetShowValue: true,
        },
        30,
        10,
      )!
      expect(await addCfRule(runtime, sheetId, hl)).toBe(true)
      expect(await addCfRule(runtime, sheetId, bar)).toBe(true)
      expect(await addCfRule(runtime, sheetId, icons)).toBe(true)
    })

    const pc = await runPcReferenceScenario(baseSheetXml, async ({ sheet }) => {
      const hlBuilt = sheet
        .newConditionalFormattingRule()
        .whenNumberGreaterThan(40)
        .setBackground('#FFC7CE')
        .setFontColor('#9C0006')
        .setBold(true)
        .setRanges([{ startRow: 0, endRow: 2, startColumn: 0, endColumn: 0 }])
        .build()
      ;(hlBuilt as { stopIfTrue?: boolean }).stopIfTrue = true
      sheet.addConditionalFormattingRule(hlBuilt)

      sheet.addConditionalFormattingRule(
        sheet
          .newConditionalFormattingRule()
          .setDataBar({
            min: { type: CFValueType.min },
            max: { type: CFValueType.max },
            positiveColor: '#638EC6',
            nativeColor: '#FF555A',
            isShowValue: false,
          } as never)
          .setRanges([{ startRow: 0, endRow: 2, startColumn: 1, endColumn: 1 }])
          .build(),
      )

      sheet.addConditionalFormattingRule(
        sheet
          .newConditionalFormattingRule()
          .setIconSet({
            isShowValue: true,
            iconConfigs: [
              {
                iconType: IIconSetType.fiveRating,
                iconId: '0',
                operator: CFNumberOperator.greaterThanOrEqual,
                value: { type: CFValueType.percent, value: 80 },
              },
              {
                iconType: IIconSetType.fiveRating,
                iconId: '1',
                operator: CFNumberOperator.greaterThanOrEqual,
                value: { type: CFValueType.percent, value: 60 },
              },
              {
                iconType: IIconSetType.fiveRating,
                iconId: '2',
                operator: CFNumberOperator.greaterThanOrEqual,
                value: { type: CFValueType.percent, value: 40 },
              },
              {
                iconType: IIconSetType.fiveRating,
                iconId: '3',
                operator: CFNumberOperator.greaterThanOrEqual,
                value: { type: CFValueType.percent, value: 20 },
              },
              {
                iconType: IIconSetType.fiveRating,
                iconId: '4',
                operator: CFNumberOperator.greaterThanOrEqual,
                value: { type: CFValueType.percent, value: 0 },
              },
            ],
          } as never)
          .setRanges([{ startRow: 0, endRow: 2, startColumn: 3, endColumn: 3 }])
          .build(),
      )
    })

    expect(mobile.savedSheetXml).toBe(pc.savedSheetXml)
    expect(mobile.savedStylesXml).toBe(pc.savedStylesXml)
    expect(mobile.savedSheetXml).toContain('stopIfTrue="1"')
    expect(mobile.savedSheetXml).toContain('<dataBar showValue="0">')
    expect(mobile.savedSheetXml).toContain('iconSet="5Rating" reverse="1"')
    expect(mobile.reopenedRules).toHaveLength(3)
  }, 180_000)

  it('round-trips rule update, priority move, delete, and undo through the real engine', async () => {
    const res = await runScenario(baseSheetXml, async ({ runtime, sheetId }) => {
      const r1 = buildRuleFromDraft({ ...createDefaultDraft('A1:A3'), value1: '10' }, 30, 10)!
      const r2 = buildRuleFromDraft({ ...createDefaultDraft('B1:B3'), value1: '20' }, 30, 10)!
      await addCfRule(runtime, sheetId, r1)
      await addCfRule(runtime, sheetId, r2)
      let rules = readSheetCfRules(runtime, sheetId)
      // Move second rule above first
      await moveCfRule(runtime, sheetId, rules, 1, 'up')
      rules = readSheetCfRules(runtime, sheetId)
      // Edit top rule to value 77
      await updateCfRule(
        runtime,
        sheetId,
        rules[0]!.cfId,
        buildRuleFromDraft({ ...createDefaultDraft('A1:A3'), value1: '77' }, 30, 10)!,
      )
      // Delete second rule then undo it -> both rules remain
      await deleteCfRule(runtime, sheetId, rules[1]!.cfId)
      await runtime.univerAPI.undo()
    })
    expect(res.reopenedRules).toHaveLength(2)
    expect(res.savedSheetXml).toContain('<formula>77</formula>')
    expect(res.savedSheetXml).toContain('<formula>20</formula>')
  }, 180_000)

  it('preserves untouched x14 CF blocks when adding another rule, and drops base+x14 twins when cleared', async () => {
    const x14SheetXml = `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><sheetData>
      <row r="1"><c r="A1"><v>10</v></c><c r="B1"><v>20</v></c></row>
      <row r="2"><c r="A2"><v>30</v></c><c r="B2"><v>40</v></c></row>
    </sheetData><conditionalFormatting sqref="A1:A2"><cfRule type="dataBar" priority="1"><dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="FF638EC6"/></dataBar><extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}"><x14:id>{11111111-2222-3333-4444-555555555555}</x14:id></ext></extLst></cfRule></conditionalFormatting><extLst><ext uri="{78C0D931-6437-407d-A8EE-F0AAD7539E65}"><x14:conditionalFormattings><x14:conditionalFormatting><x14:cfRule type="dataBar" id="{11111111-2222-3333-4444-555555555555}"><x14:dataBar gradient="0"><x14:cfvo type="min"/><x14:cfvo type="max"/><x14:negativeFillColor rgb="FFFF0000"/></x14:dataBar></x14:cfRule><xm:sqref>A1:A2</xm:sqref></x14:conditionalFormatting></x14:conditionalFormattings></ext></extLst></worksheet>`

    // Adding a new rule on B1:B2 preserves the untouched x14 block on A1:A2.
    const added = await runScenario(x14SheetXml, async ({ runtime, sheetId }) => {
      const r = buildRuleFromDraft({ ...createDefaultDraft('B1:B2'), value1: '25' }, 30, 10)!
      await addCfRule(runtime, sheetId, r)
    })
    expect(added.savedSheetXml).toContain('{11111111-2222-3333-4444-555555555555}')
    expect(added.savedSheetXml).toContain('sqref="B1:B2"')

    // Clearing sheet rules removes both the base block and its x14 twin cleanly.
    const cleared = await runScenario(x14SheetXml, async ({ runtime, sheetId }) => {
      await clearSheetCfRules(runtime, sheetId)
    })
    expect(cleared.savedSheetXml).not.toContain('{11111111-2222-3333-4444-555555555555}')
    expect(cleared.savedSheetXml).not.toContain('<conditionalFormatting')
    expect(cleared.reopenedRules).toHaveLength(0)

    // Whole-rule delete also removes both base block and x14 twin cleanly.
    const deleted = await runScenario(x14SheetXml, async ({ runtime, sheetId }) => {
      const [x14Rule] = readSheetCfRules(runtime, sheetId)
      expect(await deleteCfRule(runtime, sheetId, x14Rule!.cfId)).toBe(true)
    })
    expect(deleted.savedSheetXml).not.toContain('{11111111-2222-3333-4444-555555555555}')
    expect(deleted.savedSheetXml).not.toContain('<conditionalFormatting')
    expect(deleted.reopenedRules).toHaveLength(0)
  }, 180_000)

  it('blocks format edit, range change, and overlapping partial clear on x14 dataBar rules without losing x14 settings', async () => {
    const x14SheetXml = `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><sheetData>
      <row r="1"><c r="A1"><v>10</v></c><c r="B1"><v>20</v></c></row>
      <row r="2"><c r="A2"><v>30</v></c><c r="B2"><v>40</v></c></row>
      <row r="3"><c r="A3"><v>50</v></c><c r="B3"><v>60</v></c></row>
    </sheetData><conditionalFormatting sqref="A1:A2"><cfRule type="dataBar" priority="1"><dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="FF638EC6"/></dataBar><extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}"><x14:id>{11111111-2222-3333-4444-555555555555}</x14:id></ext></extLst></cfRule></conditionalFormatting><extLst><ext uri="{78C0D931-6437-407d-A8EE-F0AAD7539E65}"><x14:conditionalFormattings><x14:conditionalFormatting><x14:cfRule type="dataBar" id="{11111111-2222-3333-4444-555555555555}"><x14:dataBar gradient="0"><x14:cfvo type="min"/><x14:cfvo type="max"/><x14:negativeFillColor rgb="FFFF0000"/></x14:dataBar></x14:cfRule><xm:sqref>A1:A2</xm:sqref></x14:conditionalFormatting></x14:conditionalFormattings></ext></extLst></worksheet>`

    // 1. Format edit on the same range (A1:A2) must be blocked up front so saving does not fail.
    const formatAttempt = await runScenario(
      x14SheetXml,
      async ({ runtime, sheetId, messages, lazyWorkbookRef }) => {
        const [x14Rule] = readSheetCfRules(runtime, sheetId)
        expect(isRuleEditable(x14Rule!, getX14CfIds(lazyWorkbookRef.current, sheetId))).toBe(false)
        const edited = buildRuleFromDraft(
          { ...createDefaultDraft('A1:A2'), type: CFRuleType.dataBar, dataBarColor: '#FF555A' },
          30,
          10,
        )!
        expect(await updateCfRule(runtime, sheetId, x14Rule!.cfId, edited)).toBe(false)
        expect(messages).toContain(t('appSaveErrX14Cf'))
        // Adding another unrelated rule and saving still preserves the untouched x14 block.
        const extra = buildRuleFromDraft({ ...createDefaultDraft('B1:B2'), value1: '25' }, 30, 10)!
        expect(await addCfRule(runtime, sheetId, extra)).toBe(true)
      },
    )
    expect(formatAttempt.savedSheetXml).toContain('{11111111-2222-3333-4444-555555555555}')
    expect(formatAttempt.savedSheetXml).toContain('gradient="0"')
    expect(formatAttempt.savedSheetXml).toContain('rgb="FFFF0000"')

    // 2. Range change (A1:A2 -> A1:A3) must be blocked so the x14 twin is not silently dropped.
    const rangeAttempt = await runScenario(x14SheetXml, async ({ runtime, sheetId, messages }) => {
      const [x14Rule] = readSheetCfRules(runtime, sheetId)
      const moved = buildRuleFromDraft(
        { ...createDefaultDraft('A1:A3'), type: CFRuleType.dataBar, dataBarColor: '#638EC6' },
        30,
        10,
      )!
      expect(await updateCfRule(runtime, sheetId, x14Rule!.cfId, moved)).toBe(false)
      expect(messages).toContain(t('appSaveErrX14Cf'))
      const extra = buildRuleFromDraft({ ...createDefaultDraft('B1:B2'), value1: '25' }, 30, 10)!
      expect(await addCfRule(runtime, sheetId, extra)).toBe(true)
    })
    expect(rangeAttempt.savedSheetXml).toContain('{11111111-2222-3333-4444-555555555555}')
    expect(rangeAttempt.savedSheetXml).toContain('gradient="0"')
    expect(rangeAttempt.savedSheetXml).toContain('rgb="FFFF0000"')

    // 3. Partial clear on A1 (overlapping A1:A2) must be blocked so the x14 twin is not silently dropped.
    const partialClear = await runScenario(x14SheetXml, async ({ runtime, sheetId, messages }) => {
      const wb = runtime.univerAPI.getActiveWorkbook()!
      const sheet = wb.getActiveSheet()
      wb.setActiveRange(sheet.getRange('A1'))
      expect(
        await clearRangeCfRules(runtime, sheetId, [
          { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 },
        ]),
      ).toBe(false)
      expect(messages).toContain(t('appSaveErrX14Cf'))
      const extra = buildRuleFromDraft({ ...createDefaultDraft('B1:B2'), value1: '25' }, 30, 10)!
      expect(await addCfRule(runtime, sheetId, extra)).toBe(true)
    })
    expect(partialClear.savedSheetXml).toContain('{11111111-2222-3333-4444-555555555555}')
    expect(partialClear.savedSheetXml).toContain('gradient="0"')
    expect(partialClear.savedSheetXml).toContain('rgb="FFFF0000"')
  }, 180_000)
})
