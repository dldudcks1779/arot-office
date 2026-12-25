/**
 * Conditional formatting management and rule editor sheet (V5).
 * Opens as a shared non-modal Sheet (Q5: phone full-width above toolbar,
 * tablet centered max-640px) from both [Cell format] and CellMenuSheet.
 * Supports all 4 base-OOXML saveable rule types (highlight cells, data bar,
 * 2/3-color scale, and all 17 OOXML icon sets from Q3) with PR #734 busy
 * blocking and Univer undo/redo integration.
 */
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import type { IRange } from '@univerjs/core'
import {
  CFNumberOperator,
  CFRuleType,
  CFSubRuleType,
  CFTextOperator,
  CFValueType,
  iconMap,
  type IColorScale,
  type IConditionFormattingRule,
  type IDataBar,
  type IHighlightCell,
  type IIconSet,
  type IIconSetType,
} from '@univerjs/sheets-conditional-formatting'
import type { Lang } from '@genoffice/i18n'
import { Sheet } from '../../../components/Sheet'
import {
  IconChevronPrevious,
  IconConditionalFormat,
  IconMoveDown,
  IconMoveUp,
  IconPlusRule,
  IconTrashRule,
} from '../../../components/icons/sheets'
import {
  ActionList,
  Button,
  ChoiceGroup,
  EmptyState,
  IconButton,
  StickyActions,
  Swatch,
  SwitchRow,
  iconPx,
  type ChoiceOption,
} from '../../../ds'
import { translateMobile, type MobileStringKey } from '../../../i18n'
import { tFor, type StringKey } from '../../../../../../sheets/src/renderer/i18n/locale'
import type { MobileGrid } from '../grid/mobileGrid'
import { getX14CfIds } from '../journal/x14Cf'
import { TOOLBAR_SWATCHES } from './groups'
import {
  CF_COLOR_SCALE_PRESETS,
  CF_DATA_BAR_COLORS,
  CF_HIGHLIGHT_PRESETS,
  CF_ICON_SET_LIST,
  SAVEABLE_AVERAGE_OPERATORS,
  TEXT_OPERATORS_WITHOUT_VALUE,
  addCfRule,
  buildRuleFromDraft,
  clearRangeCfRules,
  clearSheetCfRules,
  createDefaultDraft,
  defaultCfRangeText,
  defaultIconThresholds,
  deleteCfRule,
  draftFromRule,
  formatCfRanges,
  iconIdsForSet,
  isRuleEditable,
  moveCfRule,
  parseCfRanges,
  rangesIntersect,
  readSheetCfRules,
  updateCfRule,
  type CfDraft,
  type CfThresholdDraft,
  type HighlightSubTypeKind,
  type SaveableAverageOperator,
} from './cfModel'

export interface ConditionalFormatSheetProps {
  readonly grid: MobileGrid
  readonly lang: Lang
  readonly onClose: () => void
}

type Scope = 'selection' | 'sheet'
type View = { readonly kind: 'list' } | { readonly kind: 'edit'; readonly cfId: string | null }
type ClearModal = null | 'pick' | 'confirmSheet'

type T = (key: MobileStringKey, params?: Record<string, string | number>) => string
type PcT = (key: StringKey) => string

const NUMBER_OP_KEYS: Readonly<Record<CFNumberOperator, MobileStringKey>> = {
  [CFNumberOperator.greaterThan]: 'sheetsCfOpGt',
  [CFNumberOperator.greaterThanOrEqual]: 'sheetsCfOpGte',
  [CFNumberOperator.lessThan]: 'sheetsCfOpLt',
  [CFNumberOperator.lessThanOrEqual]: 'sheetsCfOpLte',
  [CFNumberOperator.equal]: 'sheetsCfOpEq',
  [CFNumberOperator.notEqual]: 'sheetsCfOpNeq',
  [CFNumberOperator.between]: 'sheetsCfOpBetween',
  [CFNumberOperator.notBetween]: 'sheetsCfOpNotBetween',
}

const TEXT_OP_KEYS: Readonly<Record<CFTextOperator, MobileStringKey>> = {
  [CFTextOperator.containsText]: 'sheetsCfTextContains',
  [CFTextOperator.notContainsText]: 'sheetsCfTextNotContains',
  [CFTextOperator.beginsWith]: 'sheetsCfTextBegins',
  [CFTextOperator.endsWith]: 'sheetsCfTextEnds',
  [CFTextOperator.equal]: 'sheetsCfOpEq',
  [CFTextOperator.notEqual]: 'sheetsCfOpNeq',
  [CFTextOperator.containsBlanks]: 'sheetsCfTextBlanks',
  [CFTextOperator.notContainsBlanks]: 'sheetsCfTextNotBlanks',
  [CFTextOperator.containsErrors]: 'sheetsCfTextErrors',
  [CFTextOperator.notContainsErrors]: 'sheetsCfTextNotErrors',
}

const AVG_OP_KEYS: Readonly<Record<SaveableAverageOperator, MobileStringKey>> = {
  [CFNumberOperator.greaterThan]: 'sheetsCfAvgAbove',
  [CFNumberOperator.greaterThanOrEqual]: 'sheetsCfAvgAboveEq',
  [CFNumberOperator.lessThan]: 'sheetsCfAvgBelow',
  [CFNumberOperator.lessThanOrEqual]: 'sheetsCfAvgBelowEq',
}

const HIGHLIGHT_PRESET_KEYS: Readonly<
  Record<(typeof CF_HIGHLIGHT_PRESETS)[number]['id'], MobileStringKey>
> = {
  red: 'sheetsCfPresetRed',
  yellow: 'sheetsCfPresetYellow',
  green: 'sheetsCfPresetGreen',
  lightRedFill: 'sheetsCfPresetLightRed',
  redText: 'sheetsCfPresetRedText',
}

