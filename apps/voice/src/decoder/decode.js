/**
 * Decodes AAC with the decoder of Chromium and hands over one channel of 16-bit
 * samples at the rate they come out with.
 *
 * Two things the decoder leaves to others are done here. The samples that only
 * wake it are taken away, as the file says. And a damaged frame, which ends a
 * decoder for good, is left out: a new decoder goes on behind it, and what is
 * missing becomes silence, so that everything after it keeps its time.
 */
/* global AudioDecoder, EncodedAudioChunk */
import { DamagedError } from './mp4.js'

/** Frames inside the decoder at a time. */
const MOST_INSIDE = 32
const PIECE = 1 << 16
/** A shorter hole is rounding. */
const HOLE_SECONDS = 0.015
/** A day, as everywhere: a few damaged bytes can claim any time. */
const MAX_SECONDS = 24 * 3600
/** Damaged frames after which the file is given up where it is. */
const MOST_DAMAGED = 2_000
/** No frame of AAC comes near this. */
const MAX_FRAME = 1 << 16

/**
 * @typedef {{
 *   open(rate: number): Promise<void>,
 *   write(samples: Int16Array): Promise<void>,
 * }} Sink `write` comes back when there is room for more
 */

/**
 * @param {import('./mp4.js').Bytes} bytes
 * @param {import('./mp4.js').Track} track
 * @param {Sink} sink
 * @returns {Promise<{ damaged: boolean }>} Throws `DamagedError` when nothing came out,
 *   and 'no-decoder' when this Chromium has none.
 */
export async function decode(bytes, track, sink) {
  /** @type {AudioDecoderConfig} */
  const config = {
    codec: track.codec,
    sampleRate: track.rate,
    numberOfChannels: track.channels,
    ...(track.description && { description: track.description }),
  }
  const { supported } = await AudioDecoder.isConfigSupported(config).catch(() => ({
    supported: false,
  }))
  if (!supported) throw new Error('no-decoder')

  /** @type {AudioData[]} */
  const ready = []
  /** What went in and has not come out, oldest first. @type {import('./mp4.js').Frame[]} */
  let inside = []
  let failed = false
  let dropped = 0
  let wake = () => {}
  // One that failed still has things to say, and nobody listens any more.
  let run = 0

  const start = () => {
    const mine = ++run
    failed = false
    const made = new AudioDecoder({
      output: (data) => {
        if (mine !== run) return data.close()
        inside.shift()
        ready.push(data)
        wake()
      },
      error: () => {
        if (mine !== run) return
        failed = true
        wake()
      },
    })
    made.configure(config)
    return made
  }
  let decoder = start()

  const out = new Out(track, sink)
  const drain = async () => {
    for (let data = ready.shift(); data; data = ready.shift()) await out.take(data)
  }

  /** @param {import('./mp4.js').Frame} frame @returns false at the end of the file */
  const feed = async (frame) => {
    const data = await bytes.read(frame.at, frame.length)
    if (data.length < frame.length) return false
    inside.push(frame)
    // What a decoder that gave up did not take waits for the next one.
    if (failed || decoder.state !== 'configured') return true
    try {
      decoder.decode(
        new EncodedAudioChunk({
          type: 'key',
          timestamp: Math.round(frame.time * 1e6),
          duration: Math.round(frame.duration * 1e6),
          data,
        }),
      )
    } catch {
      failed = true
    }
    return true
  }

  const mend = async () => {
    while (failed) {
      await drain()
      dropped++
      const rest = inside.slice(1)
      inside = []
      decoder = start()
      for (const frame of rest) await feed(frame)
    }
  }

  let cut = false
  for await (const frame of track.frames()) {
    if (frame.time > MAX_SECONDS) throw new Error('too-long')
    if (frame.length === 0 || frame.length > MAX_FRAME) {
      dropped++
      continue
    }
    if (!(await feed(frame))) {
      cut = true
      break
    }
    while (decoder.decodeQueueSize > MOST_INSIDE && !failed && ready.length === 0) {
      await new Promise((resolve) => {
        wake = () => resolve(undefined)
        decoder.addEventListener('dequeue', wake, { once: true })
      })
    }
    await drain()
    if (failed) await mend()
    if (dropped > MOST_DAMAGED || out.isFull) break
  }
  for (;;) {
    await decoder.flush().catch(() => (failed = true))
    await drain()
    if (!failed || dropped > MOST_DAMAGED) break
    await mend()
  }
  if (decoder.state !== 'closed') decoder.close()
  await out.end()
  if (out.samples === 0) throw new DamagedError('nothing came out')
  const short = Number.isFinite(track.duration) && out.samples / out.rate < track.duration - 0.5
  return { damaged: cut || dropped > 0 || short }
}

