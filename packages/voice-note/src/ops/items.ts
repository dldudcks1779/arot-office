import { byTime } from '../model/create'
import { newId } from '../model/ids'
import type { NoteItem, VoiceNote } from '../model/types'

const withItems = (note: VoiceNote, items: readonly NoteItem[]): VoiceNote => ({
  ...note,
  notes: { ...note.notes, items },
})

/**
 * The list with one more in it, in time order. Among those of the same time it stands
 * right behind `after`, or before all of them for null, and last when that is left out.
 */
export function placeItem(
  items: readonly NoteItem[],
  item: NoteItem,
  after?: string | null,
): NoteItem[] {
  const next = items.filter(({ id }) => id !== item.id)
  const behind = after == null ? -1 : next.findIndex(({ id }) => id === after)
  next.splice(after === null ? 0 : behind < 0 ? next.length : behind + 1, 0, item)
  return byTime(next)
}

/** Adds a mark or a memo at a note time. */
export function addItem(note: VoiceNote, item: Omit<NoteItem, 'id'>, id = newId()): VoiceNote {
  const atMs = Math.max(0, Math.min(note.manifest.durationMs, Math.round(item.atMs)))
  return withItems(note, byTime([...note.notes.items, { ...item, id, atMs }]))
}

export function editItem(note: VoiceNote, id: string, text: string): VoiceNote {
  const { items } = note.notes
  if (!items.some((item) => item.id === id && item.text !== text)) return note
  return withItems(
    note,
    items.map((item) => (item.id === id ? { ...item, text } : item)),
  )
}

export function removeItem(note: VoiceNote, id: string): VoiceNote {
  const items = note.notes.items.filter((item) => item.id !== id)
  return items.length === note.notes.items.length ? note : withItems(note, items)
}
