import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Leveller, level } from '../host/level.mjs'
import { readSound } from '../host/sound.mjs'
import type { Sound } from '../src/messages'

const program = process.platform === 'win32' ? 'ieum-voice-tool.exe' : 'ieum-voice-tool'
const TOOL = resolve(__dirname, '../../voice-recorder/native/target/release', program)

let dir = ''
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'speech-sound-'))
})
afterAll(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))

/** Samples that count up, so that each tells its place. */
const counting = (from: number, count: number) => {
  const out = Buffer.alloc(count * 2)
  for (let i = 0; i < count; i++) out.writeInt16LE((from + i) % 30000, i * 2)
  return out
}
async function read(sounds: Sound[], fromMs: number, toMs: number, partMs = toMs - fromMs) {
  const parts: number[][] = []
  for await (const part of readSound(sounds, TOOL, { fromMs, toMs, partMs })) {
    parts.push(Array.from(part, (x) => Math.round(x * 32768)))
  }
  return parts
}
const counted = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => (from + i) % 30000)

describe('the sound of a note', () => {
  it('goes from one file to the next, each sample at its place', async () => {
    const [one, two] = [join(dir, 'one'), join(dir, 'two')]
    await writeFile(one, counting(0, 1600))
    // a sound inside a note: it begins behind other bytes
    await writeFile(two, Buffer.concat([Buffer.alloc(7), counting(1600, 1600), Buffer.alloc(9)]))
    const sounds: Sound[] = [
      { path: one, startMs: 0, durationMs: 100, raw: 's16' },
      { path: two, startMs: 100, durationMs: 100, raw: 's16', at: 7, length: 3200 },
    ]
    expect((await read(sounds, 90, 110))[0]).toEqual(counted(1440, 320))
    const parts = await read(sounds, 30, 200, 60)
    expect(parts.map((part) => part.length)).toEqual([960, 960, 800])
    expect(parts.flat()).toEqual(counted(480, 2720))
  })

  it('that is shorter than it was said to be does not move what follows', async () => {
    const [short, next] = [join(dir, 'short'), join(dir, 'next')]
    await writeFile(short, counting(1, 10))
    await writeFile(next, counting(500, 160))
    const sounds: Sound[] = [
      { path: short, startMs: 0, durationMs: 5, raw: 's16' },
      { path: next, startMs: 5, durationMs: 10, raw: 's16' },
    ]
    const [all] = await read(sounds, 0, 20)
    expect(all).toHaveLength(320)
    expect(all!.slice(0, 11)).toEqual([...counted(1, 10), 0])
    expect(all!.slice(80, 240)).toEqual(counted(500, 160))
    expect(all!.slice(240).every((x) => x === 0)).toBe(true)
  })

  it('that is not there is an error, not silence', async () => {
    const sounds: Sound[] = [{ path: join(dir, 'none'), startMs: 0, durationMs: 9, raw: 'f32' }]
    await expect(read(sounds, 0, 9)).rejects.toMatchObject({ code: 'ENOENT' })
    const packed: Sound[] = [{ path: join(dir, 'none'), startMs: 0, durationMs: 9 }]
    await expect(read(packed, 0, 9)).rejects.toThrow('the sound could not be read')
  })

  it.skipIf(!existsSync(TOOL))('is read through the tool when it is packed', async () => {
    const wav = Buffer.concat([Buffer.alloc(44), counting(0, 16000)])
    wav.write('RIFF', 0)
    wav.writeUInt32LE(wav.length - 8, 4)
    wav.write('WAVEfmt ', 8)
    wav.writeUInt32LE(16, 16)
    wav.writeUInt16LE(1, 20)
    wav.writeUInt16LE(1, 22)
    wav.writeUInt32LE(16000, 24)
    wav.writeUInt32LE(32000, 28)
    wav.writeUInt16LE(2, 32)
    wav.writeUInt16LE(16, 34)
    wav.write('data', 36)
    wav.writeUInt32LE(32000, 40)
    const path = join(dir, 'note')
    await writeFile(path, Buffer.concat([Buffer.alloc(5), wav]))
    const sounds: Sound[] = [{ path, at: 5, length: wav.length, startMs: 1000, durationMs: 1000 }]
    const [part] = await read(sounds, 1500, 1600)
    expect(part).toEqual(counted(8000, 1600))
    const damaged: Sound[] = [{ path, startMs: 0, durationMs: 1000 }]
    await expect(read(damaged, 0, 100)).rejects.toMatchObject({ code: 'unsupported' })
  })
})

describe('evening out', () => {
  const loud = (seconds: number, peak: number) =>
    Float32Array.from({ length: seconds * 16000 }, (_, i) => Math.sin(i / 3) * peak)
  const peakOf = (pcm: Float32Array, from: number, to: number) =>
    pcm.subarray(from * 16000, to * 16000).reduce((a, b) => Math.max(a, Math.abs(b)), 0)

  it('brings somebody far away nearer and leaves the near one, keeping every sample', () => {
    const pcm = new Float32Array(10 * 16000 + 123)
    pcm.set(loud(5, 0.5))
    pcm.set(loud(5, 0.02), 5 * 16000)
    const out = level(pcm)
    expect(out).toHaveLength(pcm.length)
    expect(peakOf(out, 1, 4)).toBeCloseTo(0.6, 1)
    expect(peakOf(out, 7, 9)).toBeCloseTo(0.6, 1)
    expect(level(new Float32Array(50_000)).every((x) => x === 0)).toBe(true)
  })

  it('gives the same in pieces of any size, and holds only moments of it', () => {
    const pcm = Float32Array.from(
      { length: 100_000 },
      (_, i) => Math.sin(i / 7) * ((i % 9000) / 9000),
    )
    const whole = level(pcm)
    for (const size of [999, 16_000, 70_000]) {
      const leveller = new Leveller()
      const out: number[] = []
      for (let at = 0; at < pcm.length; at += size) {
        out.push(...leveller.push(pcm.slice(at, at + size)))
        expect(leveller.frames.length).toBeLessThanOrEqual(5)
      }
      out.push(...leveller.end())
      expect(Float32Array.from(out)).toEqual(whole)
    }
  })
})
