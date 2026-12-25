import { useEffect, useState } from 'react'
import type { Lang } from '@genoffice/i18n'
import { Sheet } from '../components/Sheet'
import { Button, Stepper, StickyActions, SwitchRow } from '../ds'
import { translateHwpTable } from '../i18n/hwpTable'
import {
  SPLIT_MAX,
  SPLIT_MIN,
  hwpTableCapabilities,
  normalizeSplitParams,
  selectionRangeSpan,
  type MobileTableState,
  type SplitCellsParams,
} from './hwpTableModel'
import './HwpTableSheet.css'

export interface HwpCellSplitSheetProps {
  readonly open: boolean
  readonly state: MobileTableState | null
  readonly lang: Lang
  readonly onClose: () => void
  readonly onApply: (params: SplitCellsParams) => void
}

/**
 * Modal bottom sheet for splitting one cell or a selected cell range into N rows x M columns.
 */
export function HwpCellSplitSheet({ open, state, lang, onClose, onApply }: HwpCellSplitSheetProps) {
  const [rows, setRows] = useState(1)
  const [cols, setCols] = useState(2)
  const [equalHeight, setEqualHeight] = useState(false)
  const [mergeFirst, setMergeFirst] = useState(false)

  useEffect(() => {
    if (!open) return
    setRows(1)
    setCols(2)
    setEqualHeight(false)
    setMergeFirst(false)
  }, [open])

  const t = (
    key: Parameters<typeof translateHwpTable>[1],
    vars?: Parameters<typeof translateHwpTable>[2],
  ) => translateHwpTable(lang, key, vars)

  const caps = state ? hwpTableCapabilities(state) : null
  const span = state?.inCellSelectionMode ? selectionRangeSpan(state.selectionRange) : null
  const normalized = normalizeSplitParams({
    rows,
    cols,
    equalHeight,
    mergeFirst: Boolean(caps?.canMergeBeforeSplit && mergeFirst),
  })

  return (
    <Sheet
      open={open && state !== null}
      title={t('splitTitle')}
      closeLabel={t('close')}
      onClose={onClose}
      modal={true}
      initialDetent="auto"
      testId="hwp-cell-split-sheet"
    >
      {state && (
        <div className="mobile-hwp-split-sheet">
          {state.inCellSelectionMode && state.hasMultiCellSelection && span && (
            <p className="mobile-hwp-table-hint" data-testid="hwp-split-multi-hint">
              {t('splitTargetMulti', { rows: span.rows, cols: span.cols })}
            </p>
          )}

          <div className="mobile-hwp-split-row">
            <span className="mobile-hwp-split-label">{t('splitRows')}</span>
            <Stepper
              label={t('splitRows')}
              value={rows}
              min={SPLIT_MIN}
              max={SPLIT_MAX}
              onChange={setRows}
              decreaseLabel={t('splitRowsDec')}
              increaseLabel={t('splitRowsInc')}
              testId="hwp-split-rows"
              decreaseTestId="hwp-split-rows-dec"
              increaseTestId="hwp-split-rows-inc"
            />
          </div>

          <div className="mobile-hwp-split-row">
            <span className="mobile-hwp-split-label">{t('splitCols')}</span>
            <Stepper
              label={t('splitCols')}
              value={cols}
              min={SPLIT_MIN}
              max={SPLIT_MAX}
              onChange={setCols}
              decreaseLabel={t('splitColsDec')}
              increaseLabel={t('splitColsInc')}
              testId="hwp-split-cols"
              decreaseTestId="hwp-split-cols-dec"
              increaseTestId="hwp-split-cols-inc"
            />
          </div>

          <SwitchRow
            title={t('splitEqualHeight')}
            checked={equalHeight}
            onChange={setEqualHeight}
            testId="hwp-split-equal-height"
          />

          {caps?.canMergeBeforeSplit && (
            <SwitchRow
              title={t('splitMergeFirst')}
              checked={mergeFirst}
              onChange={setMergeFirst}
              testId="hwp-split-merge-first"
            />
          )}

          <StickyActions>
            <Button variant="secondary" wide onClick={onClose} data-testid="hwp-split-cancel">
              {t('cancel')}
            </Button>
            <Button
              variant="primary"
              wide
              disabled={!normalized.valid}
              onClick={() => {
                if (!normalized.valid) return
                onApply({
                  rows: normalized.rows,
                  cols: normalized.cols,
                  equalHeight: normalized.equalHeight,
                  mergeFirst: normalized.mergeFirst,
                })
                onClose()
              }}
              data-testid="hwp-split-apply"
            >
              {t('splitApply')}
            </Button>
          </StickyActions>
        </div>
      )}
    </Sheet>
  )
}
