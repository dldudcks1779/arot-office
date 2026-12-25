/**
 * Where the AAC frames of an MP4, M4A or 3GP lie: the part of a demuxer that
 * WebCodecs leaves to others. Both kinds of file are read, the one with its index
 * in one place and the one in fragments.
 *
 * The file comes from anywhere, and every number in it may be a lie. Nothing is
 * read past its end, and what does not add up ends the sound there.
 */

/** Tables of a day of sound take less. */
const MAX_INDEX = 64 << 20
const MAX_BOXES = 1_000_000
/** The settings of a decoder take a few bytes. */
const MAX_CONFIG = 1 << 10

/**
 * @typedef {{ read(at: number, length: number): Promise<Uint8Array>, size: number }} Bytes
 *   gives fewer bytes only at the end
 * @typedef {{ at: number, length: number, time: number, duration: number }} Frame
 *   where it lies, and its place in the sound in seconds
 * @typedef {{
 *   codec: string,
 *   description?: Uint8Array,
 *   rate: number,
 *   channels: number,
 *   skip: number,
 *   duration: number,
 *   frames(): AsyncGenerator<Frame>,
 * }} Track
 *   `skip`: seconds at the beginning that only wake the decoder. `duration`: seconds
 *   after those, or Infinity when the file does not say.
 * @typedef {{ name: string, body: Uint8Array }} Box
 */

export class DamagedError extends Error {}

/** @param {Uint8Array} b */
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength)
/** @param {Uint8Array} b @param {number} at */
const u16 = (b, at) => view(b).getUint16(at)
/** @param {Uint8Array} b @param {number} at */
const u32 = (b, at) => view(b).getUint32(at)
/** @param {Uint8Array} b @param {number} at */
const u64 = (b, at) => Number(view(b).getBigUint64(at))
/** @param {Uint8Array} b @param {number} at */
const nameAt = (b, at) => String.fromCharCode(...b.subarray(at, at + 4))

/**
 * @param {Uint8Array} b
 * @returns {Generator<Box>}
 */
function* boxes(b) {
  let at = 0
  while (at + 8 <= b.length) {
    let size = u32(b, at)
    let head = 8
    if (size === 1 && at + 16 <= b.length) [size, head] = [u64(b, at + 8), 16]
    if (size === 0) size = b.length - at
    if (size < head || at + size > b.length) return
    yield { name: nameAt(b, at + 4), body: b.subarray(at + head, at + size) }
    at += size
  }
}

/** @param {Uint8Array} b @param {string[]} path */
function find(b, ...path) {
  /** @type {Uint8Array | null} */
  let body = b
  for (const name of path) {
    /** @type {Uint8Array | null} */
    let hit = null
    for (const box of boxes(body)) {
      if (box.name !== name) continue
      hit = box.body
      break
    }
    if (!hit) return null
    body = hit
  }
  return body
}

/** @param {Uint8Array} b @param {string[]} path */
function need(b, ...path) {
  const body = find(b, ...path)
  if (!body) throw new DamagedError(`no ${path.at(-1)}`)
  return body
}

/**
 * The boxes of the file itself, without reading what is in them.
 * @param {Bytes} bytes
 * @param {number} from
 */
async function* fileBoxes(bytes, from) {
  let at = from
  for (let n = 0; n < MAX_BOXES && at + 8 <= bytes.size; n++) {
    const b = await bytes.read(at, 16)
    if (b.length < 8) return
    let size = u32(b, 0)
    let head = 8
    if (size === 1 && b.length === 16) [size, head] = [u64(b, 8), 16]
    if (size === 0) size = bytes.size - at
    if (size < head) return
    yield { name: nameAt(b, 4), at, head, size }
    at += size
  }
}

/** @param {Bytes} bytes @param {{ at: number, head: number, size: number }} box */
async function bodyOf(bytes, { at, head, size }) {
  if (size > MAX_INDEX) throw new DamagedError('too large')
  // a copy: the reader goes on with its buffer
  const body = (await bytes.read(at + head, size - head)).slice()
  return body.length === size - head ? body : null
}

/**
 * The kind of codec and its settings, out of descriptors that lie in each other.
 * @param {Uint8Array} esds
 */
