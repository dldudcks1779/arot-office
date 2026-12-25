/**
 * Codec, parser, chart matcher, sheet-rename rewriter, and AI context formatter
 * for interactive dashboard bindings persisted as standard Excel defined names
 * (`_ieum_cf_*`, `_ieum_cs_*`, `_ieum_ps_*`).
 *
 * Payloads are encoded as valid Excel string literals (`"..."` with internal
 * `"` escaped as `""`, carrying a `v: 1` JSON object) so they round-trip
 * through standard `<definedName>` XML without touching `xlsx-gateway` or
 * causing formula errors in Excel.
 */

export const INTERACTIVE_BINDING_VERSION = 1 as const

export const INTERNAL_BINDING_PREFIX = '_ieum_'
export const CHART_FILTER_PREFIX = '_ieum_cf_'
export const CELL_SLICER_PREFIX = '_ieum_cs_'
export const PIVOT_SLICER_PREFIX = '_ieum_ps_'

export const DEFAULT_ALL_VALUE = '전체'

export const BINDING_ID_PATTERN = /^[a-z0-9_]{1,32}$/

const DEFINED_NAME_PATTERN = /^_ieum_(cf|cs|ps)_([a-z0-9_]{1,32})$/

const SINGLE_CELL_PATTERN = /^\$?[A-Za-z]{1,3}\$?[1-9][0-9]{0,6}$/
const SHEET_RANGE_PATTERN =
  /^(?:\$?[A-Za-z]{1,3}\$?[1-9][0-9]{0,6}(?::\$?[A-Za-z]{1,3}\$?[1-9][0-9]{0,6})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?[1-9][0-9]{0,6}:\$?[1-9][0-9]{0,6})$/

const BARE_SHEET_NAME_PATTERN = /^[\p{L}_][\p{L}\p{N}_.]*$/u
const CELL_LIKE_SHEET_NAME_PATTERN = /^(?:[A-Za-z]{1,3}\d+|[Rr]\d*[Cc]\d*)$/

export type InteractiveBindingKind = 'chartFilter' | 'cellSlicer' | 'pivotSlicer'

export interface ChartFilterPayload {
  readonly v: 1
  readonly chartKey: string
  readonly sheet: string
  readonly chartTitle?: string | undefined
  readonly target: string
  readonly allValue: string
}

export interface CellSlicerPayload {
  readonly v: 1
  readonly title: string
  readonly target: string
  readonly options?: string | undefined
  readonly allValue: string
}

export interface PivotSlicerPayload {
  readonly v: 1
  readonly pivotPath: string
  readonly sheet: string
  readonly field: string
}

export interface ChartFilterBinding extends ChartFilterPayload {
  readonly kind: 'chartFilter'
  readonly id: string
  readonly name: string
}

export interface CellSlicerBinding extends CellSlicerPayload {
  readonly kind: 'cellSlicer'
  readonly id: string
  readonly name: string
}

export interface PivotSlicerBinding extends PivotSlicerPayload {
  readonly kind: 'pivotSlicer'
  readonly id: string
  readonly name: string
}

export type InteractiveBinding = ChartFilterBinding | CellSlicerBinding | PivotSlicerBinding

export interface InteractiveBindings {
  readonly chartFilters: readonly ChartFilterBinding[]
  readonly cellSlicers: readonly CellSlicerBinding[]
  readonly pivotSlicers: readonly PivotSlicerBinding[]
}

export interface ChartFilterBindingInput {
  readonly chartKey: string
  readonly sheet: string
  readonly chartTitle?: string | undefined
  readonly target: string
  readonly allValue?: string | undefined
}

export interface CellSlicerBindingInput {
  readonly title: string
  readonly target: string
  readonly options?: string | undefined
  readonly allValue?: string | undefined
}

export interface PivotSlicerBindingInput {
  readonly pivotPath: string
  readonly sheet: string
  readonly field: string
}

export interface EncodedDefinedName {
  readonly name: string
  readonly ref: string
}

export type DefinedNameInput =
  | { readonly name: string; readonly ref: string }
  | { readonly name: string; readonly formula: string }
  | { getName(): string; getFormulaOrRefString(): string }

export interface ParsedSheetQualifiedRef {
  readonly sheetName: string
  readonly rawRange: string
  readonly range: string
}

