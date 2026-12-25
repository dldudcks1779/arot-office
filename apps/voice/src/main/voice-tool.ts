/** Runs `ieum-voice-tool`, which reads and measures sound in a process of its own. */
import { spawn } from 'node:child_process'
import { readFile, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import type { FinishedSession, SoundPlace } from '@genoffice/voice-note'

/** `code` is the name the tool gives its failure (see native/tool/src/main.rs). Names no file. */
export class VoiceToolError extends Error {
  constructor(readonly code: string) {
    super(`voice tool: ${code}`)
    this.name = 'VoiceToolError'
  }
}

/** The name of a failure in what the tool wrote: its last line, as a warning may come before it. */
export function failureOf(written: string): string {
  const answer = written.trimEnd().split('\n').at(-1) ?? ''
  return (JSON.parse(answer) as { error: string }).error
}

/** The tool lies beside the recorder, in an installed app and in a build of this repository. */
export function toolBeside(recorder: string): string {
  return join(
    dirname(recorder),
    recorder.endsWith('.exe') ? 'ieum-voice-tool.exe' : 'ieum-voice-tool',
  )
}

/** How long a folder may still be held: by the recorder that is just leaving, or by a virus scanner. */
const HELD_FOR_MS = 10_000
const LOOK_AGAIN_MS = 200

/** The folder is being recorded in, or somebody looks at it. */
export const isHeld = (error: unknown): boolean =>
  error instanceof VoiceToolError && ['in-use', 'locked'].includes(error.code)

const inputs = (sounds: readonly SoundPlace[]): string[] =>
  sounds.flatMap(({ path, at, length }) => [
    '--in',
    path,
    ...(at === undefined || length === undefined
      ? []
      : ['--at', String(at), '--len', String(length)]),
  ])

export class VoiceTool {
  constructor(readonly program: string) {}

  /** Ends whatever state a folder was left in, with lengths measured from its sound. */
  async recover(dir: string, heldForMs = HELD_FOR_MS): Promise<FinishedSession> {
    for (const end = Date.now() + heldForMs; ;) {
      try {
        return (await this.run(['recover', '--dir', dir])) as FinishedSession
      } catch (error) {
        if (!isHeld(error) || Date.now() > end) throw error
        await pause(LOOK_AGAIN_MS)
      }
    }
  }

  async measure(sounds: readonly SoundPlace[]): Promise<number[]> {
    const answer = (await this.run(['measure', ...inputs(sounds)])) as {
      sounds: { durationMs: number }[]
    }
    return answer.sounds.map(({ durationMs }) => durationMs)
  }

  /** The bytes that, in front of an mp3, let Chromium find a time in it exactly. */
  async mp3Head(sound: SoundPlace, folder: string): Promise<Uint8Array> {
    const out = join(folder, `head-${randomUUID()}.tmp`)
    await this.run(['mp3-head', ...inputs([sound]), '--out', out])
    try {
      return await readFile(out)
    } finally {
      await rm(out, { force: true, maxRetries: 10, retryDelay: 100 })
    }
  }

  private run(args: string[]): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.program, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      })
      let said = ''
      let failed = ''
      child.stdout.setEncoding('utf8').on('data', (text: string) => (said += text))
      child.stderr.setEncoding('utf8').on('data', (text: string) => (failed += text))
      child.once('error', () => reject(new VoiceToolError('missing')))
      child.once('close', (code) => {
        try {
          if (code === 0) return resolve(JSON.parse(said))
          reject(new VoiceToolError(failureOf(failed)))
        } catch {
          reject(new VoiceToolError('internal'))
        }
      })
    })
  }
}
