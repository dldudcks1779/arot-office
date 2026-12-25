import type { RecorderStatus } from '@genoffice/mobile-bridge/voice'
import { Button } from '../../../ds'
import { useMobileLocale } from '../../../i18n'

/**
 * In the notice that nothing is heard: the microphones to try in the place of this one.
 * This one goes on until another gives sound, and nothing changes by itself: somebody
 * may have muted it on purpose.
 */
export function OtherMicrophones({
  status: { others = [], pick },
  onPick,
}: {
  readonly status: RecorderStatus
  readonly onPick: (device: string) => void
}) {
  const { t } = useMobileLocale()
  return (
    <>
      {pick && (
        <p>
          {t(pick.silent ? 'voiceSilentToo' : 'voiceTryingMicrophone', { name: pick.device.name })}
        </p>
      )}
      {others.length > 0 && <p className="voice-caption">{t('voiceOtherMicrophones')}</p>}
      {others.map(({ id, name }) => (
        <Button
          key={id}
          disabled={pick?.device.id === id && !pick.silent}
          onClick={() => onPick(id)}
          data-testid="voice-other-microphone"
        >
          {name}
        </Button>
      ))}
    </>
  )
}
