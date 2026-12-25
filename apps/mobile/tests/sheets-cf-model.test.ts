// Conditional formatting model, saveability gate, protection guard, and Univer
// CF command execution (V5): covers all 4 OOXML-saveable rule types (highlight
// cell 6 subtypes, data bar, 2/3-color scale, all 17 OOXML icon sets in Q3),
// A1 range parsing, editJournal CF_RULE_COMMAND_PATTERN gate, decorationsPending
// guard, and protected sheet refusal of all 6 CF commands including MoveCfCommand.
import { afterEach, describe, expect, it } from 'vitest'
import { LocaleType, LogLevel, Univer } from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverRenderEnginePlugin } from '@univerjs/engine-render'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import { ISheetClipboardService } from '@univerjs/sheets-ui'
import {
  AddCfCommand,
  CFNumberOperator,
  CFRuleType,
  CFSubRuleType,
  CFTextOperator,
  CFTimePeriodOperator,
  CFValueType,
  ClearRangeCfCommand,
  ClearWorksheetCfCommand,
  DeleteCfCommand,
  MoveCfCommand,
  SetCfCommand,
  UniverSheetsConditionalFormattingPlugin,
} from '@univerjs/sheets-conditional-formatting'
import sheetsEnUS from '@univerjs/sheets/locale/en-US'
import '@univerjs/sheets/facade'
import '@univerjs/sheets-conditional-formatting/facade'
import {
  OOXML_ICON_SETS,
  cfRuleUnsaveableReason,
  iconSetSaveable,
} from '@genoffice/xlsx-gateway/gateway/xlsx-cf'
import type { WorkbookFile } from '../../sheets/src/shared/desktop-api'
import { fileSheetProtection } from '../../sheets/src/renderer/sheet-protection'
import { setModuleLang, t } from '../../sheets/src/renderer/i18n/locale'
import type { LazyWorkbookState, UniverRuntime } from '../../sheets/src/renderer/univer-state'
import { createLazyWorkbookState } from '../src/renderer/editors/sheets/grid/lazyWorkbook'
import { pcUniverSync } from '../src/renderer/editors/sheets/grid/pcGridModules'
import { installProtectionGuard } from '../src/renderer/editors/sheets/grid/protectionGuard'
import { installEditJournal } from '../src/renderer/editors/sheets/journal/editJournal'
import { isX14FileRule, markX14CfRuleId } from '../src/renderer/editors/sheets/journal/x14Cf'
import {
  CF_COLOR_SCALE_PRESETS,
  CF_HIGHLIGHT_PRESETS,
  CF_ICON_SET_LIST,
  addCfRule,
  buildRuleFromDraft,
  clearRangeCfRules,
  clearSheetCfRules,
  createDefaultDraft,
  deleteCfRule,
  draftFromRule,
  formatCfRanges,
  isRuleEditable,
  moveCfRule,
  parseCfRanges,
  readSheetCfRules,
  updateCfRule,
  type CfDraft,
} from '../src/renderer/editors/sheets/toolbar/cfModel'

const cleanups: Array<() => void> = []

afterEach(() => {
  for (const fn of cleanups.splice(0)) fn()
})

const SHEET = {
  id: 'sheet-1',
  name: 'Sheet1',
  rowCount: 30,
  columnCount: 10,
  hidden: false,
  showGridLines: true,
  tabColor: null,
  defaultRowHeight: null,
  defaultColumnWidth: null,
  freeze: null,
  columnWidths: [],
  cells: {},
  tables: [],
  protections: [],
  merges: [],
  notes: [],
  pivotTables: [],
  pivotRanges: [],
  sparklines: [],
  showFormulas: false,
  valueCellCount: 0,
  storedCellCount: 0,
}

const FILE = {
  sessionId: '11111111-2222-4333-8444-555555555555',
  path: '/w/book.xlsx',
  name: 'book.xlsx',
  sha256: 'abc123',
  fileBytes: 4096,
  entryCount: 5,
  visuals: [],
  styles: [],
  dxfStyles: [],
  definedNames: [],
  sheets: [SHEET],
} as unknown as WorkbookFile

