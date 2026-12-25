import { Button } from '../ds'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import {
  MOBILE_AI_REPORT_REASONS,
  type MobileAiReport,
  type MobileAiReportReason,
} from '@genoffice/mobile-bridge/ai-bridge'
import { Sheet } from '../components/Sheet'
import { useMobileLocale, type MobileStringKey } from '../i18n'
import './AiReportSheet.css'

const REASON_LABELS: Record<MobileAiReportReason, MobileStringKey> = {
  offensive: 'aiReportOffensive',
  harmful: 'aiReportHarmful',
  sexual: 'aiReportSexual',
  other: 'aiReportOther',
}

export interface AiReportSheetProps {
  readonly answer: string
  readonly appVersion: string
  readonly os: string
  readonly model: string
  /** Sends the report; rejects when it did not arrive. */
  readonly onSend: (report: MobileAiReport) => Promise<void>
  readonly onClose: () => void
}

/**
 * Reports one AI answer without leaving the app. Nothing is sent before [Send],
 * and the list shows everything that goes; the answer itself goes only when its
 * box is ticked (off by default).
 */
export function AiReportSheet({
  answer,
  appVersion,
  os,
  model,
  onSend,
  onClose,
}: AiReportSheetProps) {
  const { t } = useMobileLocale()
  const [reason, setReason] = useState<MobileAiReportReason>('offensive')
  const [attach, setAttach] = useState(false)
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')

  const send = async () => {
    setState('sending')
    try {
      await onSend({ reason, appVersion, os, model, ...(attach ? { answer } : {}) })
      setState('sent')
    } catch {
      setState('failed')
    }
  }

  const sheet = (
    <Sheet
      open
      title={t('aiReportTitle')}
      closeLabel={t('cancel')}
      onClose={onClose}
      initialDetent="large"
      testId="ai-report-sheet"
    >
      {state === 'sent' ? (
        <div className="ai-report">
          <p className="ai-report-text" role="status" data-testid="ai-report-sent">
            {t('aiReportSent')}
          </p>
        </div>
      ) : (
        <div className="ai-report">
          <p className="ai-report-text">{t('aiReportIntro')}</p>
          <div role="radiogroup" aria-label={t('aiReportTitle')}>
            {MOBILE_AI_REPORT_REASONS.map((value) => (
              <label key={value} className="ai-report-row">
                <input
                  type="radio"
                  aria-label={t(REASON_LABELS[value])}
                  name="ai-report-reason"
                  checked={reason === value}
                  onChange={() => setReason(value)}
                  data-testid={`ai-report-reason-${value}`}
                />
                <span>{t(REASON_LABELS[value])}</span>
              </label>
            ))}
          </div>
          <label className="ai-report-row">
            <input
              type="checkbox"
              aria-label={t('aiReportAttach')}
              checked={attach}
              onChange={(e) => setAttach(e.target.checked)}
              data-testid="ai-report-attach"
            />
            <span>{t('aiReportAttach')}</span>
          </label>
          <div className="ai-report-sends" data-testid="ai-report-sends">
            <strong>{t('aiReportSends')}</strong>
            <ul>
              <li>{t(REASON_LABELS[reason])}</li>
              {[appVersion, os, model].filter(Boolean).map((line) => (
                <li key={line} dir="ltr">
                  {line}
                </li>
              ))}
              {attach && (
                <li className="ai-report-answer" dir="auto">
                  {answer}
                </li>
              )}
            </ul>
          </div>
          {state === 'failed' && (
            <p className="ai-set-reason" role="alert" data-testid="ai-report-failed">
              {t('aiReportFailed')}
            </p>
          )}
          <div className="ai-report-actions">
            <Button variant="secondary" onClick={onClose} data-testid="ai-report-cancel">
              {t('cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={state === 'sending'}
              onClick={() => void send()}
              data-testid="ai-report-send"
            >
              {t('aiReportSend')}
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  )
  return typeof document === 'undefined' ? sheet : createPortal(sheet, document.body)
}
