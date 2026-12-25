/**
 * Conditional formatting data model and Univer command helpers (V5).
 * Produces only rules that serialize cleanly through `packages/xlsx-gateway/src/gateway/xlsx-cf.ts`
 * so mobile save output matches the desktop byte-for-byte.
 */
import type { IRange, IStyleBase } from '@univerjs/core'
import {
  AddCfCommand,
  CFNumberOperator,
  CFRuleType,
  CFSubRuleType,
  CFTextOperator,
  CFValueType,
  ClearRangeCfCommand,
  ClearWorksheetCfCommand,
  DeleteCfCommand,
  IIconSetType,
  MoveCfCommand,
  SetCfCommand,
  type IColorScale,
  type IConditionFormattingRule,
  type IDataBar,
  type IHighlightCell,
  type IIconSet,
  type IValueConfig,
} from '@univerjs/sheets-conditional-formatting'
import { columnLabel } from '@genoffice/xlsx-gateway/domain/cell-address'
import {
  OOXML_ICON_SETS,
  WORST_FIRST_ICON_SETS,
  cfRuleUnsaveableReason,
  iconSetSaveable,
} from '@genoffice/xlsx-gateway/gateway/xlsx-cf'
import type { UniverRuntime } from '../../../../../../sheets/src/renderer/univer-state'
import { formatRangeA1 } from '../grid/cellMenu'

/** All 17 base-OOXML saveable icon sets (Q3), grouped by icon count. */
export const CF_ICON_SET_LIST: readonly IIconSetType[] = [
  IIconSetType.threeArrows,
  IIconSetType.threeArrowsGray,
  IIconSetType.threeFlags,
  IIconSetType.threeTrafficLights1,
  IIconSetType.threeTrafficLights2,
  IIconSetType.threeSigns,
  IIconSetType.threeSymbols,
  IIconSetType.threeSymbols2,
  IIconSetType.fourArrows,
  IIconSetType.fourArrowsGray,
  IIconSetType.fourRedToBlack,
  IIconSetType.fourRating,
  IIconSetType.fourTrafficLights,
  IIconSetType.fiveArrows,
  IIconSetType.fiveArrowsGray,
  IIconSetType.fiveQuarters,
  IIconSetType.fiveRating,
] as const

export interface CfHighlightPreset {
  readonly id: 'red' | 'yellow' | 'green' | 'lightRedFill' | 'redText'
  readonly fill?: string
  readonly text?: string
}

/** Excel-standard highlight format presets (document data colors, not UI chrome). */
export const CF_HIGHLIGHT_PRESETS: readonly CfHighlightPreset[] = [
  { id: 'red', fill: '#FFC7CE', text: '#9C0006' },
  { id: 'yellow', fill: '#FFEB9C', text: '#9C6500' },
  { id: 'green', fill: '#C6EFCE', text: '#006100' },
  { id: 'lightRedFill', fill: '#FFC7CE' },
  { id: 'redText', text: '#9C0006' },
] as const

export interface CfColorScalePreset {
  readonly id: 'gyr' | 'ryg' | 'gwr' | 'rwg' | 'bwr' | 'wg'
  readonly colors: readonly [string, string] | readonly [string, string, string]
}

/** Excel-standard 2-color and 3-color scale presets (document data colors). */
export const CF_COLOR_SCALE_PRESETS: readonly CfColorScalePreset[] = [
  { id: 'gyr', colors: ['#63BE7B', '#FFEB84', '#F8696B'] },
  { id: 'ryg', colors: ['#F8696B', '#FFEB84', '#63BE7B'] },
  { id: 'gwr', colors: ['#63BE7B', '#FFFFFF', '#F8696B'] },
  { id: 'rwg', colors: ['#F8696B', '#FFFFFF', '#63BE7B'] },
  { id: 'bwr', colors: ['#5A8AC6', '#FFFFFF', '#F8696B'] },
  { id: 'wg', colors: ['#FFFFFF', '#63BE7B'] },
] as const

/** Excel-standard data bar colors (document data colors). */
export const CF_DATA_BAR_COLORS: readonly string[] = [
  '#638EC6',
  '#63C384',
  '#FF555A',
  '#FFB628',
  '#008AEF',
  '#D6007B',
] as const

