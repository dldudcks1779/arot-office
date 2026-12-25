/**
 * What one answer of the AI does to the note. All of it is one step of the note's
 * history, so that one undo takes it back, by the card under the answer as well as
 * with the keys.
 */
import type { VoiceNote } from '@genoffice/voice-note'
import type { NoteBookForAi } from '../note/note-book'

export interface NoteAiHost {
  open: NoteBookForAi
  /** the name of the note */
  title: string
  readOnly: boolean
  /** the answer whose changes are marked on the note */
  marked: AiRun | null
  onMark(run: AiRun | null): void
}

let runs = 0

export class AiRun {
  /** how many corrections and names */
  places = 0
  /** The text of every turn that was corrected, as it was before. */
  readonly before = new Map<string, string>()
  /** What everybody was called who got another name; null for a number. */
  readonly names = new Map<string, string | null>()
  private readonly answer = `ai ${++runs}`

  edit(host: NoteAiHost, next: VoiceNote, places: number): void {
    const { note } = host.open
    const texts = new Map(note.transcript.turns.map(({ id, text }) => [id, text]))
    for (const { id, text } of next.transcript.turns) {
      const was = texts.get(id)
      if (was !== undefined && was !== text && !this.before.has(id)) this.before.set(id, was)
    }
    const names = new Map(note.transcript.speakers.map(({ id, name }) => [id, name]))
    for (const { id, name } of next.transcript.speakers) {
      const was = names.get(id)
      if (was !== undefined && was !== name && !this.names.has(id)) this.names.set(id, was)
    }
    host.open.editForAi(next, this.answer)
    this.places += places
    host.onMark(this)
  }

  /** All of it, or false with nothing changed when the person edited the note since. */
  takeBack(host: NoteAiHost): boolean {
    if (!host.open.undoAi(this.answer)) return false
    host.onMark(null)
    return true
  }
}
