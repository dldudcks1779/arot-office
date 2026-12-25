/** Stands in for `Recording`: a recorder that does what it is told at once, and writes its folder. */
import { EventEmitter } from 'node:events'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Finished, RecorderHost, RecordingStatus } from '@genoffice/voice-recorder'

export class FakeRecording extends EventEmitter {
  static running: FakeRecording | null = null
  left = false
  systemEnds = false
  status: RecordingStatus = {
    state: 'recording',
    saving: false,
    durationMs: 0,
    level: 0,
    noSound: false,
    microphone: { id: 'mic', name: 'Microphone' },
    openGap: null,
    confirmFromMs: null,
    notices: [],
    power: { awake: true, battery: false, screenKeptOn: false },
  }

  constructor(
    private readonly home: string,
    readonly session: string,
  ) {
    super()
    FakeRecording.running = this
  }

  static start = (host: RecorderHost, { session }: { session: string }): Promise<FakeRecording> =>
    Promise.resolve(new FakeRecording(host.home, session))

  static find = (): Promise<FakeRecording | null> => Promise.resolve(FakeRecording.running)

  /** Some time goes by. */
  at(durationMs: number, change: Partial<RecordingStatus> = {}): void {
    this.status = { ...this.status, ...change, durationMs }
    this.emit('status', this.status)
  }

  pause(): Promise<void> {
    this.at(this.status.durationMs, { state: 'paused' })
    return Promise.resolve()
  }
  resume(): Promise<void> {
    this.at(this.status.durationMs, { state: 'recording' })
    return Promise.resolve()
  }
  finish(): Promise<void> {
    this.end({ reason: 'person', complete: true })
    return Promise.resolve()
  }
  discardAndFinish(confirmFromMs: number): Promise<void> {
    this.status = { ...this.status, durationMs: confirmFromMs }
    return this.finish()
  }
  keepRecording(): Promise<void> {
    return Promise.resolve()
  }
  systemIsEnding(): Promise<void> {
    this.systemEnds = true
    return Promise.resolve()
  }
  leave(): Promise<void> {
    this.left = true
    return Promise.resolve()
  }

  end(finished: Finished): void {
    this.leaveSound()
    FakeRecording.running = null
    this.emit('finished', finished)
  }

  /** What is in its folder when it is over, or dies. */
  leaveSound(): void {
    const dir = join(this.home, 'sessions', this.session)
    const { durationMs } = this.status
    const audio = durationMs > 0 ? [{ file: 'audio/0001.opus', startMs: 0, durationMs }] : []
    if (durationMs > 0) {
      mkdirSync(join(dir, 'audio'))
      writeFileSync(join(dir, 'audio', '0001.opus'), `sound of ${this.session}`)
    }
    const startedAt = new Date().toISOString()
    const session = { version: 1, state: 'finished', startedAt, durationMs, audio, gaps: [] }
    writeFileSync(join(dir, 'session.json'), JSON.stringify(session))
  }
}
