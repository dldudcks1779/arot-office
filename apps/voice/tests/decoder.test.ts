/** The page that decodes AAC, with a stand-in for the decoder of Chromium. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openAdts } from '../src/decoder/adts.js'
import { decode } from '../src/decoder/decode.js'
import { openMp4, type Frame, type Track } from '../src/decoder/mp4.js'

const FIXTURES = join(__dirname, '../../../packages/voice-recorder/native/core/tests/fixtures')
const bytesOf = (data: Uint8Array) => ({
  size: data.length,
  read: (at: number, length: number) => Promise.resolve(data.subarray(at, at + length)),
})
const file = (name: string): Uint8Array => new Uint8Array(readFileSync(join(FIXTURES, name)))

async function framesOf(track: Track): Promise<Frame[]> {
  const all: Frame[] = []
  for await (const frame of track.frames()) all.push(frame)
  return all
}

describe('the frames of a file', () => {
  it('are found in an MP4, with what is not to be heard', async () => {
    const data = file('aac.m4a')
    const track = await openMp4(bytesOf(data))
    expect(track).toMatchObject({ codec: 'mp4a.40.2', rate: 44_100, channels: 2 })
    expect(track.description?.length).toBeGreaterThanOrEqual(2)
    expect(track.skip).toBeCloseTo(1024 / 44_100, 6)
    expect(track.duration).toBeCloseTo(3, 2)
    const frames = await framesOf(track)
    expect(frames.at(-1)!.time + frames.at(-1)!.duration).toBeGreaterThan(3)
    frames.forEach((frame, i) => {
      expect(frame.time).toBeCloseTo((i * 1024) / 44_100, 6)
      expect(frame.at + frame.length).toBeLessThanOrEqual(data.length)
    })
  })

  it('are those of the sound where there are pictures as well', async () => {
    const track = await openMp4(bytesOf(file('film.mp4')))
    expect(track.channels).toBe(1)
    expect((await framesOf(track)).length).toBeGreaterThan(40)
  })

  it('are found in bare AAC, also behind a tag and behind damage', async () => {
    const data = file('bare.aac')
    const whole = await framesOf(await openAdts(bytesOf(data)))
    expect(whole.length).toBeGreaterThan(120)
    const tag = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 1, 0, ...Array(128).fill(0)])
    const tagged = new Uint8Array([...tag, ...data])
    expect(await framesOf(await openAdts(bytesOf(tagged)))).toHaveLength(whole.length)
    const spoilt = data.slice()
    spoilt.fill(0, whole[50]!.at, whole[52]!.at + 20)
    expect(await framesOf(await openAdts(bytesOf(spoilt)))).toHaveLength(whole.length - 3)
  })

  it('are none in a recording that was cut off before its index was written', async () => {
    const data = file('aac.m4a')
    const name = (at: number) => String.fromCharCode(...data.subarray(at, at + 4))
    const moov = [...data.keys()].find((at) => name(at) === 'moov')!
    const cut = data.slice()
    cut.set([0x66, 0x72, 0x65, 0x65], moov)
    await expect(openMp4(bytesOf(cut))).rejects.toThrow('no index')
    await expect(openAdts(bytesOf(new Uint8Array(0)))).rejects.toThrow('no frame')
  })

  it('never hang and never take much, whatever the numbers in a file say', async () => {
    const data = file('aac.m4a')
    let seed = 5
    const random = (n: number): number => {
      seed = (seed * 48_271) % 2_147_483_647
      return seed % n
    }
    for (let round = 0; round < 300; round++) {
      const spoilt = data.slice()
      // in the tables, not in the sound
      for (let i = 0; i < 6; i++) spoilt[random(1_500)] = random(256)
      for (let i = 0; i < 6; i++) spoilt[data.length - 1 - random(1_500)] = random(256)
      const frames = openMp4(bytesOf(spoilt)).then(framesOf)
      const count = await frames.then(
        (all) => all.length,
        () => 0,
      )
      expect(count).toBeLessThanOrEqual(1_000_000)
    }
  }, 60_000)
})

const RATE = 500
/** A frame is ten samples, as long as a real one, and its sample is its number; `broken` ones end the decoder. */
function track(count: number, broken: number[] = [], more: Partial<Track> = {}): Track {
  return {
    ...{ codec: 'mp4a.40.2', rate: RATE, channels: 1, skip: 0, duration: Infinity },
    ...more,
    async *frames() {
      for (let i = 0; i < count; i++) {
        yield { at: broken.includes(i) ? 255 : i, length: 1, time: i / 50, duration: 0.02 }
      }
    },
  }
}
const numbers = bytesOf(Uint8Array.from({ length: 256 }, (_, i) => i))

