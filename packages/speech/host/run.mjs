/**
 * The process that hears: one of them for each step of a job (src/process.ts
 * starts it), so that the memory of one model has gone back before the next is
 * loaded, and stopping is ending the process.
 *
 * It is sent a task and answers with messages, the last of them `end` or `error`.
 * Only one that tells voices apart in a recording that goes on is sent more: the
 * same task with more of the sound. It says what went wrong in words of its own:
 * nothing here names a file or quotes what was said.
 */
import { compareVoices } from './alike.mjs'
import { speechFinder } from './detect.mjs'
import { loadDetector, loadModel } from './engine.mjs'
import { Leveller } from './level.mjs'
import { hearNote, PIECE_MS } from './pieces.mjs'
import { PER_MS, readSound, SoundError } from './sound.mjs'

/**
 * Each feed gives back every turn so far, so a long sound is fed in large parts.
 *
 * Each of them is also read by itself. Packed sound that is unpacked from the middle
 * is not the same to the last bit as from the beginning, and that is enough for other
 * voices. So it is always unpacked from the same places, however much there is of it yet.
 */
const PART_MS = 60_000

/** @typedef {import('../src/messages').Task} Task */
/** @typedef {import('../src/messages').Message} Message */

/** Who speaks when in one sound, which is given in parts. They may come at any time. */
class Voices {
  /** how much of the sound it was given */
  atMs = 0
  leveller = new Leveller()

  /** @param {import('./engine.mjs').DiarizeStream} stream */
  constructor(stream) {
    this.stream = stream
  }

  /** @param {import('./engine.mjs').Model} loaded @param {number} threads */
  static async with(loaded, threads) {
    return new Voices(await loaded.createDiarizeSession({ nThreads: threads }).stream())
  }

  /** @param {Float32Array} part */
  async feed(part) {
    await this.stream.feed(this.leveller.push(part))
  }

  async end() {
    await this.stream.feed(this.leveller.end())
    return (await this.stream.flush()).segments
  }
}

/** Of a recording that goes on. @type {Voices | null} */
let begun = null

/** @param {Task} task @param {(message: Message) => void} tell */
async function findVoices({ kit, model, threads, tool, sounds, durationMs, grows }, tell) {
  const voices = begun ?? (await Voices.with(await loading(loadModel(kit, model)), threads))
  begun = voices
  while (voices.atMs < durationMs) {
    const { atMs: fromMs } = voices
    const toMs = Math.min(durationMs, fromMs + PART_MS)
    if (grows && toMs - fromMs < PART_MS) break
    for await (const part of readSound(sounds, tool, { fromMs, toMs, partMs: PART_MS })) {
      await voices.feed(part)
    }
    voices.atMs = toMs
    tell({ kind: 'progress', atMs: toMs })
  }
  if (grows) return
  const segments = await voices.end()
  const stretches = segments
    .map(({ speakerId, t0Ms, t1Ms }) => ({
      voice: speakerId,
      startMs: Math.round(t0Ms),
      endMs: Math.min(durationMs, Math.round(t1Ms)),
    }))
    .filter(({ startMs, endMs }) => startMs < endMs)
    .sort((a, b) => a.startMs - b.startMs)
  tell({ kind: 'voices', stretches })
}

/** @param {Task} task @param {(message: Message) => void} tell */
async function findAlike({ kit, model, threads, alike, ...task }, tell) {
  if (!alike) return
  const loaded = await loading(loadModel(kit, model))
  /** @param {Float32Array} pcm */
  function* parts(pcm) {
    const size = PART_MS * PER_MS
    for (let at = 0; at < pcm.length; at += size) yield pcm.subarray(at, at + size)
  }
  const compared = compareVoices({ ...task, alike }, async (pcm) => {
    const voices = await Voices.with(loaded, threads)
    for (const part of parts(pcm)) await voices.feed(part)
    return voices.end()
  })
  for await (const one of compared) tell(one)
}

/** @param {Task} task @param {(message: Message) => void} tell */
async function writeDown({ kit, model, threads, atOnce, tool, sounds, ...task }, tell) {
  // One model hears one piece at a time. A short sound is not worth loading it twice.
  const count = Math.min(atOnce, Math.ceil((task.durationMs - task.fromMs) / PIECE_MS))
  const [detector, ...loaded] = await loading(
    Promise.all([
      loadDetector(kit),
      ...Array.from({ length: Math.max(1, count) }, () => loadModel(kit, model)),
    ]),
  )
  const nThreads = Math.max(1, Math.floor(threads / loaded.length))
  const sessions = loaded.map((one) => one.createSession({ nThreads }))
  const { language } = task
  const pieces = hearNote({
    ...task,
    read: async (fromMs, toMs) => {
      const stretch = { fromMs, toMs, partMs: toMs - fromMs }
      for await (const part of readSound(sounds, tool, stretch)) return part
      return new Float32Array(0)
    },
    transcribe: sessions.map(
      (session) => (/** @type {Float32Array} */ pcm) =>
        session.run(pcm, {
          timestamps: 'word',
          // fillers and words said twice are left out
          transcriptStyle: 'clean',
          ...(language === null ? {} : { language }),
        }),
    ),
    findSpeech: speechFinder(detector.createVadSession({ nThreads: 1 })),
    // Held to one language, the engine makes up words for a long silence. Left to itself it does not.
    skipSilence: language !== null,
  })
  for await (const piece of pieces) tell(piece)
}

const STEPS = { voices: findVoices, words: writeDown, alike: findAlike }

class ModelError extends Error {}

/** @template T @param {Promise<T>} model @returns {Promise<T>} */
const loading = (model) =>
  model.catch((error) => {
    throw new ModelError(nameOf(error))
  })

/** @param {unknown} error */
const nameOf = (error) => (error instanceof Error ? error.constructor.name : typeof error)

/** @param {Task} task @param {(message: Message) => void} tell */
async function run(task, tell) {
  try {
    await STEPS[task.step](task, tell)
    tell({ kind: 'end' })
  } catch (error) {
    if (error instanceof SoundError) tell({ kind: 'error', code: 'sound', why: error.code })
    else if (error instanceof ModelError) tell({ kind: 'error', code: 'model', why: error.message })
    else tell({ kind: 'error', code: 'engine', why: nameOf(error) })
  }
}

const parent = /** @type {any} */ (process).parentPort
if (parent) {
  parent.on('message', (/** @type {{ data: Task }} */ { data }) =>
    run(data, (message) => parent.postMessage(message)),
  )
} else if (process.send) {
  process.on('message', (task) =>
    run(/** @type {Task} */ (task), (message) => process.send?.(message)),
  )
  process.on('disconnect', () => process.exit())
}
