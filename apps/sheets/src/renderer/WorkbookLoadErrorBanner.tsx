import type { CSSProperties } from 'react'
import { useI18n } from './i18n/locale'

export interface WorkbookLoadErrorBannerProps {
  /** Optional diagnostic detail shown below the localized message. */
  reason?: string | null
  /** Triggered when the user clicks the Retry button. */
  onRetry: () => void
  /** Disables the Retry button while a retry attempt is in flight. */
  retrying?: boolean
}

const bannerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '12px',
  padding: '12px 16px',
  margin: '12px 16px',
  borderRadius: 'var(--radius-8)',
  border: '1px solid var(--danger-border)',
  backgroundColor: 'var(--danger-bg)',
  color: 'var(--text-primary)',
  fontFamily: 'var(--font-ui)',
  boxShadow: 'var(--shadow-sm)',
}

const contentStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
  minWidth: 0,
}

const titleStyle: CSSProperties = {
  margin: 0,
  fontSize: '14px',
  fontWeight: 600,
  lineHeight: 1.4,
  color: 'var(--danger)',
}

const bodyStyle: CSSProperties = {
  margin: 0,
  fontSize: '13px',
  lineHeight: 1.45,
  color: 'var(--text-primary)',
}

const reasonStyle: CSSProperties = {
  margin: 0,
  fontSize: '12px',
  lineHeight: 1.4,
  color: 'var(--text-secondary)',
  wordBreak: 'break-word',
}

const retryButtonStyle: CSSProperties = {
  flexShrink: 0,
  padding: '6px 14px',
  borderRadius: 'var(--radius-6)',
  border: '1px solid var(--border-strong)',
  backgroundColor: 'var(--color-btn-primary)',
  color: 'var(--color-btn-primary-text)',
  fontSize: '13px',
  fontWeight: 500,
  lineHeight: 1.3,
  cursor: 'pointer',
}

const retryButtonDisabledStyle: CSSProperties = {
  ...retryButtonStyle,
  backgroundColor: 'var(--ai-btn-disabled-bg)',
  color: 'var(--ai-btn-disabled-ink)',
  borderColor: 'var(--border)',
  cursor: 'not-allowed',
}

/**
 * Shown when creating or loading a file-backed workbook fails so editing stays
 * paused instead of silently falling back to an unsaved in-memory demo grid.
 */
export function WorkbookLoadErrorBanner({
  reason,
  onRetry,
  retrying = false,
}: WorkbookLoadErrorBannerProps) {
  const { t } = useI18n()
  const detail = reason?.trim() || ''

  return (
    <div
      className="workbook-load-error-banner"
      role="alert"
      aria-live="assertive"
      style={bannerStyle}
    >
      <div style={contentStyle}>
        <p style={titleStyle}>{t('appWorkbookLoadFailedTitle')}</p>
        <p style={bodyStyle}>{t('appWorkbookLoadFailedBody')}</p>
        {detail ? (
          <p data-testid="workbook-load-error-reason" style={reasonStyle}>
            {detail}
          </p>
        ) : null}
      </div>
      <button
        type="button"
        disabled={retrying}
        onClick={onRetry}
        style={retrying ? retryButtonDisabledStyle : retryButtonStyle}
      >
        {t('appWorkbookLoadRetry')}
      </button>
    </div>
  )
}
