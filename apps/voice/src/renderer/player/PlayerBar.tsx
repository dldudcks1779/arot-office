import { memo, useEffect, useMemo, useRef, useSyncExternalStore, type ReactElement } from 'react'
import { Dropdown } from '@genoffice/ui'
import { formatNoteTime, type Lane } from '@genoffice/voice-note'
import { IconButton } from '../components/controls'
import { useI18n } from '../i18n/locale'
import { SPEEDS, type Player } from './player'

export const STEP_MS = 5_000

/**
 * People stand in the order of their numbers, and their place is their colour.
 * Colours only help to tell them apart: the name always stands beside.
 */
export interface Person {
  id: string
  name: string
}

/** One line for each person. Drawn as one shape each, as there may be thousands of stretches. */
const Lanes = memo(function Lanes({
  people,
  lanes,
  durationMs,
}: {
  people: readonly Person[]
  lanes: readonly Lane[]
  durationMs: number
}): ReactElement {
  const shapes = useMemo(() => {
    const out = new Map<string, string>()
    // Less than a pixel of three hours would not be seen.
    const least = durationMs / 1_500
    for (const { speaker, startMs, endMs } of lanes) {
      const width = Math.max(least, endMs - startMs)
      out.set(
        speaker,
        `${out.get(speaker) ?? ''}M${startMs} 0h${Math.round(width)}v1h${-Math.round(width)}z`,
      )
    }
    return out
  }, [lanes, durationMs])
  return (
    <>
      {people.map(({ id }, i) => (
        <svg
          key={id}
          className="vn-lane"
          data-color={i}
          viewBox={`0 0 ${Math.max(1, durationMs)} 1`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path d={shapes.get(id) ?? ''} />
        </svg>
      ))}
    </>
  )
})

export function PlayerBar({
  player,
  people,
  lanes,
  durationMs,
  speed,
  onSpeed,
  skipQuiet,
  onSkipQuiet,
}: {
  player: Player
  people: readonly Person[]
  lanes: readonly Lane[]
  durationMs: number
  speed: number
  onSpeed(speed: number): void
  skipQuiet: boolean
  onSkipQuiet(skip: boolean): void
}): ReactElement {
  const { lang, t } = useI18n()
  const { playing, failed } = useSyncExternalStore(player.subscribe, player.getState)
  const now = useRef<HTMLSpanElement>(null)
  const head = useRef<HTMLSpanElement>(null)
  const track = useRef<HTMLDivElement>(null)

  useEffect(
    () =>
      player.onMove((atMs) => {
        now.current!.textContent = formatNoteTime(atMs)
        head.current!.style.insetInlineStart = `${(100 * atMs) / Math.max(1, durationMs)}%`
        track.current!.setAttribute('aria-valuenow', String(Math.round(atMs / 1_000)))
        track.current!.setAttribute('aria-valuetext', formatNoteTime(atMs))
      }),
    [player, durationMs],
  )

  const toPointer = (clientX: number) => {
    const { left, width, right } = track.current!.getBoundingClientRect()
    const rtl = getComputedStyle(track.current!).direction === 'rtl'
    player.seek((durationMs * (rtl ? right - clientX : clientX - left)) / Math.max(1, width))
  }
  const speeds = SPEEDS.map((value) => ({
    value: String(value),
    label: t('times', {
      times: new Intl.NumberFormat(lang, { minimumFractionDigits: 1 }).format(value),
    }),
  }))

  return (
    <section className="vn-player" aria-label={t('listening')}>
      <div className="vn-row vn-tight">
        <IconButton icon="back" label={t('back5')} kbd="F7" onClick={() => player.jump(-STEP_MS)} />
        <IconButton
          icon={playing ? 'pause' : 'play'}
          label={t(playing ? 'pauseSound' : 'playSound')}
          kbd="F8"
          disabled={!player.canPlay}
          round
          onClick={() => player.toggle()}
        />
        <IconButton
          icon="forward"
          label={t('forward5')}
          kbd="F9"
          onClick={() => player.jump(STEP_MS)}
        />
      </div>
      <span className="vn-cap vn-num vn-times">
        <span ref={now} /> / {formatNoteTime(durationMs)}
      </span>
      {failed ? (
        <span className="vn-error vn-grow" role="alert">
          {t('soundFailed')}
        </span>
      ) : (
        <div className="vn-lanes">
          <div className="vn-lane-names">
            {people.map(({ id, name }) => (
              <bdi key={id}>{name}</bdi>
            ))}
          </div>
          <div
            ref={track}
            className="vn-track"
            role="slider"
            tabIndex={0}
            aria-label={t('listenAt')}
            aria-valuemin={0}
            aria-valuemax={Math.round(durationMs / 1_000)}
            onPointerDown={(event) => {
              if (event.button !== 0) return
              event.currentTarget.setPointerCapture(event.pointerId)
              toPointer(event.clientX)
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) toPointer(event.clientX)
            }}
            onKeyDown={(event) => {
              const rtl = getComputedStyle(event.currentTarget).direction === 'rtl'
              const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
              if (!by) return
              event.preventDefault()
              player.jump(by * (rtl ? -1 : 1) * STEP_MS)
            }}
          >
            {people.length === 0 && <span className="vn-lane" />}
            <Lanes people={people} lanes={lanes} durationMs={durationMs} />
            <span ref={head} className="vn-playhead" />
          </div>
        </div>
      )}
      <Dropdown
        className="vn-speed"
        value={String(speed)}
        ariaLabel={t('speed')}
        options={speeds}
        onPick={(value) => onSpeed(Number(value))}
      />
      <label className="vn-auto">
        <input
          type="checkbox"
          checked={skipQuiet}
          onChange={(event) => onSkipQuiet(event.target.checked)}
        />
        {t('skipQuiet')}
      </label>
    </section>
  )
}
