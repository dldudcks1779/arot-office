/**
 * Has one note written down: starts, pauses, goes on, and says how far it is.
 * What is heard is put away by the note; the line of the whole app is the engine's.
 */
import type { HeardRecord } from '../merge/heard'
import type { Hearer, HeardFile, HearingOrder, NoteHearing } from './host'

export interface HearingHost<Code extends string> {
  /** What to hear next and where it is put, or null when nothing is left. */
  next(signal: AbortSignal): Promise<HearingOrder | null>
  take(file: HeardFile, record: HeardRecord): Promise<void>
  /** A run came to its end; not called for one that was paused or failed. */
  complete(file: HeardFile): void
  /** Nothing is left but to see whether two voices are one person: it stays `idle` then. */
  onlyCompares(): boolean
  /** That came to its end, with an answer or without one; not called when it was paused. */
  compared(): void
  /** It could not go on; not called for a comparison, nor when it was paused. */
  failed(state: NoteHearing<Code>): void
  show(state: NoteHearing<Code>): void
}

interface Run {
  stop: AbortController
  ended: Promise<void>
}

export class Hearing<Code extends string = string> {
  state: NoteHearing<Code> = { kind: 'idle' }
  private run: Run | null = null

  constructor(
    private readonly hearer: Hearer<Code>,
    private readonly host: HearingHost<Code>,
  ) {}

  start(): void {
    if (this.run) return
    const stop = new AbortController()
    const run: Run = { stop, ended: Promise.resolve() }
    this.run = run
    const quiet = this.host.onlyCompares()
    run.ended = this.hear(stop.signal, quiet).then((file) => {
      this.run = null
      if (stop.signal.aborted) return
      if (quiet) this.host.compared()
      if (file) this.host.complete(file)
    })
  }

  /** Resolves when nothing is heard any more, with a way to go on if something was. */
  async pause(): Promise<() => void> {
    const run = this.run
    if (!run) return () => {}
    run.stop.abort(new DOMException('paused', 'AbortError'))
    await run.ended
    return () => this.start()
  }

  show(state: NoteHearing<Code>): void {
    this.state = state
    this.host.show(state)
  }

  private async hear(signal: AbortSignal, quiet: boolean): Promise<HeardFile | null> {
    const show = (state: NoteHearing<Code>) => {
      if (!quiet) this.show(state)
      else if (this.state.kind === 'idle' && this.state.comparing) this.show({ kind: 'idle' })
    }
    let isOver = false
    try {
      const cannot = await this.hearer.cannot()
      if (cannot) {
        show({ kind: cannot })
        return null
      }
      unlessPaused(signal)
      const next = await this.host.next(signal)
      unlessPaused(signal)
      if (next) {
        const { file } = next
        const again = file === 'redo.json'
        await this.hearer.hear(next, {
          signal,
          onPlace: (ahead) => show({ kind: 'waiting', ahead, again }),
          onProgress: ({ step, atMs }) => {
            if (step !== 'alike') show({ kind: 'hearing', step, atMs, again })
            else if (quiet) this.show({ kind: 'idle', comparing: true })
          },
          // What comes after its end would be taken for a part of whatever is heard by then.
          onRecord: async (record) => (isOver ? undefined : this.host.take(file, record)),
        })
      }
      show({ kind: 'idle' })
      return next?.file ?? null
    } catch (error) {
      const failed = this.hearer.whatFailed(error)
      show(signal.aborted ? { kind: 'idle' } : failed)
      if (!signal.aborted && !quiet) this.host.failed(failed)
      return null
    } finally {
      isOver = true
    }
  }
}

/** `signal.throwIfAborted()`, which iOS 15.0 does not have. */
function unlessPaused(signal: AbortSignal): void {
  if (signal.aborted) throw new DOMException('paused', 'AbortError')
}
