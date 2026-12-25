// An AI's step taken back over the app's own steps that came after it (a dip once the speech was heard): one undo
// from the AI's panel takes both, as long as nothing else changed the film. Runs on the real kit when it is built here.
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript of the host, without types
import { createFilmEditor } from '../host/film-edit.mjs'

const KIT = join(__dirname, '../out/kit/node_modules/openfilm')
type Clip = {
  id: string
  src: string
  at?: number
  time?: number[]
  volume?: number
  attrs?: object
}
type Value = { tracks: { clips: Clip[] }[] }

const FILM = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=1280, height=720">
</head>
<body>
<section>
  <video id="one" src="assets/talk.mp4#t=0,20"></video>
</section>
<section>
  <audio id="tune" src="assets/tune.ogg#t=0,20"></audio>
</section>
</body>
</html>
`

describe.skipIf(!existsSync(KIT))('the undo of an AI step', () => {
  let base = ''
  let n = 0
  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'film-undo-'))
  })
  afterAll(() => rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))

  const fromKit = (path: string) => import(pathToFileURL(join(KIT, path)).href)
  const setUp = async () => {
    const root = join(base, `p${++n}`)
    await mkdir(join(root, 'assets'), { recursive: true })
    await writeFile(join(root, 'film.html'), FILM)
    const editor = createFilmEditor({ fromKit, kitFile: (path: string) => join(KIT, path) })
    const core = await fromKit('plugins/film/lib/film-core.mjs')
    const film = async (): Promise<Value> => (await core.readProjectFilm(root)).value
    const tune = (value: Value) =>
      value.tracks.flatMap((t) => t.clips).find((c) => c.id === 'tune')!
    /** an AI's step: the tune louder */
    const louder = async () => {
      const done = await editor.apply({
        path: root,
        ops: [{ op: 'set', clip: 'tune', volume: 0.5 }],
      })
      expect(done.ok).toBe(true)
      return done.token as string
    }
    /** a step of the app's own over it, as a dip is: marked, and marked otherwise when undone */
    const dip = () =>
      editor.step({
        path: root,
        change: (value: Value) => {
          tune(value).attrs = { 'data-dip': 'yes' }
          return value
        },
        back: (value: Value) => {
          tune(value).attrs = { 'data-held': 'yes' }
          return value
        },
      })
    return { root, editor, core, film, tune, louder, dip }
  }

  it('takes the app’s own step after it back with it, in one undo', async () => {
    const { editor, film, tune, louder, dip } = await setUp()
    const before = await film()
    const token = await louder()
    const own = await dip()
    expect(tune(await film()).attrs).toEqual({ 'data-dip': 'yes' })
    expect(await editor.undo({ token })).toMatchObject({ undone: true })
    expect(await film()).toEqual(before)
    // the own step went with it: the page's undo of it changes nothing more
    expect(await editor.undo({ token: own.token })).toEqual({ undone: false })
  })

  it('takes it back too when the page undid the app’s own step first', async () => {
    const { editor, film, tune, louder, dip } = await setUp()
    const before = await film()
    const token = await louder()
    const own = await dip()
    expect(await editor.undo({ token: own.token })).toMatchObject({ undone: true })
    expect(tune(await film()).attrs).toEqual({ 'data-held': 'yes' })
    expect(await editor.undo({ token })).toMatchObject({ undone: true })
    expect(await film()).toEqual(before)
  })

  it('refuses when the person changed the film in between', async () => {
    const { root, editor, core, film, louder, dip } = await setUp()
    const token = await louder()
    await dip()
    await core.changeProjectFilm(root, (value: Value) => {
      value.tracks[0]!.clips[0]!.time = [0, 10]
      return { value }
    })
    const now = await film()
    expect(await editor.undo({ token })).toEqual({ undone: false })
    expect(await film()).toEqual(now)
  })

  it('refuses while a later AI step lies over them, and goes once that is taken back', async () => {
    const { root, editor, film, louder, dip } = await setUp()
    const before = await film()
    const token = await louder()
    await dip()
    const later = await editor.apply({ path: root, ops: [{ op: 'set', clip: 'tune', volume: 2 }] })
    expect(await editor.undo({ token })).toEqual({ undone: false })
    expect(await editor.undo({ token: later.token })).toMatchObject({ undone: true })
    expect(await editor.undo({ token })).toMatchObject({ undone: true })
    expect(await film()).toEqual(before)
  })
})
