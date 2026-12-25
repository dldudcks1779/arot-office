/** Whole jobs, in processes of their own, with a fake engine and fake models. */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { constants, getPriority, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  addRecord,
  parseHeard,
  heardLine,
  type Heard,
  type HeardRecord,
  type HeardVoices,
} from '@genoffice/voice-note'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeKit, pitchOf, seconds, tones } from './fake-kit'
import { nodeHost } from './node-host'

// The fakes are found by size, so they get names and sizes of their own.
vi.mock('../src/models', async (original) => {
  const real = await original<typeof import('../src/models')>()
  const fake = (file: string) => ({ file, url: '', mirror: '', bytes: 500, sha256: file })
  const TRANSCRIBE_MODEL = fake('words.gguf')
  const DIARIZE_MODEL = fake('voices.gguf')
  return {
    ...real,
    TRANSCRIBE_MODEL,
    DIARIZE_MODEL,
    SPEECH_MODELS: [TRANSCRIBE_MODEL, DIARIZE_MODEL],
  }
})
// The same on every computer the tests run on.
const effort = vi.hoisted(() => ({ threads: 2, atOnce: 1 }))
vi.mock('../src/effort', () => ({ effortOf: () => effort }))
const limit = vi.hoisted(() => ({ ms: 120_000 }))
vi.mock('../src/alike', async (original) => ({
  ...(await original<typeof import('../src/alike')>()),
  get ALIKE_LIMIT_MS() {
    return limit.ms
  },
}))
const { Speech } = await import('../src/speech')
import type { HearNoteOptions, NoteToHear, SpeechSetup } from '../src/speech'

const PATIENT = { timeout: 20_000 }

let dir = ''
let setup: SpeechSetup
let pids: number[] = []
/** Told, once, when the next process has been started. */
let onStart: (() => void)[] = []
const nextStart = () => new Promise<void>((started) => onStart.push(started))
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'speech-'))
  await makeKit(join(dir, 'kit'))
  await mkdir(join(dir, 'models'))
  setup = {
    kit: join(dir, 'kit'),
    host: resolve(__dirname, '../host'),
    models: join(dir, 'models'),
    olderModels: [],
    fetch: () => Promise.reject(new Error('nothing is fetched here')),
    start: (script) => {
      const host = nodeHost(script)
      pids.push(host.pid()!)
      for (const started of onStart.splice(0)) started()
      return host
    },
  }
})
afterAll(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))

/** How the two fakes behave; a file of 500 bytes stands for the model. */
const models = async (how: { words?: object; voices?: object } = {}) => {
  for (const name of ['words', 'voices'] as const) {
    await writeFile(
      join(dir, 'models', `${name}.gguf`),
      JSON.stringify(how[name] ?? {}).padEnd(500),
    )
  }
}
beforeEach(async () => {
  pids = []
  onStart = []
  effort.atOnce = 1
  await models()
})

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** 200 seconds; every second can be told from the others by its loudness. */
const LONG = Array.from({ length: 200 }, (_, i) => 200 + i)

async function note(loud: readonly number[], rest: Partial<NoteToHear> = {}): Promise<NoteToHear> {
  const path = join(dir, `${createHash('sha1').update(loud.join()).digest('hex')}.tmp`)
  await writeFile(path, seconds(loud))
  const durationMs = loud.length * 1000
  return {
    sounds: [{ path, startMs: 0, durationMs, raw: 's16' }],
    durationMs,
    gaps: [],
    language: 'auto',
    fromMs: 0,
    known: 'nothing',
    ...rest,
  }
}

async function hear(
  speech: InstanceType<typeof Speech>,
  job: NoteToHear,
  options: Partial<HearNoteOptions> = {},
  before: HeardRecord[] = [],
) {
  const records = before
  await speech.hearNote(job, {
    signal: new AbortController().signal,
    onRecord: (record) => void records.push(record),
    ...options,
  })
  return records
}
const added = (records: readonly HeardRecord[]): Heard => {
  let heard: Heard | null = null
  for (const record of records) {
    const next = addRecord(heard, record)
    expect(next, `the record does not fit: ${record.kind}`).not.toBe(heard)
    heard = next
  }
  return heard!
}
const words = (heard: Heard) => heard.pieces.flatMap((piece) => piece.words)

