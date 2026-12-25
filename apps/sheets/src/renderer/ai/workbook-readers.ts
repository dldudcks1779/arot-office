/**
 * Read-only workbook views for the AI skill layer (read_cells, read_formats,
 * sheet feature reports, and the active-sheet context block). Extracted from
 * App.tsx; the App component wires these into SheetsSkillDeps with a
 * WorkbookReadContext closing over its refs.
 */
import type { IRange } from '@univerjs/core'
import { columnLabel, parseAddress } from '@genoffice/xlsx-gateway/domain/cell-address'
import { MAX_PATCH_ENTRY_BYTES } from '../../shared/desktop-api'
import type { InMemoryWorkbookAdapter } from '@genoffice/xlsx-gateway/domain/in-memory-workbook'
import type { CellFormatState, CellScalar } from '@genoffice/xlsx-gateway/domain/workbook.types'
import { readLiveCell, readLiveWorksheetCells } from '../demo-sync'
import { planFileTableRegistrations } from '../file-tables'
import {
  isInternalBindingDefinedName,
  parseInteractiveBindings,
  type InteractiveBindings,
} from '../interactive-bindings'
import { toSelectionFormat } from '../selection-format'
import { lazyCellReader } from '../univer-sync'
import { lazySheetScreenExtent, type LazyWorkbookState, type UniverRuntime } from '../univer-state'
import type { ActiveSheetInfo, FrozenSelection } from './tools'

/** The App refs the readers need; passed per call so they never go stale. */
export interface WorkbookReadContext {
  univerRef: { readonly current: UniverRuntime | null }
  lazyWorkbookRef: { readonly current: LazyWorkbookState | null }
  adapterRef: { readonly current: InMemoryWorkbookAdapter }
}

