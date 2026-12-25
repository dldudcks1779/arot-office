/** What the shell's own page knows about recordings. The editor itself has its own bridge. */

export interface RecordingNow {
  paused: boolean
}

/** A recording that is in no file yet. */
export interface UnsavedRecordingEntry {
  session: string
  /** ISO 8601 */
  createdAt: string
  /** null: it is being looked into, and cannot be deleted yet */
  durationMs: number | null
  bytes: number
  /** the name of the note it was added to, or null for a note of its own */
  addedTo: string | null
  /** Some of its sound could not be read; it is in no note. */
  unread: boolean
  /** why it ended when nobody ended it, or null */
  ended: 'disk' | 'app-absent' | 'system' | 'broken' | null
  /** the name of the audio file it was made of, or null for a recording */
  name: string | null
}

type Stop = () => void

export interface VoiceShellApi {
  recording(): Promise<RecordingNow | null>
  onRecording(handler: (now: RecordingNow | null) => void): Stop
  /** Brings the recording to the front, with a tab when it has none. */
  showRecording(): void
  unsaved(): Promise<UnsavedRecordingEntry[]>
  onUnsavedChanged(handler: () => void): Stop
  openUnsaved(session: string): void
  /** Asks first. */
  deleteUnsaved(session: string): Promise<void>
  /** The bytes the models for writing down speech take. */
  modelsSize(): Promise<number>
  removeModels(): Promise<void>
}

export const VOICE_SHELL_CHANNELS = {
  recording: 'voice-shell:recording',
  recordingChanged: 'voice-shell:recording-changed',
  showRecording: 'voice-shell:show-recording',
  unsaved: 'voice-shell:unsaved',
  unsavedChanged: 'voice-shell:unsaved-changed',
  openUnsaved: 'voice-shell:open-unsaved',
  deleteUnsaved: 'voice-shell:delete-unsaved',
  modelsSize: 'voice-shell:models-size',
  removeModels: 'voice-shell:remove-models',
} as const
