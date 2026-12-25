import { spawn, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { recorderEnv } from './app'
import { RecorderError } from './errors'
import { readLines } from './lines'
import type { Microphone, PowerStatus } from './protocol'
import type { RecorderHost } from './recording'

type Message =
  | { type: 'microphones'; microphones: Microphone[] }
  | { type: 'opened'; microphone: Microphone }
  | { type: 'failed'; why: 'failed' | 'not-allowed' }
  | { type: 'level'; level: number }
  | { type: 'computer'; power: PowerStatus; diskLow: boolean }

interface MeterEvents {
  /** the system's own choice first, and again whenever the list changes */
  microphones: [Microphone[]]
  /** the one that is heard now */
  opened: [Microphone]
  /** it is tried again by itself */
  failed: ['failed' | 'not-allowed']
  /** 0 to 1, ten times a second; many microphones say exactly 0 while it is quiet */
  level: [number]
  /** on battery or not, and whether there is room for less than three hours */
  computer: [{ power: PowerStatus; diskLow: boolean }]
  /** the program ended without being asked to */
  ended: []
}

/**
 * The microphones and how loud they are, for the screen before a recording.
 * Nothing is kept of what is heard. It runs until `close`, and no longer than
 * the app.
 */
export class MicrophoneMeter extends EventEmitter<MeterEvents> {
  private open = true

  private constructor(private readonly child: ChildProcess) {
    super()
    child.on('error', () => {})
    child.stdin?.on('error', () => {})
    child.on('close', () => {
      if (this.open) this.emit('ended')
      this.open = false
    })
    if (child.stdout) readLines<Message>(child.stdout, (message) => this.take(message))
  }

  /** Rejects with `not-allowed` when the app may not use the microphone. */
  static async start(
    host: Pick<RecorderHost, 'home' | 'program' | 'mayUseMicrophone'>,
    microphone: string | null,
  ): Promise<MicrophoneMeter> {
    if (!(await host.mayUseMicrophone())) throw new RecorderError('not-allowed')
    const args = ['listen', '--home', host.home]
    if (microphone !== null) args.push('--microphone', microphone)
    const child = spawn(host.program, args, {
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
      cwd: host.home,
      env: recorderEnv(process.env),
    })
    return new MicrophoneMeter(child)
  }

  /** Listens to another one, or to the system's own choice. */
  choose(microphone: string | null): void {
    if (this.open) this.child.stdin?.write(`${JSON.stringify({ type: 'listen', microphone })}\n`)
  }

  /** Resolves when the program is gone and the microphone is free. */
  close(): Promise<void> {
    const ended = new Promise<void>((resolve) => {
      if (this.child.exitCode !== null || this.child.signalCode || !this.child.pid) resolve()
      else this.child.once('exit', () => resolve())
    })
    this.open = false
    this.child.stdin?.end()
    return ended
  }

  private take(message: Message): void {
    if (!this.open) return
    switch (message.type) {
      case 'microphones':
        return void this.emit('microphones', message.microphones)
      case 'opened':
        return void this.emit('opened', message.microphone)
      case 'failed':
        return void this.emit('failed', message.why)
      case 'level':
        return void this.emit('level', message.level)
      case 'computer':
        return void this.emit('computer', { power: message.power, diskLow: message.diskLow })
    }
  }
}
