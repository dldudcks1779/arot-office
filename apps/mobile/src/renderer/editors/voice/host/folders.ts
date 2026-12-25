/** The work folders of voice notes on this phone (`src-tauri/src/voice/folders.rs`). */
import {
  newId,
  newNoteId,
  parseHeard,
  type FinishedSession,
  type FolderNote,
  type Folders,
  type Heard,
  type HeardFile,
  type KeptDraft,
  type NoteItem,
  type SoundTool,
  type WorkFolder,
} from '@genoffice/voice-note'
import { VoiceRefusal, type VoiceBridge, type VoiceFolder } from '@genoffice/mobile-bridge/voice'

const KINDS = ['recording', 'import', 'append', 'transcribe']
const isRedo = (file: HeardFile): boolean => file === 'redo.json'

function parse<T>(text: string | null): T | null {
  if (text === null) return null
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null ? (value as T) : null
  } catch {
    return null
  }
}

const AGAIN_MS = 200
/** How long a folder may still be held by a recorder, or an engine, that is just leaving. */
const HELD_FOR_MS = 10_000
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))
const isHeld = (error: unknown): boolean =>
  error instanceof VoiceRefusal && ['in-use', 'locked'].includes(error.word)

export class PhoneFolders implements Folders {
  /**
   * Folders the engine goes on with while nobody has the note open. What it writes there is not
   * known here, so nothing of it may go. With the file of each note, or null.
   */
  readonly behind = new Map<string, string | null>()
  /** When the app itself stopped the engine in a folder: that is no wish of the person. */
  private readonly ownStops = new Map<string, number>()

  constructor(private readonly bridge: VoiceBridge) {}

  async stopHearing(name: string): Promise<void> {
    this.ownStops.set(name, Date.now())
    await this.bridge.stopHearing(name)
  }

  /** The engine ended in a folder that nobody has open, and is not to go on there by itself. */
  async keepStopped(name: string, why: 'stopped' | 'died'): Promise<void> {
    const own = this.ownStops.get(name)
    this.ownStops.delete(name)
    if (why === 'stopped' && own !== undefined && Date.now() - own < HELD_FOR_MS) return
    const note = await this.readNote(name)
    if (note && !note.stopped) await this.writeNote(name, { ...note, stopped: true })
  }

  async create(note: FolderNote, name: string = newId()): Promise<string> {
    await this.writeNote(name, note)
    return name
  }

  async list(): Promise<WorkFolder[]> {
    const found: WorkFolder[] = []
    for (const folder of await this.bridge.folders()) {
      const note = await this.noteOf(folder)
      if (note) found.push({ name: folder.name, note })
    }
    return found
  }

  async names(): Promise<string[]> {
    return (await this.bridge.folders()).map(({ name }) => name)
  }

  private async look(name: string): Promise<VoiceFolder | null> {
    return (await this.bridge.folders()).find((folder) => folder.name === name) ?? null
  }

  /**
   * A folder that lost its `note.json` but holds sound is a recording: it has to be
   * found again.
   */
  private async noteOf({
    name,
    note: text,
    soundBytes,
    createdMs,
  }: VoiceFolder): Promise<FolderNote | null> {
    const note = parse<FolderNote>(text)
    if (note?.gone) return null
    if (note && typeof note.id === 'string' && KINDS.includes(note.kind)) return note
    if (soundBytes === 0) return null
    const made: FolderNote = {
      id: newNoteId(),
      kind: 'recording',
      language: 'auto',
      createdAt: new Date(createdMs || Date.now()).toISOString(),
      savedPath: null,
    }
    await this.writeNote(name, made)
    return made
  }

  async readNote(name: string): Promise<FolderNote | null> {
    const folder = await this.look(name)
    return folder && this.noteOf(folder)
  }

  async writeNote(name: string, note: FolderNote): Promise<void> {
    await this.bridge.writeFolder(name, 'note.json', JSON.stringify(note))
  }

  async readItems(name: string): Promise<NoteItem[]> {
    const text = await this.bridge.readFolder(name, 'notes.json')
    const notes = parse<{ items?: NoteItem[] }>(text)
    return Array.isArray(notes?.items) ? [...notes.items] : []
  }

  async writeItems(name: string, items: readonly NoteItem[]): Promise<void> {
    await this.bridge.writeFolder(name, 'notes.json', JSON.stringify({ version: 1, items }))
  }

  async readHeard(name: string, file: HeardFile): Promise<Heard | null> {
    const text = await this.bridge.readFolder(name, file)
    return text === null ? null : parseHeard(text).heard
  }

  /** The engine has written it there before it was told of. */
  async addHeard(): Promise<void> {}

  /** The engine may still be at it, for an app that was closed. Then it has to let go first. */
  async removeHeard(name: string, file: HeardFile): Promise<void> {
    for (const end = Date.now() + HELD_FOR_MS; ;) {
      try {
        await this.bridge.dropHeard(name, isRedo(file))
        return
      } catch (error) {
        if (!isHeld(error) || Date.now() > end) throw error
        await this.stopHearing(name)
        await pause(AGAIN_MS)
      }
    }
  }

  async readDraft(name: string): Promise<KeptDraft | null> {
    const draft = parse<KeptDraft>(await this.bridge.readFolder(name, 'draft.json'))
    return draft?.transcript && draft.notes ? draft : null
  }

  async writeDraft(name: string, draft: KeptDraft): Promise<void> {
    await this.bridge.writeFolder(name, 'draft.json', JSON.stringify(draft))
  }

  /** Tried once: when the engine still holds the note, the next opening tries again. */
  async adoptRedo(name: string): Promise<void> {
    await this.bridge.adoptHeard(name)
  }

  async removeDraft(name: string): Promise<void> {
    await this.bridge.removeFolder(name, 'draft')
  }

  async soundBytes(name: string): Promise<number> {
    return (await this.look(name))?.soundBytes ?? 0
  }

  async soundFiles(name: string): Promise<readonly { file: string; size: number }[]> {
    return (await this.look(name))?.sounds ?? []
  }

  async finishedLength(name: string): Promise<number | null> {
    return (await this.look(name))?.finishedMs ?? null
  }

  readSession(name: string): Promise<string | null> {
    return this.bridge.readFolder(name, 'session.json')
  }

  async discard(name: string): Promise<void> {
    await this.bridge.removeFolder(name, 'folder')
  }

  async soundIsSaved(name: string, path: string, keepText: boolean, id?: string): Promise<void> {
    const note = await this.readNote(name)
    if (!note) return
    const { base: _base, audio: _audio, ...rest } = note
    const saved: FolderNote = { ...rest, ...(id && { id }), kind: 'transcribe', savedPath: path }
    await this.writeNote(name, saved)
    await this.bridge.removeFolder(name, keepText ? 'sound' : 'folder')
  }

  async removeText(name: string): Promise<void> {
    if (this.behind.has(name)) return
    await this.bridge.removeFolder(name, 'text')
  }
}

export const phoneSoundTool = (bridge: VoiceBridge): SoundTool => {
  return {
    isHeld,
    async recover(folder, heldForMs = HELD_FOR_MS) {
      for (const end = Date.now() + heldForMs; ;) {
        try {
          return (await bridge.recover(folder)) as FinishedSession
        } catch (error) {
          if (!isHeld(error) || Date.now() > end) throw error
          await pause(AGAIN_MS)
        }
      }
    },
    // Only a note that lost its manifest needs it. Its sound then has no length, and is kept.
    measure: () => Promise.reject(new VoiceRefusal('not-available')),
  }
}
