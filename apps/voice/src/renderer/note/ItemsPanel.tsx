/** Marks and memos of a note, in a list and between its text. They belong to the same history as the text. */
import { memo, type ReactElement } from 'react'
import { editItem, formatNoteTime, removeItem, type NoteItem } from '@genoffice/voice-note'
import { IconButton } from '../components/controls'
import { Icon } from '../components/icons'
import { ItemText } from '../components/ItemText'
import { useI18n } from '../i18n/locale'
import type { OpenNote } from './open-note'

interface ItemProps {
  item: NoteItem
  open: OpenNote
  readOnly: boolean
  onListen(atMs: number): void
}

function Time({ item, onListen }: Pick<ItemProps, 'item' | 'onListen'>): ReactElement {
  const { t } = useI18n()
  const time = formatNoteTime(item.atMs)
  return (
    <button
      type="button"
      className="vn-time vn-seek"
      aria-label={t('listenFrom', { time })}
      onClick={() => onListen(item.atMs)}
    >
      {time}
    </button>
  )
}

function Words({
  item,
  mark,
  open,
  readOnly,
}: Omit<ItemProps, 'onListen'> & {
  /** stands where a mark has no words */
  mark: string
}): ReactElement {
  const { t } = useI18n()
  const time = formatNoteTime(item.atMs)
  return (
    <>
      <ItemText
        item={item}
        label={t('editMemo', { time })}
        mark={mark}
        onEdit={
          readOnly
            ? null
            : (text) => open.edit(editItem(open.note, item.id, text), `item ${item.id}`)
        }
      />
      {!readOnly && (
        <IconButton
          icon="trash"
          label={t('removeMemo', { time })}
          onClick={() => open.edit(removeItem(open.note, item.id))}
        />
      )}
    </>
  )
}

/** At its time in the text, in full. */
export const ItemInText = memo(function ItemInText({
  name,
  ...props
}: ItemProps & { name: string }): ReactElement {
  const { t } = useI18n()
  return (
    <div className="vn-item">
      <div className="vn-who">
        <span className="vn-name">
          <Icon name={props.item.kind === 'mark' ? 'flag' : 'pen'} />
          {name}
        </span>
        <Time {...props} />
      </div>
      <Words mark={t('writeMemo')} {...props} />
    </div>
  )
})

/** The first line of each; the one that is written in shows all of it. */
export function ItemsPanel({
  items,
  ...props
}: Omit<ItemProps, 'item'> & { items: readonly NoteItem[] }): ReactElement {
  const { t } = useI18n()
  return (
    <section>
      <h2>{t('items')}</h2>
      {items.length === 0 ? (
        <p className="vn-cap">{t('noItems')}</p>
      ) : (
        <ul className="vn-items">
          {items.map((item) => (
            <li key={item.id}>
              <Time item={item} onListen={props.onListen} />
              {item.kind === 'mark' && <Icon name="flag" />}
              <Words item={item} mark={t('mark')} {...props} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
