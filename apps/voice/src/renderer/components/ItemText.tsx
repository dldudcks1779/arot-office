import { useRef, type ReactElement } from 'react'
import type { NoteItem } from '@genoffice/voice-note'
import { TextBox } from './TextBox'
import { useTyped } from './use-typed'

/**
 * The text of a mark or a memo of a note, which can be written over. Every letter is
 * kept at once: a save does not take the keyboard out of the field first, and on a
 * phone Back takes the whole page away.
 */
export function ItemText({
  item,
  label,
  mark,
  onEdit,
}: {
  item: NoteItem
  label: string
  /** what a mark without words is called */
  mark: string
  /** null: it can only be read */
  onEdit: ((text: string) => void) | null
}): ReactElement {
  const [shown, type, leave] = useTyped(item.text)
  /** what it was when the person began to change it */
  const before = useRef<string | null>(null)
  const change = (value: string) => {
    before.current ??= item.text
    const text = value.trim()
    // A memo without a word would not be seen any more; there is a button to delete it.
    const kept = text === '' && item.kind === 'memo' ? before.current : text
    type(value, kept)
    if (kept !== item.text) onEdit?.(kept)
  }
  const done = () => {
    before.current = null
    leave()
  }
  return (
    <TextBox
      readOnly={!onEdit}
      aria-label={label}
      placeholder={item.kind === 'mark' ? mark : undefined}
      value={shown}
      onChange={(event) => change(event.target.value)}
      onBlur={done}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
        const text = before.current
        done()
        if (text !== null && text !== item.text) onEdit?.(text)
      }}
    />
  )
}