function bootCf(opts: { protect?: boolean; decorationsPending?: boolean } = {}) {
  setModuleLang('en')
  const univer = new Univer({
    logLevel: LogLevel.SILENT,
    locale: LocaleType.EN_US,
    locales: { [LocaleType.EN_US]: sheetsEnUS },
  })
  univer.registerPlugin(UniverRenderEnginePlugin)
  univer.registerPlugin(UniverFormulaEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin)
  univer.registerPlugin(UniverSheetsConditionalFormattingPlugin)
  const univerAPI = FUniver.newAPI(univer)
  const runtime = { univer, univerAPI } as unknown as UniverRuntime
  univer
    .__getInjector()
    .add([
      ISheetClipboardService,
      { useValue: { addClipboardHook: () => ({ dispose: () => undefined }) } as never },
    ])
  const file = structuredClone(FILE)
  pcUniverSync.loadWorkbookSkeleton(runtime, file)

  const state = createLazyWorkbookState(file)
  state.flags.preloadComplete = true
  state.loadedRanges.set('sheet-1', { startRow: 0, endRow: 29, startColumn: 0, endColumn: 9 })
  state.sheetProtections.set(
    'sheet-1',
    fileSheetProtection(
      opts.protect
        ? { protected: true, hasPassword: false }
        : { protected: false, hasPassword: false },
    ),
  )
  if (opts.decorationsPending) state.decorationsPendingSheets.add('sheet-1')

  const lazyWorkbookRef: { current: LazyWorkbookState | null } = { current: state }
  const notices: string[] = []
  const disposeJournal = installEditJournal(runtime, lazyWorkbookRef, {
    onMessage: (message) => notices.push(message),
  })
  const protection = installProtectionGuard(runtime, {
    getState: () => lazyWorkbookRef.current,
    isViewMode: () => false,
    notify: (message) => notices.push(message),
  })

  cleanups.push(() => {
    protection.dispose()
    disposeJournal()
    univer.dispose()
  })

  const workbook = univerAPI.getActiveWorkbook()!
  const sheet = workbook.getActiveSheet()
  return { runtime, state, workbook, sheet, notices }
}

describe('A1 range parsing and formatting for conditional formatting', () => {
  it('parses single cells, ranges, comma-separated ranges, and absolute refs, and rejects invalid inputs', () => {
    expect(parseCfRanges('B2', 100, 26)).toEqual([
      { startRow: 1, endRow: 1, startColumn: 1, endColumn: 1 },
    ])
    expect(parseCfRanges('$B$2:$D$10', 100, 26)).toEqual([
      { startRow: 1, endRow: 9, startColumn: 1, endColumn: 3 },
    ])
    expect(parseCfRanges('A1:A5, C3:B1', 100, 26)).toEqual([
      { startRow: 0, endRow: 4, startColumn: 0, endColumn: 0 },
      { startRow: 0, endRow: 2, startColumn: 1, endColumn: 2 },
    ])
    expect(formatCfRanges([{ startRow: 1, endRow: 9, startColumn: 1, endColumn: 3 }])).toBe(
      'B2:D10',
    )

    expect(parseCfRanges('', 100, 26)).toBeNull()
    expect(parseCfRanges('   ', 100, 26)).toBeNull()
    expect(parseCfRanges('not-a-range', 100, 26)).toBeNull()
    expect(parseCfRanges('A0:A5', 100, 26)).toBeNull()
    expect(parseCfRanges('A1:A500', 100, 26)).toBeNull()
  })
})