describe('a note', () => {
  it('becomes the records heard.json is made of, one model at a time', async () => {
    const log = join(dir, 'loads.txt')
    await models({ words: { log }, voices: { log } })
    const progress: string[] = []
    const records = await hear(new Speech(setup), await note(LONG), {
      onProgress: ({ step, atMs }) => progress.push(`${step} ${atMs}`),
    })
    expect(records.map(({ kind }) => kind)).toEqual(['start', 'voices', 'piece', 'piece', 'piece'])
    const heard = added(records)
    expect(heard.models.transcribe?.file).toBe('words.gguf')
    expect(heard.stretches).toEqual([
      { voice: 1, startMs: 0, endMs: 1000 },
      { voice: 2, startMs: 1000, endMs: 200_000 },
    ])
    expect(heard.nextMs).toBe(200_000)
    expect(new Set(words(heard).map(({ text }) => text)).size).toBeGreaterThanOrEqual(200)
    // two processes, the first gone when the second began
    expect((await readFile(log, 'utf8')).trim().split('\n')).toEqual(
      pids.map((pid) => `load ${pid}`),
    )
    expect(pids).toHaveLength(2)
    expect(pids.some(alive)).toBe(false)
    expect(progress[0]).toBe('voices 0')
    expect(progress.at(-1)).toBe('words 200000')
  })

  it('says the same when two pieces are heard at once, each by a model of its own', async () => {
    const job = await note(LONG, { gaps: [130_000] })
    // every run has a number of its own in its first record
    const [, ...one] = await hear(new Speech(setup), job)
    const log = join(dir, 'twice.txt')
    await models({ words: { log } })
    effort.atOnce = 2
    expect((await hear(new Speech(setup), job)).slice(1)).toEqual(one)
    const [first, ...others] = (await readFile(log, 'utf8')).trim().split('\n')
    expect(others).toEqual([first])

    // Not worth it for a sound of one piece.
    await rm(log)
    await hear(new Speech(setup), await note([300, 300]))
    expect((await readFile(log, 'utf8')).trim().split('\n')).toHaveLength(1)
  })

  it('that was cut off goes on to the same text as one that was not', async () => {
    const job = await note(LONG, { gaps: [130_000] })
    const whole = added(await hear(new Speech(setup), job))

    // the process dies while it hears the third piece
    await models({ words: { dieAt: 3 } })
    const records: HeardRecord[] = []
    const first = hear(new Speech(setup), job, {}, records)
    await expect(first).rejects.toMatchObject({ code: 'engine' })
    const file = records.map(heardLine).join('') + '\n{"kind":"piece","startMs":1'
    const { heard } = parseHeard(file)
    expect(heard!.pieces).toHaveLength(2)

    await models()
    const rest = { fromMs: heard!.nextMs, known: 'voices' as const }
    const more = await hear(new Speech(setup), { ...job, ...rest })
    expect(more.every(({ kind }) => kind === 'piece')).toBe(true)
    expect(added([...records, ...more]).pieces).toEqual(whole.pieces)
  })

  it('finds the voices again when only the start was known', async () => {
    const records = await hear(new Speech(setup), await note([300, 300], { known: 'start' }))
    expect(records.map(({ kind }) => kind)).toEqual(['voices', 'piece'])
  })

  it('that was gone on recording is heard from where the text ends, by all of its voices', async () => {
    const records = await hear(new Speech(setup), await note(LONG.slice(0, 10), { fromMs: 6000 }))
    const heard = added(records)
    expect(heard.stretches!.at(-1)!.endMs).toBe(10_000)
    expect(words(heard).map(({ startMs }) => startMs)).toEqual([6100, 7100, 8100, 9100])
  })

  it('is heard in a language the model knows, or left to it', async () => {
    const text = async (language: string) =>
      words(added(await hear(new Speech(setup), await note([300], { language }))))[0]!.text
    expect(await text('ko')).toBe('300ko')
    expect(await text('zh-TW')).toBe('300zh')
    expect(await text('tr')).toBe('300')
  })

  it('of silence alone has no text and is done', async () => {
    const heard = added(await hear(new Speech(setup), await note(Array(120).fill(0))))
    expect([words(heard), heard.nextMs]).toEqual([[], 120_000])
  })

  it('whose records cannot be put away stops', async () => {
    const job = hear(new Speech(setup), await note(LONG), {
      onRecord: ({ kind }) => {
        if (kind === 'piece') throw new Error('the disk is full')
      },
    })
    await expect(job).rejects.toThrow('the disk is full')
    expect(pids.some(alive)).toBe(false)
  })
})

