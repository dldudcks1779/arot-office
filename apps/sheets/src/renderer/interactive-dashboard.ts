/**
 * Runtime controller for interactive dashboards: chart click cross-filtering
 * (`_ieum_cf_*`), general filter-cell slicers (`_ieum_cs_*`), and PivotTable
 * slicers (`_ieum_ps_*`).
 *
 * Bridges Univer's workbook facade, defined-name persistence (`add_defined_name`
 * / `delete_defined_name`), UI overlays (`ChartFormatPane`, `WorkbookVisuals`,
 * `SlicerPanels`), and the four AI dashboard tools (`bind_chart_filter`,
 * `unbind_chart_filter`, `add_slicer`, `remove_slicer`).
 */
import { columnLabel, parseAddress } from '@genoffice/xlsx-gateway/domain/cell-address'
import type { WorkbookSnapshot } from '@genoffice/xlsx-gateway/domain/workbook.types'
import type { WorkbookVisualObject } from '../shared/desktop-api'
import { t } from './i18n/locale'
import {
  DEFAULT_ALL_VALUE,
  encodeCellSlicerBinding,
  encodeChartFilterBinding,
  encodePivotSlicerBinding,
  formatSheetQualifiedRef,
  matchChartFilterBinding,
  nextBindingId,
  parseInteractiveBindings,
  parseTargetCellRef,
  rewriteBindingsForSheetRename,
  type ChartBindingCandidate,
  type ChartFilterBinding,
  type InteractiveBindings,
} from './interactive-bindings'
import {
  buildCellSlicerFromBinding,
  extractDropdownOptionsForCell,
  listDropdownFilterCells,
  type DropdownWorkbookLike,
  type SlicerBindingSyncAction,
} from './pivot-actions'
import type {
  CellSlicerUiState,
  DropdownCellCandidate,
  SlicerMember,
  SlicerUiState,
} from './SlicerPanel'
import type { LazyWorkbookState } from './univer-state'
import {
  isClickFilterableChart,
  type ChartClickFilterBindingState,
  type ChartClickFilterController,
} from './WorkbookVisuals'
import type {
  AddSlicerOutcome,
  AddSlicerRequest,
  BindChartFilterOutcome,
  BindChartFilterRequest,
  RemoveSlicerOutcome,
  UnbindChartFilterOutcome,
} from './ai/tools'

export interface InteractiveWorkbookLike extends DropdownWorkbookLike {
  getActiveSheet?(): { getSheetId(): string; getSheetName(): string } | null | undefined
  getSheetBySheetId?(
    sheetId: string,
  ): { getSheetId(): string; getSheetName(): string } | null | undefined
}

export interface InteractiveDashboardDeps {
  readonly getWorkbook: () => InteractiveWorkbookLike | null
  readonly getLazyState: () => LazyWorkbookState | null
  readonly getDemoSnapshot: () => WorkbookSnapshot
  readonly getChartFilterBindings: () => readonly ChartFilterBinding[]
  readonly setChartFilterBindings: (
    update: (current: readonly ChartFilterBinding[]) => readonly ChartFilterBinding[],
  ) => void
  readonly getSlicers: () => readonly SlicerUiState[]
  readonly setSlicers: (
    update: (current: readonly SlicerUiState[]) => readonly SlicerUiState[],
  ) => void
  readonly getCellSlicers: () => readonly CellSlicerUiState[]
  readonly setCellSlicers: (
    update: (current: readonly CellSlicerUiState[]) => readonly CellSlicerUiState[],
  ) => void
  readonly syncDefinedName: (action: SlicerBindingSyncAction) => Promise<void> | void
  readonly onRemovePivotSlicer?: ((slicerId: string) => void) | undefined
  readonly onNotifyChartFilterChange: () => void
  readonly isFormatPaneOpen: () => boolean
  readonly onOpenFormatPane: (editKey: string) => void
  readonly setMessage: (message: string) => void
}

