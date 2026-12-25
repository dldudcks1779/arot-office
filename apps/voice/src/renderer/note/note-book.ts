/**
 * An open note as the text, the player and the AI need it. The window keeps it in
 * `OpenNote`, the phone app in a document of its own.
 */
import type { Turn, VoiceNote } from '@genoffice/voice-note'

export interface NoteBook {
  readonly note: VoiceNote
  turn(id: string): Turn | undefined
  /** Edits that follow one another with the same `group` are undone together. */
  edit(next: VoiceNote, group?: string): void
}

export interface NoteBookForAi extends NoteBook {
  /** One of the changes of an AI's answer, which are one step whatever comes between them. */
  editForAi(next: VoiceNote, answer: string): void
  /** False, with nothing changed, when somebody edited the note since. */
  undoAi(answer: string): boolean
}