export interface ParsedTargetCellRef {
  readonly sheetName: string
  readonly rawCell: string
  readonly cell: string
}

export interface ChartBindingCandidate {
  readonly visualId: string
  readonly chartPath?: string | undefined
  readonly sheet: string
  readonly title?: string | undefined
}

export interface ResolvedChartFilterBinding<T extends ChartBindingCandidate> {
  readonly binding: ChartFilterBinding
  readonly chart: T
}

const KIND_PREFIX: Record<InteractiveBindingKind, string> = {
  chartFilter: CHART_FILTER_PREFIX,
  cellSlicer: CELL_SLICER_PREFIX,
  pivotSlicer: PIVOT_SLICER_PREFIX,
}

const TAG_TO_KIND: Record<'cf' | 'cs' | 'ps', InteractiveBindingKind> = {
  cf: 'chartFilter',
  cs: 'cellSlicer',
  ps: 'pivotSlicer',
}

/// Returns true for internal `_ieum_*` defined names so Name Manager and raw AI
/// defined-name listings can hide them from users.
export function isInternalBindingDefinedName(name: string): boolean {
  return name.toLowerCase().startsWith(INTERNAL_BINDING_PREFIX)
}

export function isValidBindingId(id: string): boolean {
  return BINDING_ID_PATTERN.test(id)
}

export function formatBindingDefinedName(kind: InteractiveBindingKind, id: string): string {
  if (!isValidBindingId(id)) {
    throw new Error(`Invalid interactive binding id "${id}": expected /^[a-z0-9_]{1,32}$/.`)
  }
  return `${KIND_PREFIX[kind]}${id}`
}

export function parseBindingDefinedName(
  name: string,
): { readonly kind: InteractiveBindingKind; readonly id: string } | null {
  const match = DEFINED_NAME_PATTERN.exec(name)
  const tag = match?.[1] as 'cf' | 'cs' | 'ps' | undefined
  const id = match?.[2]
  if (!tag || !id) return null
  return { kind: TAG_TO_KIND[tag], id }
}

/// Derives a workbook-unique `[a-z0-9_]{1,32}` binding id for the given kind.
export function nextBindingId(
  existingNames: Iterable<string>,
  kind: InteractiveBindingKind,
  preferredBase = 'binding',
): string {
  const used = new Set<string>()
  for (const existing of existingNames) {
    used.add(existing.toLowerCase())
  }
  const normalized = preferredBase
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32)
  const base = normalized.length > 0 ? normalized : 'binding'
  const prefix = KIND_PREFIX[kind]
  if (!used.has(`${prefix}${base}`)) return base
  for (let suffix = 2; suffix < 100_000; suffix += 1) {
    const tag = `_${suffix}`
    const candidate = `${base.slice(0, 32 - tag.length)}${tag}`
    if (!used.has(`${prefix}${candidate}`)) return candidate
  }
  throw new Error('Unable to allocate a unique interactive binding id.')
}

/// Encodes arbitrary text as an Excel formula string literal (`"..."` with
/// doubled internal quotes, no leading `=`).
export function encodeExcelStringLiteral(text: string): string {
  return `"${text.replaceAll('"', '""')}"`
}

/// Decodes an Excel formula string literal, safely stripping an optional
/// leading `=` (Univer's `getFormulaOrRefString()` may prepend `=`).
export function decodeExcelStringLiteral(ref: string): string | null {
  let raw = ref.trim()
  if (raw.startsWith('=')) {
    raw = raw.slice(1).trim()
  }
  if (raw.length < 2 || !raw.startsWith('"') || !raw.endsWith('"')) return null
  let out = ''
  for (let index = 1; index < raw.length - 1; index += 1) {
    const ch = raw[index]
    if (ch === '"') {
      if (index + 1 < raw.length - 1 && raw[index + 1] === '"') {
        out += '"'
        index += 1
      } else {
        return null
      }
    } else if (ch !== undefined) {
      out += ch
    }
  }
  return out
}

function sheetNeedsQuoting(sheetName: string): boolean {
  const lower = sheetName.toLowerCase()
  return (
    !BARE_SHEET_NAME_PATTERN.test(sheetName) ||
    CELL_LIKE_SHEET_NAME_PATTERN.test(sheetName) ||
    lower === 'true' ||
    lower === 'false'
  )
}

