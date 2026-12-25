import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { AppPlatform } from '@genoffice/mobile-bridge/home'
import type {
  RecorderNotice,
  RecorderRequest,
  RecorderStatus,
} from '@genoffice/mobile-bridge/voice'
import { formatNoteTime, type NoteItem } from '@genoffice/voice-note'
import { watchComposing } from '../../../../../../voice/src/renderer/editor/composing'
import { NotePad, type PadParts } from '../../../../../../voice/src/renderer/record/NotePad'
import type { PadDesk } from '../../../../../../voice/src/renderer/record/pad'
import {
  IconVoiceFlag,
  IconVoiceMic,
  IconVoicePause,
  IconVoiceStop,
  IconVoiceTrash,
} from '../../../components/icons/voice'
import { Button, IconButton, iconPx } from '../../../ds'
import { useMobileLocale, type MobileStringKey } from '../../../i18n'
import { whyNotRecording } from '../document'
import type { Say } from '../format'
import type { RecordingDesk } from '../host/recorder'
import type { VoiceService } from '../host/service'
import { VoiceFrame } from '../VoiceFrame'
import { OtherMicrophones } from './OtherMicrophones'
import { Questions } from './Questions'
import { Wave } from './Wave'

const NO_ITEMS: readonly NoteItem[] = []

/** Every letter is kept at once: Back, or [Finish] in the notification, takes this page away. */
const padDesk = (desk: RecordingDesk): PadDesk => ({
  add: ({ id, kind, text, atMs }, after) => desk.addItem(kind, text, { atMs, id, after }),
  edit: (id, text) => desk.editItem(id, text),
  remove: (id) => desk.removeItem(id),
})
/** The desk has them at once, and tries the disk again by itself. */
const noTrouble = () => {}
/** The keyboard stays where somebody writes. */
const leaveCaret = (event: { preventDefault(): void }) => event.preventDefault()

const padParts = (t: Say): PadParts => ({
  write: t('voiceWriteMemo'),
  edit: (time) => t('voiceEditMemo', { time }),
  hint: t('voiceMemoHint'),
  mark: t('voiceMark'),
  markIcon: <IconVoiceFlag size={iconPx('s')} />,
  remove: (time, onRemove) => (
    <IconButton
      label={t('voiceRemoveMemo', { time })}
      icon={<IconVoiceTrash size={iconPx('m')} />}
      onMouseDown={leaveCaret}
      onClick={onRemove}
    />
  ),
})

/** Sound is being kept right now. Nobody may take anything else for that. */
export const isRecording = (status: RecorderStatus | null): boolean =>
  status?.state === 'recording' && status.openGap === null && !status.saving

/** What the recording is doing, in a few words. */
export function stateText(status: RecorderStatus | null): MobileStringKey {
  if (!status) return 'voiceStarting'
  if (status.saving || status.state === 'finished') return 'voiceFinishing'
  switch (status.state) {
    case 'recording':
      return isRecording(status) ? 'voiceRecording' : 'voiceWaitingMicrophone'
    case 'paused':
      return 'voicePaused'
    case 'asking':
    case 'waiting-user':
      return 'voiceWaitingYou'
    default:
      return 'voiceWaitingMicrophone'
  }
}

export const NOTICES: Record<
  Exclude<RecorderNotice['type'], 'ask-after-break'>,
  MobileStringKey
> = {
  switched: 'voiceNoticeSwitched',
  'not-recording': 'voiceNoticeNotRecording',
  'no-microphone': 'voiceNoticeNoMicrophone',
  'microphone-not-allowed': 'voiceNoticeNotAllowed',
  'open-app': 'voiceNoticeOpenApp',
  'no-sound': 'voiceNoticeNoSound',
  'no-speech': 'voiceNoticeNoSpeech',
  'paused-long': 'voiceNoticePausedLong',
  'disk-low': 'voiceNoticeDiskLow',
  'cannot-write': 'voiceNoticeCannotWrite',
}

