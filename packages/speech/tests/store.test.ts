import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SpeechModel } from '../src/models'
import { ModelStore, type Fetch } from '../src/store'

const model = (file: string, bytes: Buffer, mirror = ''): SpeechModel => ({
  file,
  url: `https://example.org/${file}`,
  mirror,
  bytes: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
})
const wordBytes = Buffer.from('the model that hears'.repeat(50))
const voiceBytes = Buffer.from('who is it'.repeat(40))
const WORDS = model('words.gguf', wordBytes)
const VOICES = model('voices.gguf', voiceBytes)
const CONTENT: Record<string, Buffer> = { [WORDS.url]: wordBytes, [VOICES.url]: voiceBytes }

/** A server that can go on where an earlier try ended. */
const server = () =>
  vi.fn<Fetch>(async (url, { headers }) => {
    const from = Number(
      /bytes=(\d+)-/.exec((headers as Record<string, string>).Range ?? '')?.[1] ?? 0,
    )
    const body = new Uint8Array(CONTENT[url]!.subarray(from))
    return new Response(body, { status: from ? 206 : 200 })
  })
const signal = new AbortController().signal

const roots: string[] = []
let dir = ''
let older = ''
beforeEach(async () => {
  const root = await mkdtemp(join(tmpdir(), 'speech-store-'))
  roots.push(root)
  dir = join(root, 'speech')
  older = join(root, 'video', 'speech')
  await mkdir(older, { recursive: true })
})
afterAll(() => Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))))
const store = (fetch: Fetch = server()) => new ModelStore(dir, [older], fetch, [WORDS, VOICES])