/// Formats `<sheetName>!<cellOrRange>` with Excel sheet-name quoting whenever
/// the sheet name contains spaces, punctuation, leading digits, or cell-like ids.
export function formatSheetQualifiedRef(sheetName: string, cellOrRange: string): string {
  const qualifier = sheetNeedsQuoting(sheetName)
    ? `'${sheetName.replaceAll("'", "''")}'`
    : sheetName
  return `${qualifier}!${cellOrRange}`
}

/// Parses a sheet-qualified A1 cell or range reference, including quoted sheet
/// names containing spaces, apostrophes (`''`), and exclamation marks.
export function parseSheetQualifiedRef(ref: string): ParsedSheetQualifiedRef | null {
  const trimmed = ref.trim()
  if (trimmed.length === 0) return null

  let sheetName: string
  let rawRange: string

  if (trimmed.startsWith("'")) {
    let cursor = 1
    let unescaped = ''
    let closedAt = -1
    while (cursor < trimmed.length) {
      const ch = trimmed[cursor]
      if (ch === "'") {
        if (trimmed[cursor + 1] === "'") {
          unescaped += "'"
          cursor += 2
          continue
        }
        closedAt = cursor
        break
      }
      if (ch !== undefined) unescaped += ch
      cursor += 1
    }
    if (closedAt === -1 || trimmed[closedAt + 1] !== '!' || unescaped.length === 0) {
      return null
    }
    sheetName = unescaped
    rawRange = trimmed.slice(closedAt + 2)
  } else {
    const bang = trimmed.indexOf('!')
    if (bang <= 0) return null
    const rawSheet = trimmed.slice(0, bang)
    if (rawSheet.includes("'")) return null
    sheetName = rawSheet
    rawRange = trimmed.slice(bang + 1)
  }

  if (!SHEET_RANGE_PATTERN.test(rawRange)) return null
  return {
    sheetName,
    rawRange,
    range: rawRange.toUpperCase().replaceAll('$', ''),
  }
}

/// Parses a sheet-qualified single-cell target reference (e.g. `Dashboard!$B$3`
/// or `'Sales Q1'!$B$3`). Rejects multi-cell ranges.
export function parseTargetCellRef(target: string): ParsedTargetCellRef | null {
  const parsed = parseSheetQualifiedRef(target)
  if (!parsed || !SINGLE_CELL_PATTERN.test(parsed.rawRange)) return null
  return {
    sheetName: parsed.sheetName,
    rawCell: parsed.rawRange,
    cell: parsed.range,
  }
}

export function encodeChartFilterRef(input: ChartFilterBindingInput): string {
  const title = input.chartTitle?.trim()
  const payload: ChartFilterPayload = {
    v: INTERACTIVE_BINDING_VERSION,
    chartKey: input.chartKey,
    sheet: input.sheet,
    ...(title !== undefined && title !== '' ? { chartTitle: input.chartTitle } : {}),
    target: input.target,
    allValue: input.allValue ?? DEFAULT_ALL_VALUE,
  }
  return encodeExcelStringLiteral(JSON.stringify(payload))
}

export function encodeCellSlicerRef(input: CellSlicerBindingInput): string {
  const options = input.options?.trim()
  const payload: CellSlicerPayload = {
    v: INTERACTIVE_BINDING_VERSION,
    title: input.title,
    target: input.target,
    ...(options !== undefined && options !== '' ? { options: input.options } : {}),
    allValue: input.allValue ?? DEFAULT_ALL_VALUE,
  }
  return encodeExcelStringLiteral(JSON.stringify(payload))
}

export function encodePivotSlicerRef(input: PivotSlicerBindingInput): string {
  const payload: PivotSlicerPayload = {
    v: INTERACTIVE_BINDING_VERSION,
    pivotPath: input.pivotPath,
    sheet: input.sheet,
    field: input.field,
  }
  return encodeExcelStringLiteral(JSON.stringify(payload))
}

export function encodeChartFilterBinding(
  id: string,
  input: ChartFilterBindingInput,
): EncodedDefinedName {
  return {
    name: formatBindingDefinedName('chartFilter', id),
    ref: encodeChartFilterRef(input),
  }
}

