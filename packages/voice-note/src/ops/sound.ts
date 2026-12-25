/** Edits of the sound itself. The note only holds the list; the app moves the bytes. */

import { regroup } from '../model/alike'
import { byTime, endOfSound, layOut, type NewSegment } from '../model/create'
import { VoiceNoteError } from '../model/errors'
import type { Gap, NoteItem, Transcript, Turn, VoiceNote } from '../model/types'
import { wordPlaces } from './words'

/** The entry name for the next sound. `taken` is for names in the ZIP that the note does not list. */
export function nextSoundFile(
  note: VoiceNote,
  extension: string,
  taken: Iterable<string> = [],
): string {
  let last = 0
  for (const name of [...note.manifest.audio.map((segment) => segment.file), ...taken]) {
    last = Math.max(last, Number(/^audio\/(\d{1,9})\./.exec(name)?.[1] ?? 0))
  }
  return `audio/${String(last + 1).padStart(4, '0')}.${extension}`
}

/**
 * Puts newly recorded sound at the end. `items` and `gaps` are the ones made
 * while recording it, already in note time.
 */
export function appendSound(
  note: VoiceNote,
  added: {
    segments: readonly NewSegment[]
    /** How long ago, in real time, the note had ended. */
    gapMs: number
    items?: readonly NoteItem[]
    gaps?: readonly Gap[]
  },
): VoiceNote {
  const { manifest, transcript, notes } = note
  if (manifest.soundRemoved) {
    throw new VoiceNoteError('sound-removed', 'a note without its sound cannot be continued')
  }
  const atMs = manifest.durationMs
  const audio = [...manifest.audio, ...layOut(added.segments, atMs)]
  const gap: Gap = { atMs, lengthMs: Math.max(0, Math.round(added.gapMs)), reason: 'append' }
  return {
    manifest: { ...manifest, audio, durationMs: endOfSound(audio) },
    // There is more to write down now, and opening the note goes on with it.
    transcript: transcript.state === 'done' ? { ...transcript, state: 'partial' } : transcript,
    notes: {
      ...notes,
      items: byTime([...notes.items, ...(added.items ?? [])]),
      gaps: byTime([...notes.gaps, gap, ...(added.gaps ?? [])]),
    },
  }
}

/**
 * Removes everything after a note time: sound, text, lanes, marks, memos and
 * gaps. The break at that very time goes too, since nothing follows it any more;
 * a mark or memo made at that moment stays. A sound that runs across the time
 * gets a shorter length here, and the app must cut its bytes to match.
 */
export function cutAfter(note: VoiceNote, atMs: number): VoiceNote {
  const { manifest, transcript, notes } = note
  const end = Math.max(0, Math.round(atMs))
  if (end >= manifest.durationMs) return note
  const audio = manifest.audio
    .filter((segment) => segment.startMs < end)
    .map((segment) =>
      segment.startMs + segment.durationMs > end
        ? { ...segment, durationMs: end - segment.startMs }
        : segment,
    )
  return {
    manifest: { ...manifest, audio, durationMs: end },
    transcript: cutTranscript(transcript, end),
    notes: {
      ...notes,
      items: notes.items.filter((item) => item.atMs <= end),
      gaps: notes.gaps.filter((gap) => gap.atMs < end),
    },
  }
}

function cutTranscript(transcript: Transcript, end: number): Transcript {
  const turns: Turn[] = []
  for (const turn of transcript.turns) {
    const kept = turn.startMs < end ? cutTurn(turn, end) : null
    if (kept !== null) turns.push(kept)
  }
  const lanes = transcript.lanes
    .filter((lane) => lane.startMs < end)
    .map((lane) => (lane.endMs > end ? { ...lane, endMs: end } : lane))

  // People who only spoke after the cut go with it. A speaker that a person
  // added or named, and who has not spoken at all, stays.
  const spokeIn = ({ turns: said, lanes: heard }: Pick<Transcript, 'turns' | 'lanes'>) =>
    new Set([...said, ...heard].map((item) => item.speaker))
  const before = spokeIn(transcript)
  const after = spokeIn({ turns, lanes })
  const speakers = transcript.speakers.filter(({ id }) => after.has(id) || !before.has(id))

  const listed = new Set(speakers.map(({ id }) => id))

  const nextMs = Math.min(transcript.nextMs, end)
  const state = transcript.state !== 'none' && nextMs === end ? 'done' : transcript.state
  const cut = { ...transcript, state, nextMs, speakers, turns, lanes }
  return regroup(cut, (id) => (listed.has(id) ? id : null))
}

function cutTurn(turn: Turn, end: number): Turn | null {
  if (turn.endMs <= end) return turn
  const kept = turn.words.filter((word) => word.startMs < end)
  const firstGone = wordPlaces(turn)[kept.length]
  if (kept.length === 0 && firstGone !== undefined) return null
  return {
    ...turn,
    text: turn.text.slice(0, firstGone?.start).trimEnd(),
    words: kept.map((word) => (word.endMs > end ? { ...word, endMs: end } : word)),
    endMs: end,
  }
}

/** Takes the sound off the list without asking whether that is wise. */
export const withoutSound = (note: VoiceNote): VoiceNote => ({
  ...note,
  manifest: { ...note.manifest, audio: [], soundRemoved: true },
})

/**
 * "Delete the sound and keep the text". Only for a note that is written down
 * completely: the text can never be made again. This cannot be undone, so start
 * a new `NoteHistory` with the result instead of adding it to the old one.
 */
export function removeSound(note: VoiceNote): VoiceNote {
  if (note.transcript.state !== 'done') {
    throw new VoiceNoteError('not-transcribed', 'the sound is still needed for the text')
  }
  return note.manifest.soundRemoved ? note : withoutSound(note)
}
