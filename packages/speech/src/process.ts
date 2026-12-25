/** Runs the steps of a job in processes of their own (host/run.mjs) and passes on what they say. */
import { constants, setPriority } from 'node:os'
import { SpeechError } from './error'
import { effortOf } from './effort'
import type { Message, Task, Work } from './messages'

/** The part of a child process that is needed, the same for Electron's and Node's. */
export interface HostProcess {
  pid(): number | undefined
  onSpawn(handler: () => void): void
  send(task: Task): void
  onMessage(handler: (message: Message) => void): void
  onExit(handler: (code: number | null) => void): void
  kill(): void
}

export type StartHost = (script: string) => HostProcess

export type Answer = Exclude<Message, { kind: 'end' } | { kind: 'error' }>

/** A process that was killed is given this long to be gone. */
const GONE_MS = 5000

/** Below what the person works with; still lower while a recording must not miss a thing. */
const priorityOf = (recording: boolean): number =>
  recording ? constants.priority.PRIORITY_LOW : constants.priority.PRIORITY_BELOW_NORMAL

/** One process that hears. It is there, with its memory, until it is closed. */
export interface Host {
  /**
   * Resolves when the task is done. When `signal` ends the waiting, the process
   * is still at it: it is of no use then but to be closed.
   */
  ask(work: Work, signal: AbortSignal, onAnswer: (answer: Answer) => void): Promise<void>
  /**
   * Ends it at once; resolves when it is gone. The tool it reads sound through
   * ends with it, since nobody takes what it writes.
   */
  close(): Promise<void>
}

export class Hosts {
  private recording = false
  private readonly running = new Set<HostProcess>()

  constructor(
    private readonly start: StartHost,
    private readonly script: string,
  ) {}

  /** Whether a recording is going on, now and for what starts later. */
  setRecording(recording: boolean): void {
    this.recording = recording
    for (const host of this.running) this.lower(host)
  }

  private lower(host: HostProcess): void {
    const pid = host.pid()
    try {
      if (pid !== undefined) setPriority(pid, priorityOf(this.recording))
    } catch {
      // Mac and Linux do not let a program take back a lower priority. The next one starts right.
    }
  }

  open(): Host {
    const host = this.start(this.script)
    this.running.add(host)
    let isGone = false
    const gone = new Promise<number | null>((done) => host.onExit(done))
    void gone.then(() => {
      isGone = true
      this.running.delete(host)
    })
    let hear = (_message: Message) => {}
    host.onMessage((message) => hear(message))
    host.onSpawn(() => this.lower(host))
    return {
      ask: async (work, signal, onAnswer) => {
        signal.throwIfAborted()
        let stop = () => {}
        const ended = new Promise<void>((resolve, reject) => {
          stop = () => reject(signal.reason as Error)
          signal.addEventListener('abort', stop, { once: true })
          hear = (message) => {
            if (signal.aborted) return
            if (message.kind === 'end') resolve()
            else if (message.kind === 'error') {
              reject(new SpeechError(message.code, `hearing failed: ${message.why}`))
            } else onAnswer(message)
          }
          void gone.then((code) =>
            reject(new SpeechError('engine', `the process that hears ended (${code})`)),
          )
        })
        ended.catch(() => {})
        try {
          if (!isGone) host.send({ ...work, ...effortOf(this.recording) })
          await ended
        } finally {
          signal.removeEventListener('abort', stop)
          hear = () => {}
        }
      },
      close: async () => {
        if (isGone) return
        host.kill()
        let timer: NodeJS.Timeout | undefined
        const late = new Promise<void>((done) => (timer = setTimeout(done, GONE_MS)))
        await Promise.race([gone, late])
        clearTimeout(timer)
        this.running.delete(host)
      },
    }
  }

  /** One step in a process of its own. Resolves when it is done and the process gone, with its memory. */
  async run(work: Work, signal: AbortSignal, onAnswer: (answer: Answer) => void): Promise<void> {
    signal.throwIfAborted()
    const host = this.open()
    try {
      await host.ask(work, signal, onAnswer)
    } finally {
      await host.close()
    }
  }
}