/// Feature-state report for the AI: what already exists before it edits.
/// Each section is independent so one facade failure never hides the rest.
export function readSheetFeatures(ctx: WorkbookReadContext, sheetIdInput?: string): string {
  const workbook = ctx.univerRef.current?.univerAPI.getActiveWorkbook()
  if (!workbook) return 'No workbook is currently open.'
  const worksheet =
    sheetIdInput === undefined
      ? workbook.getActiveSheet()
      : workbook.getSheetBySheetId(sheetIdInput)
  if (!worksheet) return `Unknown sheet: ${sheetIdInput}`
  const sheetId = worksheet.getSheetId()
  const state = ctx.lazyWorkbookRef.current
  const a1 = (range: IRange): string =>
    `${columnLabel(range.startColumn)}${range.startRow + 1}:${columnLabel(range.endColumn)}${range.endRow + 1}`
  const lines: string[] = [`Feature state of sheet ${worksheet.getSheetName()} (id=${sheetId}):`]

  const fileMeta = state?.file.sheets.find((sheet) => sheet.id === sheetId)
  const hidden = state?.editJournal.sheets.hidden.get(sheetId) ?? fileMeta?.hidden ?? false
  const isProtected =
    state?.editJournal.sheetProtection.get(sheetId) ??
    state?.sheetProtections.get(sheetId)?.protected ??
    false
  const status = [
    fileMeta?.veryHidden ? 'veryHidden (cannot be unhidden)' : hidden ? 'hidden' : 'visible',
    isProtected ? 'protected' : 'unprotected',
  ]
  try {
    const freeze = worksheet.getFreeze()
    if (freeze.ySplit > 0 || freeze.xSplit > 0) {
      status.push(`frozen: first ${freeze.ySplit} row(s), ${freeze.xSplit} column(s)`)
    }
  } catch {
    // freeze state unavailable
  }
  lines.push(`Status: ${status.join(', ')}`)

  // AutoFilter/DV install from the file only once the sheet finishes
  // indexing (captureSheetFileState marks that by filling sheetProtections),
  // so until then the grid-backed sections below under-report.
  if (fileMeta && state && !state.sheetProtections.has(sheetId)) {
    lines.push(
      '⚠️ This sheet is still indexing: the AutoFilter / conditional formatting / data validation ' +
        'sections below may be missing rules that exist in the file. Do NOT modify or clear those ' +
        'features based on this read — retry after indexing completes.',
    )
  }

  const tableLines: string[] = []
  if (state) {
    for (const table of planFileTableRegistrations(state.file.sheets)) {
      if (table.sheetId !== sheetId) continue
      tableLines.push(
        `- ${table.tableName}: ${a1(table.range)} columns[${(table.columns ?? []).join(', ')}] (from file; structure read-only)`,
      )
    }
    for (const table of state.editJournal.tableAdds) {
      if (table.sheetId !== sheetId) continue
      tableLines.push(
        `- ${table.name}: ${a1(table.area)} columns[${table.columnNames.join(', ')}] (added this session)`,
      )
    }
  }
  if (tableLines.length > 0) {
    lines.push('Tables (formulas may use TableName[Column] with this exact casing):', ...tableLines)
  }

  if (fileMeta && fileMeta.pivotTables.length > 0) {
    lines.push(
      `Pivot tables: ${fileMeta.pivotTables.length} (output region read-only; recompute from source data with refresh_pivot):`,
    )
    for (const pivot of fileMeta.pivotTables) {
      const definition = state?.pivotDefinitions.get(pivot.path)
      if (!definition) {
        lines.push(`- ${pivot.outputRef}: definition not loaded`)
        continue
      }
      const rows = definition.rowFields
        .filter((field) => field >= 0)
        .map((field) => definition.fields[field]?.name)
        .filter(Boolean)
      const cols = definition.colFields
        .filter((field) => field >= 0)
        .map((field) => definition.fields[field]?.name)
        .filter(Boolean)
      const values = definition.dataFields.map((dataField) => dataField.name)
      lines.push(
        `- ${pivot.outputRef}: rows[${rows.join(',')}] cols[${cols.join(',')}] values[${values.join(',')}]` +
          ` source=${definition.sourceSheet}!${definition.sourceRef}` +
          (definition.unsupported.length > 0
            ? ` (recompute unsupported: ${definition.unsupported.join('; ')})`
            : ' (recomputable)'),
      )
    }
  } else if (fileMeta && fileMeta.pivotRanges.length > 0) {
    lines.push(
      `Pivot table output regions (read-only, writes are rejected): ${fileMeta.pivotRanges.map(a1).join(', ')}`,
    )
  }

  try {
    const filter = worksheet.getFilter()
    if (filter) {
      const bounds = filter.getRange().getRange()
      const criteria: string[] = []
      for (let column = bounds.startColumn; column <= bounds.endColumn; column += 1) {
        const columnCriteria = filter.getColumnFilterCriteria(column)
        if (!columnCriteria) continue
        const values = (columnCriteria.filters?.filters ?? []) as string[]
        criteria.push(
          values.length > 0
            ? `${columnLabel(column)} keeps [${values.slice(0, 10).join(', ')}${values.length > 10 ? ', …' : ''}]`
            : `${columnLabel(column)} has custom criteria`,
        )
      }
      lines.push(
        `AutoFilter: ${a1(bounds)}${criteria.length > 0 ? `;${criteria.join(';')}` : ' (no column criteria)'}`,
      )
    } else {
      lines.push('AutoFilter: none')
    }
  } catch {
    lines.push('AutoFilter: read failed')
  }

  try {
    const rules = worksheet.getConditionalFormattingRules()
    if (rules.length === 0) {
      lines.push('Conditional formatting: none')
    } else {
      lines.push(
        `Conditional formatting: ${rules.length} rule(s) (clear_conditional_formats removes them all):`,
      )
      for (const rule of rules.slice(0, 20)) {
        const detail = rule.rule as unknown as Record<string, unknown>
        const summary = ['type', 'subType', 'operator', 'value']
          .filter((key) => detail[key] !== undefined)
          .map((key) => `${key}=${JSON.stringify(detail[key])}`)
          .join(' ')
        lines.push(`- ${(rule.ranges ?? []).map(a1).join(',')}: ${summary}`)
      }
      if (rules.length > 20) lines.push(`- …${rules.length - 20} more`)
    }
  } catch {
    lines.push('Conditional formatting: read failed')
  }

  try {
    const validations = worksheet.getDataValidations()
    if (validations.length === 0) {
      lines.push('Data validation: none')
    } else {
      lines.push(`Data validation: ${validations.length} rule(s):`)
      for (const validation of validations.slice(0, 20)) {
        const ranges = validation
          .getRanges()
          .map((range) => range.getA1Notation())
          .join(',')
        const rule = validation.rule
        const parts = [rule.type, rule.operator, rule.formula1, rule.formula2].filter(
          (part) => part !== undefined && part !== '',
        )
        lines.push(`- ${ranges}: ${parts.join(' ')}`)
      }
    }
  } catch {
    lines.push('Data validation: read failed')
  }

  try {
    const names = workbook
      .getDefinedNames()
      .filter((name) => !isInternalBindingDefinedName(name.getName()))
    lines.push(
      names.length === 0
        ? 'Defined names: none'
        : `Defined names: ${names
            .slice(0, 30)
            .map((name) => `${name.getName()} = ${name.getFormulaOrRefString()}`)
            .join('; ')}`,
    )
  } catch {
    lines.push('Defined names: read failed')
  }

  try {
    const notes = worksheet.getNotes()
    if (notes.length > 0) {
      lines.push(`Notes: ${notes.length}:`)
      for (const note of notes.slice(0, 20)) {
        const text = note.note.length > 80 ? `${note.note.slice(0, 80)}…` : note.note
        lines.push(`- ${columnLabel(note.col)}${note.row + 1}: ${text.replace(/\n/g, ' ')}`)
      }
    }
  } catch {
    // notes unavailable
  }

  if (state) {
    const visuals = [...state.file.visuals, ...state.editJournal.visualAdds].filter(
      (visual) => visual.sheetId === sheetId && visual.kind !== 'chart',
    )
    if (visuals.length > 0) {
      lines.push(`Shapes/images: ${visuals.length} (charts are listed in get_workbook_context):`)
      for (const visual of visuals.slice(0, 20)) {
        const origin = visual.id.startsWith('added-shape-')
          ? `id=${visual.id}, editable via edit_shape`
          : visual.id.startsWith('added-')
            ? 'added this session'
            : 'came with the file, not modifiable by the AI'
        const label =
          visual.kind === 'image'
            ? 'image'
            : visual.kind === 'ole'
              ? `embedded object ${visual.progId ?? ''}`
              : visual.kind === 'slicer'
                ? 'slicer'
                : `shape ${visual.shapeType ?? ''}`
        lines.push(
          `- ${label} @ ` +
            `${columnLabel(visual.anchor.fromColumn)}${visual.anchor.fromRow + 1}` +
            `${visual.text ? ` text "${visual.text}"` : ''} (${origin})`,
        )
      }
    }
    const pageSetup = state.editJournal.pageSetup.get(sheetId)
    if (pageSetup && Object.keys(pageSetup).length > 0) {
      lines.push(`Page setup pending save this session: ${JSON.stringify(pageSetup)}`)
    }
  }
  return lines.join('\n')
}

