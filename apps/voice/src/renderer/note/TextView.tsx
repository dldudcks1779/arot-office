/** Who said what, in the order it was said, with the breaks of the recording and what was noted. */
import { memo, useMemo, useState, type ReactElement, type RefObject } from 'react'
import {
  formatNoteTime,
  setTurnSpeaker,
  setTurnToNewSpeaker,
  type Transcript,
  type Turn,
} from '@genoffice/voice-note'
import { noteLabels } from '../../shared/labels'
import { Icon } from '../components/icons'
import { Menu } from '../components/Menu'
import { TurnText } from '../editor/TurnText'
import { useI18n } from '../i18n/locale'
import type { Person } from '../player/PlayerBar'
import { ItemInText } from './ItemsPanel'
import type { NoteView, OpenNote } from './open-note'

const BONES = [64, 48, 88, 72]

const TurnRow = memo(function TurnRow({
  turn,
  open,
  name,
  color,
  coming,
  readOnly,
  onWho,
  onListen,
}: {
  turn: Turn
  open: OpenNote
  name: string
  color: number
  /** It is known who speaks here, and the words are not written down yet. */
  coming: boolean
  readOnly: boolean
  onWho(turn: string, anchor: HTMLElement): void
  onListen(atMs: number): void
}): ReactElement {
  const { t } = useI18n()
  const time = formatNoteTime(turn.startMs)
  const who = (
    <>
      <span className="vn-spot" data-color={color} aria-hidden="true" />
      <bdi>{name}</bdi>
    </>
  )
  return (
    <div className="vn-turn" data-coming={coming || undefined}>
      <div className="vn-who">
        {coming || readOnly ? (
          <span className="vn-name">{who}</span>
        ) : (
          <button
            type="button"
            className="vn-name"
            aria-haspopup="menu"
            aria-label={t('changeWho', { name })}
            onClick={(event) => onWho(turn.id, event.currentTarget)}
          >
            {who}
          </button>
        )}
        <button
          type="button"
          className="vn-time vn-seek"
          aria-label={t('listenFrom', { time })}
          onClick={() => onListen(turn.startMs)}
        >
          <Icon name="play" />
          {time}
        </button>
        {turn.overlap && <span className="vn-cap">{t('overlapped')}</span>}
      </div>
      {coming ? (
        <span
          className="vn-bone"
          style={{ width: `${BONES[Math.round(turn.startMs / 1_000) % BONES.length]}%` }}
        />
      ) : (
        <TurnText turn={turn} open={open} label={t('saidBy', { name })} readOnly={readOnly} />
      )}
    </div>
  )
})

export function TextView({
  open,
  view,
  text,
  people,
  withItems,
  scroller,
  onListen,
}: {
  open: OpenNote
  view: NoteView
  /** the transcript with the turns that are still to come */
  text: Transcript
  people: readonly Person[]
  /** Marks and memos stand at their time. */
  withItems: boolean
  scroller: RefObject<HTMLElement | null>
  onListen(atMs: number): void
}): ReactElement {
  const { lang, t } = useI18n()
  const { note, hearing, readOnly } = view
  const [asking, setAsking] = useState<{ turn: string; anchor: HTMLElement } | null>(null)
  const labels = useMemo(() => noteLabels(lang), [lang])
  const written = useMemo(
    () => new Set(note.transcript.turns.map(({ id }) => id)),
    [note.transcript.turns],
  )
  const order = useMemo(
    () => new Map(people.map((person, i) => [person.id, { ...person, i }])),
    [people],
  )
  const { gaps, items } = note.notes
  // At one moment what was noted comes first, then the break: as in a document (`timelineOf`).
  const rows = useMemo(
    () =>
      [
        ...(withItems ? items : []).map((item) => ({ atMs: item.atMs, item })),
        ...gaps.map((gap) => ({ atMs: gap.atMs, gap })),
        ...text.turns.map((turn) => ({ atMs: turn.startMs, turn })),
      ].sort((a, b) => a.atMs - b.atMs),
    [text.turns, gaps, items, withItems],
  )
  const askWho = useMemo(
    () => (turn: string, anchor: HTMLElement) => setAsking({ turn, anchor }),
    [],
  )
  const writing = hearing.kind === 'hearing' && !hearing.again

  return (
    <main ref={scroller} className="vn-text" aria-label={t('text')}>
      <div>
        {rows.map((row, i) => {
          if ('item' in row) {
            const { item } = row
            const name = labels[item.kind]
            return <ItemInText key={item.id} {...{ item, name, open, readOnly, onListen }} />
          }
          if ('gap' in row) {
            const { atMs, lengthMs, reason } = row.gap
            return (
              <p key={`gap-${i}`} className="vn-gap">
                <span className="vn-time">{formatNoteTime(atMs)}</span>
                {labels.gap(lengthMs, reason as Parameters<typeof labels.gap>[1])}
              </p>
            )
          }
          const { turn } = row
          return (
            <TurnRow
              key={turn.id}
              turn={turn}
              open={open}
              name={order.get(turn.speaker)?.name ?? ''}
              color={order.get(turn.speaker)?.i ?? 0}
              coming={!written.has(turn.id)}
              readOnly={readOnly}
              onWho={askWho}
              onListen={onListen}
            />
          )
        })}
        {text.turns.length === 0 && note.transcript.state !== 'done' && (
          <p className="vn-cap">{t('emptyNote')}</p>
        )}
        {writing && <p className="vn-cap">{t('moreComing')}</p>}
      </div>
      {asking && (
        <Menu
          anchor={asking.anchor}
          title={t('whoSaid')}
          onClose={() => setAsking(null)}
          items={[
            ...note.transcript.speakers
              .flatMap(({ id }) => order.get(id) ?? [])
              .sort((a, b) => a.i - b.i)
              .map(({ id, name, i }) => ({
                key: id,
                checked: open.turn(asking.turn)?.speaker === id,
                content: (
                  <>
                    <span className="vn-spot" data-color={i} />
                    <bdi>{name}</bdi>
                  </>
                ),
                run: () => open.edit(setTurnSpeaker(open.note, asking.turn, id)),
              })),
            {
              key: 'new',
              checked: false,
              content: (
                <>
                  <Icon name="plus" />
                  {t('newSpeaker')}
                </>
              ),
              run: () => open.edit(setTurnToNewSpeaker(open.note, asking.turn)),
            },
          ]}
        />
      )}
    </main>
  )
}
