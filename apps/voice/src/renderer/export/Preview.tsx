/** How a document of the note will begin: its own words, in the order and with the parts that were chosen. */
import { useMemo, type ReactElement } from 'react'
import {
  formatNoteTime,
  itemsTable,
  noteToSrt,
  spokenTable,
  timelineOf,
  type ExportChoice,
  type ExportLabels,
  type Table,
  type TimelineEntry,
  type VoiceNote,
} from '@genoffice/voice-note'
import type { DocumentKind } from '../../shared/ipc'
import { useI18n } from '../i18n/locale'

/** More than a window full. The rest looks the same. */
const SHOWN_TURNS = 24
const SHOWN_ITEMS = 8

type Spoken = Extract<TimelineEntry, { kind: 'turn' | 'gap' }>
type Item = Extract<TimelineEntry, { kind: 'mark' | 'memo' }>

interface PreviewProps {
  note: VoiceNote
  labels: ExportLabels
  choice: ExportChoice
  kind: DocumentKind | 'voicenote'
}

export function Preview(props: PreviewProps): ReactElement {
  const { t } = useI18n()
  const { kind } = props
  const isTable = kind === 'xlsx' || kind === 'csv'
  return (
    <div className="vn-preview" role="region" aria-label={t('preview')} tabIndex={0}>
      {isTable ? (
        <Tables {...props} apart={kind === 'xlsx'} />
      ) : (
        <Pages {...props} subtitles={kind === 'srt'} />
      )}
    </div>
  )
}

/** `apart`: marks and memos have a sheet of their own. */
function Tables({ note, labels, choice, apart }: PreviewProps & { apart: boolean }): ReactElement {
  const { t } = useI18n()
  const tables = useMemo(
    () => [
      spokenTable(note, labels, choice, choice.items && !apart),
      ...(choice.items && apart ? [itemsTable(note, labels)] : []),
    ],
    [note, labels, choice, apart],
  )
  return (
    <>
      {tables.map(({ name, columns, rows }: Table, i) => (
        <table key={i}>
          {apart && <caption>{name}</caption>}
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.name}>{column.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, i === 0 ? SHOWN_TURNS : SHOWN_ITEMS).map((cells, y) => (
              <tr key={y}>
                {cells.map((cell, x) => (
                  <td key={x} dir="auto">
                    {cell !== null && typeof cell !== 'string'
                      ? formatNoteTime(cell.seconds * 1_000)
                      : cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ))}
      {tables.some(({ rows }, i) => rows.length > (i === 0 ? SHOWN_TURNS : SHOWN_ITEMS)) && (
        <p className="vn-cap">{t('previewMore')}</p>
      )}
    </>
  )
}

function Pages({
  note,
  labels,
  choice,
  subtitles,
}: PreviewProps & { subtitles: boolean }): ReactElement {
  const { t } = useI18n()
  const { spoken, items } = useMemo(() => {
    const all = timelineOf(note, labels)
    return {
      spoken: all.filter((one): one is Spoken => one.kind === 'turn' || one.kind === 'gap'),
      items: all.filter((one): one is Item => one.kind === 'mark' || one.kind === 'memo'),
    }
  }, [note, labels])
  const cues = useMemo(
    () => (subtitles ? noteToSrt(note, labels, choice).split('\n\n') : []),
    [subtitles, note, labels, choice],
  )
  const more = subtitles ? cues.length > SHOWN_TURNS : spoken.length > SHOWN_TURNS

  return (
    <>
      {subtitles ? (
        <pre dir="auto">{cues.slice(0, SHOWN_TURNS).join('\n\n')}</pre>
      ) : (
        <>
          <b className="vn-preview-title">{labels.title}</b>
          {spoken.slice(0, SHOWN_TURNS).map((entry, i) =>
            entry.kind === 'gap' ? (
              <p key={i}>
                <i>{entry.text}</i>
              </p>
            ) : (
              <p key={i} dir="auto">
                {choice.speakers && entry.speaker && <b>{entry.speaker} </b>}
                {choice.times && <span className="vn-time">{formatNoteTime(entry.atMs)}</span>}
                {((choice.speakers && entry.speaker) || choice.times) && <br />}
                {entry.text}
              </p>
            ),
          )}
        </>
      )}
      {more && <p className="vn-cap">{t('previewMore')}</p>}
      {!subtitles && choice.items && items.length > 0 && (
        <>
          <b>{labels.itemsHeading}</b>
          <ul>
            {items.slice(0, SHOWN_ITEMS).map((item, i) => (
              <li key={i} dir="auto">
                {formatNoteTime(item.atMs)} {item.lines.join('\n') || labels.mark}
              </li>
            ))}
          </ul>
          {items.length > SHOWN_ITEMS && <p className="vn-cap">{t('previewMore')}</p>}
        </>
      )}
    </>
  )
}
