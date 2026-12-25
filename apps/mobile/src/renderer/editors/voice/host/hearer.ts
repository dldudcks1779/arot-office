/**
 * The engine that writes notes down on this phone. It works behind the app and puts
 * what it hears into the note's folder; this reads it from there and passes it on as
 * if it came from here.
 */
import {
  newId,
  type HeardRecord,
  type Hearer,
  type HearingOrder,
  type HearingTold,
  type NoteHearing,
} from '@genoffice/voice-note'
import {
  VoiceRefusal,
  type HearEndedWhy,
  type HearingState,
  type HearNote,
  type VoiceBridge,
} from '@genoffice/mobile-bridge/voice'

/** Why it did not come to its end. `stopped`: a person, perhaps from the notification. */
export type HearingFailure = Exclude<HearEndedWhy, 'done' | 'no-model'> | 'busy'

class Failed extends Error {
  constructor(readonly why: HearingFailure | 'no-model') {
    super(`hearing: ${why}`)
  }
}

const LOOK_MS = 2_000
const EMPTY: HearingState = {
  available: false,
  current: null,
  waiting: [],
  resting: false,
  models: { ready: false, bytes: 0, have: 0 },
  fetch: null,
  ended: [],
}

type Ended = HearingState['ended'][number]

/** What the engine does now, for every screen. Looks when it is told to, and sometimes by itself. */
export class HearingBoard {
  state = EMPTY
  /** False until the engine has answered once. */
  known = false
  private readonly listeners = new Set<() => void>()
  private asking: Promise<void> | null = null
  private again = false
  /** Ends nobody has taken yet: one may come before the note it is about is open. */
  private kept: Ended[] = []
  private readonly timer: ReturnType<typeof setInterval>
  private readonly unlisten: () => void

  constructor(readonly bridge: VoiceBridge) {
    this.unlisten = bridge.onHearing(() => void this.look())
    this.timer = setInterval(() => {
      const { current, waiting, fetch } = this.state
      if (current || waiting.length > 0 || fetch) void this.look()
    }, LOOK_MS)
  }

  stop(): void {
    this.unlisten()
    clearInterval(this.timer)
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  readonly getState = (): HearingState => this.state

  /** One question at a time; what is asked meanwhile is asked once more. */
  look(): Promise<void> {
    this.again = true
    this.asking ??= (async () => {
      try {
        while (this.again) {
          this.again = false
          const state = await this.bridge.hearing().catch(() => null)
          if (!state) continue
          this.state = { ...EMPTY, ...state }
          this.known = true
          this.kept = [...this.kept, ...this.state.ended].slice(-50)
          for (const listener of [...this.listeners]) listener()
        }
      } finally {
        this.asking = null
      }
    })()
    return this.asking
  }

  /** How the engine ended with this folder while nobody listened. */
  takeEnd(session: string, redo: boolean): HearEndedWhy | null {
    const found = this.kept.filter((end) => end.session === session && end.redo === redo)
    this.kept = this.kept.filter((end) => !found.includes(end))
    return found.length > 0 ? found[found.length - 1]!.why : null
  }
}

/** Looked at so often without the note being in the line: it ended and nobody said so. */
const MISSED = 3

export class PhoneHearer implements Hearer<HearingFailure> {
  /** The person's leave to fetch the models with the next note. */
  fetch: { wifiOnly: boolean } | null = null
  /** Set while the app leaves a note: the engine goes on with it behind the app. */
  leaving = false
  /** The folder the engine writes to for this note, or waits to. */
  folder: string | null = null

  constructor(
    private readonly board: HearingBoard,
    /** the language of the app, for notifications */
    private readonly language: () => string,
    /** Where the app keeps what lies at a place: a note file is read from its copy. */
    private readonly fileOf: (path: string) => string,
  ) {}

  async cannot(): Promise<'no-engine' | 'no-models' | null> {
    await this.board.look()
    const { available, models } = this.board.state
    if (!available) return 'no-engine'
    return models.ready || this.fetch ? null : 'no-models'
  }