function summarizeRule(rule: IConditionFormattingRule, t: T): string {
  const cfg = rule.rule
  if (cfg.type === CFRuleType.dataBar) return t('sheetsCfTypeDataBar')
  if (cfg.type === CFRuleType.colorScale) {
    const scale = cfg as IColorScale
    return t(scale.config.length >= 3 ? 'sheetsCfThreeColor' : 'sheetsCfTwoColor')
  }
  if (cfg.type === CFRuleType.iconSet) return t('sheetsCfTypeIconSet')
  if (cfg.type === CFRuleType.highlightCell) {
    const hl = cfg as IHighlightCell & {
      operator?: string
      value?: unknown
      isBottom?: boolean
      isPercent?: boolean
    }
    switch (hl.subType) {
      case CFSubRuleType.number: {
        const opKey = NUMBER_OP_KEYS[hl.operator as CFNumberOperator]
        const opLabel = opKey ? t(opKey) : String(hl.operator ?? '')
        if (Array.isArray(hl.value)) return `${opLabel} ${hl.value[0]} – ${hl.value[1]}`
        return `${opLabel} ${hl.value ?? ''}`.trim()
      }
      case CFSubRuleType.text: {
        const op = hl.operator as CFTextOperator
        const opKey = TEXT_OP_KEYS[op]
        const opLabel = opKey ? t(opKey) : String(op ?? '')
        if (TEXT_OPERATORS_WITHOUT_VALUE.has(op)) return opLabel
        return `${opLabel} "${String(hl.value ?? '')}"`
      }
      case CFSubRuleType.duplicateValues:
        return t('sheetsCfDuplicateValues')
      case CFSubRuleType.uniqueValues:
        return t('sheetsCfUniqueValues')
      case CFSubRuleType.rank:
        return `${t(hl.isBottom ? 'sheetsCfBottomN' : 'sheetsCfTopN')} ${hl.value ?? 10}${hl.isPercent ? '%' : ''}`
      case CFSubRuleType.average: {
        const opKey = AVG_OP_KEYS[hl.operator as SaveableAverageOperator]
        return opKey ? t(opKey) : t('sheetsCfSubAverage')
      }
      case CFSubRuleType.formula:
        return String(hl.value ?? t('sheetsCfSubFormula'))
      default:
        return t('sheetsCfTypeHighlight')
    }
  }
  return t('sheetsCfTypeHighlight')
}

function RulePreview({
  rule,
  sample,
}: {
  readonly rule: IConditionFormattingRule
  readonly sample: string
}) {
  const cfg = rule.rule
  if (cfg.type === CFRuleType.highlightCell) {
    const style = (cfg as IHighlightCell).style ?? {}
    const css: CSSProperties = {
      ...(style.bg?.rgb ? { backgroundColor: style.bg.rgb } : {}),
      ...(style.cl?.rgb ? { color: style.cl.rgb } : {}),
      ...(style.bl === 1 ? { fontWeight: 700 } : {}),
      ...(style.it === 1 ? { fontStyle: 'italic' } : {}),
      ...(style.ul?.s === 1 || style.st?.s === 1
        ? {
            textDecoration: [
              style.ul?.s === 1 ? 'underline' : '',
              style.st?.s === 1 ? 'line-through' : '',
            ]
              .filter(Boolean)
              .join(' '),
          }
        : {}),
    }
    return (
      <span className="m-sheets-cf-swatch m-sheets-cf-swatch-hl" style={css} aria-hidden="true">
        {sample}
      </span>
    )
  }
  if (cfg.type === CFRuleType.dataBar) {
    const bar = cfg as IDataBar
    return (
      <span className="m-sheets-cf-swatch m-sheets-cf-swatch-bar" aria-hidden="true">
        <span
          className="m-sheets-cf-bar-fill"
          style={{ backgroundColor: bar.config.positiveColor }}
        />
      </span>
    )
  }
  if (cfg.type === CFRuleType.colorScale) {
    const scale = cfg as IColorScale
    const colors = [...scale.config].sort((a, b) => a.index - b.index).map((stop) => stop.color)
    return (
      <span
        className="m-sheets-cf-swatch m-sheets-cf-swatch-scale"
        style={{ backgroundImage: `linear-gradient(to right, ${colors.join(', ')})` }}
        aria-hidden="true"
      />
    )
  }
  if (cfg.type === CFRuleType.iconSet) {
    const iconSet = cfg as IIconSet
    const icons = iconSet.config.slice(0, 5).map((item, idx) => {
      const list = iconMap[item.iconType]
      const src = list?.[Number(item.iconId)]
      return src ? <img key={idx} className="m-sheets-cf-icon-img" src={src} alt="" /> : null
    })
    return (
      <span className="m-sheets-cf-swatch m-sheets-cf-swatch-icons" aria-hidden="true">
        {icons}
      </span>
    )
  }
  return <span className="m-sheets-cf-swatch" aria-hidden="true" />
}