describe('OOXML-saveable rule generation across all 4 rule types', () => {
  it('generates saveable highlightCell rules for every supported subtype and operator', () => {
    const base = createDefaultDraft('B2:B20')

    // All 8 number operators
    for (const op of Object.values(CFNumberOperator)) {
      const draft: CfDraft = {
        ...base,
        type: CFRuleType.highlightCell,
        highlightSubType: 'number',
        numberOperator: op,
        value1: '10',
        value2: '50',
      }
      const built = buildRuleFromDraft(draft, 100, 26)
      expect(built, op).not.toBeNull()
      expect(
        cfRuleUnsaveableReason(built!.rule as unknown as Record<string, unknown>),
        op,
      ).toBeNull()
    }

    // All 10 text operators
    for (const op of Object.values(CFTextOperator)) {
      const draft: CfDraft = {
        ...base,
        type: CFRuleType.highlightCell,
        highlightSubType: 'text',
        textOperator: op,
        textValue: 'hello',
      }
      const built = buildRuleFromDraft(draft, 100, 26)
      expect(built, op).not.toBeNull()
      expect(
        cfRuleUnsaveableReason(built!.rule as unknown as Record<string, unknown>),
        op,
      ).toBeNull()
    }

    // Duplicate & unique
    for (const mode of ['duplicate', 'unique'] as const) {
      const draft: CfDraft = {
        ...base,
        type: CFRuleType.highlightCell,
        highlightSubType: 'duplicate',
        duplicateMode: mode,
      }
      const built = buildRuleFromDraft(draft, 100, 26)
      expect(built, mode).not.toBeNull()
      expect(
        cfRuleUnsaveableReason(built!.rule as unknown as Record<string, unknown>),
        mode,
      ).toBeNull()
    }

    // Rank (top/bottom x count/percent)
    for (const isBottom of [false, true]) {
      for (const isPercent of [false, true]) {
        const draft: CfDraft = {
          ...base,
          type: CFRuleType.highlightCell,
          highlightSubType: 'rank',
          rankIsBottom: isBottom,
          rankIsPercent: isPercent,
          rankValue: '10',
        }
        const built = buildRuleFromDraft(draft, 100, 26)
        expect(built).not.toBeNull()
        expect(cfRuleUnsaveableReason(built!.rule as unknown as Record<string, unknown>)).toBeNull()
      }
    }

    // All 4 saveable average operators
    for (const op of [
      CFNumberOperator.greaterThan,
      CFNumberOperator.greaterThanOrEqual,
      CFNumberOperator.lessThan,
      CFNumberOperator.lessThanOrEqual,
    ] as const) {
      const draft: CfDraft = {
        ...base,
        type: CFRuleType.highlightCell,
        highlightSubType: 'average',
        averageOperator: op,
      }
      const built = buildRuleFromDraft(draft, 100, 26)
      expect(built, op).not.toBeNull()
      expect(
        cfRuleUnsaveableReason(built!.rule as unknown as Record<string, unknown>),
        op,
      ).toBeNull()
    }

    // Formula
    const formulaBuilt = buildRuleFromDraft(
      {
        ...base,
        type: CFRuleType.highlightCell,
        highlightSubType: 'formula',
        formulaValue: '=B2>100',
      },
      100,
      26,
    )
    expect(formulaBuilt).not.toBeNull()
    expect(
      cfRuleUnsaveableReason(formulaBuilt!.rule as unknown as Record<string, unknown>),
    ).toBeNull()
  })

  it('generates saveable dataBar, 2/3-color scale, and all 17 OOXML icon sets (natural and reversed, Q3)', () => {
    const base = createDefaultDraft('C2:C20')

    // Data bar
    const barBuilt = buildRuleFromDraft(
      {
        ...base,
        type: CFRuleType.dataBar,
        dataBarShowValue: false,
        dataBarMin: { type: CFValueType.num, value: '0' },
        dataBarMax: { type: CFValueType.num, value: '100' },
      },
      100,
      26,
    )
    expect(barBuilt).not.toBeNull()
    expect(cfRuleUnsaveableReason(barBuilt!.rule as unknown as Record<string, unknown>)).toBeNull()

    // Color scale (all 6 presets)
    expect(CF_COLOR_SCALE_PRESETS.length).toBe(6)
    expect(CF_HIGHLIGHT_PRESETS.length).toBe(5)
    for (const preset of CF_COLOR_SCALE_PRESETS) {
      const scaleBuilt = buildRuleFromDraft(
        {
          ...base,
          type: CFRuleType.colorScale,
          colorScaleThreeStop: preset.colors.length === 3,
          colorScaleStops:
            preset.colors.length === 3
              ? [
                  { type: CFValueType.min, value: '', color: preset.colors[0]! },
                  { type: CFValueType.percentile, value: '50', color: preset.colors[1]! },
                  { type: CFValueType.max, value: '', color: preset.colors[2]! },
                ]
              : [
                  { type: CFValueType.min, value: '', color: preset.colors[0]! },
                  { type: CFValueType.max, value: '', color: preset.colors[1]! },
                ],
        },
        100,
        26,
      )
      expect(scaleBuilt, preset.id).not.toBeNull()
      expect(
        cfRuleUnsaveableReason(scaleBuilt!.rule as unknown as Record<string, unknown>),
        preset.id,
      ).toBeNull()
    }

    // All 17 OOXML icon sets (exact match with OOXML_ICON_SETS), both natural & reversed.
    expect(CF_ICON_SET_LIST).toHaveLength(17)
    expect(new Set(CF_ICON_SET_LIST)).toEqual(OOXML_ICON_SETS)
    for (const iconSet of CF_ICON_SET_LIST) {
      for (const reversed of [false, true]) {
        const draft: CfDraft = {
          ...base,
          type: CFRuleType.iconSet,
          iconSetType: iconSet,
          iconSetReverse: reversed,
          iconSetShowValue: true,
        }
        const built = buildRuleFromDraft(draft, 100, 26)
        expect(built, `${iconSet} rev=${reversed}`).not.toBeNull()
        const raw = built!.rule as unknown as Record<string, unknown>
        expect(iconSetSaveable(raw.config), `${iconSet} rev=${reversed}`).toBe(true)
        expect(cfRuleUnsaveableReason(raw), `${iconSet} rev=${reversed}`).toBeNull()
        // Round-trip draftFromRule preserves set & reverse flag.
        const roundTrip = draftFromRule({ ...built!, cfId: 'r-1' })
        expect(roundTrip.iconSetType, `${iconSet} rev=${reversed}`).toBe(iconSet)
        expect(roundTrip.iconSetReverse, `${iconSet} rev=${reversed}`).toBe(reversed)
      }
    }
  })
})

