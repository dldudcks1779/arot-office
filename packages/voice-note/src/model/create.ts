import { newNoteId } from './ids'
import type { AudioSegment, Gap, Manifest, NoteItem, Notes, Transcript, VoiceNote } from './types'

/** A piece of sound before it has a place in note time. */
export type NewSegment = Omit<AudioSegment, 'startMs'>

/** Puts pieces one after another with no space between them. */
export function layOut(segments: readonly NewSegment[], fromMs = 0): AudioSegment[] {
  let startMs = fromMs
  return segments.map((segment) => {
    const placed = { ...segment, startMs }
    startMs += segment.durationMs
    return placed
  })
}

export const endOfSound = (audio: readonly AudioSegment[]): number =>
  audio.reduce((end, segment) => Math.max(end, segment.startMs + segment.durationMs), 0)

export const emptyTranscript = (): Transcript => ({
  version: 1,
  state: 'none',
  nextMs: 0,
  speakers: [],
  turns: [],
  lanes: [],
})

export const emptyNotes = (): Notes => ({ version: 1, items: [], gaps: [] })

/** Keeps equal times in the order they were added. */
export const byTime = <T extends { atMs: number }>(items: readonly T[]): T[] =>
  [...items].sort((a, b) => a.atMs - b.atMs)

/** A note that holds sound and no text yet: a finished recording or an opened sound file. */
export function createNote(options: {
  segments: readonly NewSegment[]
  createdAt: string
  language?: string
  items?: readonly NoteItem[]
  gaps?: readonly Gap[]
}): VoiceNote {
  const audio = layOut(options.segments)
  const manifest: Manifest = {
    format: 'voicenote',
    version: 1,
    id: newNoteId(),
    createdAt: options.createdAt,
    durationMs: endOfSound(audio),
    language: options.language ?? 'auto',
    audio,
    soundRemoved: false,
    models: { transcribe: null, diarize: null },
  }
  const notes = {
    ...emptyNotes(),
    items: byTime(options.items ?? []),
    gaps: byTime(options.gaps ?? []),
  }
  return { manifest, transcript: emptyTranscript(), notes }
}

/** Gives sound whose length was lost with the manifest its length, keyed by `file`. */
export function withSoundLengths(note: VoiceNote, lengths: ReadonlyMap<string, number>): VoiceNote {
  const audio = layOut(
    note.manifest.audio.map((segment) => ({
      ...segment,
      durationMs: Math.round(lengths.get(segment.file) ?? segment.durationMs),
    })),
  )
  return { ...note, manifest: { ...note.manifest, audio, durationMs: endOfSound(audio) } }
}