export function encodeCellSlicerBinding(
  id: string,
  input: CellSlicerBindingInput,
): EncodedDefinedName {
  return {
    name: formatBindingDefinedName('cellSlicer', id),
    ref: encodeCellSlicerRef(input),
  }
}

export function encodePivotSlicerBinding(
  id: string,
  input: PivotSlicerBindingInput,
): EncodedDefinedName {
  return {
    name: formatBindingDefinedName('pivotSlicer', id),
    ref: encodePivotSlicerRef(input),
  }
}

export function encodeInteractiveBinding(binding: InteractiveBinding): EncodedDefinedName {
  if (binding.kind === 'chartFilter') {
    return encodeChartFilterBinding(binding.id, binding)
  }
  if (binding.kind === 'cellSlicer') {
    return encodeCellSlicerBinding(binding.id, binding)
  }
  return encodePivotSlicerBinding(binding.id, binding)
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null
}

function optionalString(
  value: unknown,
): { readonly ok: true; readonly value: string | undefined } | { readonly ok: false } {
  if (value === undefined) return { ok: true, value: undefined }
  if (typeof value !== 'string') return { ok: false }
  return { ok: true, value: value.trim().length > 0 ? value : undefined }
}

function readDefinedNameInput(
  entry: DefinedNameInput,
): { readonly name: string; readonly ref: string } | null {
  try {
    if ('getName' in entry) {
      return { name: entry.getName(), ref: entry.getFormulaOrRefString() }
    }
    if ('ref' in entry) {
      return { name: entry.name, ref: entry.ref }
    }
    return { name: entry.name, ref: entry.formula }
  } catch {
    return null
  }
}

function parseChartFilterPayload(
  id: string,
  name: string,
  record: Record<string, unknown>,
): ChartFilterBinding | null {
  const chartKey = nonEmptyString(record.chartKey)
  const sheet = nonEmptyString(record.sheet)
  const target = nonEmptyString(record.target)
  const chartTitle = optionalString(record.chartTitle)
  if (!chartKey || !sheet || !target || !chartTitle.ok) return null
  if (typeof record.allValue !== 'string') return null
  if (!parseTargetCellRef(target)) return null
  return {
    kind: 'chartFilter',
    id,
    name,
    v: INTERACTIVE_BINDING_VERSION,
    chartKey,
    sheet,
    ...(chartTitle.value !== undefined ? { chartTitle: chartTitle.value } : {}),
    target,
    allValue: record.allValue,
  }
}

function parseCellSlicerPayload(
  id: string,
  name: string,
  record: Record<string, unknown>,
): CellSlicerBinding | null {
  const title = nonEmptyString(record.title)
  const target = nonEmptyString(record.target)
  const options = optionalString(record.options)
  if (!title || !target || !options.ok) return null
  if (typeof record.allValue !== 'string') return null
  if (!parseTargetCellRef(target)) return null
  return {
    kind: 'cellSlicer',
    id,
    name,
    v: INTERACTIVE_BINDING_VERSION,
    title,
    target,
    ...(options.value !== undefined ? { options: options.value } : {}),
    allValue: record.allValue,
  }
}

function parsePivotSlicerPayload(
  id: string,
  name: string,
  record: Record<string, unknown>,
): PivotSlicerBinding | null {
  const pivotPath = nonEmptyString(record.pivotPath)
  const sheet = nonEmptyString(record.sheet)
  const field = nonEmptyString(record.field)
  if (!pivotPath || !sheet || !field) return null
  return {
    kind: 'pivotSlicer',
    id,
    name,
    v: INTERACTIVE_BINDING_VERSION,
    pivotPath,
    sheet,
    field,
  }
}

