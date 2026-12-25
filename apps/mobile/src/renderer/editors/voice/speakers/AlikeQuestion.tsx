/** "These sound like one person": the app asks, and only the person merges. */
import { Fragment, useEffect, useRef, useState } from 'react'
import { clearestMoment, dismissAlike, joinAlike } from '@genoffice/voice-note'
import { between, topicOf } from '../../../../../../voice/src/renderer/speakers/particles'
import { Button } from '../../../ds'
import { useMobileLocale } from '../../../i18n'
import type { VoiceDocument } from '../document'
import type { Listening } from '../player/usePlayer'
import type { Person } from './people'

export function AlikeQuestion({
  doc,
  group,
  people,
  listening,
  onJoined,
}: {
  readonly doc: VoiceDocument
  /** whoever spoke most first */
  readonly group: readonly string[]
  readonly people: readonly Person[]
  readonly listening: Listening
  /** who all of them are now */
  readonly onJoined: (speaker: string) => void
}) {
  const { lang, t } = useMobileLocale()
  const { player, cannot } = listening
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
  const [before, after] = t('voiceAlike', {
    names: '\u0000',
    topic: topicOf(names.at(-1) ?? ''),
  }).split('\u0000')

  /** A few seconds of each of them, one after the other. */
  const hear = (from = 0): void => {
    const at = group.findIndex((id, i) => i >= from && clearestMoment(doc.note, id) !== null)
    const moment = at < 0 ? null : clearestMoment(doc.note, group[at]!)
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
    doc.edit(joinAlike(doc.note, group))
    const left = doc.note.transcript.speakers.find(({ id }) => group.includes(id))
    if (left) onJoined(left.id)
  }

  return (
    <div
      className="voice-ask"
      role="group"
      aria-label={t('voiceSamePerson')}
      data-testid="voice-alike"
    >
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
      <div className="voice-ask-row">
        <Button
          disabled={cannot !== null}
          onClick={() => (heard === null ? hear() : player.pause())}
          data-testid="voice-alike-hear"
        >
          {t(heard === null ? 'voiceHearThem' : 'voicePauseSound')}
        </Button>
        <Button onClick={join} data-testid="voice-alike-join">
          {t('voiceMerge')}
        </Button>
        <Button
          onClick={() => doc.edit(dismissAlike(doc.note, group))}
          data-testid="voice-alike-no"
        >
          {t('voiceNotTheSame')}
        </Button>
      </div>
    </div>
  )
}