export type HighlightSubTypeKind = 'number' | 'text' | 'duplicate' | 'rank' | 'average' | 'formula'

export type SaveableAverageOperator =
  | CFNumberOperator.greaterThan
  | CFNumberOperator.greaterThanOrEqual
  | CFNumberOperator.lessThan
  | CFNumberOperator.lessThanOrEqual

export interface CfThresholdDraft {
  readonly type: CFValueType
  readonly value: string
}

export interface CfColorStopDraft extends CfThresholdDraft {
  readonly color: string
}

export interface CfIconThresholdDraft {
  readonly operator: CFNumberOperator.greaterThanOrEqual | CFNumberOperator.greaterThan
  readonly type: CFValueType
  readonly value: string
}

export interface CfDraft {
  readonly rangeText: string
  readonly stopIfTrue: boolean
  readonly type: CFRuleType
  // Highlight cell fields
  readonly highlightSubType: HighlightSubTypeKind
  readonly numberOperator: CFNumberOperator
  readonly value1: string
  readonly value2: string
  readonly textOperator: CFTextOperator
  readonly textValue: string
  readonly duplicateMode: 'duplicate' | 'unique'
  readonly rankIsBottom: boolean
  readonly rankIsPercent: boolean
  readonly rankValue: string
  readonly averageOperator: SaveableAverageOperator
  readonly formulaValue: string
  readonly fillColor: string | null
  readonly textColor: string | null
  readonly bold: boolean
  readonly italic: boolean
  readonly underline: boolean
  readonly strike: boolean
  // Data bar fields
  readonly dataBarColor: string
  readonly dataBarShowValue: boolean
  readonly dataBarMin: CfThresholdDraft
  readonly dataBarMax: CfThresholdDraft
  // Color scale fields
  readonly colorScaleThreeStop: boolean
  readonly colorScaleStops: readonly CfColorStopDraft[]
  // Icon set fields
  readonly iconSetType: IIconSetType
  readonly iconSetReverse: boolean
  readonly iconSetShowValue: boolean
  readonly iconThresholds?: readonly CfIconThresholdDraft[]
}

export const SAVEABLE_AVERAGE_OPERATORS: readonly SaveableAverageOperator[] = [
  CFNumberOperator.greaterThan,
  CFNumberOperator.greaterThanOrEqual,
  CFNumberOperator.lessThan,
  CFNumberOperator.lessThanOrEqual,
] as const

export const TEXT_OPERATORS_WITHOUT_VALUE: ReadonlySet<CFTextOperator> = new Set([
  CFTextOperator.containsBlanks,
  CFTextOperator.notContainsBlanks,
  CFTextOperator.containsErrors,
  CFTextOperator.notContainsErrors,
])

export function iconCountForSet(iconSet: IIconSetType): 3 | 4 | 5 {
  if (iconSet.startsWith('5')) return 5
  if (iconSet.startsWith('4')) return 4
  return 3
}

/** Default descending thresholds (excluding the final catch-all minimum). */
export function defaultIconThresholds(iconSet: IIconSetType): CfIconThresholdDraft[] {
  const count = iconCountForSet(iconSet)
  const values =
    count === 3 ? ['67', '33'] : count === 4 ? ['75', '50', '25'] : ['80', '60', '40', '20']
  return values.map((value) => ({
    operator: CFNumberOperator.greaterThanOrEqual,
    type: CFValueType.percent,
    value,
  }))
}

/**
 * Univer iconId sequence (best-threshold-first) for a set and reverse flag,
 * matching `xlsx-cf.ts` `iconSetRule` (`WORST_FIRST_ICON_SETS` flips `4Rating`/`5Rating`).
 */
export function iconIdsForSet(iconSet: IIconSetType, reverse: boolean): string[] {
  const count = iconCountForSet(iconSet)
  const ascending = Array.from({ length: count }, (_, i) => String(i))
  const descending = [...ascending].reverse()
  const natural = WORST_FIRST_ICON_SETS.has(iconSet) ? descending : ascending
  return reverse ? [...natural].reverse() : natural
}

