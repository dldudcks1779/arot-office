/**
 * Tells voices apart in a recording while it goes on. That cannot be done in
 * pieces that are put together later, so the process that does it stays and
 * knows what it has heard. Between two goes it does nothing.
 */
import type { Host, Hosts, Answer } from './process'
import type { Work } from './messages'

/** Asked for at once, so that whoever comes does not wait for long. It hears whole minutes only. */
const PART_MS = 60_000
/** It holds some 300 MB. When nobody comes back to it within this time, it goes. */
const KEPT_MS = 30 * 60_000

export class Listener {
  /** So much of the recording it has heard. */
  heardMs = 0
  isOpen = true
  private readonly host: Host
  private timer: NodeJS.Timeout | undefined

  constructor(
    /** The recording it hears. */
    readonly recording: string,
    hosts: Hosts,
  ) {
    this.host = hosts.open()
  }

  /** Hears on as far as there is sound, or until `signal` says that somebody else comes. */
  async more(work: Work, signal: AbortSignal): Promise<void> {
    clearTimeout(this.timer)
    try {
      while (this.heardMs + PART_MS <= work.durationMs && !signal.aborted) {
        const durationMs = this.heardMs + PART_MS
        await this.host.ask({ ...work, durationMs, grows: true }, NEVER, () => {})
        this.heardMs = durationMs
      }
    } catch (error) {
      await this.close()
      throw error
    }
    this.timer = setTimeout(() => void this.close(), KEPT_MS)
    this.timer.unref()
  }

  /** Hears the rest, now that all of the sound is there, and tells who speaks in it. */
  rest(work: Work, signal: AbortSignal, onAnswer: (answer: Answer) => void): Promise<void> {
    clearTimeout(this.timer)
    return this.host.ask(work, signal, onAnswer)
  }

  async close(): Promise<void> {
    clearTimeout(this.timer)
    this.isOpen = false
    await this.host.close()
  }
}

const NEVER = new AbortController().signal
