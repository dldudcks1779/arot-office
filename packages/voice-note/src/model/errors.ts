export type VoiceNoteErrorCode =
  /** Not a ZIP, or a ZIP with neither sound nor text of a note in it. */
  | 'not-a-note'
  | 'too-large'
  /** Made by a newer version; it can be read but not written. */
  | 'read-only'
  /** The bytes could not be read, or changed while they were copied. Trying again may work. */
  | 'read-failed'
  /** The bytes were read and are not what was stored. */
  | 'damaged'
  | 'missing-sound'
  | 'sound-removed'
  | 'not-transcribed'

/** The app words the message shown to people from `code`; `message` never holds note text or paths. */
export class VoiceNoteError extends Error {
  readonly code: VoiceNoteErrorCode

  constructor(code: VoiceNoteErrorCode, message: string, options?: { cause: unknown }) {
    super(message, options)
    this.name = 'VoiceNoteError'
    this.code = code
  }
}