describe('fetching', () => {
  it('gives both models their names once they are whole, and tells how far it is over both', async () => {
    const models = store()
    const done: number[] = []
    expect(await models.missing([WORDS, VOICES])).toEqual([WORDS, VOICES])
    await models.get([WORDS, VOICES], { signal, onProgress: (part) => done.push(part) })
    expect(await models.missing([WORDS, VOICES])).toEqual([])
    expect(await readdir(dir)).toEqual(['voices.gguf', 'words.gguf'])
    expect(done).toEqual([...done].sort((a, b) => a - b))
    expect(done.at(-1)).toBe(1)
    expect(done).toContain(wordBytes.length / (wordBytes.length + voiceBytes.length))
  })

  it('goes on where an earlier try ended, also one of the video editor alone', async () => {
    await writeFile(join(older, 'words.gguf.part'), wordBytes.subarray(0, 300))
    const fetch = server()
    await store(fetch).get([WORDS], { signal })
    expect(fetch.mock.calls[0]![1].headers).toEqual({ Range: 'bytes=300-' })
    expect((await readFile(join(dir, 'words.gguf'))).equals(wordBytes)).toBe(true)
    expect(await readdir(older)).toEqual([])
  })

  it('is not begun when it would leave the disk nearly full, since a recording may need it', async () => {
    const fetch = server()
    const spare = 500 * 1024 * 1024
    const on = (free: number) =>
      new ModelStore(dir, [older], fetch, [WORDS], () => Promise.resolve(free))
    const tight = on(spare + WORDS.bytes - 1)
    await expect(tight.get([WORDS], { signal })).rejects.toMatchObject({ code: 'no-space' })
    const mine = join(older, 'mine.gguf')
    await writeFile(mine, wordBytes)
    await expect(tight.takeFile(mine, { signal })).rejects.toMatchObject({ code: 'no-space' })
    expect(fetch).not.toHaveBeenCalled()

    // Only what is still to come counts.
    await writeFile(join(dir, 'words.gguf.part'), wordBytes.subarray(0, 300))
    await on(spare + WORDS.bytes - 300).get([WORDS], { signal })
    expect(await tight.missing([WORDS])).toEqual([])
  })

  it('uses a model where an earlier version put it', async () => {
    const fetch = server()
    await writeFile(join(older, 'words.gguf'), wordBytes)
    const models = store(fetch)
    await Promise.all([models.get([WORDS], { signal }), models.get([WORDS], { signal })])
    expect(fetch).not.toHaveBeenCalled()
    expect(await models.find(WORDS)).toBe(join(older, 'words.gguf'))
  })

  it('keeps what a broken connection gave, and starts again when the server gives all of it', async () => {
    const half: Fetch = async () => new Response(new Uint8Array(wordBytes.subarray(0, 300)))
    await expect(store(half).get([WORDS], { signal })).rejects.toMatchObject({ code: 'connection' })
    expect((await readFile(join(dir, 'words.gguf.part'))).length).toBe(300)
    const all: Fetch = async () => new Response(new Uint8Array(wordBytes))
    const models = store(all)
    await models.get([WORDS], { signal })
    expect(await models.missing([WORDS])).toEqual([])
  })

  it('goes to the second place when the first does not answer', async () => {
    const copy = { ...WORDS, mirror: 'https://example.com/copy' }
    const asked: string[] = []
    const fetch: Fetch = async (url) => {
      asked.push(url)
      return url === copy.mirror
        ? new Response(new Uint8Array(wordBytes))
        : new Response('', { status: 404 })
    }
    await store(fetch).get([copy], { signal })
    expect(asked).toEqual([copy.url, copy.mirror])
    const none: Fetch = async () => Promise.reject(new TypeError('offline'))
    await expect(store(none).get([VOICES], { signal })).rejects.toMatchObject({
      code: 'connection',
    })
  })

  it('goes to the second place when the first gives another file, and is refused when both do', async () => {
    const copy = { ...WORDS, mirror: 'https://example.com/copy' }
    for (const other of [Buffer.alloc(wordBytes.length), Buffer.concat([wordBytes, wordBytes])]) {
      const asked: string[] = []
      const fetch: Fetch = async (url) => {
        asked.push(url)
        return new Response(new Uint8Array(url === copy.mirror ? wordBytes : other))
      }
      const models = store(fetch)
      await models.get([copy], { signal })
      expect(asked).toEqual([copy.url, copy.mirror])
      expect(await models.missing([copy])).toEqual([])
      await models.remove([copy])
    }
    const asked: string[] = []
    const neither: Fetch = async (url) => {
      asked.push(url)
      return new Response(new Uint8Array(Buffer.alloc(wordBytes.length)))
    }
    await expect(store(neither).get([copy], { signal })).rejects.toMatchObject({
      code: 'wrong-file',
    })
    expect(asked).toEqual([copy.url, copy.mirror])
    expect(await readdir(dir)).toEqual([])
  })

  it('fetches anew from nothing when what it went on from was not the right file', async () => {
    const copy = { ...WORDS, mirror: 'https://example.com/copy' }
    // The first place broke off after 300 bytes of something else, and does not answer now.
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'words.gguf.part'), Buffer.alloc(300))
    const asked: string[] = []
    const fetch: Fetch = async (url, { headers }) => {
      const range = (headers as Record<string, string>).Range ?? ''
      asked.push(`${url} ${range}`)
      if (url !== copy.mirror) throw new TypeError('offline')
      const from = Number(/bytes=(\d+)-/.exec(range)?.[1] ?? 0)
      return new Response(new Uint8Array(wordBytes.subarray(from)), { status: from ? 206 : 200 })
    }
    const models = store(fetch)
    await models.get([copy], { signal })
    expect(asked).toEqual([
      `${copy.url} bytes=300-`,
      `${copy.mirror} bytes=300-`,
      `${copy.mirror} `,
    ])
    expect(await models.missing([copy])).toEqual([])
  })

  it('does not fetch again what a server gave whole though it was asked to go on', async () => {
    const copy = { ...WORDS, mirror: 'https://example.com/copy' }
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'words.gguf.part'), Buffer.alloc(300))
    const asked: string[] = []
    const fetch: Fetch = async (url) => {
      asked.push(url)
      if (url !== copy.mirror) throw new TypeError('offline')
      return new Response(new Uint8Array(Buffer.alloc(wordBytes.length)), { status: 200 })
    }
    await expect(store(fetch).get([copy], { signal })).rejects.toMatchObject({
      code: 'wrong-file',
    })
    expect(asked).toEqual([copy.url, copy.mirror])
  })

  it('never uses another file', async () => {
    for (const other of [Buffer.alloc(wordBytes.length), Buffer.concat([wordBytes, wordBytes])]) {
      const fetch: Fetch = async () => new Response(new Uint8Array(other))
      await expect(store(fetch).get([WORDS], { signal })).rejects.toMatchObject({
        code: 'wrong-file',
      })
      expect(await readdir(dir)).toEqual([])
    }
  })

  it('is done once for all who ask, and goes on while one of them waits', async () => {
    let release = () => {}
    const held = new Promise<void>((go) => (release = go))
    const fetch = vi.fn<Fetch>(async (_url, init) => {
      const body = new ReadableStream<Uint8Array>({
        async start(out) {
          out.enqueue(new Uint8Array(wordBytes.subarray(0, 100)))
          init.signal!.addEventListener('abort', () => out.error(init.signal!.reason))
          await held
          if (init.signal!.aborted) return
          out.enqueue(new Uint8Array(wordBytes.subarray(100)))
          out.close()
        },
      })
      return new Response(body)
    })
    const models = store(fetch)
    const [one, two] = [new AbortController(), new AbortController()]
    const first = models.get([WORDS], { signal: one.signal })
    const second = models.get([WORDS], { signal: two.signal })
    await vi.waitFor(() => expect(existsSync(join(dir, 'words.gguf.part'))).toBe(true))
    one.abort()
    await expect(first).rejects.toThrow(/aborted/)
    release()
    await second
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(await models.missing([WORDS])).toEqual([])
  })

  it('stops when nobody waits, and somebody who asks again goes on from there', async () => {
    const stuck: Fetch = async (_url, init) =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(out) {
            out.enqueue(new Uint8Array(wordBytes.subarray(0, 100)))
            init.signal!.addEventListener('abort', () => out.error(init.signal!.reason))
          },
        }),
      )
    const good = server()
    let first = true
    const fetch: Fetch = (url, init) => {
      const answer = first ? stuck : good
      first = false
      return answer(url, init)
    }
    const models = store(fetch)
    const stop = new AbortController()
    const seen: number[] = []
    const given = models.get([WORDS], {
      signal: stop.signal,
      onProgress: (done) => seen.push(done),
    })
    await vi.waitFor(() => expect(seen.at(-1)).toBe(100 / wordBytes.length))
    stop.abort()
    const again = models.get([WORDS], { signal })
    await expect(given).rejects.toThrow(/aborted/)
    await again
    expect(good.mock.calls[0]![1].headers).toEqual({ Range: 'bytes=100-' })
  })
})