export function RecordScreen({
  service,
  platform,
  onBack,
}: {
  readonly service: VoiceService
  readonly platform: AppPlatform
  readonly onBack: () => void
}) {
  const { lang, t } = useMobileLocale()
  const { desk, bridge } = service
  const { live, recorder } = useSyncExternalStore(desk.subscribe, desk.getView, desk.getView)
  const broken = live === null ? (recorder?.interrupted ?? null) : null
  const [failure, setFailure] = useState<MobileStringKey | null>(null)
  const [finishing, setFinishing] = useState(false)
  useEffect(() => desk.watch(), [desk])
  useEffect(watchComposing, [])
  const lines = useMemo(() => padDesk(desk), [desk])
  const nowMs = useCallback(() => desk.view.live?.status?.durationMs ?? 0, [desk])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `t` is a new function each time
  const parts = useMemo(() => padParts(t), [lang])

  const status = live?.status ?? null
  const fromMs = live?.appendFromMs ?? 0
  const state = finishing
    ? 'voiceFinishing'
    : broken !== null
      ? 'voiceBrokeOffTitle'
      : stateText(status)
  // It stands still until the person says so; a lost microphone is waited for by itself.
  const stands = status?.state === 'paused' || status?.state === 'waiting-user'
  const busy = state === 'voiceFinishing' || status === null

  const order = async (request: RecorderRequest, said: MobileStringKey = 'voiceCommandFailed') => {
    setFailure(null)
    try {
      await desk.send(request)
      return true
    } catch {
      setFailure(said)
      return false
    }
  }
  const mark = () => desk.addItem('mark', '')
  const resumeBroken = async () => {
    setFailure(null)
    await desk.resume(broken!).catch((error) => setFailure(whyNotRecording(error)))
  }
  const finish = async () => {
    setFinishing(true)
    if (broken !== null) {
      await desk.finishBroken(broken).catch(() => setFailure('voiceFinishFailed'))
      return setFinishing(false)
    }
    // When it worked, the note takes the place of this screen.
    if (!(await order({ type: 'finish' }, 'voiceFinishFailed'))) setFinishing(false)
  }

  return (
    <VoiceFrame
      title={formatNoteTime(fromMs + (status?.durationMs ?? 0))}
      state={t(state)}
      live={state === 'voiceRecording'}
      beside={
        <Wave at={status?.durationMs ?? 0} level={status?.level ?? 0} live={isRecording(status)} />
      }
      onBack={onBack}
      foot={
        <>
          <Button
            className="voice-foot-side"
            icon={<IconVoiceFlag size={iconPx('m')} />}
            aria-label={t('voiceAddMark')}
            disabled={busy}
            onMouseDown={leaveCaret}
            onClick={mark}
            data-testid="voice-mark"
          >
            {t('voiceMark')}
          </Button>
          <Button
            className="voice-foot-side"
            icon={
              stands ? <IconVoiceMic size={iconPx('m')} /> : <IconVoicePause size={iconPx('m')} />
            }
            disabled={busy}
            onClick={() => void order({ type: stands ? 'resume' : 'pause' })}
            data-testid="voice-pause"
          >
            {t(stands ? 'voiceResume' : 'voicePause')}
          </Button>
          <Button
            className="voice-foot-main"
            variant="primary"
            icon={<IconVoiceStop size={iconPx('m')} />}
            disabled={status === null && broken === null}
            busy={state === 'voiceFinishing'}
            busyLabel={t('voiceFinishing')}
            onClick={() => void finish()}
            data-testid="voice-finish"
          >
            {t('voiceFinish')}
          </Button>
        </>
      }
    >
      {(status?.microphone || fromMs > 0) && (
        <div className="voice-group">
          {status?.microphone && <p className="voice-caption">{status.microphone.name}</p>}
          {status && !isRecording(status) && !busy && (
            <p className="voice-not-now">{t('voiceNotNow')}</p>
          )}
          {fromMs > 0 && (
            <p className="voice-caption">
              {t('voiceGoesOnFrom', { time: formatNoteTime(fromMs) })}
            </p>
          )}
        </div>
      )}
      {failure && (
        <p className="voice-say voice-danger" role="alert">
          {t(failure)}
        </p>
      )}
      {broken !== null && (
        <div className="voice-say" role="alert" data-testid="voice-broke-off">
          <p>{t('voiceBrokeOffText')}</p>
          <Button disabled={finishing} onClick={() => void resumeBroken()}>
            {t('voiceResumeRecording')}
          </Button>
        </div>
      )}
      {status && !busy && (
        <Questions
          status={status}
          fromMs={fromMs}
          platform={platform}
          order={(request) => void order(request)}
        />
      )}
      {status?.notices.map((notice) =>
        notice.type === 'ask-after-break' ? null : (
          <div key={notice.type} className="voice-say" role="status">
            <p>
              {t(
                NOTICES[notice.type],
                notice.type === 'switched' ? { name: notice.device.name } : undefined,
              )}
            </p>
            {notice.type === 'microphone-not-allowed' && (
              <Button onClick={() => void bridge.openSettings().catch(() => {})}>
                {t('voiceOpenSettings')}
              </Button>
            )}
            {notice.type === 'no-sound' && (
              <OtherMicrophones
                status={status}
                onPick={(device) => void order({ type: 'pick', device })}
              />
            )}
          </div>
        ),
      )}
      <section className="voice-pad" aria-labelledby="voice-notes">
        <h2 id="voice-notes" className="voice-label">
          {t('voiceNotes')}
        </h2>
        <NotePad
          items={live?.items ?? NO_ITEMS}
          fromMs={fromMs}
          desk={lines}
          nowMs={nowMs}
          parts={parts}
          onFailed={noTrouble}
        />
        {isRecording(status) && live?.items.length === 0 && (
          <p className="voice-caption">
            {t(platform === 'ios' ? 'voiceStaysIos' : 'voiceStaysAndroid')}
          </p>
        )}
      </section>
    </VoiceFrame>
  )
}
