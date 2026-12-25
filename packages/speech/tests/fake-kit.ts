/**
 * A kit whose engine is a few lines of JavaScript. It "hears" one word for every
 * second that is not silent, the word being the loudness of that second, so the
 * text of a sound tells which seconds were heard, and how often. The content
 * of the model's file says how it misbehaves.
 *
 * With `tones` it tells voices apart by their pitch (`tones` below): the number
 * of a voice is what the model's file says for that many turns of the wave in
 * a tenth of a second.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const ENGINE = `
import { readFileSync, appendFileSync } from 'node:fs'
const RATE = 16000
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
class OutputTruncated extends Error {}
export class TranscribeModel {
  static async load(file) {
    if (file.endsWith('silero-vad-v6.2-F32.gguf')) return new TranscribeModel({})
    const how = JSON.parse(readFileSync(file, 'utf8'))
    if (how.log) appendFileSync(how.log, 'load ' + process.pid + '\\n')
    if (how.broken) throw new Error('cannot load ' + file)
    return new TranscribeModel(how)
  }
  constructor(how) { this.how = how }
  createVadSession() {
    return {
      async run(pcm) {
        const segments = []
        for (let at = 0; at < pcm.length; at += RATE) {
          if (pcm.subarray(at, at + RATE).some((x) => Math.abs(x) > 0.001)) {
            segments.push({ startSample: at, endSample: Math.min(pcm.length, at + RATE) })
          }
        }
        return { segments }
      },
    }
  }
  createDiarizeSession({ nThreads }) {
    const how = this.how
    return {
      async stream() {
        let samples = 0
        const heard = []
        const listen = (pcm) => {
          for (let at = 0; at < pcm.length; at += 1600) {
            let turns = 0
            const until = Math.min(pcm.length, at + 1600)
            for (let i = at + 1; i < until; i++) if (pcm[i] * pcm[i - 1] < 0) turns++
            const speakerId = how.tones[turns]
            const t0Ms = (samples + at) / 16
            if (speakerId !== undefined) heard.push({ speakerId, t0Ms, t1Ms: t0Ms + 100 })
          }
        }
        const segments = () => how.tones ? heard : [
          { speakerId: 2, t0Ms: 1000.4, t1Ms: samples / 16 + 900 },
          { speakerId: 1, t0Ms: 0, t1Ms: 1000.4 },
        ]
        return {
          async feed(pcm) {
            if (how.tones) listen(pcm)
            samples += pcm.length
            if (how.slow) await wait(how.slow)
            if (how.dieInVoices) process.exit(7)
            return { segments: segments() }
          },
          async flush() { return { segments: samples === 0 ? [] : segments() } },
        }
      },
    }
  }
  createSession() {
    const how = this.how
    let runs = 0
    return {
      async run(pcm, options) {
        runs++
        if (how.slow) await wait(how.slow)
        if (how.dieAt === runs) process.exit(7)
        const words = []
        for (let at = 0; at < pcm.length; at += RATE) {
          const loud = pcm.subarray(at, at + RATE).reduce((a, b) => Math.max(a, Math.abs(b)), 0)
          if (loud < 0.001) continue
          const text = String(Math.round(loud * 1000)) + (options.language ?? '')
          words.push({ text: ' ' + text, t0Ms: at / 16 + 100, t1Ms: at / 16 + 600, segIndex: 0 })
        }
        const text = words.map((word) => word.text).join('')
        return { text, words, segments: text ? [{ t0Ms: 0, t1Ms: pcm.length / 16, text }] : [] }
      },
    }
  }
}
export const getAvailableBackends = () => [{ kind: 'cpu' }]
`

export async function makeKit(dir: string): Promise<string> {
  const engine = join(dir, 'node_modules', 'transcribe-cpp')
  await mkdir(join(engine, 'dist'), { recursive: true })
  await writeFile(join(engine, 'package.json'), '{"type":"module"}')
  await writeFile(join(engine, 'dist', 'index.js'), ENGINE)
  await writeFile(join(dir, '.stamp'), 'x')
  return dir
}

/** Bare s16 numbers: every second as loud as its number says, 0 being silence. */
export function seconds(loudness: readonly number[]): Buffer {
  const out = Buffer.alloc(loudness.length * 16000 * 2)
  loudness.forEach((loud, second) => {
    for (let i = 0; i < 16000; i++) {
      out.writeInt16LE(
        (i % 2 ? -1 : 1) * Math.round((loud / 1000) * 32768),
        (second * 16000 + i) * 2,
      )
    }
  })
  return out
}

/** How many turns the wave of a voice has in a tenth of a second. */
export const pitchOf = (voice: number): number => 1600 / HALF_WAVE[voice]! - 1
const HALF_WAVE: Record<number, number> = { 1: 8, 2: 10, 3: 16 }

/** Bare s16 numbers in which every voice has a pitch of its own. Times are whole tenths of a second. */
export function tones(
  stretches: readonly { voice: number; startMs: number; endMs: number }[],
  durationMs: number,
): Buffer {
  const out = new Int16Array(durationMs * 16)
  for (const { voice, startMs, endMs } of stretches) {
    const half = HALF_WAVE[voice]!
    for (let i = startMs * 16; i < endMs * 16; i++) {
      out[i] = Math.floor(i / half) % 2 ? -9000 : 9000
    }
  }
  return Buffer.from(out.buffer)
}