describe('a recording that goes on', () => {
  const kinds = (records: readonly HeardRecord[]) => records.map(({ kind }) => kind)
  const grows = { recording: 'r', grows: true as const }

  let speech: InstanceType<typeof Speech>
  let whole: NoteToHear
  /** How often the model that tells voices apart was loaded. */
  let loads: () => Promise<number>
  beforeEach(async () => {
    const log = join(dir, 'listens.txt')
    await writeFile(log, '')
    await models({ voices: { log } })
    loads = async () => (await readFile(log, 'utf8')).split('load').length - 1
    speech = new Speech(setup)
    whole = await note(LONG, { gaps: [130_000], recording: 'r' })
  })
  afterEach(async () => {
    await speech.stopAll()
    expect(pids.some(alive)).toBe(false)
  })

  it('is heard as far as it is sure, and gone on with to the same text once it is over', async () => {
    const alone = added(await hear(new Speech(setup), whole))
    const now = await hear(speech, { ...whole, ...grows, durationMs: 120_000, gaps: [] })
    expect(kinds(now)).toEqual(['start', 'piece'])
    const { nextMs } = added(now)
    const onward = { ...whole, ...grows, known: 'start' as const, fromMs: nextMs }
    const later = await hear(speech, { ...onward, durationMs: 150_000 })
    expect(later.at(-1)).toMatchObject({ kind: 'piece', startMs: nextMs, endMs: 130_000 })
    const steps: string[] = []
    const rest = await hear(
      speech,
      { ...whole, known: 'start', fromMs: 130_000 },
      { onProgress: ({ step, atMs }) => steps.push(`${step} ${atMs}`) },
    )
    expect(kinds(rest)).toEqual(['voices', 'piece'])
    // Who speaks was heard once, by one process, and only the rest of it at the end.
    expect(await loads()).toBe(2)
    expect(steps.slice(0, 3)).toEqual(['voices 0', 'voices 180000', 'voices 200000'])
    const heard = added([...now, ...later, ...rest])
    expect(heard.pieces).toEqual(alone.pieces)
    expect(heard.stretches).toEqual(alone.stretches)
  })

  it('is heard only while nobody else wants to, and nobody waits for it', async () => {
    await models({ words: { slow: 60_000 } })
    const beside = hear(speech, { ...whole, ...grows })
    beside.catch(() => {})
    await vi.waitFor(() => expect(pids).toHaveLength(2), PATIENT)
    await models({ voices: { slow: 300 } })
    const places: number[] = []
    const first = hear(speech, await note([300]), { onPlace: (ahead) => places.push(ahead) })
    await expect(beside).rejects.toMatchObject({ name: 'AbortError' })
    // What it knows of the voices is not lost by that.
    expect(pids.map(alive).slice(0, 2)).toEqual([true, false])
    await expect(hear(speech, { ...whole, ...grows })).rejects.toMatchObject({ name: 'AbortError' })
    expect(kinds(await first)).toEqual(['start', 'voices', 'piece'])
    expect(Math.max(...places)).toBe(0)
    expect(alive(pids[0]!)).toBe(true)
    expect(pids).toHaveLength(4)
  })

  it('is heard from its beginning when the process that listened is gone', async () => {
    const now = await hear(speech, { ...whole, ...grows })
    process.kill(pids[0]!, 'SIGKILL')
    const { nextMs } = added(now)
    const rest = await hear(speech, { ...whole, known: 'start', fromMs: nextMs })
    expect(kinds(rest).slice(0, 2)).toEqual(['voices', 'piece'])
    expect(added([...now, ...rest]).stretches!.at(-1)!.endMs).toBe(200_000)
    expect(await loads()).toBe(2)
  })

  it('is heard from its beginning when it is not the sound any more that was listened to', async () => {
    await hear(speech, { ...whole, ...grows })
    // It was cut off before the place that was heard.
    const short = await note(LONG.slice(0, 100), { recording: 'r', known: 'start' })
    const cut = await hear(speech, short)
    expect(cut[0]).toMatchObject({ kind: 'voices' })
    expect((cut[0] as HeardVoices).stretches.at(-1)!.endMs).toBe(100_000)
    await hear(speech, { ...whole, ...grows })
    await hear(speech, { ...whole, known: 'nothing' })
    expect(await loads()).toBe(4)
  })

  it('that is added to a note has its voices told only with those of the note', async () => {
    const [sound] = whole.sounds
    const later = { ...sound!, startMs: 50_000 }
    const now = await hear(speech, {
      ...{ ...whole, ...grows, gaps: [] },
      ...{ sounds: [later], fromMs: 50_000, durationMs: 200_000 },
    })
    expect(kinds(now)).toEqual(['start', 'piece'])
    expect(await loads()).toBe(0)
  })
})