export function createDefaultDraft(rangeText: string): CfDraft {
  return {
    rangeText,
    stopIfTrue: false,
    type: CFRuleType.highlightCell,
    highlightSubType: 'number',
    numberOperator: CFNumberOperator.greaterThan,
    value1: '0',
    value2: '100',
    textOperator: CFTextOperator.containsText,
    textValue: '',
    duplicateMode: 'duplicate',
    rankIsBottom: false,
    rankIsPercent: false,
    rankValue: '10',
    averageOperator: CFNumberOperator.greaterThan,
    formulaValue: '=A1>0',
    fillColor: '#FFC7CE',
    textColor: '#9C0006',
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    dataBarColor: '#638EC6',
    dataBarShowValue: true,
    dataBarMin: { type: CFValueType.min, value: '' },
    dataBarMax: { type: CFValueType.max, value: '' },
    colorScaleThreeStop: true,
    colorScaleStops: [
      { type: CFValueType.min, value: '', color: '#63BE7B' },
      { type: CFValueType.percentile, value: '50', color: '#FFEB84' },
      { type: CFValueType.max, value: '', color: '#F8696B' },
    ],
    iconSetType: IIconSetType.threeArrows,
    iconSetReverse: false,
    iconSetShowValue: true,
    iconThresholds: defaultIconThresholds(IIconSetType.threeArrows),
  }
}

function columnLettersToIndex(letters: string): number {
  let col = 0
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64)
  }
  return col - 1
}

/** Parses comma- or space-separated A1 ranges within sheet bounds; returns null if invalid. */
export function parseCfRanges(input: string, maxRows: number, maxCols: number): IRange[] | null {
  const tokens = input
    .trim()
    .split(/[\s,]+/)
    .filter((token) => token.length > 0)
  if (tokens.length === 0) return null
  const out: IRange[] = []
  for (const token of tokens) {
    const match = /^\$?([A-Za-z]{1,3})\$?(\d+)(?::\$?([A-Za-z]{1,3})\$?(\d+))?$/.exec(token)
    if (!match) return null
    const c1 = columnLettersToIndex(match[1]!.toUpperCase())
    const r1 = Number(match[2]) - 1
    const c2 = match[3] ? columnLettersToIndex(match[3].toUpperCase()) : c1
    const r2 = match[4] ? Number(match[4]) - 1 : r1
    if (r1 < 0 || r2 < 0 || c1 < 0 || c2 < 0) return null
    const startRow = Math.min(r1, r2)
    const endRow = Math.max(r1, r2)
    const startColumn = Math.min(c1, c2)
    const endColumn = Math.max(c1, c2)
    if (endRow >= maxRows || endColumn >= maxCols) return null
    out.push({ startRow, endRow, startColumn, endColumn })
  }
  return out
}

/** Formats one or more IRange areas as comma-separated A1 refs. */
export function formatCfRanges(ranges: readonly IRange[]): string {
  return ranges.map((range) => formatRangeA1(range)).join(', ')
}

/** Whether two ranges share at least one cell. */
export function rangesIntersect(a: IRange, b: IRange): boolean {
  return (
    a.startRow <= b.endRow &&
    a.endRow >= b.startRow &&
    a.startColumn <= b.endColumn &&
    a.endColumn >= b.startColumn
  )
}

function buildValueConfig(draft: CfThresholdDraft): IValueConfig | null {
  if (draft.type === CFValueType.min || draft.type === CFValueType.max) {
    return { type: draft.type }
  }
  if (draft.type === CFValueType.formula) {
    const trimmed = draft.value.trim()
    if (!trimmed) return null
    return { type: CFValueType.formula, value: trimmed }
  }
  const trimmed = draft.value.trim()
  if (!trimmed) return null
  const num = Number(trimmed)
  if (!Number.isFinite(num)) return null
  return { type: draft.type, value: num }
}

function buildHighlightStyle(draft: CfDraft): IStyleBase {
  const style: IStyleBase = {}
  if (draft.fillColor) style.bg = { rgb: draft.fillColor }
  if (draft.textColor) style.cl = { rgb: draft.textColor }
  if (draft.bold) style.bl = 1
  if (draft.italic) style.it = 1
  if (draft.underline) style.ul = { s: 1 }
  if (draft.strike) style.st = { s: 1 }
  return style
}