function decoderConfig(esds) {
  let at = 4
  let kind = 0
  while (at < esds.length) {
    const tag = esds[at++]
    let length = 0
    for (let n = 0; n < 4; n++) {
      const byte = esds[at++] ?? 0
      length = (length << 7) | (byte & 127)
      if (!(byte & 128)) break
    }
    if (tag === 3) {
      const flags = esds[at + 2] ?? 0
      at += 3
      if (flags & 0x80) at += 2
      if (flags & 0x40) at += 1 + (esds[at] ?? 0)
      if (flags & 0x20) at += 2
    } else if (tag === 4) {
      kind = esds[at] ?? 0
      at += 13
    } else if (tag === 5) {
      const description = esds.slice(at, at + Math.min(length, MAX_CONFIG))
      return { kind, description }
    } else {
      at += length
    }
  }
  return { kind, description: new Uint8Array(0) }
}

/** @param {Uint8Array} config */
function objectType([a = 0, b = 0]) {
  const type = a >> 3
  return type === 31 ? 32 + (((a & 7) << 3) | (b >> 5)) : type
}

/**
 * What the edit list says is heard: from where, and how much.
 * @param {Uint8Array} trak
 * @param {number} trackScale
 * @param {number} movieScale
 */
function heardPart(trak, trackScale, movieScale) {
  const list = find(trak, 'edts', 'elst')
  if (list && list.length >= 8) {
    const long = list[0] === 1
    const step = long ? 20 : 12
    for (let at = 8; at + step <= list.length; at += step) {
      const duration = long ? u64(list, at) : u32(list, at)
      const from = long ? Number(view(list).getBigInt64(at + 8)) : view(list).getInt32(at + 4)
      // an empty one only says that the track begins later
      if (from < 0) continue
      return {
        skip: from / trackScale,
        duration: duration > 0 ? duration / movieScale : Number.POSITIVE_INFINITY,
      }
    }
  }
  return { skip: 0, duration: Number.POSITIVE_INFINITY }
}

/**
 * The frames of a file with its index in one place.
 * @param {Uint8Array} table
 * @param {number} scale
 * @returns {Generator<Frame>}
 */
function* indexed(table, scale) {
  const sizes = need(table, 'stsz')
  const runs = need(table, 'stsc')
  const times = need(table, 'stts')
  const short = find(table, 'stco')
  const places = short ?? need(table, 'co64')
  const same = u32(sizes, 4)
  const count = same > 0 ? u32(sizes, 8) : Math.min(u32(sizes, 8), (sizes.length - 12) >> 2)
  const chunks = Math.min(u32(places, 4), Math.floor((places.length - 8) / (short ? 4 : 8)))
  const runCount = Math.min(u32(runs, 4), Math.floor((runs.length - 8) / 12))
  const timeCount = Math.min(u32(times, 4), (times.length - 8) >> 3)
  let frame = 0
  let run = 0
  let timeRun = 0
  let left = timeCount > 0 ? u32(times, 8) : 0
  let time = 0
  for (let chunk = 0; chunk < chunks && frame < count && runCount > 0; chunk++) {
    while (run + 1 < runCount && u32(runs, 8 + (run + 1) * 12) <= chunk + 1) run++
    let at = short ? u32(places, 8 + chunk * 4) : u64(places, 8 + chunk * 8)
    const inChunk = u32(runs, 12 + run * 12)
    for (let n = 0; n < inChunk && frame < count; n++, frame++) {
      while (left === 0 && timeRun + 1 < timeCount) left = u32(times, 8 + ++timeRun * 8)
      const duration = timeCount > 0 ? u32(times, 12 + timeRun * 8) : 1024
      if (left > 0) left--
      const length = same || u32(sizes, 12 + frame * 4)
      yield { at, length, time: time / scale, duration: duration / scale }
      at += length
      time += duration
    }
  }
}

/**
 * The frames of one fragment.
 * @param {Uint8Array} moof
 * @param {number} start where it lies in the file
 * @param {{ id: number, duration: number, size: number, scale: number, time: number }} track
 *   `time` is where the last one ended, and is moved on
 * @returns {Generator<Frame>}
 */