describe('what goes wrong', () => {
  it('is said, without naming a file', async () => {
    const speech = new Speech(setup)
    const gone = await note([300])
    gone.sounds = [{ ...gone.sounds[0]!, path: join(dir, 'nowhere.tmp') }]
    const noSound = await hear(speech, gone).catch((error: Error) => error)
    expect(noSound).toMatchObject({ code: 'sound' })
    await models({ voices: { broken: true } })
    const noModel = await hear(speech, await note([300])).catch((error: Error) => error)
    expect(noModel).toMatchObject({ code: 'model' })
    expect(`${noSound}${noModel}`).not.toContain(dir)
    await rm(join(dir, 'models', 'voices.gguf'))
    await expect(hear(speech, await note([300]))).rejects.toMatchObject({ code: 'no-model' })
  })

  it('on a computer without the engine is known before anything is loaded', async () => {
    const speech = new Speech({ ...setup, kit: join(dir, 'win32-arm64') })
    expect(speech.available()).toBe(false)
    await expect(hear(speech, await note([300]))).rejects.toMatchObject({ code: 'not-available' })
    expect(pids).toEqual([])
  })
})

describe('stopping', () => {
  it('ends the process at once and keeps what was finished', async () => {
    await models({ words: { slow: 300 } })
    const stop = new AbortController()
    const records: HeardRecord[] = []
    const job = hear(
      new Speech(setup),
      await note(LONG),
      {
        signal: stop.signal,
        onRecord: (record) => {
          records.push(record)
          if (record.kind === 'piece') stop.abort()
        },
      },
      records,
    )
    await expect(job).rejects.toThrow(/aborted/)
    expect(added(records).pieces).toHaveLength(1)
    expect(pids.some(alive)).toBe(false)
  })

  it('a waiting job never starts it; the ones in line move up', async () => {
    await models({ voices: { slow: 200 } })
    const speech = new Speech(setup)
    const places: Record<string, number[]> = { a: [], b: [], c: [] }
    const stop = new AbortController()
    const job = await note([300, 301])
    const start = (name: string, signal = new AbortController().signal) =>
      hear(speech, job, { signal, onPlace: (ahead) => places[name]!.push(ahead) })
    const a = start('a')
    await vi.waitFor(() => expect(places.a).toEqual([0]), PATIENT)
    const b = start('b', stop.signal)
    await vi.waitFor(() => expect(places.b).toEqual([1]), PATIENT)
    const c = start('c')
    await vi.waitFor(() => expect(places.c).toEqual([2]), PATIENT)
    stop.abort()
    await expect(b).rejects.toThrow(/aborted/)
    await Promise.all([a, c])
    expect(places).toEqual({ a: [0], b: [1], c: [2, 1, 0] })
    expect(pids).toHaveLength(4)
  })

  it('everything lets the models be deleted', async () => {
    await models({ voices: { slow: 5000 } })
    const speech = new Speech(setup)
    const jobs = [hear(speech, await note([300])), hear(speech, await note([301]))]
    const ended = Promise.allSettled(jobs)
    await vi.waitFor(() => expect(pids).toHaveLength(1), PATIENT)
    const found = await speech.models.find({ file: 'voices.gguf', bytes: 500 } as never)
    expect(found).not.toBeNull()
    await speech.removeModels([{ file: 'voices.gguf' } as never, { file: 'words.gguf' } as never])
    expect((await ended).map(({ status }) => status)).toEqual(['rejected', 'rejected'])
    expect(existsSync(join(dir, 'models', 'voices.gguf'))).toBe(false)
    expect(pids).toHaveLength(1)
  })
})

describe('the rest of the computer', () => {
  it('goes before it, and a recording still more', async () => {
    const { PRIORITY_BELOW_NORMAL, PRIORITY_LOW } = constants.priority
    await models({ voices: { slow: 1000 } })
    const speech = new Speech(setup)
    const job = hear(speech, await note([300]))
    await vi.waitFor(() => expect(getPriority(pids[0]!)).toBe(PRIORITY_BELOW_NORMAL), PATIENT)
    speech.setRecording(true)
    expect(getPriority(pids[0]!)).toBe(PRIORITY_LOW)
    await job
  })
})

describe('the words of a sound alone', () => {
  it('come without asking who speaks, in the same line as the notes', async () => {
    const speech = new Speech(setup)
    const job = await note([0, 310, 320])
    const texts: string[] = []
    const places: number[] = []
    const started = nextStart()
    const first = hear(speech, job)
    // Its first process can end only after this, so the first job is still running.
    await started
    expect(pids).toHaveLength(1)
    await speech.hearWords(job, {
      signal: new AbortController().signal,
      onPlace: (ahead) => places.push(ahead),
      onPiece: ({ text }) => texts.push(text),
    })
    await first
    expect(texts).toEqual(['310 320'])
    expect(places).toEqual([1, 0])
    expect(pids).toHaveLength(3)
  })
})