  whatFailed(error: unknown): NoteHearing<HearingFailure> {
    const why = error instanceof Failed ? error.why : 'busy'
    const word = error instanceof VoiceRefusal ? error.word : why
    if (word === 'no-model') return { kind: 'no-models' }
    return { kind: 'failed', code: word === 'time' ? 'time' : (why as HearingFailure) }
  }

  /** It ended the app or its own process, or a person stopped it, perhaps from the notification. */
  isFinal(state: NoteHearing<HearingFailure>): boolean {
    return state.kind === 'failed' && (state.code === 'died' || state.code === 'stopped')
  }

  async hear(order: HearingOrder, told: HearingTold): Promise<void> {
    this.folder = order.folder
    try {
      await this.hearNow(order, told)
    } finally {
      this.folder = null
    }
  }

  private async hearNow(order: HearingOrder, told: HearingTold): Promise<void> {
    const { bridge } = this.board
    // The engine takes the voices it compares from the folder itself.
    const { folder: session, sounds, file, known, stretches: _, ...rest } = order
    const redo = file === 'redo.json'
    const note: HearNote = {
      ...rest,
      session,
      redo,
      run: newId(),
      sounds: sounds.map(({ path, raw, ...sound }) => ({
        ...sound,
        file: this.fileOf(path),
        ...(raw && { raw: true }),
      })),
    }
    this.board.takeEnd(session, redo)
    await bridge.hear(note, this.fetch, this.language())

    const isNew = (record: HeardRecord): boolean => {
      switch (record.kind) {
        case 'start':
          return known === 'nothing'
        case 'voices':
          return known !== 'voices'
        case 'piece':
          return record.endMs > order.fromMs
        case 'alike':
          return true
      }
    }
    let from = 0
    const readOn = async (): Promise<void> => {
      const { text, next } = await bridge.heard(session, redo, from)
      from = next
      for (const line of text.split('\n')) {
        const record = recordOf(line)
        if (record && isNew(record)) await told.onRecord(record)
      }
    }
    const isIt = (one: { session: string; redo: boolean } | null): boolean =>
      one?.session === session && one.redo === redo
    /** False: it is not in the line. */
    const show = (): boolean => {
      const { current, waiting, resting } = this.board.state
      if (current && isIt(current)) {
        if (!resting) told.onProgress({ step: current.step, atMs: current.atMs })
        return true
      }
      const place = waiting.findIndex(isIt)
      if (place >= 0) told.onPlace(place + (current ? 1 : 0))
      return place >= 0
    }

    await new Promise<void>((done, fail) => {
      let work: Promise<unknown> = Promise.resolve()
      let over = false
      let missed = 0
      const end = (why: HearEndedWhy): void => {
        if (over) return
        over = true
        stopListening()
        clearInterval(timer)
        told.signal.removeEventListener('abort', aborted)
        work.then(() => (why === 'done' ? done() : fail(new Failed(why))), fail)
      }
      const look = (): void => {
        const inLine = show()
        // In order, and the end only after the last of it.
        work = work.then(readOn)
        work.catch(() => end('disk'))
        const why = this.board.takeEnd(session, redo)
        missed = inLine ? 0 : missed + 1
        if (why) end(why)
        else if (missed >= MISSED) end('died')
      }
      const aborted = (): void => {
        // What it hears from here on is read when the note is opened again.
        if (this.leaving) return end('stopped')
        // The end comes when the engine has let go, and is waited for: until then the folder is its own.
        void bridge
          .stopHearing(session)
          .catch(() => {})
          .then(() => this.board.look())
      }
      const stopListening = this.board.subscribe(look)
      const timer = setInterval(() => void this.board.look(), LOOK_MS)
      if (told.signal.aborted) aborted()
      else told.signal.addEventListener('abort', aborted)
      void this.board.look()
    })
  }
}

/** One line of `heard.json`; null for an empty or a torn one. */
function recordOf(line: string): HeardRecord | null {
  try {
    return line === '' ? null : (JSON.parse(line) as HeardRecord)
  } catch {
    return null
  }
}
