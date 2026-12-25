/**
 * The recordings that are in no note file yet. They stay until a person saves or
 * deletes them, however long that takes; nothing here looks at their age.
 */
import type { NoteHost, WorkFolder } from './host'
import { rescueChanges } from './kept-changes'

export interface UnsavedRecording {
  /** what to open: `createVoiceView({ session })` */
  session: string
  createdAt: string
  /**
   * Of everything that is not saved, with what was recorded onto it since. Null:
   * a recorder may still be at work in it. It is being looked into and cannot be
   * deleted yet.
   */
  durationMs: number | null
  bytes: number
  /** The recordings in it. More than one: deleting deletes them all, so say so. */
  parts: number
  /** The note file it was added to, without the path. Null: a note of its own. */
  addedTo: string | null
  /** Some of its sound could not be read. It is in no note, and kept as it is. */
  unread: boolean
  /** Why its last recording ended when nobody ended it. Null: a person did, or it is not known. */
  ended: RecordingEnd | null
  /** The name of the audio file it was made of, without its extension. Null: it was recorded. */
  name: string | null
}

/**
 * `disk`: there was no room left. `app-absent`: the app did not come back in time.
 * `system`: the device was shut down or the person signed out. `broken`: the
 * recorder itself was cut off, and what it had was put in order later.
 */
export type RecordingEnd = 'disk' | 'app-absent' | 'system' | 'broken'

const ENDS: Readonly<Record<string, RecordingEnd>> = {
  disk: 'disk',
  'app-absent': 'app-absent',
  system: 'system',
  recovered: 'broken',
}

/** @param session the text of `session.json` */
export function endOf(session: string | null): RecordingEnd | null {
  try {
    const { finishReason } = JSON.parse(session ?? '{}') as { finishReason?: unknown }
    return typeof finishReason === 'string' &&
      Object.prototype.hasOwnProperty.call(ENDS, finishReason)
      ? ENDS[finishReason]!
      : null
  } catch {
    return null
  }
}

/**
 * `held`: a recorder may still be at work in it. `has-changes`: what a person
 * changed in the note would be lost as well. Either way nothing was deleted.
 */
export type Deleted = 'deleted' | 'held' | 'has-changes'

/** Folders that belong together, the first one first. */
function groups(folders: readonly WorkFolder[]): WorkFolder[][] {
  const byNote = new Map<string, WorkFolder[]>()
  const names = new Set(folders.map(({ name }) => name))
  for (const folder of folders) {
    const { name, note } = folder
    if (note.savedPath !== null || note.kind === 'transcribe') continue
    const { base } = note
    const key =
      !base || ('sessionId' in base && !names.has(base.sessionId))
        ? name
        : 'sessionId' in base
          ? base.sessionId
          : `${base.path}\n${note.id}`
    byNote.set(key, [...(byNote.get(key) ?? []), folder])
  }
  const from = ({ note }: WorkFolder): number => note.base?.appendFromMs ?? 0
  return [...byNote.values()].map((group) => group.sort((a, b) => from(a) - from(b)))
}

/** A recorder that just ended leaves its folder in a moment. */
const LEAVES_WITHIN_MS = 2_000

/** What is live is being recorded, and is none of these. */
export interface UnsavedHost extends Pick<NoteHost, 'folders' | 'files' | 'tool' | 'isLive'> {
  /** A recording may run in a folder nobody knows. */
  isSearching(): boolean
}

export class UnsavedRecordings {
  constructor(private readonly host: UnsavedHost) {}

  async list(): Promise<UnsavedRecording[]> {
    await this.forgetLostVoices().catch(() => {})
    const found: UnsavedRecording[] = []
    for (const group of await this.groups()) {
      const durationMs = await this.lengthOfAll(group)
      const bytes = await Promise.all(group.map(({ name }) => this.host.folders.soundBytes(name)))
      const { name, note } = group[0]!
      // One that cannot be measured is listed for its bytes.
      if (durationMs === 0 && bytes.every((size) => size === 0)) continue
      found.push({
        session: name,
        createdAt: note.createdAt,
        durationMs,
        bytes: bytes.reduce((sum, size) => sum + size, 0),
        parts: group.length,
        addedTo: note.base && 'path' in note.base ? this.host.files.nameOf(note.base.path) : null,
        unread: group.some(({ note }) => note.unread === true),
        ended: durationMs === null ? null : await this.endOfLast(group),
        name: note.audio?.[0]?.originalName?.replace(/\.[^.]*$/, '') || null,
      })
    }
    return found.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  /**
   * [Delete] in the list, after the person was asked. The note it was added to
   * stays, with what was changed in it since. `alsoChanges`: the person knows that
   * those go too.
   */
  async delete(session: string, alsoChanges = false): Promise<Deleted> {
    const group = (await this.groups()).find(([first]) => first!.name === session) ?? []
    if ((await this.lengthOfAll(group)) === null) return 'held'
    const rescued = await rescueChanges(this.host, group).catch(() => false)
    if (!rescued && !alsoChanges) return 'has-changes'
    // The newest first: what is left after a crash is still a whole note.
    for (const { name } of group.reverse()) await this.host.folders.discard(name)
    return 'deleted'
  }

  /**
   * Voices that were to be compared stay beside a saved note (`FolderNote.voices`).
   * When its file is gone nobody opens it any more, and they go as well.
   */
  private async forgetLostVoices(): Promise<void> {
    const { folders, files } = this.host
    for (const { name, note } of await folders.list()) {
      if (note.kind !== 'transcribe' || !note.voices || note.savedPath === null) continue
      if (this.host.isLive(name) || (await files.exists(note.savedPath))) continue
      // Changes a person made, or a text that is being made, are something else.
      if ((await folders.readDraft(name)) || (await folders.readHeard(name, 'redo.json'))) continue
      await folders.removeText(name)
    }
  }

  /** Without the note that is being recorded onto right now. */
  private async groups(): Promise<WorkFolder[][]> {
    return groups(await this.host.folders.list()).filter(
      (group) => !group.some(({ name }) => this.host.isLive(name)),
    )
  }

  /** Asked after its length: one that was cut off has its reason only once it was put in order. */
  private async endOfLast(group: readonly WorkFolder[]): Promise<RecordingEnd | null> {
    const last = group[group.length - 1]!
    if (last.note.kind === 'import') return null
    return endOf(await this.host.folders.readSession(last.name).catch(() => null))
  }

  private async lengthOfAll(group: readonly WorkFolder[]): Promise<number | null> {
    const lengths = await Promise.all(group.map((folder) => this.lengthOf(folder)))
    return lengths.reduce<number | null>(
      (sum, length) => (sum === null || length === null ? null : sum + length),
      0,
    )
  }

  private async lengthOf({ name, note }: WorkFolder): Promise<number | null> {
    if (note.kind === 'import') {
      return (note.audio ?? []).reduce((sum, { durationMs }) => sum + durationMs, 0)
    }
    const finished = await this.host.folders.finishedLength(name)
    if (finished !== null) return finished
    if (this.host.isSearching()) return null
    return this.host.tool.recover(name, LEAVES_WITHIN_MS).then(
      ({ durationMs }) => durationMs,
      (error) => (this.host.tool.isHeld(error) ? null : 0),
    )
  }
}