/// Explicit formatting only: cells whose merged style resolves to all
/// defaults are omitted, so the model sees a compact "what is styled" map.
export function readFormats(
  ctx: WorkbookReadContext,
  addresses: readonly string[],
  sheetId?: string,
): Record<string, CellFormatState> {
  const workbook = ctx.univerRef.current?.univerAPI.getActiveWorkbook()
  const worksheet =
    sheetId === undefined ? workbook?.getActiveSheet() : workbook?.getSheetBySheetId(sheetId)
  if (!worksheet) return {}
  const result: Record<string, CellFormatState> = {}
  for (const address of addresses) {
    const range = worksheet.getRange(address)
    let pattern = ''
    try {
      pattern = range.getNumberFormat()
    } catch {
      // number-format resolution can fail on never-touched cells; treat as General
    }
    const echo = toSelectionFormat(range.getCellStyleData() ?? {}, pattern)
    const format: Record<string, unknown> = {}
    if (echo.bold) format.bold = true
    if (echo.italic) format.italic = true
    if (echo.underline) format.underline = true
    if (echo.strike) format.strikethrough = true
    if (echo.fontFamily) format.fontFamily = echo.fontFamily
    if (echo.fontSize) format.fontSize = echo.fontSize
    if (echo.fontColor) format.fontColor = echo.fontColor
    if (echo.fillColor) format.fillColor = echo.fillColor
    if (echo.numberFormat && echo.numberFormat !== 'General')
      format.numberFormat = echo.numberFormat
    if (
      echo.horizontalAlignment === 'left' ||
      echo.horizontalAlignment === 'center' ||
      echo.horizontalAlignment === 'right'
    ) {
      format.horizontalAlign = echo.horizontalAlignment
    }
    if (
      echo.verticalAlignment === 'top' ||
      echo.verticalAlignment === 'center' ||
      echo.verticalAlignment === 'bottom'
    ) {
      format.verticalAlign = echo.verticalAlignment
    }
    if (echo.wrap) format.wrapText = true
    if (Object.keys(format).length > 0) result[address] = format as CellFormatState
  }
  return result
}

