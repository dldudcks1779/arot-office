/** Marks and memos of a note, in a list and between its text. They belong to the same history as the text. */
import { memo } from 'react'
import { editItem, formatNoteTime, removeItem, type NoteItem } from '@genoffice/voice-note'
import { ItemText } from '../../../../../../voice/src/renderer/components/ItemText'
import {
  IconVoiceFlag,
  IconVoicePen,
  IconVoicePlay,
  IconVoiceTrash,
} from '../../../components/icons/voice'
import { Sheet } from '../../../components/Sheet'
import { IconButton, iconPx } from '../../../ds'
import { useMobileLocale } from '../../../i18n'
import type { VoiceDocument } from '../document'

interface ItemProps {
  readonly item: NoteItem
  readonly doc: VoiceDocument
  readonly readOnly: boolean
  /** null: there is nothing to hear */
  readonly onListen: ((atMs: number) => void) | null
}

function Time({ item, onListen }: Pick<ItemProps, 'item' | 'onListen'>) {
  const { t } = useMobileLocale()
  const time = formatNoteTime(item.atMs)
  if (!onListen) return <span className="voice-time">{time}</span>
  return (
    <button
      type="button"
      className="voice-time voice-seek"
      aria-label={t('voiceListenFrom', { time })}
      onClick={() => onListen(item.atMs)}
    >
      <IconVoicePlay size={iconPx('s')} />
      {time}
    </button>
  )
}

function Words({
  item,
  mark,
  doc,
  readOnly,
}: Omit<ItemProps, 'onListen'> & {
  /** stands where a mark has no words */
  readonly mark: string
}) {
  const { t } = useMobileLocale()
  const time = formatNoteTime(item.atMs)
  return (
    <ItemText
      item={item}
      label={t('voiceEditMemo', { time })}
      mark={mark}
      onEdit={
        readOnly ? null : (text) => doc.edit(editItem(doc.note, item.id, text), `item ${item.id}`)
      }
    />
  )
}

function Remove({ item, doc }: Pick<ItemProps, 'item' | 'doc'>) {
  const { t } = useMobileLocale()
  return (
    <IconButton
      label={t('voiceRemoveMemo', { time: formatNoteTime(item.atMs) })}
      icon={<IconVoiceTrash size={iconPx('m')} />}
      onClick={() => doc.edit(removeItem(doc.note, item.id))}
    />
  )
}

/** At its time in the text. */
export const ItemInText = memo(function ItemInText({
  name,
  ...props
}: ItemProps & { readonly name: string }) {
  const { t } = useMobileLocale()
  const { item, readOnly } = props
  const Icon = item.kind === 'mark' ? IconVoiceFlag : IconVoicePen
  return (
    <div className="voice-item" data-testid="voice-item">
      <div className="voice-who">
        <span className="voice-name">
          <Icon size={iconPx('s')} />
          {name}
        </span>
        <Time {...props} />
        {!readOnly && <Remove {...props} />}
      </div>
      {/* A mark mostly says nothing but its time. */}
      {(!readOnly || item.text !== '') && <Words mark={t('voiceWriteMemo')} {...props} />}
    </div>
  )
})

export function ItemsSheet({
  open,
  items,
  onClose,
  ...props
}: Omit<ItemProps, 'item'> & {
  readonly open: boolean
  readonly items: readonly NoteItem[]
  readonly onClose: () => void
}) {
  const { t } = useMobileLocale()
  return (
    <Sheet
      open={open}
      title={t('voiceItems')}
      closeLabel={t('voiceClose')}
      onClose={onClose}
      returnFocus={false}
      testId="voice-items"
    >
      <div className="voice-sheet">
        {items.length === 0 ? (
          <p className="mobile-muted">{t('voiceNoItems')}</p>
        ) : (
          <ul className="voice-memos">
            {items.map((item) => (
              <li key={item.id}>
                <Time item={item} onListen={props.onListen} />
                {item.kind === 'mark' && <IconVoiceFlag size={iconPx('s')} />}
                <Words item={item} mark={t('voiceMark')} {...props} />
                {!props.readOnly && <Remove item={item} {...props} />}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  )
}