/**
 * Builds an OOXML-saveable Univer rule payload from a form draft, or returns
 * null if any required input (range, numeric value, formula, threshold) is invalid.
 */
export function buildRuleFromDraft(
  draft: CfDraft,
  maxRows: number,
  maxCols: number,
): Omit<IConditionFormattingRule, 'cfId'> | null {
  const ranges = parseCfRanges(draft.rangeText, maxRows, maxCols)
  if (!ranges) return null

  if (draft.type === CFRuleType.highlightCell) {
    const style = buildHighlightStyle(draft)
    switch (draft.highlightSubType) {
      case 'number': {
        const isPair =
          draft.numberOperator === CFNumberOperator.between ||
          draft.numberOperator === CFNumberOperator.notBetween
        const n1 = Number(draft.value1.trim())
        if (draft.value1.trim() === '' || !Number.isFinite(n1)) return null
        if (isPair) {
          const n2 = Number(draft.value2.trim())
          if (draft.value2.trim() === '' || !Number.isFinite(n2)) return null
          return {
            ranges,
            stopIfTrue: draft.stopIfTrue,
            rule: {
              type: CFRuleType.highlightCell,
              subType: CFSubRuleType.number,
              operator: draft.numberOperator,
              value: [n1, n2],
              style,
            },
          }
        }
        return {
          ranges,
          stopIfTrue: draft.stopIfTrue,
          rule: {
            type: CFRuleType.highlightCell,
            subType: CFSubRuleType.number,
            operator: draft.numberOperator,
            value: n1,
            style,
          },
        }
      }
      case 'text': {
        const needsText = !TEXT_OPERATORS_WITHOUT_VALUE.has(draft.textOperator)
        if (needsText && draft.textValue.length === 0) return null
        return {
          ranges,
          stopIfTrue: draft.stopIfTrue,
          rule: {
            type: CFRuleType.highlightCell,
            subType: CFSubRuleType.text,
            operator: draft.textOperator,
            ...(needsText ? { value: draft.textValue } : {}),
            style,
          },
        }
      }
      case 'duplicate':
        return {
          ranges,
          stopIfTrue: draft.stopIfTrue,
          rule: {
            type: CFRuleType.highlightCell,
            subType:
              draft.duplicateMode === 'unique'
                ? CFSubRuleType.uniqueValues
                : CFSubRuleType.duplicateValues,
            style,
          },
        }
      case 'rank': {
        const rank = Math.round(Number(draft.rankValue.trim()))
        if (!Number.isFinite(rank) || rank < 1 || (draft.rankIsPercent && rank > 100)) return null
        return {
          ranges,
          stopIfTrue: draft.stopIfTrue,
          rule: {
            type: CFRuleType.highlightCell,
            subType: CFSubRuleType.rank,
            isBottom: draft.rankIsBottom,
            isPercent: draft.rankIsPercent,
            value: rank,
            style,
          },
        }
      }
      case 'average':
        return {
          ranges,
          stopIfTrue: draft.stopIfTrue,
          rule: {
            type: CFRuleType.highlightCell,
            subType: CFSubRuleType.average,
            operator: draft.averageOperator,
            style,
          },
        }
      case 'formula': {
        const trimmed = draft.formulaValue.trim()
        if (!trimmed) return null
        const value = trimmed.startsWith('=') ? trimmed : `=${trimmed}`
        return {
          ranges,
          stopIfTrue: draft.stopIfTrue,
          rule: {
            type: CFRuleType.highlightCell,
            subType: CFSubRuleType.formula,
            value,
            style,
          },
        }
      }
    }
  }

  if (draft.type === CFRuleType.dataBar) {
    const min = buildValueConfig(draft.dataBarMin)
    const max = buildValueConfig(draft.dataBarMax)
    if (!min || !max) return null
    const rule: IDataBar = {
      type: CFRuleType.dataBar,
      isShowValue: draft.dataBarShowValue,
      config: {
        min,
        max,
        isGradient: false,
        positiveColor: draft.dataBarColor,
        nativeColor: '#FF555A',
      },
    }
    return { ranges, stopIfTrue: draft.stopIfTrue, rule }
  }

  if (draft.type === CFRuleType.colorScale) {
    const stops = draft.colorScaleThreeStop
      ? draft.colorScaleStops.slice(0, 3)
      : [draft.colorScaleStops[0]!, draft.colorScaleStops[draft.colorScaleStops.length - 1]!]
    const config: IColorScale['config'] = []
    for (let i = 0; i < stops.length; i += 1) {
      const stop = stops[i]!
      const value = buildValueConfig(stop)
      if (!value) return null
      config.push({ index: i, color: stop.color, value })
    }
    const rule: IColorScale = { type: CFRuleType.colorScale, config }
    return { ranges, stopIfTrue: draft.stopIfTrue, rule }
  }

  if (draft.type === CFRuleType.iconSet) {
    if (!OOXML_ICON_SETS.has(draft.iconSetType)) return null
    const count = iconCountForSet(draft.iconSetType)
    const ids = iconIdsForSet(draft.iconSetType, draft.iconSetReverse)
    const thresholds =
      draft.iconThresholds && draft.iconThresholds.length === count - 1
        ? draft.iconThresholds
        : defaultIconThresholds(draft.iconSetType)
    const config: IIconSet['config'] = []
    for (let i = 0; i < count; i += 1) {
      if (i < count - 1) {
        const th = thresholds[i]!
        const value = buildValueConfig({ type: th.type, value: th.value })
        if (!value) return null
        config.push({
          operator: th.operator,
          value,
          iconType: draft.iconSetType,
          iconId: ids[i]!,
        })
      } else {
        // Lowest catch-all bucket
        config.push({
          operator: CFNumberOperator.greaterThanOrEqual,
          value: { type: CFValueType.percent, value: 0 },
          iconType: draft.iconSetType,
          iconId: ids[i]!,
        })
      }
    }
    const rule: IIconSet = {
      type: CFRuleType.iconSet,
      isShowValue: draft.iconSetShowValue,
      config,
    }
    return { ranges, stopIfTrue: draft.stopIfTrue, rule }
  }

  return null
}