/**
 * Computes the effective data extent of a file-backed (`lazy`) sheet for AI
 * context and range validation: the union of the file's screen extent, any
 * session cell edits or bulk fills recorded in the edit journal, and (for
 * formula-mode / empty / session-added sheets) populated live Univer cells.
 * Without this, cells pasted into a newly created blank `.xlsx` sheet (whose
 * file extent is 0x0) would be rejected by `read_range` as empty.
 */
function effectiveLazySheetExtent(
  state: LazyWorkbookState,
  worksheet: ReturnType<
    NonNullable<ReturnType<UniverRuntime['univerAPI']['getActiveWorkbook']>>['getSheets']
  >[number],
): { rows: number; columns: number } | null {
  const sheetId = worksheet.getSheetId()
  const base = lazySheetScreenExtent(state, sheetId)
  let rows = base?.rows ?? 0
  let columns = base?.columns ?? 0
  let hasExtraData = false

  const journal = state.editJournal.cells.get(sheetId)
  if (journal) {
    for (const entry of journal.values()) {
      if (!entry.hasValue) continue
      if (entry.value === null && !entry.formula) continue
      hasExtraData = true
      if (entry.row + 1 > rows) rows = entry.row + 1
      if (entry.column + 1 > columns) columns = entry.column + 1
    }
  }

  const fills = state.editJournal.bulkConstantFills.get(sheetId)
  if (fills) {
    for (const fill of fills) {
      if (fill.value === null) continue
      hasExtraData = true
      if (fill.endRow + 1 > rows) rows = fill.endRow + 1
      if (fill.endColumn + 1 > columns) columns = fill.endColumn + 1
    }
  }

  if (state.formulaMode || !base || (rows === 0 && columns === 0)) {
    const live = readLiveWorksheetCells(worksheet)
    if (live.available) {
      for (const address of Object.keys(live.cells)) {
        const cell = parseAddress(address)
        hasExtraData = true
        if (cell.row + 1 > rows) rows = cell.row + 1
        if (cell.column + 1 > columns) columns = cell.column + 1
      }
    }
  }

  if (!base && !hasExtraData) return null
  return { rows, columns }
}

/**
 * `frozen` is the selection scope of the run in flight: `undefined` when no run
 * owns one (report the live grid selection), `null` when the user dropped the
 * scope off the composer chip, otherwise the send-time snapshot.
 */
