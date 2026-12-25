/**
 * Puts a note together from where its parts lie: the file or the first folder,
 * then one layer for every recording added to it since. Pure, so that what a
 * crash, a save and "do not save" leave behind can be told without a disk.
 *
 * Two notes come out of it. `saved` is what belongs in the file: the text as it
 * was last saved, and what the engine has heard since. `edited` also has what a
 * person changed and did not save; it is null when there is nothing of the kind.
 */
import { withHeard } from '../merge/absorb'
import type { Heard } from '../merge/heard'
import { withGroups, withPairs } from '../model/alike'
import type { NewSegment } from '../model/create'
import type { Gap, NoteItem, VoiceNote } from '../model/types'
import { appendSound } from '../ops/sound'
import type { Draft, KeptDraft } from './host'

export interface Layer {
  /** Sound that comes after everything before this layer. Null: the layer adds none. */
  added: AddedSound | null
  heard: Heard | null
  draft: KeptDraft | null
}

/** Its times count from the beginning of this sound. */
export interface AddedSound {
  segments: readonly NewSegment[]
  startedAt: string
  items: readonly NoteItem[]
  gaps: readonly Gap[]
}

export interface Composed {
  saved: VoiceNote
  edited: VoiceNote | null
}

/** What a person can change, put onto a note with its sound and its breaks. */
export function withDraft(note: VoiceNote, draft: Draft): VoiceNote {
  return {
    manifest: { ...note.manifest, language: draft.language, models: draft.models },
    transcript: draft.transcript,
    notes: { ...draft.notes, gaps: note.notes.gaps },
  }
}

export const draftOf = ({ manifest, transcript, notes }: VoiceNote): Draft => ({
  language: manifest.language,
  models: manifest.models,
  transcript,
  notes,
})

/** When the note ended, as far as it can be told: its length and its breaks after its beginning. */
function endedAt({ manifest, notes }: VoiceNote): number {
  const breaks = notes.gaps.reduce((sum, gap) => sum + gap.lengthMs, 0)
  return Date.parse(manifest.createdAt) + manifest.durationMs + breaks
}

function withAdded(note: VoiceNote, added: AddedSound): VoiceNote {
  const from = note.manifest.durationMs
  const since = Date.parse(added.startedAt) - endedAt(note)
  return appendSound(note, {
    segments: added.segments,
    gapMs: Number.isFinite(since) ? since : 0,
    items: added.items.map((item) => ({ ...item, atMs: item.atMs + from })),
    gaps: added.gaps.map((gap) => ({ ...gap, atMs: gap.atMs + from })),
  })
}

/** Puts changes to one recording into a note in which it begins at `fromMs`. */
function withOwn(note: VoiceNote, { transcript, notes }: Draft, fromMs: number): VoiceNote {
  const moved = <T extends { startMs: number; endMs: number }>(one: T): T => ({
    ...one,
    startMs: one.startMs + fromMs,
    endMs: one.endMs + fromMs,
  })
  const before = note.transcript
  const known = new Set(before.speakers.map(({ id }) => id))
  const runs = new Set([...(before.alikeRuns ?? []), ...(transcript.alikeRuns ?? [])])
  const suggested = withPairs(
    withGroups(before, [...(before.alike ?? []), ...(transcript.alike ?? [])]),
    [...(before.notAlike ?? []), ...(transcript.notAlike ?? [])],
  )
  return {
    ...note,
    transcript: {
      ...suggested,
      ...(runs.size > 0 && { alikeRuns: [...runs] }),
      speakers: [...before.speakers, ...transcript.speakers.filter(({ id }) => !known.has(id))],
      turns: [
        ...before.turns.filter(({ startMs }) => startMs < fromMs),
        ...transcript.turns.map((turn) => ({ ...moved(turn), words: turn.words.map(moved) })),
      ],
      lanes: [
        ...before.lanes.filter(({ startMs }) => startMs < fromMs),
        ...transcript.lanes.map(moved),
      ],
      ...(before.nextMs >= fromMs && {
        nextMs: fromMs + transcript.nextMs,
        state: transcript.state,
      }),
    },
    notes: {
      ...note.notes,
      items: [
        ...note.notes.items.filter(({ atMs }) => atMs < fromMs),
        ...notes.items.map((item) => ({ ...item, atMs: item.atMs + fromMs })),
      ],
    },
  }
}

export function compose(base: VoiceNote, layers: readonly Layer[]): Composed {
  let saved = base
  let edited: VoiceNote | null = null
  for (const { added, heard, draft } of layers) {
    const fromMs = saved.manifest.durationMs
    if (added) {
      saved = withAdded(saved, added)
      edited = edited && withAdded(edited, added)
    }
    if (draft) {
      edited =
        draft.own && added ? withOwn(edited ?? saved, draft, fromMs) : withDraft(saved, draft)
    }
    if (heard) {
      saved = withHeard(saved, heard)
      edited = edited && withHeard(edited, heard)
    }
  }
  return { saved, edited }
}

/**
 * Marks whether the writing down goes on by itself. A note that is complete, or
 * has no text to come, is left alone.
 */
export function withStopped(note: VoiceNote, stopped: boolean): VoiceNote {
  const { transcript } = note
  const state = stopped
    ? 'stopped'
    : transcript.state !== 'stopped'
      ? transcript.state
      : transcript.nextMs > 0
        ? 'partial'
        : 'none'
  if (transcript.state === 'done' || transcript.state === state) return note
  return { ...note, transcript: { ...transcript, state } }
}
