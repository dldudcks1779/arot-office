import { useState } from 'react'

import { useI18n } from './i18n/locale'
import { useModalDialog } from './modal-dialog'

/// Slicer: a visual filter control bound to either a pivot dimension field
/// (`SlicerUiState`) or a general dropdown filter cell (`CellSlicerUiState`).
/// Both render in the shared `.slicer-stack` worksheet overlay and persist via
/// `_ieum_ps_*` / `_ieum_cs_*` workbook defined names.

export interface SlicerMember {
  /// fieldItems index (the member's entry position in the pivot cache, stable
  /// across layout growth).
  readonly member: number
  readonly label: string
}

export interface SlicerUiState {
  readonly id: string
  /// Persisted `_ieum_ps_*` defined name when synchronized with the workbook.
  readonly bindingName?: string | undefined
  readonly sheetId: string
  /// Bound pivot part path (fileMeta.pivotTables[].path).
  readonly pivotPath: string
  /// Cache-field index and display name of the sliced field.
  readonly field: number
  readonly fieldName: string
  readonly members: readonly SlicerMember[]
  /// Selected members (fieldItems indices); all selected = unfiltered.
  readonly selected: readonly number[]
}

/// A workbook cell carrying list data validation, usable as either a cell
/// slicer target or a chart click-filter target.
export interface DropdownCellCandidate {
  /// Sheet-qualified single-cell reference, e.g. `Dashboard!$B$2` or `'Sales Q1'!$B$2`.
  readonly target: string
  /// Display label shown in pickers (e.g. `Dashboard!B2 (Region)`).
  readonly label: string
  readonly sheetId: string
  readonly sheetName: string
  /// Unqualified A1 cell address, e.g. `B2`.
  readonly cell: string
  /// Optional sheet-qualified range reference for the dropdown list source.
  readonly optionsRef?: string | undefined
  /// Resolved list entries from the validation rule.
  readonly options: readonly string[]
  /// Current cell value formatted as text, when present.
  readonly currentValue?: string | undefined
  /// Optional short title derived from an adjacent label cell.
  readonly titleHint?: string | undefined
}

/// General filter-cell slicer: single-select + clear to `allValue`.
export interface CellSlicerUiState {
  readonly id: string
  /// Persisted `_ieum_cs_*` defined name when synchronized with the workbook.
  readonly bindingName?: string | undefined
  readonly title: string
  /// Sheet-qualified target cell reference (e.g. `Dashboard!$B$2`).
  readonly target: string
  readonly optionsRef?: string | undefined
  readonly options: readonly string[]
  /// Current value held by the target filter cell.
  readonly activeValue: string
  /// Value written when clearing the filter (defaults to `DEFAULT_ALL_VALUE`).
  readonly allValue: string
}

export type SlicerPickerMode = 'pivot' | 'cell'

export function isCellSlicerFiltered(
  slicer: Pick<CellSlicerUiState, 'activeValue' | 'allValue'>,
): boolean {
  const active = slicer.activeValue.trim()
  return active.length > 0 && active !== slicer.allValue.trim()
}

/// Single-select toggle for a cell slicer: clicking the active item or the
/// `allValue` item resets the target cell to `allValue`; clicking any other
/// option selects that option.
export function nextCellSlicerValue(
  slicer: Pick<CellSlicerUiState, 'activeValue' | 'allValue'>,
  option: string,
): string {
  const clicked = option.trim()
  const current = slicer.activeValue.trim()
  const allVal = slicer.allValue.trim()
  if (clicked.length === 0 || clicked === allVal || current === clicked) {
    return slicer.allValue
  }
  return option
}