describe('voices that may be one person', () => {
  /** 1 talks with 2 for eleven half minutes, and then 3 does. */
  const DURATION = 22 * 30_000
  const stretches = Array.from({ length: 22 }, (_, i) => i * 30_000).flatMap((at, i) => [
    { voice: i < 11 ? 1 : 3, startMs: at, endMs: at + 5000 },
    { voice: 2, startMs: at + 6000, endMs: at + 9000 },
  ])
  /** The diarizer hears 1 and 3 as `one` and `three` when they are played by turns. */
  const hears = (one: number, three: number, how: object = {}) =>
    models({ voices: { tones: { [pitchOf(1)]: one, [pitchOf(3)]: three }, ...how } })

  let job: NoteToHear
  beforeAll(async () => {
    const path = join(dir, 'alike.tmp')
    const sound = tones(stretches, DURATION)
    await writeFile(path, Buffer.concat([Buffer.alloc(7), sound]))
    const [half, length] = [DURATION / 2, sound.length / 2]
    // two sounds inside another file, as in a note that was recorded on
    const part = { path, durationMs: half, length, raw: 's16' as const }
    const sounds = [
      { ...part, startMs: 0, at: 7 },
      { ...part, startMs: half, at: 7 + length },
    ]
    const rest = { gaps: [], language: 'auto', fromMs: DURATION, known: 'voices' as const }
    job = { sounds, durationMs: DURATION, ...rest, stretches, alike: 'only' }
  })
  const withWords = () => ({ ...job, fromMs: DURATION - 60_000, alike: 'first' as const })
  const kinds = (records: readonly HeardRecord[]) => records.map(({ kind }) => kind)

  it('are played to it by turns, and nothing else is heard then', async () => {
    await hears(5, 5)
    await rm(join(dir, 'models', 'words.gguf'))
    const steps: string[] = []
    const records = await hear(new Speech(setup), job, {
      onProgress: ({ step }) => steps.push(step),
    })
    expect(records).toEqual([{ kind: 'alike', groups: [[1, 3]] }])
    expect(steps).toEqual(['alike'])
    expect(pids).toHaveLength(1)
    expect(pids.some(alive)).toBe(false)
  })

  it('are two people when it still tells them apart, which is an answer too', async () => {
    await hears(5, 6)
    const records = await hear(new Speech(setup), job)
    expect(records).toEqual([{ kind: 'alike', groups: [] }])
  })

  it('are looked for before the words when that is asked, and not at all when it is not', async () => {
    await hears(5, 5)
    const speech = new Speech(setup)
    expect(kinds(await hear(speech, withWords()))).toEqual(['alike', 'piece'])
    const { alike: _asked, ...plain } = withWords()
    expect(kinds(await hear(speech, plain))).toEqual(['piece'])
    const { stretches: _known, ...done } = withWords()
    expect(kinds(await hear(speech, done))).toEqual(['piece'])
  })

  it('are two people when they talk with each other, for which nothing is started', async () => {
    const talking = stretches.map((one) => ({ ...one, voice: one.voice === 3 ? 1 : one.voice }))
    const records = await hear(new Speech(setup), { ...job, stretches: talking })
    expect(records).toEqual([{ kind: 'alike', groups: [] }])
    expect(pids).toEqual([])
  })

  it('never make a finished note fail', async () => {
    const speech = new Speech(setup)
    for (const how of [{ broken: true }, { dieInVoices: true }]) {
      await hears(5, 5, how)
      expect(kinds(await hear(speech, withWords()))).toEqual(['piece'])
    }
    await hears(5, 5)
    const full = hear(speech, job, { onRecord: () => Promise.reject(new Error('no room')) })
    await expect(full).resolves.toEqual([])
    expect(pids.some(alive)).toBe(false)
  })

  it('are given up when it takes too long or the person stops it', async () => {
    await hears(5, 5, { slow: 60_000 })
    const speech = new Speech(setup)
    limit.ms = 1000
    expect(await hear(speech, job).finally(() => (limit.ms = 120_000))).toEqual([])
    const stop = new AbortController()
    const stopped = hear(speech, job, { signal: stop.signal })
    await vi.waitFor(() => expect(pids).toHaveLength(2), PATIENT)
    stop.abort()
    expect(await stopped).toEqual([])
    const all = hear(speech, job)
    await vi.waitFor(() => expect(pids).toHaveLength(3), PATIENT)
    await speech.stopAll()
    expect(await all).toEqual([])
    expect(pids.some(alive)).toBe(false)
  })
})
