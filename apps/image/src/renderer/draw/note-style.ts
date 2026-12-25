import type { Note } from './annotation'

/** What the next note will look like; a selected note shows its own. */
export interface NoteStyle {
  color: string
  bold: boolean
  plate: string | null
  /** letter height */
  size: number
  /** line width */
  width: number
}

/** Sizes that can be read when the whole picture is in view. */
export function firstStyle(picture: { width: number; height: number }): NoteStyle {
  const side = Math.max(picture.width, picture.height)
  return {
    color: '#e03131',
    bold: true,
    plate: null,
    size: Math.max(12, Math.round(side / 24)),
    width: Math.max(2, Math.round(side / 220)),
  }
}

/** The highlighter keeps a style of its own: no one wants to write in its yellow. */
export function firstMarkerStyle(picture: { width: number; height: number }): NoteStyle {
  const style = firstStyle(picture)
  return { ...style, color: '#ffd43b', width: style.width * 5 }
}

export function styleOf(note: Note, rest: NoteStyle): NoteStyle {
  const { color } = note
  if (note.kind === 'text') {
    return { ...rest, color, bold: note.bold, plate: note.plate, size: note.size }
  }
  return note.kind === 'number'
    ? { ...rest, color, size: note.size }
    : { ...rest, color, width: note.width }
}

export function withStyle(note: Note, style: NoteStyle): Note {
  const { color, bold, plate, size, width } = style
  if (note.kind === 'text') return { ...note, color, bold, plate, size }
  return note.kind === 'number' ? { ...note, color, size } : { ...note, color, width }
}
