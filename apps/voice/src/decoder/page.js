/**
 * The page of the hidden view that decodes one sound (`main/aac-decoder.ts`). It
 * asks for the bytes of the file in pieces and posts the samples back; it knows
 * neither the name of the file nor where it lies.
 */
/* global location */
import { openAdts } from './adts.js'
import { decode } from './decode.js'
import { DamagedError, openMp4 } from './mp4.js'

const WINDOW = 1 << 18

/** Reads ahead, so that a frame does not cost a request. */
class RemoteBytes {
  #at = 0
  #have = new Uint8Array(0)

  /** @param {number} size */
  constructor(size) {
    this.size = size
  }

  /** @param {number} at @param {number} length */
  async read(at, length) {
    const end = Math.min(this.size, at + length)
    if (at >= end) return new Uint8Array(0)
    if (at < this.#at || end > this.#at + this.#have.length) {
      const until = Math.min(this.size, Math.max(end, at + WINDOW))
      const answer = await fetch('sound', { headers: { range: `bytes=${at}-${until - 1}` } })
      if (answer.status !== 206) throw new Error('unreadable')
      this.#have = new Uint8Array(await answer.arrayBuffer())
      this.#at = at
    }
    return this.#have.subarray(at - this.#at, end - this.#at)
  }
}

/** @param {string} what @param {BodyInit} body */
async function post(what, body) {
  const { ok } = await fetch(what, { method: 'POST', body })
  if (!ok) throw new Error('not taken')
}

async function run() {
  const query = new URLSearchParams(location.search)
  const bytes = new RemoteBytes(Number(query.get('size')))
  const track = await (query.get('kind') === 'aac' ? openAdts(bytes) : openMp4(bytes))
  return decode(bytes, track, {
    open: (rate) => post('open', String(rate)),
    write: (samples) =>
      post('samples', /** @type {Uint8Array<ArrayBuffer>} */ (new Uint8Array(samples.buffer))),
  })
}

run().then(
  ({ damaged }) => post('done', JSON.stringify({ damaged })),
  (error) => {
    const known = ['no-decoder', 'too-long', 'unreadable'].includes(error?.message)
    // Numbers that make no sense end in an error of the language itself.
    const damaged = error instanceof DamagedError || error instanceof RangeError
    const code = damaged ? 'damaged' : known ? error.message : 'failed'
    return post('done', JSON.stringify({ error: code }))
  },
)
