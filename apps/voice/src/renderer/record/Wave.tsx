/** The last seconds of a recording as bars. It shows that sound comes in, and is not measured by. */
import { useRef, type ReactElement } from 'react'
import { useI18n } from '../i18n/locale'

const BARS = 150

/** `at` is the length of the recording, which tells one moment from the next. */
export function Wave({ at, level }: { at: number; level: number }): ReactElement {
  const { t } = useI18n()
  const bars = useRef<number[]>(new Array<number>(BARS).fill(0))
  const last = useRef(at)
  if (at !== last.current) {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const seconds = Math.floor(at / 1_000)
    // Without motion a new bar comes once a second.
    if (!still || seconds !== Math.floor(last.current / 1_000)) {
      bars.current = [...bars.current.slice(1), level]
    }
    last.current = at
  }
  return (
    <div className="vn-wave" role="img" aria-label={t('wave')}>
      {bars.current.map((height, i) => (
        <i key={i} style={{ height: `${Math.max(4, Math.min(100, Math.sqrt(height) * 100))}%` }} />
      ))}
    </div>
  )
}