export function getActiveSheetInfo(
  ctx: WorkbookReadContext,
  frozen?: FrozenSelection | null,
): ActiveSheetInfo {
  const workbook = ctx.univerRef.current?.univerAPI.getActiveWorkbook()
  const live = workbook?.getActiveRange()?.getA1Notation() ?? undefined
  // A frozen snapshot taken on another sheet has to carry its sheet name, or
  // the model reads a bare A1 as an address on whatever sheet is active now.
  const frozenLabel = frozen
    ? frozen.sheetId === workbook?.getActiveSheet()?.getSheetId()
      ? frozen.a1
      : `${workbook?.getSheetBySheetId(frozen.sheetId)?.getSheetName() ?? frozen.sheetId}!${frozen.a1}`
    : undefined
  const selection = frozen === undefined ? live : frozenLabel
  const frozenFields = frozenLabel
    ? {
        selectionFrozen: true,
        ...(frozen?.columns?.length ? { selectionColumns: frozen.columns } : {}),
      }
    : {}
  const interactiveBindings: InteractiveBindings | undefined = (() => {
    try {
      if (workbook && typeof workbook.getDefinedNames === 'function') {
        return parseInteractiveBindings(workbook.getDefinedNames())
      }
    } catch {
      // Defined names facade unavailable on minimal mocks.
    }
    return undefined
  })()
  const state = ctx.lazyWorkbookRef.current
  if (state) {
    const worksheet = workbook?.getActiveSheet()
    if (!workbook || !worksheet)
      return { mode: 'none', sheetId: '', sheetName: '', knownAddresses: [], sheets: [] }
    const sheetId = worksheet.getSheetId()
    const loaded = state.loadedRanges.get(sheetId)
    const loadedRange = loaded
      ? `${columnLabel(loaded.startColumn)}${loaded.startRow + 1}:` +
        `${columnLabel(loaded.endColumn)}${loaded.endRow + 1}`
      : undefined
    return {
      mode: 'lazy',
      streaming: !state.formulaMode,
      sheetId,
      sheetName: worksheet.getSheetName(),
      knownAddresses: [],
      loadedRange,
      sheets: workbook.getSheets().map((sheet) => {
        const extent = effectiveLazySheetExtent(state, sheet)
        const meta = state.file.sheets.find((candidate) => candidate.id === sheet.getSheetId())
        const oversized = (meta?.sourceXmlBytes ?? 0) > MAX_PATCH_ENTRY_BYTES
        return {
          id: sheet.getSheetId(),
          name: sheet.getSheetName(),
          ...(extent ? { rows: extent.rows, columns: extent.columns } : {}),
          ...(oversized ? { readOnlyOversized: true } : {}),
        }
      }),
      selection,
      ...frozenFields,
      merges: worksheet.getMergedRanges().map((range) => range.getA1Notation()),
      // Session-added charts have no chart part yet; their visual id
      // doubles as the edit_chart path.
      charts: [...state.file.visuals, ...state.editJournal.visualAdds]
        .filter((visual) => visual.kind === 'chart' && (visual.chartPath || visual.chart))
        .map((visual) => ({
          path: visual.chartPath ?? visual.id,
          title: visual.chart?.title ?? '',
          types: visual.chart?.chartTypes.join('+') ?? '',
          sheetId: visual.sheetId,
        })),
      ...(interactiveBindings ? { interactiveBindings } : {}),
    }
  }
  const snapshot = ctx.adapterRef.current.getSnapshot()
  const snapshotById = new Map(snapshot.sheets.map((entry) => [entry.id, entry]))
  const liveSheets =
    workbook && typeof workbook.getSheets === 'function' ? workbook.getSheets() : null
  if (liveSheets && liveSheets.length > 0) {
    const activeWorksheet = workbook?.getActiveSheet() ?? liveSheets[0]
    if (!activeWorksheet) {
      return { mode: 'none', sheetId: '', sheetName: '', knownAddresses: [], sheets: [] }
    }
    const activeId = activeWorksheet.getSheetId()
    const liveSheetIds = new Set<string>()
    let activeKnownAddresses: string[] = []
    let activeLiveAvailable = false

    const sheetRefs = liveSheets.map((worksheet) => {
      const id = worksheet.getSheetId()
      const name = worksheet.getSheetName()
      liveSheetIds.add(id)
      const live = readLiveWorksheetCells(worksheet)
      const addresses = live.available
        ? Object.keys(live.cells)
        : Object.keys(snapshotById.get(id)?.cells ?? {})
      if (id === activeId) {
        activeKnownAddresses = addresses
        activeLiveAvailable = live.available
      }
      let maxRow = -1
      let maxColumn = -1
      for (const address of addresses) {
        const cell = parseAddress(address)
        if (cell.row > maxRow) maxRow = cell.row
        if (cell.column > maxColumn) maxColumn = cell.column
      }
      return {
        id,
        name,
        ...(maxRow >= 0 ? { rows: maxRow + 1, columns: maxColumn + 1 } : {}),
      }
    })

    let merges: readonly string[] = snapshotById.get(activeId)?.merges ?? []
    try {
      if (typeof activeWorksheet.getMergedRanges === 'function') {
        const liveMerges = activeWorksheet.getMergedRanges().map((range) => range.getA1Notation())
        if (activeLiveAvailable || liveMerges.length > 0) {
          merges = liveMerges
        }
      }
    } catch {
      // Keep snapshot merges if the facade call fails.
    }

    return {
      mode: 'demo',
      sheetId: activeId,
      sheetName: activeWorksheet.getSheetName(),
      revision: snapshot.revision,
      knownAddresses: activeKnownAddresses,
      sheets: sheetRefs,
      selection,
      ...frozenFields,
      merges,
      charts: snapshot.sheets
        .filter((entry) => liveSheetIds.has(entry.id))
        .flatMap((entry) =>
          (entry.visuals ?? []).map((visual) => ({
            path: visual.id,
            title: visual.chart.title,
            types: visual.chart.chartTypes.join('+'),
            sheetId: visual.sheetId,
          })),
        ),
      ...(interactiveBindings ? { interactiveBindings } : {}),
    }
  }
  // Fallback for unit-test environments with no mounted Univer runtime.
  const activeId = workbook?.getActiveSheet()?.getSheetId()
  const sheet = snapshot.sheets.find((entry) => entry.id === activeId) ?? snapshot.sheets[0]
  if (!sheet) return { mode: 'none', sheetId: '', sheetName: '', knownAddresses: [], sheets: [] }
  return {
    mode: 'demo',
    sheetId: sheet.id,
    sheetName: sheet.name,
    revision: snapshot.revision,
    knownAddresses: Object.keys(sheet.cells),
    sheets: snapshot.sheets.map((entry) => {
      let maxRow = -1
      let maxColumn = -1
      for (const address of Object.keys(entry.cells)) {
        const cell = parseAddress(address)
        if (cell.row > maxRow) maxRow = cell.row
        if (cell.column > maxColumn) maxColumn = cell.column
      }
      return {
        id: entry.id,
        name: entry.name,
        ...(maxRow >= 0 ? { rows: maxRow + 1, columns: maxColumn + 1 } : {}),
      }
    }),
    selection,
    ...frozenFields,
    merges: sheet.merges ?? [],
    charts: snapshot.sheets.flatMap((entry) =>
      (entry.visuals ?? []).map((visual) => ({
        path: visual.id,
        title: visual.chart.title,
        types: visual.chart.chartTypes.join('+'),
        sheetId: visual.sheetId,
      })),
    ),
  }
}