export interface InteractiveDashboardHandlers {
  readonly readWorkbookBindings: () => InteractiveBindings
  readonly listDropdownCells: () => DropdownCellCandidate[]
  readonly writeFilterCell: (target: string, value: string) => string | null
  readonly restoreFromWorkbook: (options?: { readonly onlyPivotPath?: string }) => void
  readonly rewriteForSheetRename: (oldName: string, newName: string) => Promise<void>
  readonly syncCellValuesFromGrid: (
    sheetId: string,
    bounds?: {
      readonly startRow: number
      readonly endRow: number
      readonly startColumn: number
      readonly endColumn: number
    },
  ) => void
  readonly findChartBindingForVisual: (visual: {
    readonly visualId: string
    readonly chartPath?: string | undefined
    readonly sheetId: string
    readonly title?: string | undefined
  }) => ChartFilterBinding | null
  readonly bindChartFilter: (request: BindChartFilterRequest) => Promise<BindChartFilterOutcome>
  readonly unbindChartFilter: (chartPath: string) => Promise<UnbindChartFilterOutcome>
  readonly addSlicer: (request: AddSlicerRequest) => Promise<AddSlicerOutcome>
  readonly removeSlicer: (slicerId: string) => Promise<RemoveSlicerOutcome>
  readonly createChartClickFilterController: (
    subscribe: (notify: () => void) => () => void,
    getVersion: () => number,
  ) => ChartClickFilterController
}

const UNQUALIFIED_CELL_RE = /^\$?([A-Za-z]{1,3})\$?([1-9][0-9]{0,6})$/

function collectExistingDefinedNameList(
  workbook: InteractiveWorkbookLike | null,
  deps: InteractiveDashboardDeps,
): string[] {
  const names = new Set<string>()
  try {
    for (const dn of workbook?.getDefinedNames?.() ?? []) {
      names.add(dn.getName())
    }
  } catch {
    // Ignore when defined-name facade is unavailable.
  }
  for (const cf of deps.getChartFilterBindings()) names.add(cf.name)
  for (const cs of deps.getCellSlicers()) {
    if (cs.bindingName) names.add(cs.bindingName)
  }
  for (const ps of deps.getSlicers()) {
    if (ps.bindingName) names.add(ps.bindingName)
  }
  return [...names]
}

function sheetNameForId(workbook: InteractiveWorkbookLike, sheetId: string): string {
  const byId = workbook.getSheetBySheetId?.(sheetId)
  if (byId) return byId.getSheetName()
  return (
    workbook
      .getSheets()
      .find((sheet) => sheet.getSheetId() === sheetId)
      ?.getSheetName() ?? sheetId
  )
}

function liveChartsOf(deps: InteractiveDashboardDeps): WorkbookVisualObject[] {
  const state = deps.getLazyState()
  if (state) {
    const removedIds = new Set(
      [...state.editJournal.visualEdits.entries()]
        .filter(([, edit]) => edit.remove)
        .map(([id]) => id),
    )
    return [...state.file.visuals, ...state.editJournal.visualAdds].filter(
      (visual) =>
        visual.kind === 'chart' && visual.chart !== undefined && !removedIds.has(visual.id),
    )
  }
  return deps
    .getDemoSnapshot()
    .sheets.flatMap((sheet) => sheet.visuals ?? [])
    .filter((visual) => visual.kind === 'chart' && visual.chart !== undefined)
}

