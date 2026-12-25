/**
 * Writes down a recording while it goes on, so that little is left to do when it
 * ends. Nobody asked for it and nobody is told: it is only done where nobody
 * feels it, and makes way for everything else.
 *
 * What is said lies where it would lie afterwards, in the `heard.json` of the
 * recording: its start and pieces. Who said it can only be told of the whole sound;
 * the engine remembers what it heard of it by the name of the recording. Whoever
 * opens the note goes on from both (`NoteDoc`), to the same text as without this: no
 * piece is heard whose end later sound could move. Nothing is heard while the person
 * is asked whether to discard what followed a break, so nothing that is discarded was
 * ever written down.
 */
import { SpeechError, type NoteToHear } from '@genoffice/speech'
import type { FinishedSession } from '@genoffice/voice-note'
import type { LiveRecording } from '../shared/ipc'
import { hearer, type SpeechForNotes } from './on-disk'
import type { VoiceTool } from './voice-tool'
import type { WorkFolders } from './work-folders'

export interface AheadHost {
  live(): LiveRecording | null
  folders: WorkFolders
  tool: VoiceTool
  speech: SpeechForNotes
  /** Whether this computer has that much to spare now. */
  hasRoom(): boolean
}

const MINUTE = 60_000
/** Less new sound than this is not worth loading the model for. */
const WORTH_MS = 3 * MINUTE
/** Heard in one go. One that nothing was heard of yet is caught up with bit by bit. */
const MOST_MS = 10 * MINUTE
/** Between two goes, so that no fan runs all the time beside the microphone. */
const REST_MS = MINUTE
/** The last of the file is left alone: a piece is read a little past its end. */
const TAIL_MS = 1_000

/** The recorder needs nobody now, and the computer does not run on its battery. */
const isCalm = ({ trouble, status }: LiveRecording): boolean =>
  trouble === null &&
  status.state !== 'finished' &&
  status.confirmFromMs === null &&
  !status.power.battery

export class Ahead {
  private session: string | null = null
  /** How long the recording is when it is looked at again. */
  private dueMs = 0
  private run: AbortController | null = null
  private isOver = false

  constructor(private readonly host: AheadHost) {}

  /**
   * To be called whenever there is news of the recording, also of its end. What has to
   * stop then is told to at once; resolves when what this began is over.
   */
  async look(): Promise<void> {
    const live = this.isOver ? null : this.host.live()
    if (this.session !== (live?.session ?? null)) {
      this.session = live?.session ?? null
      this.dueMs = WORTH_MS
      this.run?.abort()
    }
    if (!live || !isCalm(live)) return this.run?.abort()
    const { durationMs } = live.status
    if (this.run || durationMs < this.dueMs) return
    this.dueMs = durationMs + REST_MS
    if (this.host.hasRoom()) await this.begin(live.session)
  }

  /** The app ends. */
  end(): void {
    this.isOver = true
    void this.look()
  }

  private async begin(session: string): Promise<void> {
    const run = new AbortController()
    this.run = run
    const dueMs = await this.hear(session, run.signal).catch((error) =>
      // An engine that fails would do so every time: this one is written down after its end.
      error instanceof SpeechError && !run.signal.aborted ? Infinity : 0,
    )
    this.run = null
    if (this.session !== session) return
    this.dueMs = Math.max(dueMs, (this.host.live()?.status.durationMs ?? 0) + REST_MS)
  }

  /** Resolves with the length at which there is enough to hear again. */
  private async hear(session: string, signal: AbortSignal): Promise<number> {
    const { folders, tool, speech } = this.host
    if (await hearer(speech, tool).cannot()) return 0
    const note = await folders.readNote(session)
    const heard = await folders.readHeard(session, 'heard.json')
    const written = await folders.readSession(session)
    if (!note || written === null) return 0
    const { audio, gaps } = JSON.parse(written) as FinishedSession
    // Every time is one of the note, as after the end.
    const beginsMs = note.base?.appendFromMs ?? 0
    const sounds = audio.map(({ file, startMs, durationMs }) => ({
      path: folders.file(session, ...file.split('/')),
      startMs: beginsMs + startMs,
      durationMs,
    }))
    const last = sounds.at(-1)
    if (!last) return 0
    // The recorder also counts what is not in the file yet.
    const [lengthMs = 0] = await tool.measure([last])
    const endMs = last.startMs + lengthMs - TAIL_MS
    let nextMs = heard?.nextMs ?? beginsMs
    if (endMs - nextMs >= WORTH_MS) {
      const order: NoteToHear = {
        recording: session,
        sounds,
        tool: tool.program,
        durationMs: Math.min(endMs, nextMs + MOST_MS),
        gaps: gaps.map(({ atMs }) => beginsMs + atMs),
        language: note.language,
        fromMs: nextMs,
        known: heard ? 'start' : 'nothing',
        grows: true,
      }
      await speech.hearNote(order, {
        signal,
        onRecord: async (record) => {
          if (signal.aborted) return
          await folders.addHeard(session, 'heard.json', record)
          if (record.kind === 'piece') nextMs = record.endMs
        },
      })
    }
    return nextMs - beginsMs + WORTH_MS + TAIL_MS
  }
}
