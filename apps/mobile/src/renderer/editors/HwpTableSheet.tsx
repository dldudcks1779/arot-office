import { useEffect, useRef } from 'react'
import type { Lang } from '@genoffice/i18n'
import { IconClose } from '../components/MobileIcons'
import { Sheet } from '../components/Sheet'
import { ActionList, ActionTiles, Button, Chip, IconButton, iconPx } from '../ds'
import { translateHwpTable } from '../i18n/hwpTable'
import { useBackLayer } from '../shell/backStack'
import {
  IconTableCellSelect,
  IconTableColLeft,
  IconTableColRight,
  IconTableDelete,
  IconTableDeleteCol,
  IconTableDeleteRow,
  IconTableEqualHeight,
  IconTableEqualWidth,
  IconTableMerge,
  IconTableRowAbove,
  IconTableRowBelow,
  IconTableSplit,
} from './hwpTableIcons'
import {
  hwpTableCapabilities,
  selectionRangeSpan,
  type MobileTableActionRequest,
  type MobileTableScope,
  type MobileTableState,
} from './hwpTableModel'
import './HwpTableSheet.css'

export interface HwpTableSheetProps {
  readonly open: boolean
  /** True on wide viewports (>= 840px): docks on the right instead of a bottom sheet. */
  readonly docked: boolean
  readonly state: MobileTableState | null
  readonly lang: Lang
  readonly onClose: () => void
  readonly onAction: (request: MobileTableActionRequest) => void
  readonly onOpenSplit: () => void
}

function activeScope(state: MobileTableState): MobileTableScope | null {
  if (!state.inCellSelectionMode || !state.selectionRange) return null
  const r = state.selectionRange
  if (
    r.startRow === 0 &&
    r.startCol === 0 &&
    r.endRow === state.rowCount - 1 &&
    r.endCol === state.colCount - 1
  ) {
    return 'table'
  }
  if (
    r.startRow === state.row &&
    r.endRow === state.row + state.rowSpan - 1 &&
    r.startCol === 0 &&
    r.endCol === state.colCount - 1
  ) {
    return 'row'
  }
  if (
    r.startCol === state.col &&
    r.endCol === state.col + state.colSpan - 1 &&
    r.startRow === 0 &&
    r.endRow === state.rowCount - 1
  ) {
    return 'col'
  }
  if (
    r.startRow === state.row &&
    r.startCol === state.col &&
    r.endRow === state.row + state.rowSpan - 1 &&
    r.endCol === state.col + state.colSpan - 1
  ) {
    return 'cell'
  }
  return null
}

