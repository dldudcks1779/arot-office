import { useEffect, useState, type ReactElement } from 'react'
import { Dropdown } from '@genoffice/ui'
import type { ModelsState, OpenSoundResult, StartResult } from '../../shared/ipc'
import { Button } from '../components/controls'
import { languageName, percentText } from '../format'
import { useI18n, type StringKey } from '../i18n/locale'
import { LanguageChoice } from './LanguageChoice'
import { useMeter, type Meter } from './use-meter'
import { MICROPHONE_KEY, WHY_NOT, WHY_NOT_OPENED } from './why-not'

const LANGUAGE_KEY = 'voice.language'
const SYSTEM = ''
const BARS = 24

/** Loudness is heard in steps of equal ratio: 24 bars for 48 decibels. */
export const barsOf = (level: number): number =>
  level <= 0 ? 0 : Math.max(0, Math.min(BARS, Math.round(BARS + 10 * Math.log10(level))))

export interface OpenedSound {
  /** A part of the file could not be read. */
  damaged: boolean
}

function soundText(meter: Meter): StringKey {
  if (meter.trouble === 'not-allowed') return 'microphoneNotAllowed'
  if (meter.trouble === 'recording') return 'microphoneRecording'
  if (meter.trouble) return meter.microphones.length === 0 ? 'microphoneNone' : 'microphoneFailed'
  if (!meter.opened) return 'microphoneOpening'
  return meter.heard ? 'soundComes' : 'soundQuiet'
}

function Opening({ part }: { part: number | null }): ReactElement {
  const { lang, t } = useI18n()
  return (
    <div className="vn-group">
      <b>
        {t('openingSound')}{' '}
        {part !== null && <span className="vn-num">{percentText(part, lang)}</span>}
      </b>
      <div className="vn-row">
        {/* Without a value it only says that something goes on. */}
        <progress max={1} value={part ?? undefined} aria-label={t('openingSound')} />
        <Button onClick={() => window.voiceApi.cancelOpenSound()}>{t('cancel')}</Button>
      </div>
      <p className="vn-cap">{t('openingLong')}</p>
    </div>
  )
}

export function StartScreen({
  nothingRecorded,
  onOpened,
}: {
  nothingRecorded: boolean
  /** An audio file became a note, which is shown next. */
  onOpened(sound: OpenedSound): void
}): ReactElement {
  const { t } = useI18n()
  const [opening, setOpening] = useState<'picking' | { part: number | null } | null>(null)
  const [failure, setFailure] = useState<StringKey | null>(null)
  useEffect(
    () => window.voiceApi.onOpeningSound((part) => setOpening((now) => now && { part })),
    [],
  )
  const openSound = async (language: string) => {
    setOpening('picking')
    setFailure(null)
    const result = await window.voiceApi
      .openSound({ language })
      .catch((): OpenSoundResult => ({ ok: false, why: 'failed' }))
    if (result.ok) return onOpened({ damaged: result.damaged })
    setOpening(null)
    if (result.why !== 'canceled') setFailure(WHY_NOT_OPENED[result.why])
  }
  return (
    <main className="vn-mid">
      <div className="vn-start">
        <div className="vn-group">
          <h1>{t('startTitle')}</h1>
          <p className="vn-lead">
            {t('startStays')}
            <br />
            {t('startFits')}
          </p>
        </div>
        {opening === null || opening === 'picking' ? (
          <Choices
            nothingRecorded={nothingRecorded}
            picking={opening !== null}
            failure={failure}
            onFailure={setFailure}
            onOpenSound={(language) => void openSound(language)}
          />
        ) : (
          // The microphone is closed meanwhile.
          <Opening part={opening.part} />
        )}
      </div>
    </main>
  )
}