/** Mixes to one channel, fills holes, and takes off what is not heard. */
class Out {
  rate = 0
  /** handed over */
  samples = 0
  /** where the next samples belong, counted from the first frame */
  #at = 0
  #skip = 0
  #left = Number.POSITIVE_INFINITY
  #piece = new Int16Array(PIECE)
  #filled = 0
  #channel = new Float32Array(0)
  #mixed = new Float32Array(0)
  #samples = new Int16Array(0)

  /** @param {import('./mp4.js').Track} track @param {Sink} sink */
  constructor(track, sink) {
    this.track = track
    this.sink = sink
  }

  get isFull() {
    return this.#left <= 0
  }

  /** @param {AudioData} data */
  async take(data) {
    try {
      if (this.rate === 0) {
        // Not what the file says: one kind of AAC comes out with twice that.
        this.rate = data.sampleRate
        this.#skip = Math.round(this.track.skip * this.rate)
        this.#left = Math.round(this.track.duration * this.rate)
        await this.sink.open(this.rate)
      }
      const due = Math.round((data.timestamp / 1e6) * this.rate)
      if (due - this.#at > this.rate * HOLE_SECONDS) await this.#silence(due - this.#at)
      const { numberOfFrames: n, numberOfChannels: channels } = data
      if (this.#channel.length < n) {
        this.#channel = new Float32Array(n)
        this.#mixed = new Float32Array(n)
      }
      const channel = this.#channel.subarray(0, n)
      const mixed = this.#mixed.subarray(0, n).fill(0)
      for (let c = 0; c < channels; c++) {
        data.copyTo(channel, { planeIndex: c, format: 'f32-planar' })
        for (let i = 0; i < n; i++) mixed[i] += channel[i] / channels
      }
      this.#at += n
      if (this.#samples.length < n) this.#samples = new Int16Array(n)
      const samples = this.#samples.subarray(0, n)
      for (let i = 0; i < n; i++) {
        samples[i] = Math.max(-32768, Math.min(32767, Math.round(mixed[i] * 32768)))
      }
      await this.#give(samples)
    } finally {
      data.close()
    }
  }

  /** @param {number} n */
  async #silence(n) {
    this.#at += n
    const none = new Int16Array(PIECE)
    for (let left = n; left > 0; left -= PIECE) {
      await this.#give(none.subarray(0, Math.min(left, PIECE)))
    }
  }

  /** @param {Int16Array} samples */
  async #give(samples) {
    let from = Math.min(this.#skip, samples.length)
    this.#skip -= from
    const until = Math.min(samples.length, from + this.#left)
    this.#left -= until - from
    while (from < until) {
      const some = samples.subarray(from, Math.min(until, from + PIECE - this.#filled))
      this.#piece.set(some, this.#filled)
      this.#filled += some.length
      from += some.length
      if (this.#filled === PIECE) await this.#flush()
    }
  }

  async #flush() {
    if (this.#filled === 0) return
    this.samples += this.#filled
    await this.sink.write(this.#piece.slice(0, this.#filled))
    this.#filled = 0
  }

  end() {
    return this.#flush()
  }
}