/// Parses every valid `_ieum_cf_*`, `_ieum_cs_*`, and `_ieum_ps_*` defined name
/// into typed arrays. Malformed, version-mismatched, or incomplete entries are
/// silently skipped without throwing.
export function parseInteractiveBindings(
  definedNames: Iterable<DefinedNameInput>,
): InteractiveBindings {
  const chartFilters: ChartFilterBinding[] = []
  const cellSlicers: CellSlicerBinding[] = []
  const pivotSlicers: PivotSlicerBinding[] = []

  for (const entry of definedNames) {
    const read = readDefinedNameInput(entry)
    if (!read) continue
    const parsedName = parseBindingDefinedName(read.name)
    if (!parsedName) continue
    const decoded = decodeExcelStringLiteral(read.ref)
    if (decoded === null) continue
    let json: unknown
    try {
      json = JSON.parse(decoded)
    } catch {
      continue
    }
    if (!isPlainRecord(json) || json.v !== INTERACTIVE_BINDING_VERSION) continue

    if (parsedName.kind === 'chartFilter') {
      const binding = parseChartFilterPayload(parsedName.id, read.name, json)
      if (binding) chartFilters.push(binding)
    } else if (parsedName.kind === 'cellSlicer') {
      const binding = parseCellSlicerPayload(parsedName.id, read.name, json)
      if (binding) cellSlicers.push(binding)
    } else {
      const binding = parsePivotSlicerPayload(parsedName.id, read.name, json)
      if (binding) pivotSlicers.push(binding)
    }
  }

  return { chartFilters, cellSlicers, pivotSlicers }
}

