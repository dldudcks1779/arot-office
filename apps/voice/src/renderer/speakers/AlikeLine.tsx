/**
 * "These sound like one person": the app asks, and only the person merges. It may
 * come long after the text, so it takes the keyboard from nobody.
 */
import { Fragment, useEffect, useRef, useState, type ReactElement } from 'react'
import { clearestMoment, dismissAlike, joinAlike } from '@genoffice/voice-note'
import { Button } from '../components/controls'
import { useI18n } from '../i18n/locale'
import type { OpenNote } from '../note/open-note'
import type { Person } from '../player/PlayerBar'
import type { Player } from '../player/player'
import { between, topicOf } from './particles'

export function AlikeLine({
  open,
  group,
  people,
  player,
  onAnswered,
}: {
  open: OpenNote
  /** whoever spoke most first */
  group: readonly string[]
  people: readonly Person[]
  player: Player
  /** `merged`: who all of them are now */
  onAnswered(merged: string | null): void
}): ReactElement {
  const { lang, t } = useI18n()
  const [heard, setHeard] = useState<string | null>(null)
  const hearing = useRef(false)
  useEffect(
    () => () => {
      if (hearing.current) player.pause()
    },
    [player],
  )
  const asked = group.flatMap((id) => people.find((one) => one.id === id) ?? [])
  const names = asked.map(({ name }) => name)
  const [before, after] = t('alike', { names: '\u0000', topic: topicOf(names.at(-1) ?? '') }).split(
    '\u0000',
  )

  /** A few seconds of each of them, one after the other. */
  const hear = (from = 0) => {
    const at = group.findIndex((id, i) => i >= from && clearestMoment(open.note, id) !== null)
    const moment = at < 0 ? null : clearestMoment(open.note, group[at]!)
    hearing.current = moment !== null
    setHeard(moment && group[at]!)
    if (!moment) return
    player.play(moment.startMs, moment.endMs, (whole) => {
      hearing.current = false
      if (whole) hear(at + 1)
      else setHeard(null)
    })
  }
  const join = () => {
    open.edit(joinAlike(open.note, group))
    const left = open.note.transcript.speakers.find(({ id }) => group.includes(id))
    onAnswered(left?.id ?? null)
  }
  const dismiss = () => {
    open.edit(dismissAlike(open.note, group))
    onAnswered(null)
  }

  return (
    <div className="vn-alike" role="group" aria-label={t('samePerson')}>
      <p role="status">
        {before}
        {asked.map(({ id, name }, i) => (
          <Fragment key={id}>
            {i > 0 && between(names, i, lang)}
            <bdi data-heard={heard === id || undefined}>{name}</bdi>
          </Fragment>
        ))}
        {after}
      </p>
      <div className="vn-row">
        <Button
          small
          disabled={!player.canPlay}
          onClick={() => (heard === null ? hear() : player.pause())}
        >
          {t(heard === null ? 'hearThem' : 'pauseSound')}
        </Button>
        <Button small onClick={join}>
          {t('merge')}
        </Button>
        <Button small onClick={dismiss}>
          {t('notTheSame')}
        </Button>
      </div>
    </div>
  )
}
