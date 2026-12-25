import { VoiceNoteError } from '../model/errors'
import { isRecord, isSoundName, parseManifest, parseNotes, parseTranscript } from '../model/parse'
import type { VoiceNote } from '../model/types'
import { joinChunks, type ByteSink, type ByteSource } from './bytes'
import { STORED } from './zip-format'
import { openZip, unpack, type ZipArchive, type ZipEntry } from './zip-reader'

export const JSON_NAMES = {
  manifest: 'manifest.json',
  transcript: 'transcript.json',
  notes: 'notes.json',
} as const

/** `damaged`: what could be read is in the note, the rest was guessed or left out. */
export type PartIssue = 'missing' | 'damaged' | null

export interface OpenedNote {
  note: VoiceNote
  /** Made by a newer version. Show it, do not change it. `writeNote` refuses it. */
  readOnly: boolean
  issues: { manifest: PartIssue; transcript: PartIssue; notes: PartIssue }
  /**
   * Sound files whose length was lost with the manifest. They stand at length 0
   * until the app measures them and calls `withSoundLengths`.
   */
  unmeasured: readonly string[]
  /**
   * Where each sound lies in the note file, for a player that reads ranges. A
   * sound that another program compressed is not here: use `copySound`.
   */
  sounds: ReadonlyMap<string, { start: number; end: number }>
  archive: ZipArchive
}

export async function openNote(
  source: ByteSource,
  options: { now?: Date } = {},
): Promise<OpenedNote> {
  const archive = await openZip(source)
  const manifestJson = await readJson(archive, JSON_NAMES.manifest)
  const transcriptJson = await readJson(archive, JSON_NAMES.transcript)
  const notesJson = await readJson(archive, JSON_NAMES.notes)
  const readable = archive.entries.filter(
    (entry) => isSoundName(entry.name) && entry.dataStart !== null,
  )

  const { transcript, damaged: textDamaged } = parseTranscript(transcriptJson.value)
  const { notes, damaged: notesDamaged } = parseNotes(notesJson.value)
  const parsed = parseManifest(manifestJson.value, {
    soundNames: [...new Set(readable.map((entry) => entry.name))].sort(),
    textEndMs: transcript.turns.reduce((end, turn) => Math.max(end, turn.endMs), 0),
    now: options.now ?? new Date(),
  })
  if (parsed.damaged && readable.length === 0 && transcript.turns.length === 0) {
    throw new VoiceNoteError('not-a-note', 'the ZIP holds neither sound nor text of a note')
  }

  const sounds = new Map<string, { start: number; end: number }>()
  for (const { name, dataStart, header } of readable) {
    if (dataStart === null || header.method !== STORED) continue
    sounds.set(name, { start: dataStart, end: dataStart + header.size })
  }
  const issue = (missing: boolean, damaged: boolean): PartIssue =>
    missing ? 'missing' : damaged ? 'damaged' : null
  return {
    note: { manifest: parsed.manifest, transcript, notes },
    readOnly: [manifestJson, transcriptJson, notesJson].some(
      ({ value }) => isRecord(value) && typeof value.version === 'number' && value.version > 1,
    ),
    issues: {
      manifest: issue(manifestJson.missing, parsed.damaged),
      transcript: issue(transcriptJson.missing, textDamaged),
      notes: issue(notesJson.missing, notesDamaged),
    },
    unmeasured: parsed.unmeasured,
    sounds,
    archive,
  }
}

/** The last entry wins when a name is there twice, as it does in other readers. */
export function findEntry({ entries }: ZipArchive, name: string): ZipEntry | undefined {
  return entries.filter((entry) => entry.name === name).pop()
}

async function readJson(
  archive: ZipArchive,
  name: string,
): Promise<{ missing: boolean; value: unknown }> {
  const entry = findEntry(archive, name)
  if (entry === undefined) return { missing: true, value: null }
  const chunks: Uint8Array[] = []
  try {
    await unpack(archive, entry, (chunk) => void chunks.push(chunk))
    const text = new TextDecoder('utf-8', { fatal: true }).decode(joinChunks(chunks))
    return { missing: false, value: JSON.parse(text) }
  } catch (error) {
    // A disk that fails for a moment is not damage. Opening the note without its
    // text then would let the next save write over it.
    if (error instanceof VoiceNoteError && error.code === 'read-failed') throw error
    return { missing: false, value: null }
  }
}

/** Copies one sound out of the note, compressed inside it or not. */
export async function copySound(
  { archive }: OpenedNote,
  file: string,
  sink: ByteSink,
): Promise<void> {
  const entry = findEntry(archive, file)
  if (entry === undefined || !isSoundName(file)) {
    throw new VoiceNoteError('missing-sound', 'the note has no such sound')
  }
  await unpack(archive, entry, (chunk) => sink.write(chunk))
}
