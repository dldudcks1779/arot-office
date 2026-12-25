/** A home for work folders, and stand-ins for the sound tool and the speech engine. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { HearNoteOptions, NoteToHear } from '@genoffice/speech'
import {
  heardStart,
  newNoteId,
  type NoteItem,
  type NoteKey,
  type FinishedSession,
  type Base,
  type FolderNote,
} from '@genoffice/voice-note'
import { NoteDoc, type DocHost } from '../src/main/note-doc'
import type { SpeechForNotes } from '../src/main/on-disk'
import { UnsavedRecordings } from '../src/main/unsaved'
import { VoiceTool } from '../src/main/voice-tool'
import { WorkFolders } from '../src/main/work-folders'

export const MODELS = {
  transcribe: { file: 't.gguf', sha256: 'a' },
  diarize: { file: 'd.gguf', sha256: 'b' },
}

/**
 * Waits for as long as the test may take: how fast the computer is decides nothing.
 * One that waits long says what for, in case the test runs out of time.
 */
export async function until(
  what: string,
  holds: () => unknown,
  saysAfterMs = 30_000,
): Promise<void> {
  const since = Date.now()
  let said = false
  while (!(await holds())) {
    if (!said && Date.now() - since > saysAfterMs) {
      said = true
      console.warn(`still waiting for ${what}`)
    }
    await new Promise((r) => setTimeout(r, 5))
  }
}

/** Reads `session.json` as the real tool does for a finished recording. */
class FakeTool extends VoiceTool {
  constructor() {
    super('ieum-voice-tool')
  }
  override recover(dir: string): Promise<FinishedSession> {
    return Promise.resolve(JSON.parse(readFileSync(join(dir, 'session.json'), 'utf8')))
  }
}

/** Says `w0 w1 …`, one word a second, in pieces of one second, as many as are allowed. */
export class FakeSpeech implements SpeechForNotes {
  readonly asked: NoteToHear[] = []
  running = 0
  absent: string[] = []
  word = 'w'
  /** How many voices take turns, a second each. One: nobody is asked about. */
  voices = 1
  /** What comparing the voices finds. */
  alike: number[][] = []
  private allowed = 0
  /** Runs that wait for a piece to be allowed. */
  private readonly waiting = new Set<() => void>()

  /** Everything that was allowed has been heard, and more was asked for. */
  get waits(): boolean {
    return this.waiting.size > 0
  }
  allow(pieces: number): void {
    this.allowed += pieces
    for (const wake of this.waiting) wake()
    this.waiting.clear()
  }
  /** Nothing of the test before is left: pieces it allowed would be written into the notes of this one. */
  begin(): void {
    this.asked.length = 0
    this.allowed = 0
    this.absent = []
    this.word = 'w'
    this.voices = 1
    this.alike = []
  }
  available(): boolean {
    return true
  }
  readonly models = {
    missing: (models: readonly { file: string }[]) =>
      Promise.resolve(this.absent.length > 0 ? (models as never) : []),
  }

  async hearNote(note: NoteToHear, { signal, onRecord, onProgress }: HearNoteOptions) {
    this.asked.push(note)
    this.running++
    try {
      if (note.alike === 'only') return await onRecord({ kind: 'alike', groups: this.alike })
      if (note.known === 'nothing') await onRecord(heardStart(note.fromMs, MODELS))
      if (note.known !== 'voices' && !note.grows) {
        onProgress?.({ step: 'voices', atMs: 0 })
        const stretches = Array.from({ length: Math.ceil(note.durationMs / 1_000) }, (_, i) => ({
          voice: this.voices === 1 ? 0 : (i % this.voices) + 1,
          startMs: i * 1_000,
          endMs: Math.min((i + 1) * 1_000, note.durationMs),
        }))
        await onRecord({ kind: 'voices', stretches })
      }
      if (note.alike === 'first') await onRecord({ kind: 'alike', groups: this.alike })
      for (let at = note.fromMs; at < note.durationMs; at += 1_000) {
        while (this.allowed === 0) {
          signal.throwIfAborted()
          await new Promise<void>((wake) => {
            this.waiting.add(wake)
            signal.addEventListener('abort', () => wake(), { once: true })
          })
        }
        signal.throwIfAborted()
        this.allowed--
        const text = `${this.word}${at / 1_000}`
        const times = { startMs: at, endMs: Math.min(at + 1_000, note.durationMs) }
        await onRecord({ kind: 'piece', ...times, text, words: [{ text, ...times }] })
      }
    } finally {
      this.running--
    }
  }
}

export interface RecordedOptions {
  finishReason?: string
  seconds?: number
  sound?: string
  items?: NoteItem[]
  gaps?: FinishedSession['gaps']
  note?: Partial<FolderNote>
  /** what a newer recording is added to */
  onto?: { id: string; base: Base }
}

export class Place {
  readonly dir = mkdtempSync(join(tmpdir(), '녹음 노트-'))
  readonly folders = new WorkFolders(join(this.dir, 'voice'))
  readonly speech = new FakeSpeech()
  readonly tool = new FakeTool()
  readonly live = new Set<string>()
  readonly host: DocHost = {
    folders: this.folders,
    tool: this.tool,
    speech: this.speech,
    soundForEngine: ({ place }) => Promise.resolve(place),
    isLive: (session) => this.live.has(session),
  }
  /** A recorder was left by the app before, and does not answer. */
  searching = false
  readonly unsaved = new UnsavedRecordings(
    this.folders,
    this.tool,
    this.host.isLive,
    () => this.searching,
  )
  readonly docs: NoteDoc[] = []

  file(name: string): string {
    return join(this.dir, name)
  }

  /** A work folder as the recorder and the app leave it when a recording ends. */
  async recorded({
    seconds = 3,
    sound = 'first sound',
    items = [],
    gaps = [],
    note = {},
    onto,
    finishReason,
  }: RecordedOptions = {}): Promise<string> {
    const createdAt = new Date(2026, 11, 20, 14, 30).toISOString()
    const name = await this.folders.create({
      id: onto?.id ?? newNoteId(),
      kind: onto ? 'append' : 'recording',
      language: 'ko',
      createdAt,
      savedPath: null,
      ...(onto && { base: onto.base }),
      ...note,
    })
    mkdirSync(this.folders.file(name, 'audio'))
    writeFileSync(this.folders.file(name, 'audio', '0001.opus'), sound)
    const durationMs = seconds * 1_000
    const audio = [{ file: 'audio/0001.opus', startMs: 0, durationMs }]
    const ended = { state: 'finished', durationMs, audio, gaps, finishReason }
    const session = { version: 1, startedAt: createdAt, ...ended }
    writeFileSync(this.folders.file(name, 'session.json'), JSON.stringify(session))
    if (items.length > 0) this.folders.writeItems(name, items)
    return name
  }

  async open(key: NoteKey): Promise<NoteDoc> {
    const doc = await NoteDoc.open(this.host, key)
    this.docs.push(doc)
    return doc
  }

  /** The app is gone: whatever it still had in hand does not happen. */
  async crash(doc: NoteDoc): Promise<void> {
    await doc.hearing.pause()
  }

  async remove(): Promise<void> {
    for (const doc of this.docs) await doc.hearing.pause()
    rmSync(this.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
}

export const textOf = (note: { transcript: { turns: readonly { text: string }[] } }): string =>
  note.transcript.turns.map(({ text }) => text).join(' ')
