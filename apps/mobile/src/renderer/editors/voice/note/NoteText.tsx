/** Who said what, in the order it was said, with the breaks of the recording and what was noted. */
import { memo, useMemo, type ReactElement, type RefObject } from 'react'
import { formatNoteTime, type Transcript, type Turn } from '@genoffice/voice-note'
import { TurnText } from '../../../../../../voice/src/renderer/editor/TurnText'
import { noteLabels } from '../../../../../../voice/src/shared/labels'
import { IconVoicePlay } from '../../../components/icons/voice'
import { iconPx } from '../../../ds'
import { useMobileLocale } from '../../../i18n'
import type { NoteView, VoiceDocument } from '../document'
import { colorOf, Who, type Person } from '../speakers/people'
import { ItemInText } from './ItemsSheet'

const HANGUL = /[가-힣]/

const BONES = [64, 48, 88, 72]

const TurnRow = memo(function TurnRow({
  doc,
  turn,
  name,
  color,
  coming,
  editing,
  onWho,
  onListen,
}: {
  readonly doc: VoiceDocument
  readonly turn: Turn
  readonly name: string
  readonly color: number
  /** It is known who speaks here, and the words are not written down yet. */
  readonly coming: boolean
  readonly editing: boolean
  /** null: the note can only be read */
  readonly onWho: ((turn: string) => void) | null
  /** null: there is no sound */
  readonly onListen: ((atMs: number) => void) | null
}): ReactElement {
  const { t } = useMobileLocale()
  const time = formatNoteTime(turn.startMs)
  const who = <Who color={color} name={name} />
  return (
    <div
      className="vn-turn voice-turn"
      data-coming={coming || undefined}
      data-korean={HANGUL.test(turn.text) || undefined}
    >
      <div className="voice-who">
        {coming || !onWho ? (
          <span className="voice-name">{who}</span>
        ) : (
          <button
            type="button"
            className="voice-name"
            aria-haspopup="dialog"
            aria-label={t('voiceChangeWho', { name })}
            onClick={() => onWho(turn.id)}
          >
            {who}
          </button>
        )}
        {turn.overlap && <span className="voice-caption">{t('voiceOverlapped')}</span>}
        {onListen ? (
          <button
            type="button"
            className="voice-time voice-seek"
            aria-label={t('voiceListenFrom', { time })}
            onClick={() => onListen(turn.startMs)}
          >
            <IconVoicePlay size={iconPx('s')} />
            {time}
          </button>
        ) : (
          <span className="voice-time">{time}</span>
        )}
      </div>
      {coming ? (
        <span
          className="voice-bone"
          style={{ width: `${BONES[Math.round(turn.startMs / 1_000) % BONES.length]}%` }}
        />
      ) : (
        <TurnText turn={turn} open={doc} label={t('voiceSaidBy', { name })} readOnly={!editing} />
      )}
    </div>
  )
})

export function NoteText({
  doc,
  view,
  text,
  people,
  editing,
  scroller,
  onWho,
  onListen,
}: {
  readonly doc: VoiceDocument
  readonly view: NoteView
  /** the transcript with the turns that are still to come */
  readonly text: Transcript
  readonly people: readonly Person[]
  readonly editing: boolean
  readonly scroller: RefObject<HTMLElement | null>
  readonly onWho: ((turn: string) => void) | null
  readonly onListen: ((atMs: number) => void) | null
}) {
  const { lang, t } = useMobileLocale()
  const { note } = view
  const labels = useMemo(() => noteLabels(lang), [lang])
  const written = useMemo(
    () => new Set(note.transcript.turns.map(({ id }) => id)),
    [note.transcript.turns],
  )
  const order = useMemo(() => new Map(people.map(({ id, name }, i) => [id, { name, i }])), [people])
  const { gaps, items } = note.notes
  // At one moment what was noted comes first, then the break: as in a document (`timelineOf`).
  const rows = useMemo(
    () =>
      [
        ...items.map((item) => ({ atMs: item.atMs, item })),
        ...gaps.map((gap) => ({ atMs: gap.atMs, gap })),
        ...text.turns.map((turn) => ({ atMs: turn.startMs, turn })),
      ].sort((a, b) => a.atMs - b.atMs),
    [text.turns, gaps, items],
  )

  return (
    <main ref={scroller} className="voice-text" aria-label={t('voiceText')}>
      <div className="voice-text-column">
        {rows.map((row, i) => {
          if ('item' in row) {
            const { item } = row
            const name = labels[item.kind]
            const readOnly = !editing
            return <ItemInText key={item.id} {...{ item, name, doc, readOnly, onListen }} />
          }
          if ('gap' in row) {
            const { atMs, lengthMs, reason } = row.gap
            return (
              <p key={`gap-${i}`} className="voice-gap">
                <span className="voice-time">{formatNoteTime(atMs)}</span>
                {labels.gap(lengthMs, reason as Parameters<typeof labels.gap>[1])}
              </p>
            )
          }
          const { turn } = row
          return (
            <TurnRow
              key={turn.id}
              doc={doc}
              turn={turn}
              name={order.get(turn.speaker)?.name ?? ''}
              color={colorOf(order.get(turn.speaker)?.i ?? 0)}
              coming={!written.has(turn.id)}
              editing={editing}
              onWho={onWho}
              onListen={onListen}
            />
          )
        })}
        {text.turns.length === 0 && note.transcript.state !== 'done' && (
          <p className="voice-caption">{t('voiceEmptyNote')}</p>
        )}
      </div>
    </main>
  )
}