/** Whether an existing rule can be edited and saved back to base OOXML. */
export function isRuleEditable(
  rule: IConditionFormattingRule,
  x14CfIds?: ReadonlySet<string>,
): boolean {
  if (x14CfIds?.has(rule.cfId)) return false
  const raw = rule.rule as unknown as Record<string, unknown>
  if (raw.type === CFRuleType.iconSet && !iconSetSaveable(raw.config)) return false
  return cfRuleUnsaveableReason(raw) === null
}

/** Populates an editable CfDraft from an existing Univer rule. */
export function draftFromRule(existing: IConditionFormattingRule): CfDraft {
  const base = createDefaultDraft(formatCfRanges(existing.ranges))
  const common = { ...base, stopIfTrue: existing.stopIfTrue === true, type: existing.rule.type }

  if (existing.rule.type === CFRuleType.highlightCell) {
    const hl = existing.rule as IHighlightCell & {
      operator?: string
      value?: unknown
      isBottom?: boolean
      isPercent?: boolean
    }
    const style = hl.style ?? {}
    const styled = {
      ...common,
      fillColor: style.bg?.rgb ?? null,
      textColor: style.cl?.rgb ?? null,
      bold: style.bl === 1,
      italic: style.it === 1,
      underline: style.ul?.s === 1,
      strike: style.st?.s === 1,
    }
    switch (hl.subType) {
      case CFSubRuleType.number: {
        const pair = Array.isArray(hl.value) ? hl.value : [hl.value ?? 0, 100]
        return {
          ...styled,
          highlightSubType: 'number',
          numberOperator: (hl.operator as CFNumberOperator) ?? CFNumberOperator.greaterThan,
          value1: String(pair[0] ?? 0),
          value2: String(pair[1] ?? 100),
        }
      }
      case CFSubRuleType.text:
        return {
          ...styled,
          highlightSubType: 'text',
          textOperator: (hl.operator as CFTextOperator) ?? CFTextOperator.containsText,
          textValue: typeof hl.value === 'string' ? hl.value : '',
        }
      case CFSubRuleType.duplicateValues:
      case CFSubRuleType.uniqueValues:
        return {
          ...styled,
          highlightSubType: 'duplicate',
          duplicateMode: hl.subType === CFSubRuleType.uniqueValues ? 'unique' : 'duplicate',
        }
      case CFSubRuleType.rank:
        return {
          ...styled,
          highlightSubType: 'rank',
          rankIsBottom: hl.isBottom === true,
          rankIsPercent: hl.isPercent === true,
          rankValue: String(hl.value ?? 10),
        }
      case CFSubRuleType.average:
        return {
          ...styled,
          highlightSubType: 'average',
          averageOperator: SAVEABLE_AVERAGE_OPERATORS.includes(
            hl.operator as SaveableAverageOperator,
          )
            ? (hl.operator as SaveableAverageOperator)
            : CFNumberOperator.greaterThan,
        }
      case CFSubRuleType.formula:
        return {
          ...styled,
          highlightSubType: 'formula',
          formulaValue: typeof hl.value === 'string' ? hl.value : '=A1>0',
        }
      default:
        return styled
    }
  }

  if (existing.rule.type === CFRuleType.dataBar) {
    const bar = existing.rule as IDataBar
    return {
      ...common,
      dataBarColor: bar.config.positiveColor || '#638EC6',
      dataBarShowValue: bar.isShowValue !== false,
      dataBarMin: {
        type: bar.config.min.type,
        value: bar.config.min.value === undefined ? '' : String(bar.config.min.value),
      },
      dataBarMax: {
        type: bar.config.max.type,
        value: bar.config.max.value === undefined ? '' : String(bar.config.max.value),
      },
    }
  }

  if (existing.rule.type === CFRuleType.colorScale) {
    const scale = existing.rule as IColorScale
    const sorted = [...scale.config].sort((a, b) => a.index - b.index)
    const stops: CfColorStopDraft[] = sorted.map((stop) => ({
      type: stop.value.type,
      value: stop.value.value === undefined ? '' : String(stop.value.value),
      color: stop.color,
    }))
    return {
      ...common,
      colorScaleThreeStop: stops.length >= 3,
      colorScaleStops:
        stops.length >= 3
          ? stops.slice(0, 3)
          : [
              stops[0] ?? { type: CFValueType.min, value: '', color: '#FFFFFF' },
              { type: CFValueType.percentile, value: '50', color: '#FFEB84' },
              stops[1] ?? { type: CFValueType.max, value: '', color: '#63BE7B' },
            ],
    }
  }

  if (existing.rule.type === CFRuleType.iconSet) {
    const iconRule = existing.rule as IIconSet
    const firstType = iconRule.config[0]?.iconType
    const iconSetType: IIconSetType =
      firstType && OOXML_ICON_SETS.has(firstType) ? firstType : IIconSetType.threeArrows
    const ids = iconRule.config.map((item) => String(item.iconId))
    const natural = iconIdsForSet(iconSetType, false)
    const reversed = !ids.every((id, index) => id === natural[index])
    const thresholds: CfIconThresholdDraft[] = iconRule.config.slice(0, -1).map((item) => ({
      operator:
        item.operator === CFNumberOperator.greaterThan
          ? CFNumberOperator.greaterThan
          : CFNumberOperator.greaterThanOrEqual,
      type: item.value.type,
      value: item.value.value === undefined ? '0' : String(item.value.value),
    }))
    return {
      ...common,
      iconSetType,
      iconSetReverse: reversed,
      iconSetShowValue: iconRule.isShowValue !== false,
      iconThresholds: thresholds,
    }
  }

  return common
}

