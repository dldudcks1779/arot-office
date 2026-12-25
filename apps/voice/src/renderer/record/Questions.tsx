/**
 * The two questions after a long break. They stand in the page and take the
 * keyboard from nobody: without an answer everything is kept.
 */
import { useState, type ReactElement } from 'react'
import type { RecordingStatus } from '@genoffice/voice-recorder'
import type { RecordingCommand } from '../../shared/ipc'
import { noticeMessage } from '../../shared/notices'
import { Button, Dialog } from '../components/controls'
import { lengthText } from '../format'
import { useI18n } from '../i18n/locale'

export function Questions({
  status,
  finishing,
  onFinish,
  order,
}: {
  status: RecordingStatus
  finishing: boolean
  onFinish(): void
  order(command: RecordingCommand): void
}): ReactElement | null {
  const { t } = useI18n()
  const [discarding, setDiscarding] = useState<number | null>(null)
  const { confirmFromMs } = status

  if (status.state === 'asking') {
    return (
      <section className="vn-ask" role="alert">
        <h2>{t('noticeAskSleep')}</h2>
        <p>{t('noticeAskSleepBody')}</p>
        <div className="vn-row">
          <Button icon="mic" disabled={finishing} onClick={() => order({ type: 'resume' })}>
            {t('resume')}
          </Button>
          <Button disabled={finishing} onClick={onFinish}>
            {t('finishHere')}
          </Button>
        </div>
      </section>
    )
  }
  if (confirmFromMs === null) return null

  const notice = status.notices.find((one) => one.type === 'ask-after-break')
  const length = lengthText(Math.max(0, status.durationMs - confirmFromMs), t)
  return (
    <section className="vn-ask">
      <div role="alert">
        <h2>{notice ? noticeMessage(notice, t).title : t('noticeAskBreakBody')}</h2>
        {notice && <p>{t('noticeAskBreakBody')}</p>}
      </div>
      <p>{t('sinceLength', { length })}</p>
      <div className="vn-row">
        <Button onClick={() => order({ type: 'keep-recording', confirmFromMs })}>
          {t('keepRecording')}
        </Button>
        <Button kind="danger" onClick={() => setDiscarding(confirmFromMs)}>
          {t('discardSince')}
        </Button>
      </div>
      {/* The question it was opened from may be another one by now. */}
      {discarding === confirmFromMs && (
        <Dialog
          title={t('discardSinceTitle', { length })}
          onClose={() => setDiscarding(null)}
          buttons={
            <>
              <Button first onClick={() => setDiscarding(null)}>
                {t('back')}
              </Button>
              <Button
                kind="danger"
                onClick={() => {
                  setDiscarding(null)
                  order({ type: 'discard-and-finish', confirmFromMs })
                }}
              >
                {t('discardAndFinish')}
              </Button>
            </>
          }
        >
          <p>{t('discardSinceDetail')}</p>
        </Dialog>
      )}
    </section>
  )
}
