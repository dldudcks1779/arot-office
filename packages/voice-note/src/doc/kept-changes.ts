/**
 * Changes that are not saved are kept beside the newest recording of a note, and
 * cover the whole note. When that recording goes away, stands alone or cannot be
 * read, they have to come apart: what was changed before it belongs to the note.
 */
import { createNote } from '../model/create'
import type { VoiceNote } from '../model/types'
import { cutAfter } from '../ops/sound'
import { draftOf, withDraft } from './compose'
import type { Draft, FolderNote, Folders, KeptDraft, NoteHost, WorkFolder } from './host'
import { last, sameJson } from './small'

/** What was changed in everything that was said before this time. */
export function changesBefore(draft: Draft, atMs: number): Draft {
  const whole = withDraft(createNote({ segments: [], createdAt: '' }), draft)
  const manifest = { ...whole.manifest, durationMs: Number.MAX_SAFE_INTEGER }
  return draftOf(cutAfter({ ...whole, manifest }, atMs))
}

/** What was changed from this time on, counted from there. */
export function changesAfter({ transcript, notes, ...rest }: Draft, atMs: number): Draft {
  const moved = <T extends { startMs: number; endMs: number }>(one: T): T => ({
    ...one,
    startMs: one.startMs - atMs,
    endMs: one.endMs - atMs,
  })
  const turns = transcript.turns
    .filter(({ startMs }) => startMs >= atMs)
    .map((turn) => ({ ...moved(turn), words: turn.words.map(moved) }))
  const lanes = transcript.lanes.filter(({ startMs }) => startMs >= atMs).map(moved)
  const spoke = new Set([...turns, ...lanes].map(({ speaker }) => speaker))
  return {
    ...rest,
    transcript: {
      ...transcript,
      nextMs: Math.max(0, transcript.nextMs - atMs),
      speakers: transcript.speakers.filter(({ id }) => spoke.has(id)),
      turns,
      lanes,
    },
    notes: {
      ...notes,
      items: notes.items
        .filter((item) => item.atMs >= atMs)
        .map((item) => ({ ...item, atMs: item.atMs - atMs })),
    },
  }
}

/** Nothing was changed, or the note has it all. */
export const saysTheSame = (draft: Draft, note: VoiceNote): boolean =>
  sameJson(asStored(draftOf(withDraft(note, draft))), asStored(draftOf(note)))

/** As it comes back from a file. */
const asStored = (draft: Draft): unknown => JSON.parse(JSON.stringify(draft))

/** Puts changes to a saved note where they are found when its file is opened. */
export async function giveBack(
  folders: Folders,
  { id, language, path }: { id: string; language: string; path: string },
  draft: KeptDraft,
): Promise<void> {
  const there = last(
    (await folders.list())
      .filter(({ note }) => note.kind === 'transcribe' && note.id === id && note.savedPath === path)
      .sort((a, b) => a.note.createdAt.localeCompare(b.note.createdAt)),
  )
  const createdAt = new Date().toISOString()
  const note: FolderNote = { id, kind: 'transcribe', language, createdAt, savedPath: path }
  await folders.writeDraft(there?.name ?? (await folders.create(note)), draft)
}

/**
 * Before recordings that were added to a saved note are deleted: the changes to
 * the note itself go back to it. False: its file cannot be read, so they would be
 * lost, or never be seen again.
 */
export async function rescueChanges(
  { folders, files }: Pick<NoteHost, 'folders' | 'files'>,
  added: readonly WorkFolder[],
): Promise<boolean> {
  const first = added[0]?.note
  if (!first?.base || !('path' in first.base)) return true
  const drafts = await Promise.all(added.map(({ name }) => folders.readDraft(name)))
  const newest = last(drafts.filter((draft) => draft && !draft.own))
  if (!newest) return true
  const { path, appendFromMs } = first.base
  const there = await files.read(path).catch(() => null)
  if (there?.opened.note.manifest.id !== first.id) return false
  const before = changesBefore(newest, appendFromMs)
  if (saysTheSame(before, there.opened.note)) return true
  const { id, language } = first
  await giveBack(folders, { id, language, path }, { ...before, madeOn: newest.madeOn })
  return true
}
