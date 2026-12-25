/** Bare AAC frames (`.aac`): each one says how long it is. */
import { DamagedError } from './mp4.js'

const RATES = [
  96_000, 88_200, 64_000, 48_000, 44_100, 32_000, 24_000, 22_050, 16_000, 12_000, 11_025, 8_000,
  7_350,
]
const SAMPLES = 1024
/** How far the next frame is looked for behind damage. */
const LOOK = 1 << 20

/**
 * @param {Uint8Array} h the first seven bytes of a frame
 * @returns {{ length: number, rate: number, channels: number } | null}
 */
function frameHead(h) {
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = h
  const rate = RATES[(c >> 2) & 15]
  const length = ((d & 3) << 11) | (e << 3) | (f >> 5)
  if (h.length < 7 || a !== 0xff || (b & 0xf6) !== 0xf0 || !rate || length < 7) return null
  return { length, rate, channels: ((c & 1) << 2) | (d >> 6) }
}

/**
 * @param {import('./mp4.js').Bytes} bytes
 * @returns {Promise<import('./mp4.js').Track>}
 */
export async function openAdts(bytes) {
  let start = 0
  const tag = await bytes.read(0, 10)
  if (tag.length === 10 && String.fromCharCode(...tag.subarray(0, 3)) === 'ID3') {
    const size = tag.subarray(6).reduce((n, byte) => (n << 7) | (byte & 127), 0)
    start = 10 + size + (tag[5] & 0x10 ? 10 : 0)
  }
  const first = frameHead(await bytes.read(start, 7))
  if (!first) throw new DamagedError('no frame')
  return {
    codec: 'mp4a.40.2',
    rate: first.rate,
    channels: first.channels || 2,
    skip: 0,
    duration: Number.POSITIVE_INFINITY,
    async *frames() {
      const duration = SAMPLES / first.rate
      let at = start
      let n = 0
      while (at + 7 <= bytes.size) {
        const head = frameHead(await bytes.read(at, 7))
        if (head) {
          yield { at, length: head.length, time: n * duration, duration }
          at += head.length
          n++
          continue
        }
        const next = await nextFrame(bytes, at + 1)
        if (next === null) return
        at = next
      }
    },
  }
}

/**
 * Two frames in a row: a single one may be a chance.
 * @param {import('./mp4.js').Bytes} bytes
 * @param {number} from
 */
async function nextFrame(bytes, from) {
  const end = Math.min(bytes.size - 7, from + LOOK)
  for (let at = from; at <= end; at++) {
    const head = frameHead(await bytes.read(at, 7))
    if (!head) continue
    const after = at + head.length
    if (after === bytes.size || frameHead(await bytes.read(after, 7))) return at
  }
  return null
}
