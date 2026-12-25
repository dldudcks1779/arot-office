// The app's sounds an AI's ops name come into the project only for a step that is written: ops refused for any
// reason take nothing in and fetch no song, and what a refused step took in goes again. Runs on the real kit when it
// is built here; the library's taking is a stand-in that copies the file as the kit's does.
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript of the host, without types
import { createFilmEditor } from '../host/film-edit.mjs'
// @ts-expect-error plain JavaScript of the host, without types
import { insertMusic } from '../host/film-sound.mjs'

const KIT = join(__dirname, '../out/kit/node_modules/openfilm')

const FILM = (picture: boolean) => `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=1280, height=720">
</head>
<body>
<section>
  ${picture ? '<video id="one" src="assets/talk.mp4#t=0,20"></video>' : '<audio id="voice" src="assets/voice.wav#t=0,20"></audio>'}
</section>
</body>
</html>
`

describe.skipIf(!existsSync(KIT))('the sounds an AI step takes in', () => {
  let base = ''
  let n = 0
  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'film-edit-sounds-'))
  })
  afterAll(() => rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))

  /** a project, and an editor whose library takes a sound as the kit's does (or, for a song, fails to fetch it) */
  const setUp = async ({ picture = true, offline = false } = {}) => {
    const root = join(base, `p${++n}`)
    await mkdir(join(root, 'assets'), { recursive: true })
    await writeFile(join(root, 'film.html'), FILM(picture))
    const taken: string[] = []
    const takeSaved = async (path: string, id: string) => {
      taken.push(id)
      if (offline && id.includes('ieum-music/')) throw new Error('offline')
      const name = `assets/${id.split('/').pop()}`
      await writeFile(join(path, name), `the sound of ${id}`)
      return { path: name, reused: false }
    }
    const fromKit = (path: string) => {
      if (path === 'studio/server/saved.mjs') return Promise.resolve({ takeSaved })
      if (path === 'plugins/film/lib/host.mjs')
        return Promise.resolve({ mediaFacts: async () => ({ duration: 0.7 }) })
      return import(pathToFileURL(join(KIT, path)).href)
    }
    const editor = createFilmEditor({
      fromKit,
      kitFile: (path: string) => join(KIT, path),
      // music-fit.mjs `lay` without its files: the fitting itself
      lay: (
        _root: string,
        value: unknown,
        {
          src,
          at,
          kind,
          fileLength,
        }: { src: string; at: number; kind: string; fileLength: number },
      ) => ({ ...insertMusic(value, { src, fileLength, playhead: at, kind }), wait: null }),
    })
    const assets = async () => (await readdir(join(root, 'assets'))).sort()
    return { root, editor, taken, assets }
  }

  it('takes nothing in for ops refused for another reason', async () => {
    const { root, editor, taken, assets } = await setUp()
    const done = await editor.apply({
      path: root,
      ops: [{ op: 'add_sound', sound: 'whoosh', at: 1 }, { op: 'no_such_op' }],
    })
    expect(done.ok).toBe(false)
    expect(done.results.at(-1).text).toContain('there is no op "no_such_op"')
    expect(taken).toEqual([])
    expect(await assets()).toEqual([])
  })

  it('fetches no song for ops that will be refused', async () => {
    const { root, editor, taken } = await setUp({ picture: false })
    const done = await editor.apply({ path: root, ops: [{ op: 'lay_music', music: 'cup-of-tea' }] })
    expect(done.ok).toBe(false)
    expect(done.results[0].text).toContain('no picture to lay music under')
    expect(taken).toEqual([])
  })

  it('takes away what a refused step took in', async () => {
    const { root, editor, taken, assets } = await setUp({ offline: true })
    const done = await editor.apply({
      path: root,
      ops: [
        { op: 'add_sound', sound: 'whoosh', at: 1 },
        { op: 'lay_music', music: 'cup-of-tea' },
      ],
    })
    expect(done.ok).toBe(false)
    expect(done.results.at(-1).text).toContain('could not be downloaded')
    expect(taken).toEqual(['openfilm/ieum-sounds/whoosh.ogg', 'openfilm/ieum-music/cup-of-tea.ogg'])
    expect(await assets()).toEqual([])
  })

  it('keeps what a written step took in', async () => {
    const { root, editor, assets } = await setUp()
    const done = await editor.apply({
      path: root,
      ops: [{ op: 'add_sound', sound: 'whoosh', at: 1 }],
    })
    expect(done.ok).toBe(true)
    expect(await assets()).toEqual(['whoosh.ogg'])
  })
})
