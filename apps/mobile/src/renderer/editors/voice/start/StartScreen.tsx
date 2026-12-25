import { useState, useSyncExternalStore } from 'react'
import { IconChevronRight } from '../../../components/MobileIcons'
import { IconVoiceMic } from '../../../components/icons/voice'
import { Sheet } from '../../../components/Sheet'
import { Button, ChoiceGroup, iconPx, LinearProgress, ListRow } from '../../../ds'
import { useMobileLocale, type MobileStringKey } from '../../../i18n'
import type { ImportState } from '@genoffice/mobile-bridge/voice'
import type { VoiceDocument } from '../document'
import { languageName, partOf, percentText, sizeText } from '../format'
import type { VoiceService } from '../host/service'
import { remember, remembered } from '../remembered'
import { VoiceFrame } from '../VoiceFrame'
import { AUTO, languageChoices, VOICE_LANGUAGES } from './languages'
import { useMeter, type Meter } from './useMeter'

const BARS = 20

/** Loudness is heard in steps of equal ratio: the bars stand for 48 decibels. */
export const barsOf = (level: number): number =>
  level <= 0 ? 0 : Math.max(0, Math.min(BARS, Math.round(BARS * (1 + Math.log10(level) / 2.4))))

function soundText({ permission, level, heard }: Meter): MobileStringKey {
  if (permission === 'denied') return 'voiceMicrophoneDenied'
  if (permission === 'prompt') return 'voiceMicrophoneAsks'
  if (level === null) return 'voiceMicrophoneOpening'
  return heard ? 'voiceSoundComes' : 'voiceSoundQuiet'
}

