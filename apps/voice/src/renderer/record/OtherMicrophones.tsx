import type { ReactElement } from 'react'
import type { LiveRecording } from '../../shared/ipc'
import { Button } from '../components/controls'
import { useI18n } from '../i18n/locale'

/**
 * In the notice that nothing is heard: the microphones to try in the place of this one.
 * This one goes on until another gives sound, and nothing changes by itself: somebody
 * may have muted it on purpose.
 */
export function OtherMicrophones({
  status: { others = [], pick },
  onPick,
}: {
  status: LiveRecording['status']
  onPick(device: string): void
}): ReactElement | null {
  const { t } = useI18n()
  if (others.length === 0 && !pick) return null
  return (
    <div className="vn-others">
      {pick && (
        <p>{t(pick.silent ? 'silentToo' : 'tryingMicrophone', { name: pick.device.name })}</p>
      )}
      {others.length > 0 && <p className="vn-cap">{t('otherMicrophones')}</p>}
      {others.map(({ id, name }) => (
        <Button
          key={id}
          small
          aside
          disabled={pick?.device.id === id && !pick.silent}
          onClick={() => onPick(id)}
        >
          {name}
        </Button>
      ))}
    </div>
  )
}
