/** Everything about listening: the place, five seconds back and forward, how fast, and quiet places. */
import type { Lane } from '@genoffice/voice-note'
import { htmlLang } from '@genoffice/i18n'
import { SPEEDS } from '../../../../../../voice/src/renderer/player/player'
import {
  IconVoiceBack,
  IconVoiceForward,
  IconVoicePause,
  IconVoicePlay,
} from '../../../components/icons/voice'
import { Sheet } from '../../../components/Sheet'
import { Button, ChoiceGroup, IconButton, iconPx, SwitchRow } from '../../../ds'
import { useMobileLocale } from '../../../i18n'
import type { Person } from '../speakers/people'
import { PlayTime } from './PlayTime'
import { SeekStrip, STEP_MS } from './SeekStrip'
import type { Listening } from './usePlayer'

export function ListenSheet({
  open,
  listening,
  people,
  lanes,
  durationMs,
  onClose,
}: {
  readonly open: boolean
  readonly listening: Listening
  readonly people: readonly Person[]
  readonly lanes: readonly Lane[]
  readonly durationMs: number
  readonly onClose: () => void
}) {
  const { lang, t } = useMobileLocale()
  const { player, playing, failed, cannot, speed, setSpeed, skipQuiet, setSkipQuiet } = listening
  const number = new Intl.NumberFormat(htmlLang(lang))
  const problem =
    cannot === 'recording' ? 'voiceNotWhileRecording' : failed ? 'voiceSoundFailed' : null
  return (
    <Sheet
      open={open}
      title={t('voiceListening')}
      closeLabel={t('voiceClose')}
      onClose={onClose}
      initialDetent="auto"
      // The words that are heard are marked behind it.
      modal={false}
      testId="voice-listen"
    >
      <div className="voice-sheet">
        <SeekStrip
          listening={listening}
          people={people}
          lanes={lanes}
          durationMs={durationMs}
          testId="voice-listen-strip"
        />
        <div className="voice-play-row">
          <PlayTime player={player} durationMs={durationMs} />
          <div className="voice-play-buttons">
            <IconButton
              label={t('voiceBack5')}
              icon={<IconVoiceBack size={iconPx('m')} />}
              disabled={cannot !== null}
              onClick={() => player.jump(-STEP_MS)}
              data-testid="voice-back5"
            />
            <Button
              variant="primary"
              icon={
                playing ? (
                  <IconVoicePause size={iconPx('m')} />
                ) : (
                  <IconVoicePlay size={iconPx('m')} />
                )
              }
              disabled={cannot !== null}
              onClick={() => player.toggle()}
              data-testid="voice-listen-play"
            >
              {t(playing ? 'voicePauseSound' : 'voicePlaySound')}
            </Button>
            <IconButton
              label={t('voiceForward5')}
              icon={<IconVoiceForward size={iconPx('m')} />}
              disabled={cannot !== null}
              onClick={() => player.jump(STEP_MS)}
              data-testid="voice-forward5"
            />
          </div>
        </div>
        {problem && (
          <p className="voice-say voice-danger" role="alert">
            {t(problem)}
          </p>
        )}
        <ChoiceGroup
          label={t('voiceSpeed')}
          layout="row"
          value={String(speed)}
          onChange={(value) => setSpeed(Number(value))}
          options={SPEEDS.map((value) => ({
            value: String(value),
            label: t('voiceTimes', { times: number.format(value) }),
          }))}
          testId="voice-speed"
        />
        <div className="mobile-set-card">
          <SwitchRow
            title={t('voiceSkipQuiet')}
            checked={skipQuiet}
            onChange={setSkipQuiet}
            testId="voice-skip-quiet"
          />
        </div>
      </div>
    </Sheet>
  )
}
