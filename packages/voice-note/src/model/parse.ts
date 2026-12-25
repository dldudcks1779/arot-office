/**
 * Turns parsed JSON into the note model, saving what can be saved.
 *
 * Nothing here throws: a note with broken text still has its sound. `damaged`
 * says that something had to be guessed or left out. Unknown keys stay on the
 * objects because every object is built by spreading the one from the file.
 */

import { readGroups, readPairs } from './alike'
import { endOfSound, emptyNotes, emptyTranscript, byTime, layOut } from './create'
import { newId, newNoteId } from './ids'
import type {
  AudioSegment,
  Gap,
  Lane,
  Manifest,
  ModelRef,
  NoteItem,
  Notes,
  Speaker,
  Transcript,
  TranscriptState,
  Turn,
  Word,
} from './types'

type Raw = Record<string, unknown>

export const isRecord = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const toMs = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : null

const toId = (value: unknown): string | null =>
  typeof value === 'string' && value !== ''
    ? value
    : typeof value === 'number'
      ? String(value)
      : null

export const SOUND_FOLDER = 'audio/'

/** A name that stays inside `audio/` when the entry is copied out to a folder. */
export function isSoundName(name: string): boolean {
  if (!name.startsWith(SOUND_FOLDER)) return false
  const file = name.slice(SOUND_FOLDER.length)
  if (file === '' || file === '.' || file === '..') return false
  return !/[\\/:]/.test(file) && [...file].every((character) => character >= ' ')
}

class Reader {
  damaged = false

  /** The value, or the fallback with the damage noted. */
  or<T>(value: T | null | undefined, fallback: T): T {
    if (value !== null && value !== undefined) return value
    this.damaged = true
    return fallback
  }

  list<T>(value: unknown, read: (raw: Raw) => T | null): T[] {
    const out: T[] = []
    for (const raw of this.or(Array.isArray(value) ? (value as unknown[]) : null, [])) {
      const item = isRecord(raw) ? read(raw) : null
      if (item === null) this.damaged = true
      else out.push(item)
    }
    return out
  }

  /** An id nothing else in this list has. */
  uniqueId(value: unknown, taken: Set<string>): string {
    const id = toId(value)
    if (id !== null && !taken.has(id)) {
      taken.add(id)
      return id
    }
    this.damaged = true
    return newId()
  }

  version(value: unknown): number {
    return this.or(typeof value === 'number' && value >= 1 ? value : null, 1)
  }
}

export function parseTranscript(value: unknown): { transcript: Transcript; damaged: boolean } {
  if (!isRecord(value)) return { transcript: emptyTranscript(), damaged: true }
  const reader = new Reader()

  const speakerIds = new Set<string>()
  const speakers = reader.list<Speaker>(value.speakers, (raw) => {
    const id = toId(raw.id)
    if (id === null || speakerIds.has(id)) return null
    speakerIds.add(id)
    const name = typeof raw.name === 'string' && raw.name !== '' ? raw.name : null
    return { ...raw, id, name }
  })
  const speakerOf = (raw: unknown, fallback: string | null): string | null => {
    const id = toId(raw) ?? fallback
    if (id !== null && !speakerIds.has(id)) {
      reader.damaged = true
      speakerIds.add(id)
      speakers.push({ id, name: null })
    }
    return id
  }

  const turnIds = new Set<string>()
  const lostSpeaker = newId()
  let endMs = 0
  const turns = reader
    .list<Turn>(value.turns, (raw) => {
      const words = reader.list<Word>(raw.words, (word) => {
        const start = toMs(word.startMs)
        const end = toMs(word.endMs)
        if (typeof word.text !== 'string' || start === null || end === null) return null
        return { ...word, text: word.text, startMs: start, endMs: Math.max(start, end) }
      })
      const spoken = words.map((word) => word.text).join(' ')
      if (typeof raw.text !== 'string' && spoken === '') return null
      const start = reader.or(toMs(raw.startMs), words[0]?.startMs ?? endMs)
      const end = reader.or(toMs(raw.endMs), words[words.length - 1]?.endMs ?? start)
      endMs = Math.max(start, end)
      return {
        ...raw,
        id: reader.uniqueId(raw.id, turnIds),
        speaker: speakerOf(raw.speaker, lostSpeaker)!,
        startMs: start,
        endMs,
        text: reader.or(typeof raw.text === 'string' ? raw.text : null, spoken),
        words,
        edited: raw.edited === true,
        overlap: raw.overlap === true,
      }
    })
    .sort((a, b) => a.startMs - b.startMs)

  const lanes = reader.list<Lane>(value.lanes, (raw) => {
    const speaker = speakerOf(raw.speaker, null)
    const start = toMs(raw.startMs)
    const end = toMs(raw.endMs)
    if (speaker === null || start === null || end === null || end < start) return null
    return { ...raw, speaker, startMs: start, endMs: end }
  })

  // A suggestion that cannot be read is left out; the text has lost nothing.
  const { alike, notAlike, alikeRuns, ...rest } = value
  const known = (raw: unknown): string | null => {
    const id = toId(raw)
    return id !== null && speakerIds.has(id) ? id : null
  }
  const groups = readGroups(alike, known)
  const pairs = readPairs(notAlike, known)
  const runs = Array.isArray(alikeRuns) ? alikeRuns.filter((run) => typeof run === 'string') : []

  const states: readonly unknown[] = ['none', 'partial', 'stopped', 'done']
  const state = states.includes(value.state) ? (value.state as TranscriptState) : null
  const transcript: Transcript = {
    ...rest,
    version: reader.version(value.version),
    state: reader.or(state, turns.length > 0 ? 'stopped' : 'none'),
    nextMs: reader.or(toMs(value.nextMs), turns[turns.length - 1]?.endMs ?? 0),
    speakers,
    turns,
    lanes,
    ...(groups.length > 0 && { alike: groups }),
    ...(pairs.length > 0 && { notAlike: pairs }),
    ...(runs.length > 0 && { alikeRuns: runs }),
  }
  return { transcript, damaged: reader.damaged }
}

