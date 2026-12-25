// Dedicated redaction work bar (design system principle 1: replaces the default
// 4-tool edit bar while redaction mode is active). Compact uses 2 stacked rows at
// the bottom; medium uses 1 row at the bottom; expanded/large docks at the top.
import type { Params } from '@genoffice/i18n'
import { Button, ChoiceGroup, FloatingFreeze, IconButton, iconPx } from '../../../../ds'
import type { MobileStringKey } from '../../../../i18n/strings'
import { IconRedactBox, IconRedactClose, IconRedactFind, IconRedactText } from './icons'
import type { RedactToolMode } from './redactModel'

export interface RedactBarProps {
  readonly mode: RedactToolMode
  readonly count: number
  readonly busy: boolean
  readonly t: (key: MobileStringKey, params?: Params) => string
  readonly onModeChange: (mode: RedactToolMode) => void
  readonly onClearAll: () => void
  readonly onApply: () => void
  readonly onClose: () => void
}

export function RedactBar({
  mode,
  count,
  busy,
  t,
  onModeChange,
  onClearAll,
  onApply,
  onClose,
}: RedactBarProps) {
  return (
    <>
      <FloatingFreeze active />
      <div
        className="m-pdf-redact-bar"
        role="region"
        aria-label={t('pdfRedactTitle')}
        data-testid="pdf-redact-bar"
      >
        <div className="m-pdf-redact-bar-modes">
          <ChoiceGroup<RedactToolMode>
            label={t('pdfRedactModeGroup')}
            layout="row"
            value={mode}
            onChange={onModeChange}
            testId="pdf-redact-mode-group"
            options={[
              {
                value: 'text',
                label: t('pdfRedactModeText'),
                icon: <IconRedactText size={iconPx('s')} />,
                testId: 'pdf-redact-mode-text',
              },
              {
                value: 'rect',
                label: t('pdfRedactModeRect'),
                icon: <IconRedactBox size={iconPx('s')} />,
                testId: 'pdf-redact-mode-rect',
              },
              {
                value: 'find',
                label: t('pdfRedactModeFind'),
                icon: <IconRedactFind size={iconPx('s')} />,
                testId: 'pdf-redact-mode-find',
              },
            ]}
          />
        </div>
        <div className="m-pdf-redact-bar-actions">
          <span className="m-pdf-redact-count" aria-live="polite" data-testid="pdf-redact-count">
            {count > 0 ? t('pdfRedactCount', { count }) : t('pdfRedactCountEmpty')}
          </span>
          <div className="m-pdf-redact-bar-btns">
            {count > 0 && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={onClearAll}
                data-testid="pdf-redact-clear-all"
              >
                {t('pdfRedactClearAll')}
              </Button>
            )}
            <Button
              variant="primary"
              disabled={count === 0 || busy}
              onClick={onApply}
              data-testid="pdf-redact-apply"
            >
              {t('pdfRedactApply')}
            </Button>
            <IconButton
              label={t('pdfRedactClose')}
              icon={<IconRedactClose size={iconPx('m')} />}
              disabled={busy}
              onClick={onClose}
              data-testid="pdf-redact-close"
            />
          </div>
        </div>
      </div>
    </>
  )
}