/** Reads the current list of conditional formatting rules for a worksheet (in priority order). */
export function readSheetCfRules(
  runtime: UniverRuntime,
  subUnitId: string,
): IConditionFormattingRule[] {
  const sheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(subUnitId)
  if (!sheet) return []
  return (sheet.getConditionalFormattingRules() ?? []) as IConditionFormattingRule[]
}

/** Counts conditional formatting rules intersecting `selection` on `subUnitId`. */
export function countSelectionCfRules(
  runtime: UniverRuntime,
  subUnitId: string,
  selection: IRange | null,
): number {
  const rules = readSheetCfRules(runtime, subUnitId)
  if (!selection) return rules.length
  return rules.filter((rule) => rule.ranges.some((range) => rangesIntersect(range, selection)))
    .length
}

function activeUnitId(runtime: UniverRuntime): string | null {
  return runtime.univerAPI.getActiveWorkbook()?.getId() ?? null
}

export async function addCfRule(
  runtime: UniverRuntime,
  subUnitId: string,
  rule: Omit<IConditionFormattingRule, 'cfId'>,
): Promise<boolean> {
  const unitId = activeUnitId(runtime)
  if (!unitId) return false
  try {
    return (
      (await runtime.univerAPI.executeCommand(AddCfCommand.id, { unitId, subUnitId, rule })) ===
      true
    )
  } catch {
    return false
  }
}