function resolveTargetCell(
  workbook: InteractiveWorkbookLike,
  targetCell: string,
  targetSheetId?: string,
):
  | { readonly target: string; readonly sheetName: string; readonly cell: string }
  | { readonly error: string } {
  const trimmed = targetCell.trim()
  const qualified = parseTargetCellRef(trimmed)
  if (qualified) {
    const sheet = workbook
      .getSheets()
      .find(
        (candidate) => candidate.getSheetName().toLowerCase() === qualified.sheetName.toLowerCase(),
      )
    if (!sheet) {
      return { error: `Unknown target sheet "${qualified.sheetName}" in "${targetCell}".` }
    }
    const pos = parseAddress(qualified.cell)
    const canonicalCell = `$${columnLabel(pos.column)}$${pos.row + 1}`
    return {
      target: formatSheetQualifiedRef(sheet.getSheetName(), canonicalCell),
      sheetName: sheet.getSheetName(),
      cell: qualified.cell,
    }
  }
  const match = UNQUALIFIED_CELL_RE.exec(trimmed)
  if (!match) {
    return {
      error: `Invalid targetCell "${targetCell}": expected a single cell like "B2" or "Dashboard!$B$2".`,
    }
  }
  const sheet =
    targetSheetId !== undefined
      ? workbook.getSheets().find((candidate) => candidate.getSheetId() === targetSheetId)
      : (() => {
          const activeId = workbook.getActiveSheet?.()?.getSheetId()
          return (
            workbook.getSheets().find((candidate) => candidate.getSheetId() === activeId) ??
            workbook.getSheets()[0]
          )
        })()
  if (!sheet) {
    return {
      error: targetSheetId
        ? `Unknown targetSheetId: ${targetSheetId}.`
        : 'No active worksheet is available.',
    }
  }
  const cell = `${match[1]!.toUpperCase()}${match[2]!}`
  const canonicalCell = `$${match[1]!.toUpperCase()}$${match[2]!}`
  return {
    target: formatSheetQualifiedRef(sheet.getSheetName(), canonicalCell),
    sheetName: sheet.getSheetName(),
    cell,
  }
}

function readTargetCellText(
  workbook: InteractiveWorkbookLike,
  target: string,
): { readonly ok: true; readonly value: string } | { readonly ok: false } {
  const parsed = parseTargetCellRef(target)
  if (!parsed) return { ok: false }
  const sheet = workbook
    .getSheets()
    .find((candidate) => candidate.getSheetName().toLowerCase() === parsed.sheetName.toLowerCase())
  if (!sheet) return { ok: false }
  try {
    const pos = parseAddress(parsed.cell)
    if (
      pos.row < 0 ||
      pos.column < 0 ||
      pos.row >= sheet.getMaxRows() ||
      pos.column >= sheet.getMaxColumns()
    ) {
      return { ok: false }
    }
    const raw = sheet.getRange(pos.row, pos.column, 1, 1).getValue()
    return { ok: true, value: raw === null || raw === undefined ? '' : String(raw) }
  } catch {
    return { ok: false }
  }
}

