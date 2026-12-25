/** The people of a note: their names, their voices, and making several of them one. */
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import { alikeGroups, mergeAll, mergeSpeakers, renameSpeaker } from '@genoffice/voice-note'
import { Button, IconButton } from '../components/controls'
import { Menu } from '../components/Menu'
import { useTyped } from '../components/use-typed'
import { lengthText, percentText } from '../format'
import { useI18n } from '../i18n/locale'
import type { OpenNote } from '../note/open-note'
import type { Person } from '../player/PlayerBar'
import type { Player } from '../player/player'
import { AlikeLine } from './AlikeLine'
import type { SpokenTime } from './shares'

function NameField({
  person,
  given,
  open,
}: {
  person: Person
  given: string | null
  open: OpenNote
}): ReactElement {
  const { t } = useI18n()
  const [shown, type, leave] = useTyped(given ?? '')
  return (
    <input
      className="vn-field vn-name-field"
      aria-label={t('nameOf', { name: person.name })}
      placeholder={person.name}
      value={shown}
      onBlur={leave}
      onChange={({ target: { value } }) => {
        type(value, value.trim())
        open.edit(renameSpeaker(open.note, person.id, value), `name ${person.id}`)
      }}
    />
  )
}

/**
 * The people to ask about, or null. A question that comes while somebody types in
 * the panel waits until they are done: it would move the field they are in.
 */
function useQuestion(open: OpenNote, panel: HTMLElement | null): readonly string[] | null {
  const { transcript } = open.note
  const group = useMemo(
    () => alikeGroups(open.note)[0] ?? null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the rest of the note does not matter
    [transcript.alike, transcript.speakers, transcript.lanes],
  )
  const key = group?.join(' ') ?? null
  const [shown, setShown] = useState(key)
  useEffect(() => {
    const isTyping = () =>
      document.activeElement?.matches('input:not([type="checkbox"]), textarea') ?? false
    if (key === null || !panel?.contains(document.activeElement) || !isTyping()) {
      return setShown(key)
    }
    const look = () => setTimeout(() => !isTyping() && setShown(key), 0)
    panel.addEventListener('focusout', look)
    return () => panel.removeEventListener('focusout', look)
  }, [key, panel])
  return shown === key ? group : null
}

export function SpeakerPanel({
  open,
  people,
  times,
  namesBefore,
  readOnly,
  player,
  onHear,
  onMerged,
}: {
  open: OpenNote
  people: readonly Person[]
  times: ReadonlyMap<string, SpokenTime>
  /** What those were called whom the AI just gave another name. */
  namesBefore: ReadonlyMap<string, string | null> | null
  readOnly: boolean
  player: Player
  /** null: there is no sound to hear */
  onHear: ((speaker: string) => void) | null
  /** who all of them are now */
  onMerged(speaker: string): void
}): ReactElement {
  const { lang, t } = useI18n()
  const [picked, setPicked] = useState<readonly string[] | null>(null)
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLElement } | null>(null)
  const [panel, setPanel] = useState<HTMLElement | null>(null)
  const question = useQuestion(open, panel)
  const title = useRef<HTMLHeadingElement>(null)
  const { speakers } = open.note.transcript
  // The engine may have added people, and an undo may have taken some away.
  const chosen = picked?.filter((id) => people.some((person) => person.id === id)) ?? []
  const canMerge = !readOnly && people.length > 1

  const mergePicked = () => {
    open.edit(mergeAll(open.note, chosen))
    const into = open.note.transcript.speakers.find(({ id }) => chosen.includes(id))
    setPicked(null)
    if (into) onMerged(into.id)
  }
  const mergeOne = (from: string, into: string) => {
    open.edit(mergeSpeakers(open.note, from, into))
    onMerged(into)
  }
  const spokenText = (id: string): string => {
    const { ms, share } = times.get(id) ?? { ms: 0, share: 0 }
    return t('spoke', { length: lengthText(ms, t), share: percentText(share, lang) })
  }

  return (
    <section ref={setPanel}>
      <div className="vn-row vn-head">
        <h2 ref={title} tabIndex={-1}>
          {t('speakers', { count: people.length })}
        </h2>
        <span className="vn-grow" />
        {canMerge && picked === null && (
          <Button small onClick={() => setPicked([])}>
            {t('merge')}
          </Button>
        )}
      </div>
      {question && canMerge && picked === null && (
        <AlikeLine
          key={question.join(' ')}
          open={open}
          group={question}
          people={people}
          player={player}
          onAnswered={(merged) => {
            // The button that was pressed is gone.
            title.current?.focus()
            if (merged !== null) onMerged(merged)
          }}
        />
      )}
      {picked !== null && <p className="vn-cap">{t('mergePick')}</p>}
      <ul className="vn-people">
        {people.map((person, i) => {
          const { id, name } = person
          const given = speakers.find((one) => one.id === id)?.name ?? null
          const byAi = namesBefore?.has(id) && namesBefore.get(id) !== given
          const spot = <span className="vn-spot" data-color={i} aria-hidden="true" />
          return (
            <li key={id} data-changed={byAi || undefined}>
              <div className="vn-person">
                {picked !== null ? (
                  <label className="vn-pick">
                    <input
                      type="checkbox"
                      checked={chosen.includes(id)}
                      onChange={(event) =>
                        setPicked(
                          event.target.checked
                            ? [...chosen, id]
                            : chosen.filter((one) => one !== id),
                        )
                      }
                    />
                    {spot}
                    <bdi>{name}</bdi>
                  </label>
                ) : (
                  <>
                    {spot}
                    {readOnly ? (
                      <bdi className="vn-grow">{name}</bdi>
                    ) : (
                      <NameField person={person} given={given} open={open} />
                    )}
                  </>
                )}
                {onHear && (
                  <IconButton
                    icon="play"
                    label={t('hearVoice', { name })}
                    onClick={() => onHear(id)}
                  />
                )}
                {canMerge && picked === null && (
                  <IconButton
                    icon="more"
                    label={t('mergeOne', { name })}
                    popup
                    onClick={(event) => setMenu({ id, anchor: event.currentTarget })}
                  />
                )}
              </div>
              <span className="vn-cap">{spokenText(id)}</span>
            </li>
          )
        })}
      </ul>
      {picked !== null ? (
        <div className="vn-row">
          <Button small disabled={chosen.length < 2} onClick={mergePicked}>
            {t('mergeNow')}
          </Button>
          <Button small onClick={() => setPicked(null)}>
            {t('cancel')}
          </Button>
        </div>
      ) : (
        !readOnly && people.length > 0 && <p className="vn-cap">{t('namesEverywhere')}</p>
      )}
      {menu && (
        <Menu
          anchor={menu.anchor}
          title={t('samePerson')}
          onClose={() => setMenu(null)}
          items={people
            .filter(({ id }) => id !== menu.id)
            .map(({ id, name }) => ({
              key: id,
              content: (
                <>
                  <span className="vn-spot" data-color={people.findIndex((one) => one.id === id)} />
                  <bdi>{name}</bdi>
                </>
              ),
              run: () => mergeOne(menu.id, id),
            }))}
        />
      )}
    </section>
  )
}
