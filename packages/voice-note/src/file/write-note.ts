import { VoiceNoteError } from '../model/errors'
import { SOUND_FOLDER } from '../model/parse'
import type { VoiceNote } from '../model/types'
import type { ByteSink, ByteSource } from './bytes'
import { findEntry, JSON_NAMES, type OpenedNote } from './read-note'
import { STORED } from './zip-format'
import { carriedPart, jsonPart, soundPart, unpackedPart, writeZip, type Part } from './zip-writer'

export interface WriteNoteOptions {
  note: VoiceNote
  /**
   * The note as it was opened, or null for one that has no file yet. Its sound
   * and its unknown entries are carried over, so its source must still read the
   * old file while the new one is written.
   */
  base?: OpenedNote | null
  /** Sound by `file` name that is new, or that replaces what `base` has. */
  sounds?: ReadonlyMap<string, ByteSource>
  sink: ByteSink
  /** False leaves out the ZIP entries this version does not know. */
  keepUnknown?: boolean
}

/**
 * Writes a whole note. The caller writes to a temporary file, swaps it in, and
 * opens the new file to get a fresh `base`: ranges in the old one are stale.
 */
export async function writeNote({
  note,
  base = null,
  sounds = new Map(),
  sink,
  keepUnknown = true,
}: WriteNoteOptions): Promise<void> {
  if (base?.readOnly) {
    throw new VoiceNoteError('read-only', 'the note was made by a newer version')
  }
  const parts: Part[] = [
    await jsonPart(JSON_NAMES.manifest, note.manifest),
    await textPart('transcript', note, base),
    await textPart('notes', note, base),
  ]

  const listed = new Set(note.manifest.audio.map((segment) => segment.file))
  const listedBefore = new Set(base?.note.manifest.audio.map((segment) => segment.file))
  for (const file of listed) {
    const part = soundOf(file, base, sounds)
    if (part !== null) parts.push(part)
    // A sound that was already unreadable when the note opened must not stop
    // the text from being saved. Any other gap is the caller's mistake.
    else if (!listedBefore.has(file)) {
      throw new VoiceNoteError('missing-sound', 'a new sound was not given')
    }
  }

  if (base !== null && keepUnknown) {
    const known = new Set<string>([...Object.values(JSON_NAMES), ...listed, ...listedBefore])
    for (const entry of base.archive.entries) {
      if (known.has(entry.name)) continue
      if (note.manifest.soundRemoved && entry.name.startsWith(SOUND_FOLDER)) continue
      const part = carriedPart(base.archive, entry)
      if (part !== null) parts.push(part)
    }
  }
  await writeZip(parts, sink)
}

/**
 * Text that has not changed keeps its old bytes. That also leaves a damaged
 * file as it was until something replaces it.
 */
async function textPart(
  key: 'transcript' | 'notes',
  note: VoiceNote,
  base: OpenedNote | null,
): Promise<Part> {
  const name = JSON_NAMES[key]
  if (base !== null && note[key] === base.note[key]) {
    const entry = findEntry(base.archive, name)
    const part = entry && carriedPart(base.archive, entry)
    if (part) return part
  }
  return jsonPart(name, note[key])
}

function soundOf(
  file: string,
  base: OpenedNote | null,
  sounds: ReadonlyMap<string, ByteSource>,
): Part | null {
  const given = sounds.get(file)
  if (given !== undefined) return soundPart(file, given)
  const entry = base && findEntry(base.archive, file)
  if (!base || !entry || entry.dataStart === null) return null
  return entry.header.method === STORED
    ? carriedPart(base.archive, entry)
    : unpackedPart(base.archive, entry)
}