function HwpTableSheetBody({
  state,
  lang,
  onAction,
  onOpenSplit,
}: {
  readonly state: MobileTableState
  readonly lang: Lang
  readonly onAction: (request: MobileTableActionRequest) => void
  readonly onOpenSplit: () => void
}) {
  const t = (
    key: Parameters<typeof translateHwpTable>[1],
    vars?: Parameters<typeof translateHwpTable>[2],
  ) => translateHwpTable(lang, key, vars)
  const caps = hwpTableCapabilities(state)
  const span = state.inCellSelectionMode ? selectionRangeSpan(state.selectionRange) : null
  const currentScope = activeScope(state)
  const summary =
    state.inCellSelectionMode && state.hasMultiCellSelection && span
      ? t('selectionSummary', { rows: span.rows, cols: span.cols })
      : t('positionSummary', {
          row: state.row + 1,
          col: state.col + 1,
          rows: state.rowCount,
          cols: state.colCount,
        })

  return (
    <div className="mobile-hwp-table-sheet">
      <div className="mobile-hwp-table-status">
        <p className="mobile-hwp-table-pos" data-testid="hwp-table-summary">
          {summary}
        </p>
        <Button
          variant={state.inCellSelectionMode ? 'primary' : 'secondary'}
          pressed={state.inCellSelectionMode}
          icon={<IconTableCellSelect size="s" />}
          onClick={() =>
            onAction({ action: state.inCellSelectionMode ? 'exitCellSelect' : 'enterCellSelect' })
          }
          data-testid="hwp-table-cell-select-toggle"
        >
          {state.inCellSelectionMode ? t('cellSelectExit') : t('cellSelect')}
        </Button>
      </div>

      {state.inCellSelectionMode && (
        <div
          className="mobile-hwp-table-scopes"
          role="group"
          aria-label={t('cellSelect')}
          data-testid="hwp-table-scopes"
        >
          {(
            [
              ['cell', 'scopeCell'],
              ['row', 'scopeRow'],
              ['col', 'scopeCol'],
              ['table', 'scopeTable'],
            ] as const
          ).map(([scope, labelKey]) => (
            <Chip
              key={scope}
              selected={currentScope === scope}
              onClick={() => onAction({ action: 'selectScope', scope })}
              data-testid={`hwp-table-scope-${scope}`}
            >
              {t(labelKey)}
            </Chip>
          ))}
        </div>
      )}

      <section className="mobile-hwp-table-group" aria-label={t('groupInsert')}>
        <h3 className="mobile-hwp-table-group-title">{t('groupInsert')}</h3>
        <ActionTiles
          items={[
            {
              id: 'insertRowAbove',
              label: t('insertRowAbove'),
              icon: <IconTableRowAbove size="m" />,
              onPress: () => onAction({ action: 'insertRowAbove' }),
              testId: 'hwp-table-insert-row-above',
            },
            {
              id: 'insertRowBelow',
              label: t('insertRowBelow'),
              icon: <IconTableRowBelow size="m" />,
              onPress: () => onAction({ action: 'insertRowBelow' }),
              testId: 'hwp-table-insert-row-below',
            },
            {
              id: 'insertColLeft',
              label: t('insertColLeft'),
              icon: <IconTableColLeft size="m" />,
              onPress: () => onAction({ action: 'insertColLeft' }),
              testId: 'hwp-table-insert-col-left',
            },
            {
              id: 'insertColRight',
              label: t('insertColRight'),
              icon: <IconTableColRight size="m" />,
              onPress: () => onAction({ action: 'insertColRight' }),
              testId: 'hwp-table-insert-col-right',
            },
          ]}
        />
      </section>

      <section className="mobile-hwp-table-group" aria-label={t('groupMergeSplit')}>
        <h3 className="mobile-hwp-table-group-title">{t('groupMergeSplit')}</h3>
        <ActionTiles
          items={[
            {
              id: 'mergeCells',
              label: t('mergeCells'),
              icon: <IconTableMerge size="m" />,
              disabled: !caps.canMerge,
              onPress: () => onAction({ action: 'mergeCells' }),
              testId: 'hwp-table-merge',
            },
            {
              id: 'splitCells',
              label: t('splitCells'),
              icon: <IconTableSplit size="m" />,
              onPress: onOpenSplit,
              testId: 'hwp-table-split',
            },
          ]}
        />
        {!caps.canMerge && (
          <p className="mobile-hwp-table-hint" data-testid="hwp-table-merge-hint">
            {t('mergeHint')}
          </p>
        )}
      </section>

      <section className="mobile-hwp-table-group" aria-label={t('groupEqualize')}>
        <h3 className="mobile-hwp-table-group-title">{t('groupEqualize')}</h3>
        <ActionTiles
          items={[
            {
              id: 'equalWidth',
              label: t('equalWidth'),
              icon: <IconTableEqualWidth size="m" />,
              onPress: () => onAction({ action: 'equalWidth' }),
              testId: 'hwp-table-equal-width',
            },
            {
              id: 'equalHeight',
              label: t('equalHeight'),
              icon: <IconTableEqualHeight size="m" />,
              onPress: () => onAction({ action: 'equalHeight' }),
              testId: 'hwp-table-equal-height',
            },
          ]}
        />
        <p className="mobile-hwp-table-hint" data-testid="hwp-table-equalize-hint">
          {state.inCellSelectionMode && state.hasMultiCellSelection
            ? t('equalizeBlockHint')
            : t('equalizeWholeHint')}
        </p>
      </section>

      <section className="mobile-hwp-table-group" aria-label={t('groupDelete')}>
        <h3 className="mobile-hwp-table-group-title">{t('groupDelete')}</h3>
        <ActionList
          items={[
            {
              id: 'deleteRow',
              label: t('deleteRow'),
              icon: <IconTableDeleteRow size="m" />,
              danger: true,
              disabled: !caps.canDeleteRow,
              onSelect: () => onAction({ action: 'deleteRow' }),
              testId: 'hwp-table-delete-row',
            },
            {
              id: 'deleteCol',
              label: t('deleteCol'),
              icon: <IconTableDeleteCol size="m" />,
              danger: true,
              disabled: !caps.canDeleteCol,
              onSelect: () => onAction({ action: 'deleteCol' }),
              testId: 'hwp-table-delete-col',
            },
            {
              id: 'deleteTable',
              label: t('deleteTable'),
              icon: <IconTableDelete size="m" />,
              danger: true,
              onSelect: () => onAction({ action: 'deleteTable' }),
              testId: 'hwp-table-delete-table',
            },
          ]}
        />
      </section>
    </div>
  )
}

