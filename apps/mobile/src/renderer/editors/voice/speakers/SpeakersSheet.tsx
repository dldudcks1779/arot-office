/** The people of a note: their names, their voices, and making several of them one. */
import { useState } from 'react'
import { clearestMoment, mergeAll, renameSpeaker } from '@genoffice/voice-note'
import { useTyped } from '../../../../../../voice/src/renderer/components/use-typed'
import { spokenTimes } from '../../../../../../voice/src/renderer/speakers/shares'
import { IconVoicePause, IconVoicePlay } from '../../../components/icons/voice'
import { Sheet } from '../../../components/Sheet'
import { Button, IconButton, iconPx, StickyActions } from '../../../ds'
import { useMobileLocale } from '../../../i18n'
import type { NoteView, VoiceDocument } from '../document'
import { lengthText, percentText } from '../format'
import type { Listening } from '../player/usePlayer'
import { AlikeQuestion } from './AlikeQuestion'
import { colorOf, into, peopleOf, Spot, Who, type Person } from './people'

function NameField({
  doc,
  person,
  given,
}: {
  readonly doc: VoiceDocument
  readonly person: Person
  readonly given: string | null
}) {
  const { t } = useMobileLocale()
  const [shown, type, leave] = useTyped(given ?? '')
  return (
    <input
      className="mobile-input"
      aria-label={t('voiceNameOf', { name: person.name })}
      placeholder={person.name}
      enterKeyHint="done"
      value={shown}
      onBlur={leave}
      onChange={({ target: { value } }) => {
        type(value, value.trim())
        doc.edit(renameSpeaker(doc.note, person.id, value), `name ${person.id}`)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur()
      }}
    />
  )
}

export function SpeakersSheet({
  open,
  doc,
  view,
  people,
  question,
  readOnly,
  listening,
  onClose,
}: {
  readonly open: boolean
  readonly doc: VoiceDocument
  readonly view: NoteView
  readonly people: readonly Person[]
  /** who sound like one person */
  readonly question: readonly string[] | null
  readonly readOnly: boolean
  readonly listening: Listening
  readonly onClose: () => void
}) {
  const { lang, t } = useMobileLocale()
  const [picked, setPicked] = useState<readonly string[] | null>(null)
  const [heard, setHeard] = useState<string | null>(null)
  const { player, cannot } = listening
  const { transcript } = view.note
  const times = open ? spokenTimes(transcript) : null
  const given = new Map(transcript.speakers.map(({ id, name }) => [id, name]))
  // The engine may have added people, and an undo may have taken some away.
  const chosen = picked?.filter((id) => given.has(id)) ?? []
  const canMerge = !readOnly && people.length > 1

  const say = (id: string) => {
    const name = peopleOf(doc.note.transcript, lang).find((one) => one.id === id)?.name ?? ''
    doc.host.showToast(t('voiceMerged', { name }))
  }
  /** What becomes of those who are chosen, so that the button can say it. */
  const merged = chosen.length > 1 ? mergeAll(view.note, chosen) : null
  const left = merged?.transcript.speakers.find(({ id }) => chosen.includes(id))?.id
  const leftName =
    merged && left
      ? (peopleOf(merged.transcript, lang).find(({ id }) => id === left)?.name ?? '')
      : ''

  const hear = (id: string) => {
    if (heard === id) return player.pause()
    const moment = clearestMoment(doc.note, id)
    if (!moment) return doc.host.showToast(t('voiceNeverAlone'))
    player.play(moment.startMs, moment.endMs, () => setHeard((now) => (now === id ? null : now)))
    setHeard(id)
  }
  const close = () => {
    if (heard !== null) player.pause()
    setPicked(null)
    onClose()
  }

  return (
    <Sheet
      open={open}
      title={t('voiceSpeakers', { count: people.length })}
      closeLabel={t('voiceClose')}
      onClose={close}
      returnFocus={false}
      testId="voice-speakers"
    >
      <div className="voice-sheet">
        {question && canMerge && picked === null && (
          <AlikeQuestion
            key={question.join(' ')}
            doc={doc}
            group={question}
            people={people}
            listening={listening}
            onJoined={say}
          />
        )}
        {picked !== null && <p className="mobile-muted">{t('voiceMergePick')}</p>}
        {people.length === 0 && <p className="mobile-muted">{t('voiceNobodyYet')}</p>}
        <ul className="voice-people" data-picking={picked !== null || undefined}>
          {people.map((person, i) => {
            const { id, name } = person
            const { ms, share } = times?.get(id) ?? { ms: 0, share: 0 }
            return (
              <li key={id} data-testid={`voice-person-${i}`}>
                <div className="voice-person">
                  {picked !== null ? (
                    <label className="voice-pick">
                      <input
                        type="checkbox"
                        checked={chosen.includes(id)}
                        onChange={({ target: { checked } }) =>
                          setPicked(checked ? [...chosen, id] : chosen.filter((one) => one !== id))
                        }
                      />
                      <Who color={colorOf(i)} name={name} />
                    </label>
                  ) : readOnly || !given.has(id) ? (
                    <span className="voice-pick">
                      <Who color={colorOf(i)} name={name} />
                    </span>
                  ) : (
                    <>
                      <Spot color={colorOf(i)} />
                      <NameField doc={doc} person={person} given={given.get(id) ?? null} />
                    </>
                  )}
                  {cannot !== 'no-sound' && (
                    <IconButton
                      label={t(heard === id ? 'voicePauseSound' : 'voiceHearVoice', { name })}
                      icon={
                        heard === id ? (
                          <IconVoicePause size={iconPx('m')} />
                        ) : (
                          <IconVoicePlay size={iconPx('m')} />
                        )
                      }
                      disabled={cannot !== null}
                      onClick={() => hear(id)}
                    />
                  )}
                </div>
                <span className="voice-caption">
                  {t('voiceSpoke', { length: lengthText(ms, t), share: percentText(share, lang) })}
                </span>
              </li>
            )
          })}
        </ul>
        {picked === null && !readOnly && people.length > 0 && (
          <p className="voice-caption">{t('voiceNamesEverywhere')}</p>
        )}
      </div>
      {canMerge && (
        <StickyActions>
          {picked === null ? (
            <Button wide onClick={() => setPicked([])} data-testid="voice-merge">
              {t('voiceMerge')}
            </Button>
          ) : (
            <>
              <Button wide onClick={() => setPicked(null)}>
                {t('cancel')}
              </Button>
              <Button
                variant="primary"
                wide
                disabled={!left}
                onClick={() => {
                  doc.edit(mergeAll(doc.note, chosen))
                  setPicked(null)
                  if (left) say(left)
                }}
                data-testid="voice-merge-now"
              >
                {left
                  ? t('voiceMergeInto', { name: leftName, into: into(leftName) })
                  : t('voiceMerge')}
              </Button>
            </>
          )}
        </StickyActions>
      )}
    </Sheet>
  )
}
