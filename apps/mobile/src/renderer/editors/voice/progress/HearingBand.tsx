/** The band above the text: what writing down is at, and what the person can do about it. */
import { useEffect, useState, type ReactNode } from 'react'
import type { AppPlatform } from '@genoffice/mobile-bridge/home'
import type { HearingState } from '@genoffice/mobile-bridge/voice'
import { IconCheck } from '../../../components/MobileIcons'
import { Button, iconPx, LinearProgress } from '../../../ds'
import { useMobileLocale, type MobileStringKey } from '../../../i18n'
import type { NoteView } from '../document'
import { partOf, percentText, sizeText } from '../format'
import type { HearingFailure } from '../host/hearer'

const FAILED: Partial<Record<HearingFailure, MobileStringKey>> = {
  stopped: 'voiceStopped',
  died: 'voiceFailedDied',
  hot: 'voiceFailedHot',
  memory: 'voiceFailedMemory',
  time: 'voiceFailedTime',
  sound: 'voiceFailedSound',
  disk: 'voiceFailedDisk',
  'no-wifi': 'voiceModelsWaitWifi',
  'no-network': 'voiceFailedNetwork',
  model: 'voiceModelsNeeded',
}

function Band({ children }: { readonly children: ReactNode }) {
  return (
    <div className="voice-band" data-testid="voice-hearing">
      {children}
    </div>
  )
}

function Line({ text, action }: { readonly text: string; readonly action?: ReactNode }) {
  return (
    <Band>
      <div className="voice-band-row">
        <span className="voice-grow" role="status">
          {text}
        </span>
        {action}
      </div>
    </Band>
  )
}

/** Whether the band has anything to say. */
export const saysOfHearing = ({ hearing, note: { transcript } }: NoteView): boolean =>
  hearing.kind !== 'idle' || (transcript.state === 'done' && transcript.turns.length === 0)

export function HearingBand({
  view,
  engine,
  platform,
  onStop,
  onGoOn,
  onGetModels,
  onSendToPc,
}: {
  readonly view: NoteView
  readonly engine: HearingState
  readonly platform: AppPlatform
  readonly onStop: () => void
  readonly onGoOn: () => void
  readonly onGetModels: () => void
  readonly onSendToPc: () => void
}) {
  const { lang, t } = useMobileLocale()
  const { hearing, note } = view
  // It may take seconds until the engine has let go.
  const [stopping, setStopping] = useState(false)
  useEffect(() => setStopping(false), [hearing.kind])

  const stop = (
    <Button
      disabled={stopping}
      onClick={() => {
        setStopping(true)
        onStop()
      }}
      data-testid="voice-hearing-stop"
    >
      {t(stopping ? 'voiceStopping' : 'voiceStop')}
    </Button>
  )
  const goesOn =
    platform === 'ios'
      ? (['voiceStaysWhileFetchingIos', 'voiceStaysWhileHearingIos'] as const)
      : (['voiceStaysWhileFetchingAndroid', 'voiceStaysWhileHearingAndroid'] as const)
  const working = (text: string, part: number, stays: MobileStringKey, done?: ReactNode) => (
    <Band>
      <div className="voice-band-row">
        {done}
        <b className="voice-grow" role="status">
          {text} <span className="voice-num">{percentText(part, lang)}</span>
        </b>
        {stop}
      </div>
      <LinearProgress label={t('voiceHearingProgress')} value={part} />
      <p className="voice-caption">{t(stays)}</p>
    </Band>
  )

  switch (hearing.kind) {
    case 'idle': {
      const { state, turns } = note.transcript
      return state === 'done' && turns.length === 0 ? <Line text={t('voiceNoSpeech')} /> : null
    }
    case 'no-engine':
      return (
        <Line
          text={t('voiceNoEngine')}
          action={
            <Button onClick={onSendToPc} data-testid="voice-send-pc">
              {t('voiceSendToPc')}
            </Button>
          }
        />
      )
    case 'no-models':
      return (
        <Line
          text={t('voiceModelsNeeded')}
          action={
            <Button onClick={onGetModels} data-testid="voice-get-models">
              {t('voiceModelsGetLong')}
            </Button>
          }
        />
      )
    case 'waiting': {
      const { fetch } = engine
      if (fetch?.waiting) {
        const text = fetch.waiting === 'wifi' ? 'voiceModelsWaitWifi' : 'voiceModelsWaitNetwork'
        return <Line text={t(text)} action={stop} />
      }
      if (fetch) {
        const size = fetch.bytes > 0 ? ` (${sizeText(fetch.bytes, lang)})` : ''
        return working(
          `${t('voiceModelsGetting')}${size}`,
          partOf(fetch.have, fetch.bytes),
          goesOn[0],
        )
      }
      if (engine.resting) return <Line text={t('voiceResting')} action={stop} />
      return hearing.ahead > 0 ? (
        <Line text={t('voiceWaitingTurn', { count: hearing.ahead })} action={stop} />
      ) : (
        <Line text={t('voiceVoicesNow')} action={stop} />
      )
    }
    case 'hearing': {
      if (engine.resting) return <Line text={t('voiceResting')} action={stop} />
      const words = hearing.step === 'words'
      const now = words ? 'voiceWordsNow' : 'voiceVoicesNow'
      return working(
        t(hearing.again ? 'voiceWordsAgain' : now),
        partOf(hearing.atMs, note.manifest.durationMs),
        goesOn[1],
        words && (
          <span className="voice-done">
            <IconCheck size={iconPx('s')} />
            {t('voiceVoicesDone')}
          </span>
        ),
      )
    }
    case 'stopped':
    case 'failed': {
      const code = hearing.kind === 'failed' ? hearing.code : 'stopped'
      const isModel = code === 'model'
      const resumes = code === 'stopped' || code === 'died'
      return (
        <Line
          text={t(FAILED[code] ?? 'voiceFailedEngine')}
          action={
            <Button onClick={isModel ? onGetModels : onGoOn} data-testid="voice-hearing-go-on">
              {t(isModel ? 'voiceModelsGetLong' : resumes ? 'voiceGoOn' : 'voiceTryAgain')}
            </Button>
          }
        />
      )
    }
  }
}