/// Picker dialog when inserting a slicer: supports both PivotTable dimension
/// fields and workbook dropdown filter cells.
export function SlicerFieldPicker({
  fields,
  onPick,
  cellTargets,
  onPickCell,
  initialMode,
  onClose,
}: {
  readonly fields: readonly { readonly field: number; readonly name: string }[]
  /// Returns an error message; null = created successfully (the caller closes
  /// the dialog).
  readonly onPick: (field: number) => string | null
  readonly cellTargets?: readonly DropdownCellCandidate[] | undefined
  readonly onPickCell?: ((candidate: DropdownCellCandidate) => string | null) | undefined
  readonly initialMode?: SlicerPickerMode | undefined
  readonly onClose: () => void
}): React.JSX.Element {
  const { t } = useI18n()
  const modal = useModalDialog(onClose)
  const supportsCellMode = cellTargets !== undefined || onPickCell !== undefined
  const defaultMode: SlicerPickerMode = supportsCellMode
    ? (initialMode ?? (fields.length > 0 ? 'pivot' : 'cell'))
    : 'pivot'
  const [mode, setMode] = useState<SlicerPickerMode>(defaultMode)
  const [error, setError] = useState<string | null>(null)
  const activeMode: SlicerPickerMode = supportsCellMode ? mode : 'pivot'

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        className="format-cells-dialog slicer-picker"
        role="dialog"
        {...modal}
        aria-label={t('dlgSlicerInsertTitle')}
        onClick={(event) => event.stopPropagation()}
      >
        <header>{t('dlgSlicerInsertTitle')}</header>
        {supportsCellMode && (
          <div className="slicer-mode-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === 'pivot'}
              className={activeMode === 'pivot' ? 'slicer-mode-tab active' : 'slicer-mode-tab'}
              onClick={() => {
                setError(null)
                setMode('pivot')
              }}
            >
              {t('dlgSlicerModePivot')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === 'cell'}
              className={activeMode === 'cell' ? 'slicer-mode-tab active' : 'slicer-mode-tab'}
              onClick={() => {
                setError(null)
                setMode('cell')
              }}
            >
              {t('dlgSlicerModeCell')}
            </button>
          </div>
        )}
        {activeMode === 'pivot' ? (
          <>
            <p className="dialog-note">
              {fields.length > 0 ? t('dlgSlicerPickNote') : t('appCursorNotInPivot')}
            </p>
            {fields.length > 0 && (
              <div className="slicer-picker-fields">
                {fields.map((entry) => (
                  <button
                    key={entry.field}
                    type="button"
                    className="slicer-picker-field"
                    onClick={() => {
                      const result = onPick(entry.field)
                      if (result === null) onClose()
                      else setError(result)
                    }}
                  >
                    {entry.name}
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            {!cellTargets || cellTargets.length === 0 ? (
              <p className="dialog-note slicer-cell-empty">{t('dlgSlicerCellEmpty')}</p>
            ) : (
              <div className="slicer-picker-fields">
                {cellTargets.map((candidate) => (
                  <button
                    key={candidate.target}
                    type="button"
                    className="slicer-picker-field"
                    data-tip={candidate.target}
                    onClick={() => {
                      if (!onPickCell) return
                      const result = onPickCell(candidate)
                      if (result === null) onClose()
                      else setError(result)
                    }}
                  >
                    {candidate.label}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        {error && <div className="chart-editor-error slicer-picker-error">{error}</div>}
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={onClose}>
            {t('dlgCancel')}
          </button>
        </div>
      </div>
    </div>
  )
}

export const SlicerPickerDialog = SlicerFieldPicker

/// Unified slicer overlay on the worksheet: displays both PivotTable slicers
/// (multi-select) and general filter-cell slicers (single-select + allValue clear)
/// inside the shared `.slicer-stack` corner container.
export function SlicerPanels({
  slicers,
  cellSlicers = [],
  onToggle,
  onSelectAll,
  onRemove,
  onCellSelect,
  onCellClear,
  onCellRemove,
}: {
  readonly slicers: readonly SlicerUiState[]
  readonly cellSlicers?: readonly CellSlicerUiState[] | undefined
  readonly onToggle: (slicerId: string, member: number) => void
  readonly onSelectAll: (slicerId: string) => void
  readonly onRemove: (slicerId: string) => void
  readonly onCellSelect?: ((slicerId: string, nextValue: string) => void) | undefined
  readonly onCellClear?: ((slicerId: string) => void) | undefined
  readonly onCellRemove?: ((slicerId: string) => void) | undefined
}): React.JSX.Element | null {
  const { t } = useI18n()
  if (slicers.length === 0 && cellSlicers.length === 0) return null
  return (
    <div className="slicer-stack">
      {slicers.map((slicer) => {
        const selected = new Set(slicer.selected)
        const filtered = selected.size < slicer.members.length
        return (
          <section
            key={slicer.id}
            className="slicer-panel"
            data-slicer-kind="pivot"
            aria-label={t('dlgSlicerAria', { name: slicer.fieldName })}
          >
            <header>
              <span className="slicer-title" data-tip={slicer.pivotPath}>
                {slicer.fieldName}
              </span>
              <button
                type="button"
                className="slicer-clear"
                data-tip={t('dlgSlicerClear')}
                aria-label={t('dlgSlicerClear')}
                disabled={!filtered}
                onClick={() => onSelectAll(slicer.id)}
              >
                ⧉
              </button>
              <button
                type="button"
                className="slicer-close"
                data-tip={t('dlgSlicerRemove')}
                aria-label={t('dlgSlicerRemove')}
                onClick={() => onRemove(slicer.id)}
              >
                ×
              </button>
            </header>
            <div className="slicer-members">
              {slicer.members.map((entry) => (
                <button
                  key={entry.member}
                  type="button"
                  className={
                    selected.has(entry.member) ? 'slicer-member selected' : 'slicer-member'
                  }
                  onClick={() => onToggle(slicer.id, entry.member)}
                >
                  {entry.label}
                </button>
              ))}
            </div>
          </section>
        )
      })}
      {cellSlicers.map((slicer) => {
        const filtered = isCellSlicerFiltered(slicer)
        const activeTrimmed = slicer.activeValue.trim()
        const allTrimmed = slicer.allValue.trim()
        return (
          <section
            key={slicer.id}
            className="slicer-panel slicer-panel-cell"
            data-slicer-kind="cell"
            aria-label={t('dlgSlicerAria', { name: slicer.title })}
          >
            <header>
              <span className="slicer-title" data-tip={slicer.target}>
                {slicer.title}
              </span>
              <button
                type="button"
                className="slicer-clear"
                data-tip={t('dlgSlicerClear')}
                aria-label={t('dlgSlicerClear')}
                disabled={!filtered}
                onClick={() => {
                  if (onCellClear) onCellClear(slicer.id)
                  else onCellSelect?.(slicer.id, slicer.allValue)
                }}
              >
                ⧉
              </button>
              <button
                type="button"
                className="slicer-close"
                data-tip={t('dlgSlicerRemove')}
                aria-label={t('dlgSlicerRemove')}
                onClick={() => onCellRemove?.(slicer.id)}
              >
                ×
              </button>
            </header>
            <div className="slicer-members">
              {slicer.options.map((option) => {
                const optionTrimmed = option.trim()
                const isSelected =
                  optionTrimmed === allTrimmed ? !filtered : activeTrimmed === optionTrimmed
                return (
                  <button
                    key={option}
                    type="button"
                    className={isSelected ? 'slicer-member selected' : 'slicer-member'}
                    aria-pressed={isSelected}
                    onClick={() => onCellSelect?.(slicer.id, nextCellSlicerValue(slicer, option))}
                  >
                    {option}
                  </button>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}