export function StartScreen({
  doc,
  service,
  nothingRecorded,
  onBack,
}: {
  readonly doc: VoiceDocument
  readonly service: VoiceService
  readonly nothingRecorded: boolean
  readonly onBack: () => void
}) {
  const { lang, t } = useMobileLocale()
  const [microphone, setMicrophone] = useState(() => remembered('microphone') ?? AUTO)
  const [language, setLanguage] = useState(() => remembered('language') ?? AUTO)
  const [picking, setPicking] = useState<'microphone' | 'language' | null>(null)
  const [starting, setStarting] = useState(false)
  const [failure, setFailure] = useState<MobileStringKey | null>(null)
  const [opening, setOpening] = useState<ImportState | 'picking' | null>(null)
  const { board } = service
  const engine = useSyncExternalStore(board.subscribe, board.getState, board.getState)

  const wanted = microphone === AUTO ? null : microphone
  const meter = useMeter(service, wanted, !starting && opening === null)
  const { microphones, permission } = meter
  const known = microphones.find(({ id }) => id === microphone)
  // Without a choice it is the first one of the list.
  const used = known ?? microphones[0]
  const bars = barsOf(meter.level ?? 0)
  const own = lang.split('-')[0]!

  const start = async () => {
    setStarting(true)
    setFailure(null)
    // When it begins, the screen of the recording takes the place of this one.
    const why = await doc.record(known ? known.id : null, language)
    if (why === null) return
    setFailure(why)
    setStarting(false)
  }
  const openSound = async () => {
    setFailure(null)
    setOpening('picking')
    const why = await doc.openSound(language, (state) =>
      // Until the first bytes come the person is still choosing.
      setOpening((now) => (now === null || (now === 'picking' && state.done === 0) ? now : state)),
    )
    // When it was opened, the note takes the place of this screen.
    setFailure(why)
    setOpening(null)
  }
  const pick = (what: 'microphone' | 'language', value: string) => {
    remember(what, value)
    if (what === 'microphone') setMicrophone(value)
    else setLanguage(value)
    setPicking(null)
  }

  const chevron = <IconChevronRight size={iconPx('s')} />

  if (opening !== null && opening !== 'picking') {
    const { step, done, whole } = opening
    // Reading is the longer part by far; what a copy is of is not always known.
    const part = step === 'reading' && whole > 0 ? partOf(done, whole) : null
    return (
      <VoiceFrame title={t('voiceNewNote')} onBack={onBack}>
        <div className="voice-group" data-testid="voice-opening">
          <div className="voice-band-row">
            <b className="voice-grow" role="status">
              {t('voiceOpeningSound')}{' '}
              {part !== null && <span className="voice-num">{percentText(part, lang)}</span>}
              {/* A copy does not know how much there will be, only how much is there. */}
              {step === 'copying' && done > 0 && (
                <span className="voice-num">{sizeText(done, lang)}</span>
              )}
            </b>
            <Button onClick={() => doc.stopOpening()} data-testid="voice-opening-stop">
              {t('cancel')}
            </Button>
          </div>
          <LinearProgress label={t('voiceOpeningSound')} value={part ?? undefined} />
          <p className="voice-caption">{t('voiceOpeningLong')}</p>
        </div>
      </VoiceFrame>
    )
  }
  return (
    <VoiceFrame
      title={t('voiceNewNote')}
      onBack={onBack}
      foot={
        <>
          <p className="voice-caption voice-foot-text">{t('voiceTellOthers')}</p>
          <Button
            variant="primary"
            wide
            icon={<IconVoiceMic size={iconPx('m')} />}
            busy={starting}
            busyLabel={t('voiceStarting')}
            disabled={!meter.available || opening !== null}
            onClick={() => void start()}
            data-testid="voice-start"
          >
            {t('voiceStartRecording')}
          </Button>
          <Button
            variant="ghost"
            wide
            disabled={starting || opening !== null}
            onClick={() => void openSound()}
            data-testid="voice-open-sound"
          >
            {t('voiceOpenSound')}
          </Button>
        </>
      }
    >
      <div className="voice-group">
        <h2 className="voice-title">{t('voiceStartTitle')}</h2>
        <p className="mobile-muted">{t('voiceStartStays')}</p>
      </div>
      {nothingRecorded && (
        <p className="voice-say" role="status">
          {t('voiceNothingRecorded')}
        </p>
      )}
      {failure && (
        <p className="voice-say voice-danger" role="alert">
          {t(failure)}
        </p>
      )}
      <div className="mobile-set-card">
        <div className="voice-microphone">
          <ListRow
            variant="settings"
            title={t('voiceMicrophone')}
            trailing={
              <span className="voice-value">
                {used?.name ?? ''}
                {microphones.length > 1 && chevron}
              </span>
            }
            {...(microphones.length > 1 && {
              onPress: () => setPicking('microphone'),
              hasPopup: 'dialog' as const,
            })}
            testId="voice-microphone"
          />
          <div className="voice-meter-box">
            <div
              className="voice-meter"
              role="meter"
              aria-label={t('voiceLevel')}
              aria-valuemin={0}
              aria-valuemax={BARS}
              aria-valuenow={bars}
            >
              {Array.from({ length: BARS }, (_, i) => (
                <i key={i} data-on={i < bars || undefined} />
              ))}
            </div>
            {permission && (
              <p className="voice-caption" role="status">
                {t(soundText(meter))}
              </p>
            )}
            {permission === 'denied' && (
              <Button onClick={() => void service.bridge.openSettings().catch(() => {})}>
                {t('voiceOpenSettings')}
              </Button>
            )}
          </div>
        </div>
        <ListRow
          variant="settings"
          title={t('voiceLanguage')}
          trailing={
            <span className="voice-value">
              {language === AUTO ? t('voiceLanguageAuto') : languageName(language, lang)}
              {chevron}
            </span>
          }
          onPress={() => setPicking('language')}
          hasPopup="dialog"
          testId="voice-language"
        />
      </div>
      {!meter.available && <p className="voice-caption">{t('voiceFailNoRecorder')}</p>}
      {board.known && !engine.available && <p className="voice-caption">{t('voiceNoEngine')}</p>}
      {engine.available && !VOICE_LANGUAGES.includes(own) && (
        <p className="voice-caption">
          {t('voiceLanguageUnknown', { name: languageName(lang, lang) })}
        </p>
      )}
      {meter.lowSpace && <p className="voice-caption">{t('voiceSpaceShort')}</p>}

      <Sheet
        open={picking !== null}
        title={t(picking === 'microphone' ? 'voiceMicrophone' : 'voiceLanguage')}
        closeLabel={t('voiceClose')}
        onClose={() => setPicking(null)}
        initialDetent={picking === 'microphone' ? 'auto' : 'medium'}
        testId="voice-pick"
      >
        {picking === 'microphone' ? (
          <ChoiceGroup
            label={t('voiceMicrophone')}
            tiles="list"
            activation="manual"
            value={known ? microphone : AUTO}
            onChange={(value) => pick('microphone', value)}
            options={[
              { value: AUTO, label: t('voiceMicrophoneAuto') },
              ...microphones.map(({ id, name }) => ({ value: id, label: name })),
            ]}
          />
        ) : (
          <ChoiceGroup
            label={t('voiceLanguage')}
            tiles="list"
            activation="manual"
            value={language}
            onChange={(value) => pick('language', value)}
            options={[{ value: AUTO, label: t('voiceLanguageAuto') }, ...languageChoices(lang)]}
          />
        )}
      </Sheet>
    </VoiceFrame>
  )
}