class FakeDecoder {
  static supported = true
  static isConfigSupported = () => Promise.resolve({ supported: FakeDecoder.supported })
  state = 'unconfigured'
  decodeQueueSize = 0
  private readonly waiting: { timestamp: number; data: Uint8Array }[] = []
  constructor(private readonly told: { output(data: unknown): void; error(e: Error): void }) {}
  configure = () => void (this.state = 'configured')
  addEventListener = (_name: string, then: () => void) => void setTimeout(then)
  close = () => void (this.state = 'closed')
  decode(chunk: { timestamp: number; data: Uint8Array }) {
    this.waiting.push(chunk)
    this.decodeQueueSize++
    setTimeout(() => this.next())
  }
  private next(): void {
    const chunk = this.waiting.shift()
    if (!chunk || this.state === 'closed') return
    this.decodeQueueSize--
    const [value = 0] = chunk.data
    if (value === 255) {
      this.state = 'closed'
      return this.told.error(new Error('damaged'))
    }
    this.told.output({
      ...{ timestamp: chunk.timestamp, sampleRate: RATE, numberOfFrames: 10, numberOfChannels: 1 },
      copyTo: (to: Float32Array) => to.fill(value / 32_768),
      close: () => {},
    })
  }
  async flush() {
    while (this.waiting.length > 0 && this.state === 'configured') {
      await new Promise((r) => setTimeout(r))
    }
    if (this.state !== 'configured') throw new Error('closed')
  }
}

describe('decoding', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    FakeDecoder.supported = true
  })
  const run = async (from: Track, bytes = numbers) => {
    vi.stubGlobal('AudioDecoder', FakeDecoder)
    vi.stubGlobal('EncodedAudioChunk', function (this: object, init: object) {
      Object.assign(this, init)
    })
    const samples: number[] = []
    const rates: number[] = []
    const { damaged } = await decode(bytes, from, {
      open: async (rate) => void rates.push(rate),
      write: async (more) => void samples.push(...more),
    })
    expect(rates).toEqual([RATE])
    // one number for every frame
    return { damaged, samples, each: samples.filter((_, i) => i % 10 === 0) }
  }
  const upTo = (n: number): number[] => Array.from({ length: n }, (_, i) => i)

  it('gives everything in order', async () => {
    const { damaged, each } = await run(track(200))
    expect(damaged).toBe(false)
    expect(each).toEqual(upTo(200))
  })

  it('goes on behind a damaged frame, and keeps the time of what follows', async () => {
    const { damaged, each } = await run(track(120, [40, 41, 90]))
    expect(damaged).toBe(true)
    expect(each).toEqual(upTo(120).map((n) => ([40, 41, 90].includes(n) ? 0 : n)))
  })

  it('takes off what only wakes the decoder, and what is behind the end', async () => {
    const { samples, damaged } = await run(track(100, [], { skip: 0.05, duration: 1 }))
    expect(samples).toHaveLength(500)
    expect([samples[0], samples[4], samples[5], samples.at(-1)]).toEqual([2, 2, 3, 52])
    expect(damaged).toBe(false)
  })

  it('keeps what there is of a file that breaks off', async () => {
    const { damaged, each } = await run(track(100), bytesOf(Uint8Array.from(upTo(60))))
    expect(damaged).toBe(true)
    expect(each).toEqual(upTo(60))
  })

  it('says when nothing comes out, and when there is no decoder', async () => {
    await expect(run(track(3, [0, 1, 2]))).rejects.toThrow('nothing came out')
    FakeDecoder.supported = false
    await expect(run(track(3))).rejects.toThrow('no-decoder')
  })
})