function Choices({
  nothingRecorded,
  picking,
  failure,
  onFailure,
  onOpenSound,
}: {
  nothingRecorded: boolean
  /** The person is asked for an audio file. */
  picking: boolean
  failure: StringKey | null
  onFailure(failure: StringKey | null): void
  onOpenSound(language: string): void
}): ReactElement {
  const { lang, t } = useI18n()
  const [microphone, setMicrophone] = useState(() => localStorage.getItem(MICROPHONE_KEY) ?? SYSTEM)
  const [language, setLanguage] = useState(() => localStorage.getItem(LANGUAGE_KEY) ?? 'auto')
  const [engine, setEngine] = useState<ModelsState | null>(null)
  const [starting, setStarting] = useState(false)
  const meter = useMeter(microphone || null)
  useEffect(() => {
    window.voiceApi.models().then(setEngine, () => {})
  }, [])

  const pick = (key: string, value: string, set: (value: string) => void) => {
    localStorage.setItem(key, value)
    set(value)
  }
  const start = async () => {
    setStarting(true)
    onFailure(null)
    const result = await window.voiceApi
      .record({ microphone: microphone || null, language })
      .catch((): StartResult => ({ ok: false, why: 'failed' }))
    // When it worked, the screen of the recording takes the place of this one.
    if (result.ok && !result.already) return
    setStarting(false)
    if (result.ok) return
    onFailure(WHY_NOT[result.why])
    // The microphone was given up for the recording.
    meter.again()
  }

  const systemName =
    microphone === SYSTEM && meter.opened
      ? t('systemMicrophoneNow', { name: meter.opened.name })
      : t('systemMicrophone')
  const known = meter.microphones.some(({ id }) => id === microphone)
  const bars = barsOf(meter.level)
  const languages = engine?.languages ?? []
  const uiLanguage = lang.split('-')[0]!
  const { power } = meter

  return (
    <>
      {nothingRecorded && (
        <p className="vn-say" role="status">
          {t('nothingRecorded')}
        </p>
      )}
      <div className="vn-group">
        <span className="vn-label">{t('microphone')}</span>
        <Dropdown
          value={known ? microphone : SYSTEM}
          ariaLabel={t('microphone')}
          options={[
            { value: SYSTEM, label: systemName },
            ...meter.microphones.map(({ id, name }) => ({ value: id, label: name })),
          ]}
          onPick={(value) => pick(MICROPHONE_KEY, value, setMicrophone)}
        />
        <div
          className="vn-meter"
          role="meter"
          aria-label={t('level')}
          aria-valuemin={0}
          aria-valuemax={BARS}
          aria-valuenow={bars}
        >
          {Array.from({ length: BARS }, (_, i) => (
            <i key={i} className={i < bars ? 'on' : undefined} />
          ))}
        </div>
        <p className="vn-cap" role="status">
          {t(soundText(meter))}
        </p>
        {meter.trouble && meter.trouble !== 'recording' && (
          <div className="vn-row">
            {meter.trouble === 'not-allowed' && (
              <Button onClick={() => window.voiceApi.openMicrophoneSettings()}>
                {t('openSettings')}
              </Button>
            )}
            <Button onClick={meter.again}>{t('tryAgain')}</Button>
          </div>
        )}
      </div>
      <div className="vn-group">
        <LanguageChoice
          value={language}
          languages={languages}
          onPick={(value) => pick(LANGUAGE_KEY, value, setLanguage)}
        />
        {engine && !engine.available && <p className="vn-cap">{t('noEngineHere')}</p>}
        {engine?.available && !languages.includes(uiLanguage) && (
          <p className="vn-cap">{t('languageUnknown', { name: languageName(lang, lang) })}</p>
        )}
      </div>
      <div className="vn-group">
        <div className="vn-row">
          <Button
            kind="primary"
            icon="mic"
            disabled={starting || picking}
            onClick={() => void start()}
          >
            {t(starting ? 'starting' : 'startRecording')}
          </Button>
          <Button
            icon="folder"
            disabled={starting || picking}
            onClick={() => onOpenSound(language)}
          >
            {t('openSound')}
          </Button>
        </div>
        {failure && (
          <p className="vn-say danger" role="alert">
            {t(failure)}
          </p>
        )}
        <p className="vn-cap">{t('tellOthers')}</p>
        {meter.diskLow && <p className="vn-cap">{t('diskShort')}</p>}
        {power?.battery && <p className="vn-cap">{t('lidStops')}</p>}
      </div>
    </>
  )
}
