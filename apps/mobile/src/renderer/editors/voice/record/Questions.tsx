/**
 * The question after a long break. It stands in the page and takes the keyboard from nobody:
 * without an answer everything is kept.
 */
import { useState } from 'react'
import type { AppPlatform } from '@genoffice/mobile-bridge/home'
import type { RecorderRequest, RecorderStatus } from '@genoffice/mobile-bridge/voice'
import { formatNoteTime } from '@genoffice/voice-note'
import { Button } from '../../../ds'
import { HomeConfirmDialog } from '../../../home/actions/HomeConfirmDialog'
import { useMobileLocale } from '../../../i18n'
import { lengthText } from '../format'

export function Questions({
  status,
  fromMs,
  platform,
  order,
}: {
  readonly status: RecorderStatus
  /** where this recording begins in its note */
  readonly fromMs: number
  readonly platform: AppPlatform
  readonly order: (request: RecorderRequest) => void
}) {
  const { t } = useMobileLocale()
  const [discarding, setDiscarding] = useState<number | null>(null)
  const { confirmFromMs } = status
  if (confirmFromMs === null) return null

  const notice = status.notices.find((one) => one.type === 'ask-after-break')
  const length = lengthText(Math.max(0, status.durationMs - confirmFromMs), t)
  return (
    <section className="voice-ask" data-testid="voice-ask">
      <p role="alert">
        {t('voiceAskBreak', {
          time: formatNoteTime(fromMs + confirmFromMs),
          length: lengthText(notice?.lengthMs ?? 0, t),
        })}
      </p>
      <p className="voice-caption">{t('voiceSinceLength', { length })}</p>
      <div className="voice-ask-row">
        <Button onClick={() => order({ type: 'keep-recording', confirmFromMs })}>
          {t('voiceKeepRecording')}
        </Button>
        <Button variant="danger" onClick={() => setDiscarding(confirmFromMs)}>
          {t('voiceDiscardSince')}
        </Button>
      </div>
      {/* The question it was opened from may be another one by now. */}
      <HomeConfirmDialog
        open={discarding === confirmFromMs}
        title={t('voiceDiscardSinceTitle', { length })}
        message={t('voiceDiscardSinceText')}
        confirmLabel={t('voiceDiscardAndFinish')}
        cancelLabel={t('voiceBack')}
        danger
        platform={platform}
        onConfirm={() => {
          setDiscarding(null)
          order({ type: 'discard-and-finish', confirmFromMs })
        }}
        onCancel={() => setDiscarding(null)}
        testId="voice-discard-since"
      />
    </section>
  )
}