export function readCells(
  ctx: WorkbookReadContext,
  addresses: readonly string[],
  sheetId?: string,
): Record<string, { value: CellScalar; formula?: string; rawValue?: CellScalar | undefined }> {
  const result: Record<
    string,
    { value: CellScalar; formula?: string; rawValue?: CellScalar | undefined }
  > = {}
  const workbook = ctx.univerRef.current?.univerAPI.getActiveWorkbook()
  const state = ctx.lazyWorkbookRef.current
  if (state) {
    const worksheet =
      sheetId === undefined ? workbook?.getActiveSheet() : workbook?.getSheetBySheetId(sheetId)
    if (!worksheet) return result
    const reader = lazyCellReader(worksheet)
    for (const address of addresses) {
      const cell = reader(address)
      // `value` is the rendered text and `rawValue` the model value behind it;
      // machine-facing callers (the MCP bridge, the save pipeline) need the
      // latter — see modelCellValue in univer-sync.ts.
      result[address] = cell.formula
        ? { value: cell.value, formula: cell.formula, rawValue: cell.rawValue }
        : { value: cell.value, rawValue: cell.rawValue }
    }
    return result
  }
  const sheets = ctx.adapterRef.current.getSnapshot().sheets
  const worksheet =
    sheetId === undefined ? workbook?.getActiveSheet() : workbook?.getSheetBySheetId(sheetId)
  if (worksheet && typeof worksheet.getRange === 'function') {
    const targetId = worksheet.getSheetId?.() ?? sheetId
    const fallbackSheet = sheets.find((s) => s.id === targetId)
    for (const address of addresses) {
      const live = readLiveCell(worksheet, address)
      if (live) {
        const formula =
          live.formula ?? (!live.hasFormulaApi ? fallbackSheet?.cells[address]?.formula : undefined)
        result[address] =
          formula !== undefined
            ? {
                value: live.value,
                formula,
                ...(live.rawValue !== undefined ? { rawValue: live.rawValue } : {}),
              }
            : {
                value: live.value,
                ...(live.rawValue !== undefined ? { rawValue: live.rawValue } : {}),
              }
      } else {
        const cell = fallbackSheet?.cells[address] ?? { value: null }
        result[address] = cell.formula
          ? { value: cell.value, formula: cell.formula }
          : { value: cell.value }
      }
    }
    return result
  }
  const targetId = sheetId ?? workbook?.getActiveSheet()?.getSheetId()
  const sheet =
    sheets.find((s) => s.id === targetId) ?? (sheetId === undefined ? sheets[0] : undefined)
  if (!sheet) return result
  for (const address of addresses) {
    const cell = sheet.cells[address] ?? { value: null }
    result[address] = cell.formula
      ? { value: cell.value, formula: cell.formula }
      : { value: cell.value }
  }
  return result
}