describe('a file the person has', () => {
  it('is taken for the model it is, and left where it was', async () => {
    const theirs = join(older, 'download (1).bin')
    await writeFile(theirs, voiceBytes)
    const models = store()
    const done: number[] = []
    const taken = await models.takeFile(theirs, { signal, onProgress: (part) => done.push(part) })
    expect(taken).toBe(VOICES)
    expect(done.at(-1)).toBe(1)
    expect(await models.missing([WORDS, VOICES])).toEqual([WORDS])
    expect(await readdir(dir)).toEqual(['voices.gguf'])
    expect(existsSync(theirs)).toBe(true)
  })

  it('is refused when it is neither, or the right size and something else', async () => {
    const theirs = join(older, 'x')
    for (const bytes of [Buffer.from('a letter'), Buffer.alloc(wordBytes.length)]) {
      await writeFile(theirs, bytes)
      await expect(store().takeFile(theirs, { signal })).rejects.toMatchObject({
        code: 'wrong-file',
      })
    }
    expect(existsSync(join(dir, 'words.gguf'))).toBe(false)
  })
})

describe('deleting', () => {
  it('takes away every copy and what broken downloads left', async () => {
    const models = store()
    await models.get([WORDS, VOICES], { signal })
    await writeFile(join(older, 'words.gguf'), wordBytes)
    await writeFile(join(dir, 'words.gguf.part'), 'half')
    expect(await models.sizeOnDisk(WORDS)).toBe(2 * wordBytes.length + 4)
    await models.remove([WORDS])
    expect([await models.sizeOnDisk(WORDS), await models.find(WORDS)]).toEqual([0, null])
    expect(await models.find(VOICES)).not.toBeNull()
  })
})
