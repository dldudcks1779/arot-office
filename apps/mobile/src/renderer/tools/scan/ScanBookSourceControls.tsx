/**
 * Per-source book & layout settings controls rendered inside `ScanPageEditor` (spec sections
 * 3, 6.2, 6.3, 11).
 *
 * Lets the user switch a source between Document and Book processing, toggle Single vs Two-page
 * spread layout (plus spread reading order and split-line dragging), and enable/disable finger
 * removal for Book sources.
 */
import type {
  ScanDraftSource,
  ScanPageLayout,
  ScanSourceKind,
  ScanSourceSettings,
  ScanSpreadOrder,
} from '@genoffice/mobile-bridge/scan'
import { ScanSplitLineIcon } from '../../components/icons/scanBook'
import { Button, ChoiceGroup, SwitchRow, iconPx, type ChoiceOption } from '../../ds'
import { useMobileLocale } from '../../i18n'
import './scan-book.css'

export interface ScanBookSourceControlsProps {
  readonly source: ScanDraftSource
  readonly busy: boolean
  readonly onUpdateSource: (settings: ScanSourceSettings) => Promise<void>
  readonly onOpenSplitLine: () => void
}

export function ScanBookSourceControls({
  source,
  busy,
  onUpdateSource,
  onOpenSplitLine,
}: ScanBookSourceControlsProps) {
  const { t } = useMobileLocale()
  const { settings } = source

  const kindOptions: readonly ChoiceOption<ScanSourceKind>[] = [
    {
      value: 'document',
      label: t('scanBookKindDocument'),
      disabled: busy,
      testId: 'scan-book-kind-document',
    },
    {
      value: 'book',
      label: t('scanBookKindBook'),
      disabled: busy,
      testId: 'scan-book-kind-book',
    },
  ]

  const layoutOptions: readonly ChoiceOption<ScanPageLayout>[] = [
    {
      value: 'single',
      label: t('scanBookLayoutSingle'),
      disabled: busy,
      testId: 'scan-book-layout-single',
    },
    {
      value: 'spread',
      label: t('scanBookLayoutSpread'),
      disabled: busy,
      testId: 'scan-book-layout-spread',
    },
  ]

  const orderOptions: readonly ChoiceOption<ScanSpreadOrder>[] = [
    {
      value: 'left-first',
      label: t('scanBookOrderLeftFirst'),
      disabled: busy,
      testId: 'scan-book-order-left-first',
    },
    {
      value: 'right-first',
      label: t('scanBookOrderRightFirst'),
      disabled: busy,
      testId: 'scan-book-order-right-first',
    },
  ]

  const handleKindChange = (kind: ScanSourceKind) => {
    if (busy || kind === settings.kind) return
    void onUpdateSource({
      ...settings,
      kind,
      // Book mode enables finger removal by default (spec 5.2); document mode disables it
      // so unchanged document sources remain eligible for engine passthrough (spec 2-6).
      finger: kind === 'book',
    })
  }

  const handleLayoutChange = (layout: ScanPageLayout) => {
    if (busy || layout === settings.layout) return
    void onUpdateSource({
      ...settings,
      layout,
      split: layout === 'single' ? null : (settings.split ?? null),
    })
  }

  const handleOrderChange = (order: ScanSpreadOrder) => {
    if (busy || order === settings.order) return
    void onUpdateSource({ ...settings, order })
  }

  const handleFingerChange = (finger: boolean) => {
    if (busy) return
    void onUpdateSource({ ...settings, finger })
  }

  return (
    <div className="scan-book-controls" data-testid="scan-book-source-controls">
      <div className="scan-book-field">
        <span className="scan-book-field-label">{t('scanBookKindLabel')}</span>
        <ChoiceGroup
          label={t('scanBookKindLabel')}
          options={kindOptions}
          value={settings.kind}
          onChange={handleKindChange}
          layout="grid"
          tiles="normal"
          activation="manual"
          testId="scan-book-kind-group"
        />
      </div>

      <div className="scan-book-field">
        <span className="scan-book-field-label">{t('scanBookLayoutLabel')}</span>
        <ChoiceGroup
          label={t('scanBookLayoutLabel')}
          options={layoutOptions}
          value={settings.layout}
          onChange={handleLayoutChange}
          layout="grid"
          tiles="normal"
          activation="manual"
          testId="scan-book-layout-group"
        />
      </div>

      {settings.layout === 'spread' && (
        <>
          <div className="scan-book-field">
            <span className="scan-book-field-label">{t('scanBookOrderLabel')}</span>
            <ChoiceGroup
              label={t('scanBookOrderLabel')}
              options={orderOptions}
              value={settings.order}
              onChange={handleOrderChange}
              layout="grid"
              tiles="normal"
              activation="manual"
              testId="scan-book-order-group"
            />
          </div>

          <div className="scan-book-split-row">
            <span className="scan-book-field-label">{t('scanBookSplitLabel')}</span>
            <Button
              variant="secondary"
              icon={<ScanSplitLineIcon size={iconPx('s')} />}
              disabled={busy}
              onClick={onOpenSplitLine}
              data-testid="scan-book-open-split"
            >
              {t('scanBookSplitAdjust')}
            </Button>
          </div>
        </>
      )}

      {settings.kind === 'book' && (
        <div className="mobile-set-card">
          <SwitchRow
            title={t('scanBookFingerTitle')}
            hint={t('scanBookFingerHint')}
            checked={settings.finger}
            disabled={busy}
            onChange={handleFingerChange}
            testId="scan-book-finger-switch"
          />
        </div>
      )}
    </div>
  )
}