function sheetsEqual(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

/// Reopen matching priority for a chart-click filter binding:
/// 1. Exact `chartPath` match against `binding.chartKey`
/// 2. Exact `visualId` match against `binding.chartKey`
/// 3. Fallback: same-sheet non-empty `chartTitle` match
export function matchChartFilterBinding<T extends ChartBindingCandidate>(
  binding: Pick<ChartFilterPayload, 'chartKey' | 'sheet' | 'chartTitle'>,
  candidates: readonly T[],
): T | null {
  const byChartPath = candidates.find(
    (candidate) => candidate.chartPath !== undefined && candidate.chartPath === binding.chartKey,
  )
  if (byChartPath) return byChartPath

  const byVisualId = candidates.find((candidate) => candidate.visualId === binding.chartKey)
  if (byVisualId) return byVisualId

  const expectedTitle = binding.chartTitle?.trim()
  if (!expectedTitle) return null

  return (
    candidates.find(
      (candidate) =>
        sheetsEqual(candidate.sheet, binding.sheet) &&
        (candidate.title?.trim() ?? '') === expectedTitle,
    ) ?? null
  )
}

/// Resolves a batch of chart-click filter bindings against live charts, running
/// exact `chartPath`/`visualId` matches before same-sheet `chartTitle` fallbacks
/// so a fallback never steals an already-claimed chart.
export function resolveChartFilterBindings<T extends ChartBindingCandidate>(
  bindings: readonly ChartFilterBinding[],
  candidates: readonly T[],
): ResolvedChartFilterBinding<T>[] {
  const claimed = new Set<T>()
  const resolved: ResolvedChartFilterBinding<T>[] = []
  const unmatched: ChartFilterBinding[] = []

  for (const binding of bindings) {
    const exact =
      candidates.find(
        (candidate) =>
          !claimed.has(candidate) &&
          candidate.chartPath !== undefined &&
          candidate.chartPath === binding.chartKey,
      ) ??
      candidates.find(
        (candidate) => !claimed.has(candidate) && candidate.visualId === binding.chartKey,
      )
    if (exact) {
      claimed.add(exact)
      resolved.push({ binding, chart: exact })
    } else {
      unmatched.push(binding)
    }
  }

  for (const binding of unmatched) {
    const expectedTitle = binding.chartTitle?.trim()
    if (!expectedTitle) continue
    const byTitle = candidates.find(
      (candidate) =>
        !claimed.has(candidate) &&
        sheetsEqual(candidate.sheet, binding.sheet) &&
        (candidate.title?.trim() ?? '') === expectedTitle,
    )
    if (byTitle) {
      claimed.add(byTitle)
      resolved.push({ binding, chart: byTitle })
    }
  }

  return resolved
}

function rewriteSheetRefIfMatching(
  ref: string,
  oldSheetName: string,
  newSheetName: string,
): { readonly value: string; readonly changed: boolean } {
  const parsed = parseSheetQualifiedRef(ref)
  if (!parsed || !sheetsEqual(parsed.sheetName, oldSheetName)) {
    return { value: ref, changed: false }
  }
  const rewritten = formatSheetQualifiedRef(newSheetName, parsed.rawRange)
  return { value: rewritten, changed: rewritten !== ref }
}

function flattenBindings(
  bindings: InteractiveBindings | readonly InteractiveBinding[],
): readonly InteractiveBinding[] {
  if (Array.isArray(bindings)) return bindings
  const grouped = bindings as InteractiveBindings
  return [...grouped.chartFilters, ...grouped.cellSlicers, ...grouped.pivotSlicers]
}

/// Rewrites `sheet`, `target`, and `options` references when a worksheet is
/// renamed, returning `{ name, ref }` updates only for affected bindings.
export function rewriteBindingsForSheetRename(
  bindings: InteractiveBindings | readonly InteractiveBinding[],
  oldSheetName: string,
  newSheetName: string,
): EncodedDefinedName[] {
  if (oldSheetName === newSheetName || oldSheetName.length === 0 || newSheetName.length === 0) {
    return []
  }

  const updates: EncodedDefinedName[] = []
  for (const binding of flattenBindings(bindings)) {
    if (binding.kind === 'chartFilter') {
      const sheetChanged =
        sheetsEqual(binding.sheet, oldSheetName) && binding.sheet !== newSheetName
      const nextSheet = sheetChanged ? newSheetName : binding.sheet
      const nextTarget = rewriteSheetRefIfMatching(binding.target, oldSheetName, newSheetName)
      if (sheetChanged || nextTarget.changed) {
        updates.push({
          name: binding.name,
          ref: encodeChartFilterRef({
            chartKey: binding.chartKey,
            sheet: nextSheet,
            ...(binding.chartTitle !== undefined ? { chartTitle: binding.chartTitle } : {}),
            target: nextTarget.value,
            allValue: binding.allValue,
          }),
        })
      }
    } else if (binding.kind === 'cellSlicer') {
      const nextTarget = rewriteSheetRefIfMatching(binding.target, oldSheetName, newSheetName)
      const nextOptions =
        binding.options !== undefined
          ? rewriteSheetRefIfMatching(binding.options, oldSheetName, newSheetName)
          : { value: undefined, changed: false }
      if (nextTarget.changed || nextOptions.changed) {
        updates.push({
          name: binding.name,
          ref: encodeCellSlicerRef({
            title: binding.title,
            target: nextTarget.value,
            ...(nextOptions.value !== undefined ? { options: nextOptions.value } : {}),
            allValue: binding.allValue,
          }),
        })
      }
    } else {
      const sheetChanged =
        sheetsEqual(binding.sheet, oldSheetName) && binding.sheet !== newSheetName
      if (sheetChanged) {
        updates.push({
          name: binding.name,
          ref: encodePivotSlicerRef({
            pivotPath: binding.pivotPath,
            sheet: newSheetName,
            field: binding.field,
          }),
        })
      }
    }
  }
  return updates
}

function inlineText(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim()
}

/// Formats a compact, structured `Interactive bindings` summary block for AI
/// `get_workbook_context`. Returns an empty string when no bindings exist.
export function formatInteractiveBindingsContext(bindings: InteractiveBindings): string {
  const total =
    bindings.chartFilters.length + bindings.cellSlicers.length + bindings.pivotSlicers.length
  if (total === 0) return ''

  const lines: string[] = ['Interactive bindings:']
  for (const cf of bindings.chartFilters) {
    const titlePart = cf.chartTitle ? ` | title=${inlineText(cf.chartTitle)}` : ''
    lines.push(
      `- chart-filter (${cf.name}): chart=${inlineText(cf.chartKey)} | sheet=${inlineText(cf.sheet)}${titlePart} | target=${inlineText(cf.target)} | all=${inlineText(cf.allValue)}`,
    )
  }
  for (const cs of bindings.cellSlicers) {
    const optionsPart = cs.options ? ` | options=${inlineText(cs.options)}` : ''
    lines.push(
      `- cell-slicer (${cs.name}): title=${inlineText(cs.title)} | target=${inlineText(cs.target)}${optionsPart} | all=${inlineText(cs.allValue)}`,
    )
  }
  for (const ps of bindings.pivotSlicers) {
    lines.push(
      `- pivot-slicer (${ps.name}): pivot=${inlineText(ps.pivotPath)} | sheet=${inlineText(ps.sheet)} | field=${inlineText(ps.field)}`,
    )
  }
  return lines.join('\n')
}