function* inFragment(moof, start, track) {
  for (const { name, body: traf } of boxes(moof)) {
    if (name !== 'traf') continue
    const head = need(traf, 'tfhd')
    const flags = u32(head, 0) & 0xffffff
    if (u32(head, 4) !== track.id) continue
    let { duration, size } = track
    let p = 8
    let base = start
    if (flags & 0x1) [base, p] = [u64(head, p), p + 8]
    if (flags & 0x2) p += 4
    if (flags & 0x8) [duration, p] = [u32(head, p), p + 4]
    if (flags & 0x10) size = u32(head, p)
    const begins = find(traf, 'tfdt')
    if (begins) track.time = begins[0] === 1 ? u64(begins, 4) : u32(begins, 4)
    let at = base
    for (const { name: inner, body: run } of boxes(traf)) {
      if (inner !== 'trun') continue
      const has = u32(run, 0) & 0xffffff
      let q = 8
      if (has & 0x1) [at, q] = [base + view(run).getInt32(q), q + 4]
      if (has & 0x4) q += 4
      const step = [0x100, 0x200, 0x400, 0x800].reduce((n, bit) => n + (has & bit ? 4 : 0), 0)
      const count = step > 0 ? Math.min(u32(run, 4), Math.floor((run.length - q) / step)) : 0
      // frames that are all alike need no list, and a lie no more time than a fragment can take
      const frames = step > 0 ? count : Math.min(u32(run, 4), MAX_BOXES)
      for (let n = 0; n < frames; n++) {
        let [d, length] = [duration, size]
        let r = q + n * step
        if (has & 0x100) [d, r] = [u32(run, r), r + 4]
        if (has & 0x200) length = u32(run, r)
        yield { at, length, time: track.time / track.scale, duration: d / track.scale }
        at += length
        track.time += d
      }
    }
  }
}

/**
 * The first sound track. Throws `DamagedError` for a file without an index, as a
 * phone leaves one that died while recording.
 * @param {Bytes} bytes
 * @returns {Promise<Track>}
 */
export async function openMp4(bytes) {
  /** @type {Uint8Array | null} */
  let moov = null
  let fragments = -1
  for await (const box of fileBoxes(bytes, 0)) {
    if (box.name === 'moov') moov = await bodyOf(bytes, box)
    if (box.name === 'moof' && fragments < 0) fragments = box.at
    if (moov && (fragments >= 0 || !find(moov, 'mvex'))) break
  }
  if (!moov) throw new DamagedError('no index')
  const mvhd = need(moov, 'mvhd')
  const movieScale = u32(mvhd, mvhd[0] === 1 ? 20 : 12) || 1
  for (const { name, body: trak } of boxes(moov)) {
    if (name !== 'trak' || nameAt(need(trak, 'mdia', 'hdlr'), 8) !== 'soun') continue
    const tkhd = need(trak, 'tkhd')
    const id = u32(tkhd, tkhd[0] === 1 ? 20 : 12)
    const mdhd = need(trak, 'mdia', 'mdhd')
    const scale = u32(mdhd, mdhd[0] === 1 ? 20 : 12)
    if (scale === 0) throw new DamagedError('no clock')
    const table = need(trak, 'mdia', 'minf', 'stbl')
    const [entry] = boxes(need(table, 'stsd').subarray(8))
    if (entry?.name !== 'mp4a') throw new DamagedError('no AAC')
    // QuickTime has two longer forms of this entry.
    const long = { 1: 44, 2: 64 }[u16(entry.body, 8)] ?? 28
    const inside = entry.body.subarray(long)
    const esds = find(inside, 'esds') ?? find(inside, 'wave', 'esds')
    const { description } = esds ? decoderConfig(esds) : { description: new Uint8Array(0) }
    const type = description.length > 0 ? objectType(description) : 2
    const indexTable = table
    const from = fragments
    return {
      codec: `mp4a.40.${type}`,
      ...(description.length > 0 && { description }),
      rate: u32(entry.body, 24) >>> 16 || scale,
      channels: u16(entry.body, 16) || 2,
      ...heardPart(trak, scale, movieScale),
      async *frames() {
        yield* indexed(indexTable, scale)
        if (from < 0) return
        const track = { id, scale, duration: 1024, size: 0, time: 0 }
        for (const box of boxes(find(moov, 'mvex') ?? new Uint8Array(0))) {
          if (box.name !== 'trex' || u32(box.body, 4) !== id) continue
          track.duration = u32(box.body, 12)
          track.size = u32(box.body, 16)
        }
        for await (const box of fileBoxes(bytes, from)) {
          if (box.name !== 'moof') continue
          const moof = await bodyOf(bytes, box)
          if (!moof) return
          yield* inFragment(moof, box.at, track)
        }
      },
    }
  }
  throw new DamagedError('no sound')
}