export function createInteractiveDashboardHandlers(
  deps: InteractiveDashboardDeps,
): InteractiveDashboardHandlers {
  function readWorkbookBindings(): InteractiveBindings {
    const workbook = deps.getWorkbook()
    if (!workbook || typeof workbook.getDefinedNames !== 'function') {
      return { chartFilters: [], cellSlicers: [], pivotSlicers: [] }
    }
    try {
      return parseInteractiveBindings(workbook.getDefinedNames())
    } catch {
      return { chartFilters: [], cellSlicers: [], pivotSlicers: [] }
    }
  }

  function listDropdownCells(): DropdownCellCandidate[] {
    const workbook = deps.getWorkbook()
    if (!workbook) return []
    return listDropdownFilterCells(workbook)
  }

  function writeFilterCell(target: string, value: string): string | null {
    const workbook = deps.getWorkbook()
    const parsed = parseTargetCellRef(target)
    if (!workbook || !parsed) return t('appChartFilterBroken')
    const sheet = workbook
      .getSheets()
      .find(
        (candidate) => candidate.getSheetName().toLowerCase() === parsed.sheetName.toLowerCase(),
      )
    if (!sheet) return t('appChartFilterBroken')
    try {
      const range = sheet.getRange(parsed.cell)
      if (typeof range.setValue !== 'function') return t('appChartFilterBroken')
      range.setValue(value)
    } catch {
      return t('appChartFilterBroken')
    }
    const lowerTarget = target.toLowerCase()
    deps.setCellSlicers((current) => {
      let changed = false
      const next = current.map((slicer) => {
        if (slicer.target.toLowerCase() !== lowerTarget || slicer.activeValue === value) {
          return slicer
        }
        changed = true
        return { ...slicer, activeValue: value }
      })
      return changed ? next : current
    })
    deps.onNotifyChartFilterChange()
    return null
  }

  function restoreFromWorkbook(options?: { readonly onlyPivotPath?: string }): void {
    const workbook = deps.getWorkbook()
    if (!workbook) return
    const bindings = readWorkbookBindings()
    const sheetNames = new Set(
      workbook.getSheets().map((sheet) => sheet.getSheetName().toLowerCase()),
    )

    if (!options?.onlyPivotPath) {
      const validChartFilters = bindings.chartFilters.filter((binding) => {
        const parsed = parseTargetCellRef(binding.target)
        return parsed !== null && sheetNames.has(parsed.sheetName.toLowerCase())
      })
      deps.setChartFilterBindings(() => validChartFilters)
      deps.onNotifyChartFilterChange()

      const restoredCellSlicers: CellSlicerUiState[] = []
      for (const cs of bindings.cellSlicers) {
        const built = buildCellSlicerFromBinding(workbook, cs)
        if (built) restoredCellSlicers.push(built)
      }
      deps.setCellSlicers(() => restoredCellSlicers)
    }

    const state = deps.getLazyState()
    if (state && bindings.pivotSlicers.length > 0) {
      const additions: SlicerUiState[] = []
      const existing = deps.getSlicers()
      for (const ps of bindings.pivotSlicers) {
        if (options?.onlyPivotPath && ps.pivotPath !== options.onlyPivotPath) continue
        if (existing.some((entry) => entry.bindingName === ps.name)) continue
        const definition = state.pivotDefinitions.get(ps.pivotPath)
        if (!definition) continue
        const ownerSheet =
          state.file.sheets.find((sheet) =>
            sheet.pivotTables.some((pivot) => pivot.path === ps.pivotPath),
          ) ??
          state.file.sheets.find((sheet) => sheet.name.toLowerCase() === ps.sheet.toLowerCase())
        if (!ownerSheet) continue
        const fieldIndex = definition.fields.findIndex(
          (field) => field.name.toLowerCase() === ps.field.toLowerCase(),
        )
        if (fieldIndex < 0) continue
        if (
          existing.some(
            (entry) => entry.pivotPath === ps.pivotPath && entry.field === fieldIndex,
          ) ||
          additions.some((entry) => entry.pivotPath === ps.pivotPath && entry.field === fieldIndex)
        ) {
          continue
        }
        const members: SlicerMember[] = []
        const selected: number[] = []
        definition.fieldItems[fieldIndex]?.forEach((item, member) => {
          if (item.x === null) return
          const shared = definition.fields[fieldIndex]?.sharedItems[item.x]
          members.push({
            member,
            label:
              shared === null || shared === undefined || shared === ''
                ? t('appBlank')
                : String(shared),
          })
          if (!item.hidden) selected.push(member)
        })
        if (members.length === 0) continue
        additions.push({
          id: `slicer-${ps.id}`,
          bindingName: ps.name,
          sheetId: ownerSheet.id,
          pivotPath: ps.pivotPath,
          field: fieldIndex,
          fieldName: definition.fields[fieldIndex]?.name ?? ps.field,
          members,
          selected,
        })
      }
      if (additions.length > 0) {
        deps.setSlicers((current) => {
          const seenNames = new Set(current.map((entry) => entry.bindingName).filter(Boolean))
          const fresh = additions.filter((entry) => !seenNames.has(entry.bindingName))
          return fresh.length > 0 ? [...current, ...fresh] : current
        })
      }
    }
  }

  async function rewriteForSheetRename(oldName: string, newName: string): Promise<void> {
    if (!oldName || !newName || oldName === newName) return
    const currentBindings = readWorkbookBindings()
    const updates = rewriteBindingsForSheetRename(currentBindings, oldName, newName)
    if (updates.length === 0) return
    for (const update of updates) {
      await deps.syncDefinedName({ kind: 'upsert', name: update.name, ref: update.ref })
    }
    // Re-parse after rewriting so chart click filters and cell slicers immediately
    // target the renamed sheet without waiting for a reload.
    const mergedInputs = [
      ...[
        ...currentBindings.chartFilters,
        ...currentBindings.cellSlicers,
        ...currentBindings.pivotSlicers,
      ]
        .filter((binding) => !updates.some((update) => update.name === binding.name))
        .map((binding) => ({
          name: binding.name,
          ref:
            binding.kind === 'chartFilter'
              ? encodeChartFilterBinding(binding.id, binding).ref
              : binding.kind === 'cellSlicer'
                ? encodeCellSlicerBinding(binding.id, binding).ref
                : encodePivotSlicerBinding(binding.id, binding).ref,
        })),
      ...updates,
    ]
    const nextBindings = parseInteractiveBindings(mergedInputs)
    deps.setChartFilterBindings(() => nextBindings.chartFilters)
    const updatedCellByName = new Map(
      nextBindings.cellSlicers.map((binding) => [binding.name, binding] as const),
    )
    deps.setCellSlicers((current) =>
      current.map((slicer) => {
        const updated = slicer.bindingName ? updatedCellByName.get(slicer.bindingName) : undefined
        if (!updated) return slicer
        return {
          ...slicer,
          target: updated.target,
          ...(updated.options !== undefined ? { optionsRef: updated.options } : {}),
        }
      }),
    )
    deps.onNotifyChartFilterChange()
  }

  function syncCellValuesFromGrid(
    sheetId: string,
    bounds?: {
      readonly startRow: number
      readonly endRow: number
      readonly startColumn: number
      readonly endColumn: number
    },
  ): void {
    const workbook = deps.getWorkbook()
    if (!workbook) return
    const sheetName = sheetNameForId(workbook, sheetId)
    const lowerSheet = sheetName.toLowerCase()
    const hitsTarget = (target: string): boolean => {
      const parsed = parseTargetCellRef(target)
      if (!parsed || parsed.sheetName.toLowerCase() !== lowerSheet) return false
      if (!bounds) return true
      try {
        const pos = parseAddress(parsed.cell)
        return (
          pos.row >= bounds.startRow &&
          pos.row <= bounds.endRow &&
          pos.column >= bounds.startColumn &&
          pos.column <= bounds.endColumn
        )
      } catch {
        return false
      }
    }

    const cellSlicers = deps.getCellSlicers()
    if (cellSlicers.some((slicer) => hitsTarget(slicer.target))) {
      deps.setCellSlicers((current) => {
        let changed = false
        const next = current.map((slicer) => {
          if (!hitsTarget(slicer.target)) return slicer
          const read = readTargetCellText(workbook, slicer.target)
          if (!read.ok) return slicer
          const nextValue = read.value.length > 0 ? read.value : slicer.allValue
          if (nextValue === slicer.activeValue) return slicer
          changed = true
          return { ...slicer, activeValue: nextValue }
        })
        return changed ? next : current
      })
    }

    if (deps.getChartFilterBindings().some((binding) => hitsTarget(binding.target))) {
      deps.onNotifyChartFilterChange()
    }
  }

  function findChartBindingForVisual(visual: {
    readonly visualId: string
    readonly chartPath?: string | undefined
    readonly sheetId: string
    readonly title?: string | undefined
  }): ChartFilterBinding | null {
    const workbook = deps.getWorkbook()
    if (!workbook) return null
    const sheetName = sheetNameForId(workbook, visual.sheetId)
    const candidate: ChartBindingCandidate = {
      visualId: visual.visualId,
      chartPath: visual.chartPath,
      sheet: sheetName,
      title: visual.title,
    }
    const bindings = deps.getChartFilterBindings()
    for (const binding of bindings) {
      if (matchChartFilterBinding(binding, [candidate]) !== null) {
        return binding
      }
    }
    return null
  }

  async function bindChartFilter(request: BindChartFilterRequest): Promise<BindChartFilterOutcome> {
    const workbook = deps.getWorkbook()
    if (!workbook) return { ok: false, error: 'No workbook is currently open.' }
    const visual = liveChartsOf(deps).find(
      (candidate) =>
        candidate.chartPath === request.chartPath || candidate.id === request.chartPath,
    )
    if (!visual?.chart) {
      return { ok: false, error: `Unknown chart: ${request.chartPath}` }
    }
    if (!isClickFilterableChart(visual.chart)) {
      return {
        ok: false,
        error: `Chart "${request.chartPath}" (${visual.chart.chartTypes.join('+')}) does not support click cross-filtering (scatter and radar charts are unsupported).`,
      }
    }
    const resolvedTarget = resolveTargetCell(workbook, request.targetCell, request.targetSheetId)
    if ('error' in resolvedTarget) {
      return { ok: false, error: resolvedTarget.error }
    }
    const chartSheetName = sheetNameForId(workbook, visual.sheetId)
    const chartKey = visual.chartPath ?? visual.id
    const allValue = request.allValue?.trim() || DEFAULT_ALL_VALUE

    // Replace any prior click-filter binding on the same chart cleanly.
    const existing = findChartBindingForVisual({
      visualId: visual.id,
      chartPath: visual.chartPath,
      sheetId: visual.sheetId,
      title: visual.chart.title,
    })
    const bindingId = existing
      ? existing.id
      : nextBindingId(
          collectExistingDefinedNameList(workbook, deps),
          'chartFilter',
          visual.chart.title || visual.id,
        )
    const encoded = encodeChartFilterBinding(bindingId, {
      chartKey,
      sheet: chartSheetName,
      ...(visual.chart.title ? { chartTitle: visual.chart.title } : {}),
      target: resolvedTarget.target,
      allValue,
    })
    await deps.syncDefinedName({ kind: 'upsert', name: encoded.name, ref: encoded.ref })
    const nextBinding: ChartFilterBinding = {
      kind: 'chartFilter',
      id: bindingId,
      name: encoded.name,
      v: 1,
      chartKey,
      sheet: chartSheetName,
      ...(visual.chart.title ? { chartTitle: visual.chart.title } : {}),
      target: resolvedTarget.target,
      allValue,
    }
    deps.setChartFilterBindings((current) => [
      ...current.filter((entry) => entry.name !== encoded.name && entry.name !== existing?.name),
      nextBinding,
    ])
    deps.onNotifyChartFilterChange()
    return {
      ok: true,
      bindingName: encoded.name,
      target: resolvedTarget.target,
      allValue,
    }
  }

  async function unbindChartFilter(chartPath: string): Promise<UnbindChartFilterOutcome> {
    const workbook = deps.getWorkbook()
    const bindings = deps.getChartFilterBindings()
    let match =
      bindings.find((binding) => binding.chartKey === chartPath || binding.name === chartPath) ??
      null
    if (!match && workbook) {
      const visual = liveChartsOf(deps).find(
        (candidate) => candidate.chartPath === chartPath || candidate.id === chartPath,
      )
      if (visual) {
        match = findChartBindingForVisual({
          visualId: visual.id,
          chartPath: visual.chartPath,
          sheetId: visual.sheetId,
          title: visual.chart?.title,
        })
      }
    }
    if (!match) {
      return { ok: false, error: `No click-filter binding found for chart "${chartPath}".` }
    }
    await deps.syncDefinedName({ kind: 'delete', name: match.name })
    const removedName = match.name
    deps.setChartFilterBindings((current) => current.filter((entry) => entry.name !== removedName))
    deps.onNotifyChartFilterChange()
    return { ok: true, bindingName: removedName }
  }

  async function addSlicer(request: AddSlicerRequest): Promise<AddSlicerOutcome> {
    const workbook = deps.getWorkbook()
    if (!workbook) return { ok: false, error: 'No workbook is currently open.' }

    if (request.kind === 'cell') {
      const resolvedTarget = resolveTargetCell(workbook, request.targetCell, request.targetSheetId)
      if ('error' in resolvedTarget) {
        return { ok: false, error: resolvedTarget.error }
      }
      const extracted = extractDropdownOptionsForCell(
        workbook,
        resolvedTarget.target,
        request.optionsRange,
      )
      if (extracted.options.length === 0) {
        return {
          ok: false,
          error: `No dropdown options found for ${resolvedTarget.target}. Add a list data validation to the filter cell or pass optionsRange.`,
        }
      }
      const allValue = request.allValue?.trim() || DEFAULT_ALL_VALUE
      const candidates = listDropdownFilterCells(workbook)
      const matchedCandidate = candidates.find(
        (candidate) => candidate.target.toLowerCase() === resolvedTarget.target.toLowerCase(),
      )
      const title =
        request.title?.trim() ||
        matchedCandidate?.titleHint?.trim() ||
        `${resolvedTarget.sheetName}!${resolvedTarget.cell}`
      const existing = deps
        .getCellSlicers()
        .find((entry) => entry.target.toLowerCase() === resolvedTarget.target.toLowerCase())
      if (existing?.bindingName) {
        await deps.syncDefinedName({ kind: 'delete', name: existing.bindingName })
      }
      const bindingId = nextBindingId(
        collectExistingDefinedNameList(workbook, deps).filter(
          (name) => name !== existing?.bindingName,
        ),
        'cellSlicer',
        request.title?.trim() || matchedCandidate?.titleHint || resolvedTarget.cell,
      )
      const optionsRef = extracted.optionsRef ?? request.optionsRange?.trim()
      const encoded = encodeCellSlicerBinding(bindingId, {
        title,
        target: resolvedTarget.target,
        ...(optionsRef ? { options: optionsRef } : {}),
        allValue,
      })
      await deps.syncDefinedName({ kind: 'upsert', name: encoded.name, ref: encoded.ref })
      const currentRead = readTargetCellText(workbook, resolvedTarget.target)
      const activeValue =
        currentRead.ok && currentRead.value.length > 0 ? currentRead.value : allValue
      const slicer: CellSlicerUiState = {
        id: `cell-slicer-${bindingId}`,
        bindingName: encoded.name,
        title,
        target: resolvedTarget.target,
        ...(optionsRef ? { optionsRef } : {}),
        options: extracted.options,
        activeValue,
        allValue,
      }
      deps.setCellSlicers((current) => [
        ...current.filter(
          (entry) => entry.target.toLowerCase() !== resolvedTarget.target.toLowerCase(),
        ),
        slicer,
      ])
      deps.setMessage(t('appSlicerCreated', { name: slicer.title }))
      return { ok: true, slicerId: slicer.id, bindingName: encoded.name, title: slicer.title }
    }

    const state = deps.getLazyState()
    if (!state) {
      return { ok: false, error: t('appSlicerNeedsFile') }
    }
    const definition = state.pivotDefinitions.get(request.pivotPath)
    if (!definition) {
      return {
        ok: false,
        error: `PivotTable "${request.pivotPath}" is not loaded yet — save and reopen a newly created PivotTable before adding a pivot slicer.`,
      }
    }
    const ownerSheet = state.file.sheets.find((sheet) =>
      sheet.pivotTables.some((pivot) => pivot.path === request.pivotPath),
    )
    if (!ownerSheet) {
      return { ok: false, error: `Unknown PivotTable: ${request.pivotPath}` }
    }
    const fieldIndex = definition.fields.findIndex(
      (field) => field.name.toLowerCase() === request.fieldName.toLowerCase(),
    )
    if (fieldIndex < 0) {
      return {
        ok: false,
        error: `Field "${request.fieldName}" not found in PivotTable "${request.pivotPath}".`,
      }
    }
    if (
      deps
        .getSlicers()
        .some((entry) => entry.pivotPath === request.pivotPath && entry.field === fieldIndex)
    ) {
      return {
        ok: false,
        error: `A slicer already exists for field "${request.fieldName}" on "${request.pivotPath}".`,
      }
    }
    const members: SlicerMember[] = []
    const selected: number[] = []
    definition.fieldItems[fieldIndex]?.forEach((item, member) => {
      if (item.x === null) return
      const shared = definition.fields[fieldIndex]?.sharedItems[item.x]
      members.push({
        member,
        label:
          shared === null || shared === undefined || shared === '' ? t('appBlank') : String(shared),
      })
      if (!item.hidden) selected.push(member)
    })
    if (members.length === 0) return { ok: false, error: t('appFieldNoMembers') }
    const fieldName = definition.fields[fieldIndex]?.name ?? request.fieldName
    const bindingId = nextBindingId(
      collectExistingDefinedNameList(workbook, deps),
      'pivotSlicer',
      fieldName,
    )
    const encoded = encodePivotSlicerBinding(bindingId, {
      pivotPath: request.pivotPath,
      sheet: ownerSheet.name,
      field: fieldName,
    })
    await deps.syncDefinedName({ kind: 'upsert', name: encoded.name, ref: encoded.ref })
    const slicer: SlicerUiState = {
      id: `slicer-${bindingId}`,
      bindingName: encoded.name,
      sheetId: ownerSheet.id,
      pivotPath: request.pivotPath,
      field: fieldIndex,
      fieldName: request.title?.trim() || fieldName,
      members,
      selected,
    }
    deps.setSlicers((current) => [...current, slicer])
    deps.setMessage(t('appSlicerCreated', { name: slicer.fieldName }))
    return { ok: true, slicerId: slicer.id, bindingName: encoded.name, title: slicer.fieldName }
  }

  async function removeSlicer(slicerId: string): Promise<RemoveSlicerOutcome> {
    const cellSlicer = deps
      .getCellSlicers()
      .find((entry) => entry.id === slicerId || entry.bindingName === slicerId)
    if (cellSlicer) {
      if (
        cellSlicer.activeValue.trim() !== '' &&
        cellSlicer.activeValue.trim() !== cellSlicer.allValue.trim()
      ) {
        writeFilterCell(cellSlicer.target, cellSlicer.allValue)
      }
      deps.setCellSlicers((current) => current.filter((entry) => entry.id !== cellSlicer.id))
      if (cellSlicer.bindingName) {
        await deps.syncDefinedName({ kind: 'delete', name: cellSlicer.bindingName })
      }
      deps.setMessage(t('appSlicerRemoved', { name: cellSlicer.title }))
      return { ok: true, slicerId: cellSlicer.id, title: cellSlicer.title }
    }

    const pivotSlicer = deps
      .getSlicers()
      .find((entry) => entry.id === slicerId || entry.bindingName === slicerId)
    if (pivotSlicer) {
      if (deps.onRemovePivotSlicer) {
        deps.onRemovePivotSlicer(pivotSlicer.id)
      } else {
        deps.setSlicers((current) => current.filter((entry) => entry.id !== pivotSlicer.id))
        if (pivotSlicer.bindingName) {
          await deps.syncDefinedName({ kind: 'delete', name: pivotSlicer.bindingName })
        }
        deps.setMessage(t('appSlicerRemoved', { name: pivotSlicer.fieldName }))
      }
      return { ok: true, slicerId: pivotSlicer.id, title: pivotSlicer.fieldName }
    }

    return { ok: false, error: `Unknown slicer: ${slicerId}` }
  }

  function createChartClickFilterController(
    subscribe: (notify: () => void) => () => void,
    getVersion: () => number,
  ): ChartClickFilterController {
    return {
      resolve(chart): ChartClickFilterBindingState | null {
        const workbook = deps.getWorkbook()
        if (!workbook) return null
        const binding = findChartBindingForVisual(chart)
        if (!binding) return null
        const read = readTargetCellText(workbook, binding.target)
        return { binding, activeValue: read.ok ? read.value : null }
      },
      isFormatPaneOpen: () => deps.isFormatPaneOpen(),
      onApplyFilter(binding, nextValue) {
        const failure = writeFilterCell(binding.target, nextValue)
        if (failure !== null) {
          // Broken link: clear the stale binding and notify the user.
          void deps.syncDefinedName({ kind: 'delete', name: binding.name })
          deps.setChartFilterBindings((current) =>
            current.filter((entry) => entry.name !== binding.name),
          )
          deps.onNotifyChartFilterChange()
          deps.setMessage(t('appChartFilterBroken'))
          return
        }
        deps.setMessage(
          nextValue.trim() === binding.allValue.trim()
            ? t('appChartFilterCleared', { value: nextValue })
            : t('appChartFilterApplied', { value: nextValue }),
        )
      },
      onRequestBind(editKey) {
        deps.onOpenFormatPane(editKey)
      },
      onUnbindFilter(binding) {
        void unbindChartFilter(binding.chartKey)
      },
      subscribe,
      getVersion,
    }
  }

  return {
    readWorkbookBindings,
    listDropdownCells,
    writeFilterCell,
    restoreFromWorkbook,
    rewriteForSheetRename,
    syncCellValuesFromGrid,
    findChartBindingForVisual,
    bindChartFilter,
    unbindChartFilter,
    addSlicer,
    removeSlicer,
    createChartClickFilterController,
  }
}