export function parseNotes(value: unknown): { notes: Notes; damaged: boolean } {
  if (!isRecord(value)) return { notes: emptyNotes(), damaged: true }
  const reader = new Reader()
  const ids = new Set<string>()
  const items = reader.list<NoteItem>(value.items, (raw) => {
    const atMs = toMs(raw.atMs)
    if (atMs === null) return null
    const text = reader.or(typeof raw.text === 'string' ? raw.text : null, '')
    const kind = raw.kind === 'mark' || raw.kind === 'memo' ? raw.kind : null
    return {
      ...raw,
      id: reader.uniqueId(raw.id, ids),
      kind: reader.or(kind, text === '' ? 'mark' : 'memo'),
      atMs,
      text,
    }
  })
  const gaps = reader.list<Gap>(value.gaps, (raw) => {
    const atMs = toMs(raw.atMs)
    if (atMs === null) return null
    const lengthMs = reader.or(toMs(raw.lengthMs), 0)
    const reason = reader.or(typeof raw.reason === 'string' ? raw.reason : null, 'system')
    return { ...raw, atMs, lengthMs, reason }
  })
  const notes = {
    ...value,
    version: reader.version(value.version),
    items: byTime(items),
    gaps: byTime(gaps),
  }
  return { notes, damaged: reader.damaged }
}

export interface ManifestContext {
  /** Sound entries that are in the ZIP, in name order. */
  soundNames: readonly string[]
  /** Where the text ends: the length of a note that has lost its manifest and has no sound. */
  textEndMs: number
  now: Date
}

export function parseManifest(
  value: unknown,
  { soundNames, textEndMs, now }: ManifestContext,
): { manifest: Manifest; damaged: boolean; unmeasured: string[] } {
  const reader = new Reader()
  const raw = reader.or(isRecord(value) && value.format === 'voicenote' ? value : null, {})

  const known = new Map<string, AudioSegment>()
  const listing = new Reader()
  listing.list(raw.audio, (item) => {
    const durationMs = toMs(item.durationMs)
    if (typeof item.file !== 'string' || !isSoundName(item.file)) return null
    if (durationMs === null || known.has(item.file)) return null
    const source = item.source === 'imported' || item.source === 'recorded' ? item.source : null
    const { originalName, ...rest } = item
    known.set(item.file, {
      ...rest,
      ...(typeof originalName === 'string' ? { originalName } : {}),
      file: item.file,
      startMs: 0,
      durationMs,
      source: source ?? sourceOf(item.file),
    })
    return item
  })
  const unmeasured: string[] = []
  let segments = [...known.values()]
  if (listing.damaged) {
    reader.damaged = true
    segments = soundNames.map((file) => {
      const segment = known.get(file)
      if (segment !== undefined) return segment
      unmeasured.push(file)
      return { file, startMs: 0, durationMs: 0, source: sourceOf(file) }
    })
  }
  const audio = layOut(segments)

  const createdAt =
    typeof raw.createdAt === 'string' && !Number.isNaN(Date.parse(raw.createdAt))
      ? raw.createdAt
      : null
  const manifest: Manifest = {
    ...raw,
    format: 'voicenote',
    version: reader.version(raw.version),
    id: reader.or(toId(raw.id), newNoteId()),
    createdAt: reader.or(createdAt, now.toISOString()),
    durationMs: audio.length > 0 ? endOfSound(audio) : reader.or(toMs(raw.durationMs), textEndMs),
    language: typeof raw.language === 'string' && raw.language !== '' ? raw.language : 'auto',
    audio,
    soundRemoved: audio.length === 0 && (raw.soundRemoved === true || listing.damaged),
    models: parseModels(raw.models),
  }
  return { manifest, damaged: reader.damaged, unmeasured }
}

const sourceOf = (file: string): AudioSegment['source'] =>
  file.toLowerCase().endsWith('.opus') ? 'recorded' : 'imported'

function parseModels(value: unknown): Manifest['models'] {
  const raw = isRecord(value) ? value : {}
  const model = (item: unknown): ModelRef | null =>
    isRecord(item) && typeof item.file === 'string' && typeof item.sha256 === 'string'
      ? { ...item, file: item.file, sha256: item.sha256 }
      : null
  return { ...raw, transcribe: model(raw.transcribe), diarize: model(raw.diarize) }
}
