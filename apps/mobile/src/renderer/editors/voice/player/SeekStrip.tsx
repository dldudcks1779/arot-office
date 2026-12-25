/** The whole note as one strip: a line for each person, and the place that is heard. */
import { memo, useEffect, useMemo, useRef } from 'react'
import { formatNoteTime, type Lane } from '@genoffice/voice-note'
import { useMobileLocale } from '../../../i18n'
import { colorOf, type Person } from '../speakers/people'
import type { Listening } from './usePlayer'

export const STEP_MS = 5_000
/** How much of its line a stretch fills. */
const THICK = 0.7

/** One shape for each person, as there may be thousands of stretches. */
const Lanes = memo(function Lanes({
  people,
  lanes,
  durationMs,
}: {
  readonly people: readonly Person[]
  readonly lanes: readonly Lane[]
  readonly durationMs: number
}) {
  const shapes = useMemo(() => {
    const out = new Map<string, string>()
    // Less than a pixel of three hours would not be seen.
    const least = durationMs / 400
    for (const { speaker, startMs, endMs } of lanes) {
      const width = Math.round(Math.max(least, endMs - startMs))
      out.set(speaker, `${out.get(speaker) ?? ''}M${startMs} 0h${width}v${THICK}h${-width}z`)
    }
    return out
  }, [lanes, durationMs])
  return (
    <svg
      viewBox={`0 0 ${Math.max(1, durationMs)} ${Math.max(1, people.length)}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {people.map(({ id }, i) => (
        <path
          key={id}
          data-speaker={colorOf(i)}
          d={shapes.get(id) ?? ''}
          transform={`translate(0 ${i + (1 - THICK) / 2})`}
        />
      ))}
    </svg>
  )
})

export function SeekStrip({
  listening,
  people,
  lanes,
  durationMs,
  testId,
}: {
  readonly listening: Listening
  readonly people: readonly Person[]
  readonly lanes: readonly Lane[]
  readonly durationMs: number
  readonly testId: string
}) {
  const { t } = useMobileLocale()
  const { player, cannot } = listening
  const strip = useRef<HTMLDivElement>(null)
  /** Where a finger is. The sound goes there when it is lifted, not at every step of the way. */
  const finger = useRef<number | null>(null)

  const show = (atMs: number) => {
    const { current } = strip
    if (!current) return
    current.style.setProperty('--voice-at', `${(100 * atMs) / Math.max(1, durationMs)}%`)
    current.setAttribute('aria-valuenow', String(Math.round(atMs / 1_000)))
    current.setAttribute('aria-valuetext', formatNoteTime(atMs))
  }
  const showRef = useRef(show)
  showRef.current = show
  useEffect(
    () => player.onMove((atMs) => void (finger.current === null && showRef.current(atMs))),
    [player, durationMs],
  )

  const toFinger = (clientX: number) => {
    const { left, right, width } = strip.current!.getBoundingClientRect()
    const rtl = getComputedStyle(strip.current!).direction === 'rtl'
    const part = (rtl ? right - clientX : clientX - left) / Math.max(1, width)
    finger.current = durationMs * Math.max(0, Math.min(1, part))
    show(finger.current)
    strip.current!.dataset.time = formatNoteTime(finger.current)
  }
  const lift = (goes: boolean) => {
    const atMs = finger.current
    finger.current = null
    delete strip.current!.dataset.time
    if (atMs === null) return
    if (goes) player.seek(atMs)
    else show(player.nowMs)
  }

  return (
    <div
      ref={strip}
      className="voice-strip"
      role="slider"
      tabIndex={0}
      aria-label={t('voiceListenAt')}
      aria-valuemin={0}
      aria-valuemax={Math.round(durationMs / 1_000)}
      aria-disabled={cannot !== null || undefined}
      onPointerDown={(event) => {
        if (event.button !== 0 || cannot !== null) return
        event.currentTarget.setPointerCapture?.(event.pointerId)
        toFinger(event.clientX)
      }}
      onPointerMove={(event) => {
        if (finger.current !== null) toFinger(event.clientX)
      }}
      onPointerUp={() => lift(true)}
      onPointerCancel={() => lift(false)}
      onKeyDown={(event) => {
        const rtl = getComputedStyle(event.currentTarget).direction === 'rtl'
        const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
        if (!by || cannot !== null) return
        event.preventDefault()
        player.jump(by * (rtl ? -1 : 1) * STEP_MS)
      }}
      data-testid={testId}
    >
      <Lanes people={people} lanes={lanes} durationMs={durationMs} />
      <span className="voice-head" aria-hidden="true" />
    </div>
  )
}
