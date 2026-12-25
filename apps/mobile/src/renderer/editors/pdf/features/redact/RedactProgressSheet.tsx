// Modal progress sheet shown while permanent redaction runs in the PDFium worker
// and saves the redacted copy. Pressing Stop terminates the worker immediately.
import type { Params } from '@genoffice/i18n'
import { Sheet } from '../../../../components/Sheet'
import { Button, LinearProgress, StickyActions } from '../../../../ds'
import type { MobileStringKey } from '../../../../i18n/strings'
import type { PdfRedactionStage } from '../../edit/types'

const STAGE_KEY: Readonly<Record<PdfRedactionStage, MobileStringKey>> = {
  checking: 'pdfRedactStageChecking',
  applying: 'pdfRedactStageApplying',
  saving: 'pdfRedactStageSaving',
}

export interface RedactProgressSheetProps {
  readonly stage: PdfRedactionStage | null
  readonly t: (key: MobileStringKey, params?: Params) => string
  readonly onStop: () => void
}

const noop = () => {}

export function RedactProgressSheet({ stage, t, onStop }: RedactProgressSheetProps) {
  const open = stage !== null
  const canStop = stage !== null && stage !== 'saving'
  const label = stage ? t(STAGE_KEY[stage]) : ''
  return (
    <Sheet
      open={open}
      title={t('pdfRedactProgressTitle')}
      closeLabel={t('pdfRedactFindStop')}
      onClose={canStop ? onStop : noop}
      initialDetent="auto"
      testId="pdf-redact-progress-sheet"
    >
      <div className="m-pdf-redact-sheet-body">
        <LinearProgress label={label} />
        <p
          className="m-pdf-redact-progress-text"
          role="status"
          aria-live="polite"
          data-testid="pdf-redact-progress-stage"
        >
          {label}
        </p>
        {canStop && (
          <StickyActions>
            <Button
              variant="secondary"
              wide
              onClick={onStop}
              data-testid="pdf-redact-progress-stop"
            >
              {t('pdfRedactFindStop')}
            </Button>
          </StickyActions>
        )}
      </div>
    </Sheet>
  )
}