/**
 * Table structure editor: renders as a 360px right docked panel on >= 840px viewports
 * and as a non-modal bottom sheet below 840px (centered at max 640px on medium screens).
 */
export function HwpTableSheet({
  open,
  docked,
  state,
  lang,
  onClose,
  onAction,
  onOpenSplit,
}: HwpTableSheetProps) {
  const visible = open && state !== null
  useBackLayer(visible && docked, onClose)
  const dockRef = useRef<HTMLElement | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  // Close the docked table panel if the tablet AI dock opens alongside it.
  useEffect(() => {
    if (!visible || !docked) return
    const row = dockRef.current?.closest('.mobile-workspace-row')
    if (!row || typeof MutationObserver === 'undefined') return
    if (row.querySelector('[data-testid="tablet-ai-dock"]')) {
      onCloseRef.current()
      return
    }
    const observer = new MutationObserver(() => {
      if (row.querySelector('[data-testid="tablet-ai-dock"]')) onCloseRef.current()
    })
    observer.observe(row, { childList: true })
    return () => observer.disconnect()
  }, [visible, docked])

  const title = translateHwpTable(lang, 'sheetTitle')
  const closeLabel = translateHwpTable(lang, 'close')

  if (docked) {
    if (!visible || !state) return null
    return (
      <aside
        ref={dockRef}
        className="mobile-hwp-table-dock"
        role="region"
        aria-label={title}
        data-testid="hwp-table-dock"
      >
        <header className="mobile-hwp-table-dock-header">
          <h2 className="mobile-sheet-title">{title}</h2>
          <IconButton
            label={closeLabel}
            icon={<IconClose size={iconPx('m')} />}
            onClick={onClose}
            data-testid="hwp-table-dock-close"
          />
        </header>
        <div className="mobile-hwp-table-dock-body">
          <HwpTableSheetBody
            state={state}
            lang={lang}
            onAction={onAction}
            onOpenSplit={onOpenSplit}
          />
        </div>
      </aside>
    )
  }

  return (
    <Sheet
      open={visible}
      title={title}
      closeLabel={closeLabel}
      onClose={onClose}
      modal={false}
      initialDetent="auto"
      testId="hwp-table-sheet"
    >
      {state && (
        <HwpTableSheetBody
          state={state}
          lang={lang}
          onAction={onAction}
          onOpenSplit={onOpenSplit}
        />
      )}
    </Sheet>
  )
}