describe('edit journal CF gate, protection guard, and Univer CF commands', () => {
  it('blocks unsaveable CF rules in editJournal and surfaces PC notices', async () => {
    const { runtime, workbook, sheet, notices } = bootCf()
    const unitId = workbook.getId()
    const subUnitId = sheet.getSheetId()
    const ranges = [{ startRow: 0, endRow: 4, startColumn: 0, endColumn: 0 }]

    // 1. x14-only icon set (3Triangles) -> appIconSetUnsupported
    notices.length = 0
    await runtime.univerAPI.executeCommand(AddCfCommand.id, {
      unitId,
      subUnitId,
      rule: {
        ranges,
        stopIfTrue: false,
        rule: {
          type: CFRuleType.iconSet,
          isShowValue: true,
          config: [
            {
              iconType: '3Triangles',
              iconId: '0',
              operator: CFNumberOperator.greaterThanOrEqual,
              value: { type: CFValueType.percent, value: 67 },
            },
            {
              iconType: '3Triangles',
              iconId: '1',
              operator: CFNumberOperator.greaterThanOrEqual,
              value: { type: CFValueType.percent, value: 33 },
            },
            {
              iconType: '3Triangles',
              iconId: '2',
              operator: CFNumberOperator.greaterThanOrEqual,
              value: { type: CFValueType.percent, value: 0 },
            },
          ],
        },
      },
    })
    expect(notices).toEqual([t('appIconSetUnsupported')])
    expect(readSheetCfRules(runtime, subUnitId)).toHaveLength(0)

    // 2. Date-occurring rule (timePeriod) -> appCfRuleUnsaveable
    notices.length = 0
    await runtime.univerAPI.executeCommand(AddCfCommand.id, {
      unitId,
      subUnitId,
      rule: {
        ranges,
        stopIfTrue: false,
        rule: {
          type: CFRuleType.highlightCell,
          subType: CFSubRuleType.timePeriod,
          operator: CFTimePeriodOperator.today,
          style: { bg: { rgb: '#FFC7CE' } },
        },
      },
    })
    expect(notices).toEqual([t('appCfRuleUnsaveable')])
    expect(readSheetCfRules(runtime, subUnitId)).toHaveLength(0)

    // 3. Average equal -> appCfRuleUnsaveable
    notices.length = 0
    await runtime.univerAPI.executeCommand(AddCfCommand.id, {
      unitId,
      subUnitId,
      rule: {
        ranges,
        stopIfTrue: false,
        rule: {
          type: CFRuleType.highlightCell,
          subType: CFSubRuleType.average,
          operator: CFNumberOperator.equal,
          style: { bg: { rgb: '#FFC7CE' } },
        },
      },
    })
    expect(notices).toEqual([t('appCfRuleUnsaveable')])
    expect(readSheetCfRules(runtime, subUnitId)).toHaveLength(0)

    expect(
      isRuleEditable({
        cfId: 'x',
        ranges,
        stopIfTrue: false,
        rule: {
          type: CFRuleType.highlightCell,
          subType: CFSubRuleType.timePeriod,
          operator: CFTimePeriodOperator.today,
          style: {},
        },
      }),
    ).toBe(false)

    // 4. x14-linked dataBar rule is detected from engine metadata and marked non-editable.
    const plainBarRule = {
      ranges,
      ruleType: 'dataBar',
      formulas: [],
      priority: 1,
      percent: false,
      bottom: false,
      cfvos: [{ kind: 'min' }, { kind: 'max' }],
      colors: ['#638EC6'],
      iconReverse: false,
      showValue: true,
      minLength: 10,
      maxLength: 90,
    }
    expect(isX14FileRule(plainBarRule)).toBe(false)
    expect(isX14FileRule({ ...plainBarRule, negativeSameAsPositive: false })).toBe(true)
    expect(isX14FileRule({ ...plainBarRule, negativeColor: '#FF0000' })).toBe(true)
    expect(isX14FileRule({ ...plainBarRule, gradient: false })).toBe(true)
    expect(isX14FileRule({ ...plainBarRule, axisPosition: 'middle' })).toBe(true)
    expect(
      isX14FileRule({ ...plainBarRule, cfvos: [{ kind: 'autoMin' }, { kind: 'autoMax' }] }),
    ).toBe(true)

    const barBuilt = buildRuleFromDraft(
      { ...createDefaultDraft('A1:A5'), type: CFRuleType.dataBar },
      30,
      10,
    )!
    expect(isRuleEditable({ ...barBuilt, cfId: 'bar-1' })).toBe(true)
    expect(isRuleEditable({ ...barBuilt, cfId: 'bar-1' }, new Set(['bar-1']))).toBe(false)
    markX14CfRuleId(bootCf().state, 'sheet-1', 'bar-1')
  })

  it('blocks CF mutations while decorationsPendingSheets includes the sheet', async () => {
    const { runtime, sheet, notices } = bootCf({ decorationsPending: true })
    const built = buildRuleFromDraft(createDefaultDraft('A1:A5'), 30, 10)!
    const ok = await addCfRule(runtime, sheet.getSheetId(), built)
    expect(ok).toBe(false)
    expect(notices).toEqual([t('appProtectionNeedsIndexed')])
    expect(readSheetCfRules(runtime, sheet.getSheetId())).toHaveLength(0)
  })

  it('blocks all 6 CF commands (including MoveCfCommand) on a protected sheet', async () => {
    const { runtime, state, workbook, sheet, notices } = bootCf({ protect: true })
    const unitId = workbook.getId()
    const subUnitId = sheet.getSheetId()
    const built = buildRuleFromDraft(createDefaultDraft('A1:A5'), 30, 10)!

    const cmds: Array<[string, object]> = [
      [AddCfCommand.id, { unitId, subUnitId, rule: built }],
      [SetCfCommand.id, { unitId, subUnitId, cfId: 'r1', rule: { ...built, cfId: 'r1' } }],
      [DeleteCfCommand.id, { unitId, subUnitId, cfId: 'r1' }],
      [
        MoveCfCommand.id,
        { unitId, subUnitId, start: { id: 'r2', type: 'self' }, end: { id: 'r1', type: 'before' } },
      ],
      [ClearRangeCfCommand.id, { unitId, subUnitId, ranges: built.ranges }],
      [ClearWorksheetCfCommand.id, { unitId, subUnitId }],
    ]
    for (const [id, params] of cmds) {
      notices.length = 0
      await runtime.univerAPI.executeCommand(id, params)
      expect(notices, id).toEqual([t('appProtectedSheetCommandBlocked')])
    }
    expect(state.editJournal.cfDirty.size).toBe(0)
  })

  it('adds, updates, reorders (MoveCfCommand), deletes, clears, and undoes rules in Univer', async () => {
    const { runtime, state, workbook, sheet } = bootCf()
    const subUnitId = sheet.getSheetId()
    const r1 = buildRuleFromDraft({ ...createDefaultDraft('A1:A5'), value1: '10' }, 30, 10)!
    const r2 = buildRuleFromDraft({ ...createDefaultDraft('B1:B5'), value1: '20' }, 30, 10)!

    expect(await addCfRule(runtime, subUnitId, r1)).toBe(true)
    expect(await addCfRule(runtime, subUnitId, r2)).toBe(true)
    expect(state.editJournal.cfDirty.has(subUnitId)).toBe(true)

    let rules = readSheetCfRules(runtime, subUnitId)
    expect(rules).toHaveLength(2)
    const firstId = rules[0]!.cfId
    const secondId = rules[1]!.cfId

    // Move bottom rule up -> swaps order
    expect(await moveCfRule(runtime, subUnitId, rules, 1, 'up')).toBe(true)
    rules = readSheetCfRules(runtime, subUnitId)
    expect(rules.map((r) => r.cfId)).toEqual([secondId, firstId])

    // Move top rule down -> swaps back
    expect(await moveCfRule(runtime, subUnitId, rules, 0, 'down')).toBe(true)
    rules = readSheetCfRules(runtime, subUnitId)
    expect(rules.map((r) => r.cfId)).toEqual([firstId, secondId])

    // Update rule
    const updated = buildRuleFromDraft(
      { ...createDefaultDraft('A1:A10'), value1: '99', stopIfTrue: true },
      30,
      10,
    )!
    expect(await updateCfRule(runtime, subUnitId, firstId, updated)).toBe(true)
    const edited = readSheetCfRules(runtime, subUnitId).find((r) => r.cfId === firstId)!
    expect(edited.stopIfTrue).toBe(true)
    expect(formatCfRanges(edited.ranges)).toBe('A1:A10')

    // Undo restores previous version
    await runtime.univerAPI.undo()
    expect(readSheetCfRules(runtime, subUnitId).find((r) => r.cfId === firstId)!.stopIfTrue).toBe(
      false,
    )

    // Delete single rule
    expect(await deleteCfRule(runtime, subUnitId, secondId)).toBe(true)
    expect(readSheetCfRules(runtime, subUnitId)).toHaveLength(1)

    // Clear range rules & clear worksheet rules (ClearRangeCfCommand acts on current selection)
    workbook.setActiveRange(sheet.getRange('B1:B5'))
    expect(
      await clearRangeCfRules(runtime, subUnitId, [
        { startRow: 0, endRow: 4, startColumn: 1, endColumn: 1 },
      ]),
    ).toBe(true)
    expect(readSheetCfRules(runtime, subUnitId)).toHaveLength(0)

    expect(await addCfRule(runtime, subUnitId, r1)).toBe(true)
    expect(await clearSheetCfRules(runtime, subUnitId)).toBe(true)
    expect(readSheetCfRules(runtime, subUnitId)).toHaveLength(0)
  })
})
