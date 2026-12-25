/**
 * The running step (spec 5.3, running): a bar that counts when the tool reports
 * its progress and moves on its own otherwise, and [Stop]. Back while this
 * is up asks first; the flow owns that layer.
 */
import { Button, LinearProgress, StickyActions } from '../../ds'
import { useMobileLocale } from '../../i18n'

export interface RunningStepProps {
  /** what is being done: a tool run or the blank-page search */
  readonly finding: boolean
  readonly progress: { readonly done: number; readonly total: number } | null
  onStop(): void
}

export function RunningStep({ finding, progress, onStop }: RunningStepProps) {
  const { t } = useMobileLocale()
  const counted = progress !== null && progress.total > 0
  const label = counted
    ? t(finding ? 'pdfToolsFindingBlank' : 'pdfToolsWorkingProgress', {
        done: progress.done,
        total: progress.total,
      })
    : t('pdfToolsRunning')

  return (
    <div className="pdf-tools-running" data-testid="pdf-tools-running">
      <p className="pdf-tools-running-label" aria-live="polite">
        {label}
      </p>
      <LinearProgress
        label={label}
        {...(counted ? { value: progress.done / progress.total } : {})}
      />
      <StickyActions>
        <Button variant="secondary" onClick={onStop}>
          {t('pdfToolsStop')}
        </Button>
      </StickyActions>
    </div>
  )
}