export function ConditionalFormatSheet({ grid, lang, onClose }: ConditionalFormatSheetProps) {
  const t: T = (key, params) => translateMobile(lang, key, params)
  const pcT: PcT = (key) => tFor(lang, key)

  const [scope, setScope] = useState<Scope>('selection')
  const [view, setView] = useState<View>({ kind: 'list' })
  const [clearModal, setClearModal] = useState<ClearModal>(null)
  const [draft, setDraft] = useState<CfDraft>(() =>
    createDefaultDraft(defaultCfRangeText(grid.runtime)),
  )
  const [version, setVersion] = useState(0)

  // Refresh whenever selection or commands change (including Undo / Redo).
  useEffect(() => {
    const api = grid.runtime.univerAPI
    const bump = () => setVersion((v) => v + 1)
    const sel = api.Event.SelectionChanged ? api.addEvent(api.Event.SelectionChanged, bump) : null
    const cmd = api.Event.CommandExecuted ? api.addEvent(api.Event.CommandExecuted, bump) : null
    return () => {
      sel?.dispose()
      cmd?.dispose()
    }
  }, [grid])

  const snapshot = useMemo(() => {
    void version
    const workbook = grid.runtime.univerAPI.getActiveWorkbook()
    const sheet = workbook?.getActiveSheet()
    const subUnitId = sheet?.getSheetId() ?? ''
    const maxRows = sheet?.getMaxRows() ?? 1000
    const maxCols = sheet?.getMaxColumns() ?? 26
    let selection: IRange | null
    try {
      selection = workbook?.getActiveRange()?.getRange() ?? null
    } catch {
      selection = null
    }
    const allRules = subUnitId ? readSheetCfRules(grid.runtime, subUnitId) : []
    const x14CfIds = subUnitId
      ? getX14CfIds(grid.lazyWorkbookRef.current, subUnitId)
      : new Set<string>()
    return { subUnitId, maxRows, maxCols, selection, allRules, x14CfIds }
  }, [grid, version])

  const { subUnitId, maxRows, maxCols, selection, allRules, x14CfIds } = snapshot
  const visibleRules = useMemo(() => {
    if (scope === 'sheet' || !selection) return allRules
    return allRules.filter((rule) => rule.ranges.some((range) => rangesIntersect(range, selection)))
  }, [allRules, scope, selection])

  const selectionLabel = selection ? formatCfRanges([selection]) : 'A1'

  const guardBusy = (): boolean => {
    if (!grid.isBusy()) return false
    grid.refuseBusy()
    return true
  }

  const openNew = () => {
    setDraft(createDefaultDraft(selectionLabel))
    setView({ kind: 'edit', cfId: null })
  }

  const openEdit = (rule: IConditionFormattingRule) => {
    if (!isRuleEditable(rule, x14CfIds)) return
    setDraft(draftFromRule(rule))
    setView({ kind: 'edit', cfId: rule.cfId })
  }

  const handleMove = async (cfId: string, direction: 'up' | 'down') => {
    if (guardBusy() || !subUnitId) return
    const index = allRules.findIndex((r) => r.cfId === cfId)
    if (index < 0) return
    await moveCfRule(grid.runtime, subUnitId, allRules, index, direction)
    setVersion((v) => v + 1)
  }

  const handleDelete = async (cfId: string) => {
    if (guardBusy() || !subUnitId) return
    await deleteCfRule(grid.runtime, subUnitId, cfId)
    setVersion((v) => v + 1)
  }

  const handleClearSelection = async () => {
    if (guardBusy() || !subUnitId || !selection) return
    setClearModal(null)
    await clearRangeCfRules(grid.runtime, subUnitId, [selection])
    setVersion((v) => v + 1)
  }

  const handleClearSheet = async () => {
    if (guardBusy() || !subUnitId) return
    setClearModal(null)
    await clearSheetCfRules(grid.runtime, subUnitId)
    setVersion((v) => v + 1)
  }

  const builtDraft = useMemo(
    () => buildRuleFromDraft(draft, maxRows, maxCols),
    [draft, maxRows, maxCols],
  )
  const rangeValid = useMemo(
    () => parseCfRanges(draft.rangeText, maxRows, maxCols) !== null,
    [draft.rangeText, maxRows, maxCols],
  )

  const handleApply = async () => {
    if (guardBusy() || !subUnitId || !builtDraft) return
    const ok =
      view.kind === 'edit' && view.cfId
        ? await updateCfRule(grid.runtime, subUnitId, view.cfId, builtDraft)
        : await addCfRule(grid.runtime, subUnitId, builtDraft)
    if (ok) {
      setView({ kind: 'list' })
      setVersion((v) => v + 1)
    }
  }

  const patchDraft = (patch: Partial<CfDraft>) => setDraft((current) => ({ ...current, ...patch }))

  return (
    <>
      <Sheet
        open
        title={pcT('appConditionalFormatting')}
        closeLabel={t('cancel')}
        onClose={onClose}
        modal={false}
        testId="sheets-toolbar-sheet-conditionalFormat"
      >
        {view.kind === 'list' ? (
          <>
            <div className="m-sheets-cf-panel">
              <ChoiceGroup
                label={pcT('appConditionalFormatting')}
                layout="row"
                value={scope}
                onChange={setScope}
                testId="sheets-cf-scope"
                options={[
                  {
                    value: 'selection',
                    label: t('sheetsCfScopeSelection', { range: selectionLabel }),
                    testId: 'sheets-cf-scope-selection',
                  },
                  {
                    value: 'sheet',
                    label: t('sheetsCfScopeSheet'),
                    testId: 'sheets-cf-scope-sheet',
                  },
                ]}
              />

              {visibleRules.length === 0 ? (
                <EmptyState
                  plain
                  icon={<IconConditionalFormat size={iconPx('xl')} />}
                  title={t('sheetsCfEmpty')}
                  testId="sheets-cf-empty"
                  action={
                    <Button
                      variant="primary"
                      icon={<IconPlusRule size={iconPx('m')} />}
                      onClick={openNew}
                      data-testid="sheets-cf-empty-new"
                    >
                      {t('sheetsCfNewRule')}
                    </Button>
                  }
                />
              ) : (
                <ul className="m-sheets-cf-list" data-testid="sheets-cf-list">
                  {visibleRules.map((rule) => {
                    const fullIndex = allRules.findIndex((r) => r.cfId === rule.cfId)
                    const editable = isRuleEditable(rule, x14CfIds)
                    const meta = [
                      formatCfRanges(rule.ranges),
                      ...(rule.stopIfTrue ? [t('sheetsCfStopIfTrue')] : []),
                      ...(!editable ? [t('sheetsCfExtendedReadOnly')] : []),
                    ].join(' · ')
                    return (
                      <li
                        key={rule.cfId}
                        className="m-sheets-cf-card"
                        data-testid={`sheets-cf-card-${rule.cfId}`}
                      >
                        <button
                          type="button"
                          className="m-sheets-cf-card-body"
                          disabled={!editable}
                          onClick={() => openEdit(rule)}
                          data-testid={`sheets-cf-card-body-${rule.cfId}`}
                        >
                          <RulePreview rule={rule} sample={t('sheetsCfPreviewSample')} />
                          <span className="m-sheets-cf-card-text">
                            <span className="m-sheets-cf-card-title">{summarizeRule(rule, t)}</span>
                            <span className="m-sheets-cf-card-meta">{meta}</span>
                          </span>
                        </button>
                        <div className="m-sheets-cf-card-actions">
                          <IconButton
                            label={t('sheetsCfMoveUp')}
                            icon={<IconMoveUp size={iconPx('m')} />}
                            disabled={fullIndex <= 0}
                            onClick={() => void handleMove(rule.cfId, 'up')}
                            data-testid={`sheets-cf-up-${rule.cfId}`}
                          />
                          <IconButton
                            label={t('sheetsCfMoveDown')}
                            icon={<IconMoveDown size={iconPx('m')} />}
                            disabled={fullIndex < 0 || fullIndex >= allRules.length - 1}
                            onClick={() => void handleMove(rule.cfId, 'down')}
                            data-testid={`sheets-cf-down-${rule.cfId}`}
                          />
                          <IconButton
                            className="m-sheets-cf-delete-btn"
                            label={t('sheetsCfDeleteRule')}
                            icon={<IconTrashRule size={iconPx('m')} />}
                            onClick={() => void handleDelete(rule.cfId)}
                            data-testid={`sheets-cf-delete-${rule.cfId}`}
                          />
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>

            <StickyActions testId="sheets-cf-footer">
              <Button
                variant="secondary"
                disabled={allRules.length === 0}
                onClick={() => setClearModal('pick')}
                data-testid="sheets-cf-clear"
              >
                {t('sheetsCfClearRules')}
              </Button>
              <Button
                variant="primary"
                icon={<IconPlusRule size={iconPx('m')} />}
                onClick={openNew}
                data-testid="sheets-cf-new"
              >
                {t('sheetsCfNewRule')}
              </Button>
            </StickyActions>
          </>
        ) : (
          <RuleEditorForm
            draft={draft}
            isEditing={view.cfId !== null}
            rangeValid={rangeValid}
            canApply={builtDraft !== null}
            t={t}
            pcT={pcT}
            onChange={patchDraft}
            onCancel={() => setView({ kind: 'list' })}
            onApply={() => void handleApply()}
          />
        )}
      </Sheet>

      {clearModal === 'pick' && (
        <Sheet
          open
          title={t('sheetsCfClearRules')}
          closeLabel={t('cancel')}
          onClose={() => setClearModal(null)}
          initialDetent="auto"
          testId="sheets-cf-clear-sheet-modal"
        >
          <ActionList
            items={[
              {
                id: 'clear-selection',
                label: t('sheetsCfClearSelection'),
                icon: <IconTrashRule size={iconPx('m')} />,
                testId: 'sheets-cf-clear-selection',
                onSelect: () => void handleClearSelection(),
              },
              {
                id: 'clear-sheet',
                label: t('sheetsCfClearSheet'),
                icon: <IconTrashRule size={iconPx('m')} />,
                danger: true,
                testId: 'sheets-cf-clear-sheet',
                onSelect: () => setClearModal('confirmSheet'),
              },
            ]}
          />
        </Sheet>
      )}

      {clearModal === 'confirmSheet' && (
        <Sheet
          open
          title={t('sheetsCfClearRules')}
          closeLabel={t('cancel')}
          onClose={() => setClearModal(null)}
          initialDetent="auto"
          testId="sheets-cf-clear-confirm"
        >
          <div className="m-sheets-tb-panel">
            <p className="m-sheets-tb-body">
              {t('sheetsCfClearSheetConfirm', { count: allRules.length })}
            </p>
          </div>
          <StickyActions>
            <Button variant="ghost" onClick={() => setClearModal(null)}>
              {t('cancel')}
            </Button>
            <Button
              variant="danger"
              onClick={() => void handleClearSheet()}
              data-testid="sheets-cf-clear-confirm-ok"
            >
              {pcT('dlgRangeDelete')}
            </Button>
          </StickyActions>
        </Sheet>
      )}
    </>
  )
}

function RuleEditorForm({
  draft,
  isEditing,
  rangeValid,
  canApply,
  t,
  pcT,
  onChange,
  onCancel,
  onApply,
}: {
  readonly draft: CfDraft
  readonly isEditing: boolean
  readonly rangeValid: boolean
  readonly canApply: boolean
  readonly t: T
  readonly pcT: PcT
  readonly onChange: (patch: Partial<CfDraft>) => void
  readonly onCancel: () => void
  readonly onApply: () => void
}) {
  const typeOptions: ChoiceOption<CFRuleType>[] = [
    {
      value: CFRuleType.highlightCell,
      label: t('sheetsCfTypeHighlight'),
      testId: 'sheets-cf-type-highlightCell',
    },
    {
      value: CFRuleType.dataBar,
      label: t('sheetsCfTypeDataBar'),
      testId: 'sheets-cf-type-dataBar',
    },
    {
      value: CFRuleType.colorScale,
      label: t('sheetsCfTypeColorScale'),
      testId: 'sheets-cf-type-colorScale',
    },
    {
      value: CFRuleType.iconSet,
      label: t('sheetsCfTypeIconSet'),
      testId: 'sheets-cf-type-iconSet',
    },
  ]

  return (
    <>
      <div className="m-sheets-cf-panel" data-testid="sheets-cf-editor">
        <div className="m-sheets-tb-back">
          <Button
            variant="ghost"
            icon={<IconChevronPrevious size={iconPx('m')} className="m-sheets-tb-chevron" />}
            onClick={onCancel}
            data-testid="sheets-cf-back"
          >
            {t('back')}
          </Button>
          <span className="m-sheets-tb-back-title">
            {t(isEditing ? 'sheetsCfEditRule' : 'sheetsCfNewRule')}
          </span>
        </div>

        <label className="m-sheets-tb-field">
          <span>{t('sheetsCfRangeLabel')}</span>
          <input
            className="mobile-input"
            type="text"
            value={draft.rangeText}
            onChange={(e) => onChange({ rangeText: e.target.value })}
            data-testid="sheets-cf-range"
          />
          {!rangeValid && (
            <span className="m-sheets-cf-error" role="alert">
              {t('sheetsCfRangeInvalid')}
            </span>
          )}
        </label>

        <ChoiceGroup
          label={pcT('appConditionalFormatting')}
          layout="grid"
          value={draft.type}
          onChange={(type) => onChange({ type })}
          options={typeOptions}
          testId="sheets-cf-type-group"
        />

        {draft.type === CFRuleType.highlightCell && (
          <HighlightSection draft={draft} t={t} pcT={pcT} onChange={onChange} />
        )}
        {draft.type === CFRuleType.dataBar && (
          <DataBarSection draft={draft} t={t} onChange={onChange} />
        )}
        {draft.type === CFRuleType.colorScale && (
          <ColorScaleSection draft={draft} t={t} onChange={onChange} />
        )}
        {draft.type === CFRuleType.iconSet && (
          <IconSetSection draft={draft} t={t} onChange={onChange} />
        )}

        <div className="mobile-set-card">
          <SwitchRow
            title={t('sheetsCfStopIfTrue')}
            checked={draft.stopIfTrue}
            onChange={(stopIfTrue) => onChange({ stopIfTrue })}
            testId="sheets-cf-stop-if-true"
          />
        </div>
      </div>

      <StickyActions>
        <Button variant="ghost" onClick={onCancel} data-testid="sheets-cf-cancel">
          {t('cancel')}
        </Button>
        <Button
          variant="primary"
          disabled={!canApply}
          onClick={onApply}
          data-testid="sheets-cf-apply"
        >
          {t('sheetsCfApply')}
        </Button>
      </StickyActions>
    </>
  )
}

function HighlightSection({
  draft,
  t,
  pcT,
  onChange,
}: {
  readonly draft: CfDraft
  readonly t: T
  readonly pcT: PcT
  readonly onChange: (patch: Partial<CfDraft>) => void
}) {
  const subOptions: ChoiceOption<HighlightSubTypeKind>[] = [
    { value: 'number', label: t('sheetsCfSubNumber') },
    { value: 'text', label: t('sheetsCfSubText') },
    { value: 'duplicate', label: t('sheetsCfSubDuplicate') },
    { value: 'rank', label: t('sheetsCfSubRank') },
    { value: 'average', label: t('sheetsCfSubAverage') },
    { value: 'formula', label: t('sheetsCfSubFormula') },
  ]
  const isNumberPair =
    draft.numberOperator === CFNumberOperator.between ||
    draft.numberOperator === CFNumberOperator.notBetween
  const needsTextInput = !TEXT_OPERATORS_WITHOUT_VALUE.has(draft.textOperator)

  const previewStyle: CSSProperties = {
    ...(draft.fillColor ? { backgroundColor: draft.fillColor } : {}),
    ...(draft.textColor ? { color: draft.textColor } : {}),
    ...(draft.bold ? { fontWeight: 700 } : {}),
    ...(draft.italic ? { fontStyle: 'italic' } : {}),
    ...(draft.underline || draft.strike
      ? {
          textDecoration: [draft.underline ? 'underline' : '', draft.strike ? 'line-through' : '']
            .filter(Boolean)
            .join(' '),
        }
      : {}),
  }

  return (
    <div className="m-sheets-cf-section">
      <ChoiceGroup
        label={t('sheetsCfTypeHighlight')}
        layout="grid"
        tiles="narrow"
        value={draft.highlightSubType}
        onChange={(highlightSubType) => onChange({ highlightSubType })}
        options={subOptions}
        testId="sheets-cf-subtype"
      />

      {draft.highlightSubType === 'number' && (
        <>
          <ChoiceGroup
            label={t('sheetsCfSubNumber')}
            layout="grid"
            value={draft.numberOperator}
            onChange={(numberOperator) => onChange({ numberOperator })}
            options={Object.values(CFNumberOperator).map((op) => ({
              value: op,
              label: t(NUMBER_OP_KEYS[op]),
            }))}
          />
          <div className="m-sheets-cf-pair">
            <label className="m-sheets-tb-field">
              <span>{t(isNumberPair ? 'sheetsCfMinValue' : 'sheetsCfValue')}</span>
              <input
                className="mobile-input"
                type="number"
                inputMode="decimal"
                value={draft.value1}
                onChange={(e) => onChange({ value1: e.target.value })}
                data-testid="sheets-cf-value1"
              />
            </label>
            {isNumberPair && (
              <label className="m-sheets-tb-field">
                <span>{t('sheetsCfMaxValue')}</span>
                <input
                  className="mobile-input"
                  type="number"
                  inputMode="decimal"
                  value={draft.value2}
                  onChange={(e) => onChange({ value2: e.target.value })}
                  data-testid="sheets-cf-value2"
                />
              </label>
            )}
          </div>
        </>
      )}

      {draft.highlightSubType === 'text' && (
        <>
          <ChoiceGroup
            label={t('sheetsCfSubText')}
            layout="grid"
            value={draft.textOperator}
            onChange={(textOperator) => onChange({ textOperator })}
            options={Object.values(CFTextOperator).map((op) => ({
              value: op,
              label: t(TEXT_OP_KEYS[op]),
            }))}
          />
          {needsTextInput && (
            <label className="m-sheets-tb-field">
              <span>{t('sheetsCfValue')}</span>
              <input
                className="mobile-input"
                type="text"
                value={draft.textValue}
                onChange={(e) => onChange({ textValue: e.target.value })}
                data-testid="sheets-cf-text-value"
              />
            </label>
          )}
        </>
      )}

      {draft.highlightSubType === 'duplicate' && (
        <ChoiceGroup
          label={t('sheetsCfSubDuplicate')}
          layout="row"
          value={draft.duplicateMode}
          onChange={(duplicateMode) => onChange({ duplicateMode })}
          options={[
            { value: 'duplicate', label: t('sheetsCfDuplicateValues') },
            { value: 'unique', label: t('sheetsCfUniqueValues') },
          ]}
        />
      )}

      {draft.highlightSubType === 'rank' && (
        <>
          <ChoiceGroup
            label={t('sheetsCfSubRank')}
            layout="row"
            value={draft.rankIsBottom ? 'bottom' : 'top'}
            onChange={(v) => onChange({ rankIsBottom: v === 'bottom' })}
            options={[
              { value: 'top', label: t('sheetsCfTopN') },
              { value: 'bottom', label: t('sheetsCfBottomN') },
            ]}
          />
          <label className="m-sheets-tb-field">
            <span>{t('sheetsCfValue')}</span>
            <input
              className="mobile-input"
              type="number"
              inputMode="numeric"
              min={1}
              max={draft.rankIsPercent ? 100 : undefined}
              value={draft.rankValue}
              onChange={(e) => onChange({ rankValue: e.target.value })}
              data-testid="sheets-cf-rank-value"
            />
          </label>
          <div className="mobile-set-card">
            <SwitchRow
              title={t('sheetsCfPercent')}
              checked={draft.rankIsPercent}
              onChange={(rankIsPercent) => onChange({ rankIsPercent })}
            />
          </div>
        </>
      )}

      {draft.highlightSubType === 'average' && (
        <ChoiceGroup
          label={t('sheetsCfSubAverage')}
          layout="grid"
          value={draft.averageOperator}
          onChange={(averageOperator) => onChange({ averageOperator })}
          options={SAVEABLE_AVERAGE_OPERATORS.map((op) => ({
            value: op,
            label: t(AVG_OP_KEYS[op]),
          }))}
        />
      )}

      {draft.highlightSubType === 'formula' && (
        <label className="m-sheets-tb-field">
          <span>{t('sheetsCfFormulaLabel')}</span>
          <input
            className="mobile-input"
            type="text"
            value={draft.formulaValue}
            onChange={(e) => onChange({ formulaValue: e.target.value })}
            data-testid="sheets-cf-formula"
          />
        </label>
      )}

      <div className="m-sheets-cf-subsection">
        <h3 className="m-sheets-tb-section-title">{t('sheetsCfFormatLabel')}</h3>
        <div
          className="m-sheets-cf-live-preview"
          style={previewStyle}
          data-testid="sheets-cf-preview"
        >
          {t('sheetsCfPreviewSample')}
        </div>
        <div className="m-sheets-cf-presets">
          {CF_HIGHLIGHT_PRESETS.map((preset) => (
            <Button
              key={preset.id}
              variant="secondary"
              pressed={
                draft.fillColor === (preset.fill ?? null) &&
                draft.textColor === (preset.text ?? null)
              }
              onClick={() =>
                onChange({ fillColor: preset.fill ?? null, textColor: preset.text ?? null })
              }
            >
              {t(HIGHLIGHT_PRESET_KEYS[preset.id])}
            </Button>
          ))}
        </div>

        <div className="m-sheets-tb-keys" role="toolbar" aria-label={t('sheetsCfFormatLabel')}>
          <IconButton
            className="m-sheets-tb-key"
            label={pcT('appBold')}
            pressed={draft.bold}
            icon={
              <span className="m-sheets-tb-face" data-face="bold">
                B
              </span>
            }
            onClick={() => onChange({ bold: !draft.bold })}
          />
          <IconButton
            className="m-sheets-tb-key"
            label={pcT('appItalic')}
            pressed={draft.italic}
            icon={
              <span className="m-sheets-tb-face" data-face="italic">
                I
              </span>
            }
            onClick={() => onChange({ italic: !draft.italic })}
          />
          <IconButton
            className="m-sheets-tb-key"
            label={pcT('appUnderline')}
            pressed={draft.underline}
            icon={
              <span className="m-sheets-tb-face" data-face="underline">
                U
              </span>
            }
            onClick={() => onChange({ underline: !draft.underline })}
          />
          <IconButton
            className="m-sheets-tb-key"
            label={pcT('appStrikethrough')}
            pressed={draft.strike}
            icon={
              <span className="m-sheets-tb-face" data-face="strike">
                S
              </span>
            }
            onClick={() => onChange({ strike: !draft.strike })}
          />
        </div>

        <h4 className="m-sheets-tb-section-title">{pcT('appFillColor')}</h4>
        <div className="m-sheets-tb-swatches">
          <Button pressed={draft.fillColor === null} onClick={() => onChange({ fillColor: null })}>
            {pcT('dlgFcNoFill')}
          </Button>
          {TOOLBAR_SWATCHES.slice(0, 12).map((swatch) => (
            <Swatch
              key={`fill-${swatch.hex}`}
              label={swatch.name}
              color={swatch.hex}
              selected={draft.fillColor?.toUpperCase() === swatch.hex}
              onSelect={() => onChange({ fillColor: swatch.hex })}
            />
          ))}
        </div>

        <h4 className="m-sheets-tb-section-title">{pcT('appFontColor')}</h4>
        <div className="m-sheets-tb-swatches">
          <Button pressed={draft.textColor === null} onClick={() => onChange({ textColor: null })}>
            {pcT('appAutomaticColor')}
          </Button>
          {TOOLBAR_SWATCHES.slice(0, 12).map((swatch) => (
            <Swatch
              key={`text-${swatch.hex}`}
              label={swatch.name}
              color={swatch.hex}
              selected={draft.textColor?.toUpperCase() === swatch.hex}
              onSelect={() => onChange({ textColor: swatch.hex })}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function ThresholdRow({
  label,
  autoType,
  threshold,
  t,
  onChange,
}: {
  readonly label: string
  readonly autoType: CFValueType.min | CFValueType.max | null
  readonly threshold: CfThresholdDraft
  readonly t: T
  readonly onChange: (next: CfThresholdDraft) => void
}) {
  const types: ChoiceOption<CFValueType>[] = [
    ...(autoType ? [{ value: autoType, label: t('sheetsCfThresholdAuto') }] : []),
    { value: CFValueType.num, label: t('sheetsCfThresholdNum') },
    { value: CFValueType.percent, label: t('sheetsCfThresholdPercent') },
    { value: CFValueType.percentile, label: t('sheetsCfThresholdPercentile') },
    { value: CFValueType.formula, label: t('sheetsCfSubFormula') },
  ]
  const isAuto = threshold.type === CFValueType.min || threshold.type === CFValueType.max
  return (
    <div className="m-sheets-cf-threshold">
      <span className="m-sheets-tb-section-title">{label}</span>
      <ChoiceGroup
        label={label}
        layout="grid"
        tiles="narrow"
        value={threshold.type}
        onChange={(type) =>
          onChange({
            type,
            value:
              type === CFValueType.min || type === CFValueType.max ? '' : threshold.value || '50',
          })
        }
        options={types}
      />
      {!isAuto && (
        <input
          className="mobile-input"
          type={threshold.type === CFValueType.formula ? 'text' : 'number'}
          inputMode={threshold.type === CFValueType.formula ? 'text' : 'decimal'}
          value={threshold.value}
          onChange={(e) => onChange({ ...threshold, value: e.target.value })}
        />
      )}
    </div>
  )
}

function DataBarSection({
  draft,
  t,
  onChange,
}: {
  readonly draft: CfDraft
  readonly t: T
  readonly onChange: (patch: Partial<CfDraft>) => void
}) {
  return (
    <div className="m-sheets-cf-section">
      <h3 className="m-sheets-tb-section-title">{t('sheetsCfBarColor')}</h3>
      <div className="m-sheets-tb-swatches">
        {CF_DATA_BAR_COLORS.map((hex) => (
          <Swatch
            key={hex}
            label={hex}
            color={hex}
            selected={draft.dataBarColor.toUpperCase() === hex}
            onSelect={() => onChange({ dataBarColor: hex })}
          />
        ))}
      </div>
      <div className="mobile-set-card">
        <SwitchRow
          title={t('sheetsCfShowValue')}
          checked={draft.dataBarShowValue}
          onChange={(dataBarShowValue) => onChange({ dataBarShowValue })}
        />
      </div>
      <ThresholdRow
        label={t('sheetsCfMinValue')}
        autoType={CFValueType.min}
        threshold={draft.dataBarMin}
        t={t}
        onChange={(dataBarMin) => onChange({ dataBarMin })}
      />
      <ThresholdRow
        label={t('sheetsCfMaxValue')}
        autoType={CFValueType.max}
        threshold={draft.dataBarMax}
        t={t}
        onChange={(dataBarMax) => onChange({ dataBarMax })}
      />
    </div>
  )
}

function ColorScaleSection({
  draft,
  t,
  onChange,
}: {
  readonly draft: CfDraft
  readonly t: T
  readonly onChange: (patch: Partial<CfDraft>) => void
}) {
  const stops = draft.colorScaleStops
  const updateStop = (index: number, patch: Partial<(typeof stops)[number]>) => {
    const next = stops.map((stop, i) => (i === index ? { ...stop, ...patch } : stop))
    onChange({ colorScaleStops: next })
  }
  const activeIndices = draft.colorScaleThreeStop ? [0, 1, 2] : [0, stops.length - 1]

  return (
    <div className="m-sheets-cf-section">
      <ChoiceGroup
        label={t('sheetsCfTypeColorScale')}
        layout="row"
        value={draft.colorScaleThreeStop ? '3' : '2'}
        onChange={(v) => onChange({ colorScaleThreeStop: v === '3' })}
        options={[
          { value: '2', label: t('sheetsCfTwoColor') },
          { value: '3', label: t('sheetsCfThreeColor') },
        ]}
      />
      <h3 className="m-sheets-tb-section-title">{t('sheetsCfPresetLabel')}</h3>
      <div className="m-sheets-cf-scale-presets">
        {CF_COLOR_SCALE_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="m-sheets-cf-scale-preset"
            aria-label={preset.id}
            onClick={() =>
              onChange({
                colorScaleThreeStop: preset.colors.length === 3,
                colorScaleStops:
                  preset.colors.length === 3
                    ? [
                        { type: CFValueType.min, value: '', color: preset.colors[0] },
                        { type: CFValueType.percentile, value: '50', color: preset.colors[1] },
                        { type: CFValueType.max, value: '', color: preset.colors[2] },
                      ]
                    : [
                        { type: CFValueType.min, value: '', color: preset.colors[0] },
                        { type: CFValueType.percentile, value: '50', color: '#FFEB84' },
                        { type: CFValueType.max, value: '', color: preset.colors[1] },
                      ],
              })
            }
          >
            <span
              className="m-sheets-cf-scale-strip"
              style={{ backgroundImage: `linear-gradient(to right, ${preset.colors.join(', ')})` }}
            />
          </button>
        ))}
      </div>
      {activeIndices.map((idx, pos) => {
        const stop = stops[idx]!
        const label =
          pos === 0
            ? t('sheetsCfMinValue')
            : pos === activeIndices.length - 1
              ? t('sheetsCfMaxValue')
              : t('sheetsCfMidValue')
        const autoType =
          pos === 0 ? CFValueType.min : pos === activeIndices.length - 1 ? CFValueType.max : null
        return (
          <div key={idx} className="m-sheets-cf-stop">
            <ThresholdRow
              label={label}
              autoType={autoType}
              threshold={stop}
              t={t}
              onChange={(next) => updateStop(idx, next)}
            />
            <div className="m-sheets-tb-swatches">
              {TOOLBAR_SWATCHES.slice(0, 10).map((swatch) => (
                <Swatch
                  key={`stop-${idx}-${swatch.hex}`}
                  label={swatch.name}
                  color={swatch.hex}
                  selected={stop.color.toUpperCase() === swatch.hex}
                  onSelect={() => updateStop(idx, { color: swatch.hex })}
                />
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function IconSetSection({
  draft,
  t,
  onChange,
}: {
  readonly draft: CfDraft
  readonly t: T
  readonly onChange: (patch: Partial<CfDraft>) => void
}) {
  const thresholds = draft.iconThresholds ?? defaultIconThresholds(draft.iconSetType)
  const ids = iconIdsForSet(draft.iconSetType, draft.iconSetReverse)

  const selectSet = (nextSet: IIconSetType) => {
    onChange({
      iconSetType: nextSet,
      iconThresholds: defaultIconThresholds(nextSet),
    })
  }

  const updateThreshold = (index: number, patch: Partial<(typeof thresholds)[number]>) => {
    const next = thresholds.map((th, i) => (i === index ? { ...th, ...patch } : th))
    onChange({ iconThresholds: next })
  }

  return (
    <div className="m-sheets-cf-section">
      <h3 className="m-sheets-tb-section-title">{t('sheetsCfIconSetLabel')}</h3>
      <div
        className="m-sheets-cf-iconset-grid"
        role="radiogroup"
        aria-label={t('sheetsCfIconSetLabel')}
      >
        {CF_ICON_SET_LIST.map((setName) => {
          const setIds = iconIdsForSet(setName, draft.iconSetReverse)
          const list = iconMap[setName] ?? []
          const selected = draft.iconSetType === setName
          return (
            <button
              key={setName}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={setName}
              className="m-sheets-cf-iconset-btn"
              onClick={() => selectSet(setName)}
              data-testid={`sheets-cf-iconset-${setName}`}
            >
              {setIds.map((id, i) => {
                const src = list[Number(id)]
                return src ? (
                  <img key={i} className="m-sheets-cf-icon-img" src={src} alt="" />
                ) : null
              })}
            </button>
          )
        })}
      </div>

      <div className="mobile-set-card">
        <SwitchRow
          title={t('sheetsCfReverseIcons')}
          checked={draft.iconSetReverse}
          onChange={(iconSetReverse) => onChange({ iconSetReverse })}
          testId="sheets-cf-reverse-icons"
        />
        <SwitchRow
          title={t('sheetsCfShowValue')}
          checked={draft.iconSetShowValue}
          onChange={(iconSetShowValue) => onChange({ iconSetShowValue })}
          testId="sheets-cf-icon-show-value"
        />
      </div>

      <h3 className="m-sheets-tb-section-title">{t('sheetsCfThresholds')}</h3>
      <div className="m-sheets-cf-thresholds">
        {thresholds.map((th, idx) => {
          const iconSrc = iconMap[draft.iconSetType]?.[Number(ids[idx])]
          return (
            <div key={idx} className="m-sheets-cf-icon-th-row">
              {iconSrc && <img className="m-sheets-cf-icon-img" src={iconSrc} alt="" />}
              <Button
                variant="secondary"
                onClick={() =>
                  updateThreshold(idx, {
                    operator:
                      th.operator === CFNumberOperator.greaterThanOrEqual
                        ? CFNumberOperator.greaterThan
                        : CFNumberOperator.greaterThanOrEqual,
                  })
                }
              >
                {th.operator === CFNumberOperator.greaterThanOrEqual ? '≥' : '>'}
              </Button>
              <input
                className="mobile-input"
                type={th.type === CFValueType.formula ? 'text' : 'number'}
                inputMode={th.type === CFValueType.formula ? 'text' : 'decimal'}
                value={th.value}
                onChange={(e) => updateThreshold(idx, { value: e.target.value })}
              />
              <select
                className="mobile-input m-sheets-cf-th-type"
                aria-label={t('sheetsCfThresholds')}
                value={th.type}
                onChange={(e) => updateThreshold(idx, { type: e.target.value as CFValueType })}
              >
                <option value={CFValueType.percent}>{t('sheetsCfThresholdPercent')}</option>
                <option value={CFValueType.num}>{t('sheetsCfThresholdNum')}</option>
                <option value={CFValueType.percentile}>{t('sheetsCfThresholdPercentile')}</option>
                <option value={CFValueType.formula}>{t('sheetsCfSubFormula')}</option>
              </select>
            </div>
          )
        })}
      </div>
    </div>
  )
}