export async function updateCfRule(
  runtime: UniverRuntime,
  subUnitId: string,
  cfId: string,
  rule: Omit<IConditionFormattingRule, 'cfId'>,
): Promise<boolean> {
  const unitId = activeUnitId(runtime)
  if (!unitId) return false
  try {
    return (
      (await runtime.univerAPI.executeCommand(SetCfCommand.id, {
        unitId,
        subUnitId,
        cfId,
        rule: { ...rule, cfId },
      })) === true
    )
  } catch {
    return false
  }
}

export async function deleteCfRule(
  runtime: UniverRuntime,
  subUnitId: string,
  cfId: string,
): Promise<boolean> {
  const unitId = activeUnitId(runtime)
  if (!unitId) return false
  try {
    return (
      (await runtime.univerAPI.executeCommand(DeleteCfCommand.id, { unitId, subUnitId, cfId })) ===
      true
    )
  } catch {
    return false
  }
}

export async function moveCfRule(
  runtime: UniverRuntime,
  subUnitId: string,
  rules: readonly IConditionFormattingRule[],
  index: number,
  direction: 'up' | 'down',
): Promise<boolean> {
  const unitId = activeUnitId(runtime)
  const targetIndex = direction === 'up' ? index - 1 : index + 1
  const current = rules[index]
  const neighbor = rules[targetIndex]
  if (!unitId || !current || !neighbor) return false
  try {
    return (
      (await runtime.univerAPI.executeCommand(MoveCfCommand.id, {
        unitId,
        subUnitId,
        start: { id: current.cfId, type: 'self' },
        end: { id: neighbor.cfId, type: direction === 'up' ? 'before' : 'after' },
      })) === true
    )
  } catch {
    return false
  }
}

export async function clearRangeCfRules(
  runtime: UniverRuntime,
  subUnitId: string,
  ranges: readonly IRange[],
): Promise<boolean> {
  const unitId = activeUnitId(runtime)
  if (!unitId || ranges.length === 0) return false
  try {
    return (
      (await runtime.univerAPI.executeCommand(ClearRangeCfCommand.id, {
        unitId,
        subUnitId,
        ranges: [...ranges],
      })) === true
    )
  } catch {
    return false
  }
}

export async function clearSheetCfRules(
  runtime: UniverRuntime,
  subUnitId: string,
): Promise<boolean> {
  const unitId = activeUnitId(runtime)
  if (!unitId) return false
  try {
    return (
      (await runtime.univerAPI.executeCommand(ClearWorksheetCfCommand.id, {
        unitId,
        subUnitId,
      })) === true
    )
  } catch {
    return false
  }
}

/** Active selection A1 label for default range prefill (fallback: A1). */
export function defaultCfRangeText(runtime: UniverRuntime): string {
  const range = runtime.univerAPI.getActiveWorkbook()?.getActiveRange()?.getRange()
  if (!range) return 'A1'
  return `${columnLabel(range.startColumn)}${range.startRow + 1}${
    range.startRow === range.endRow && range.startColumn === range.endColumn
      ? ''
      : `:${columnLabel(range.endColumn)}${range.endRow + 1}`
  }`
}
