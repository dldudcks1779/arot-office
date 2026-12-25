// The app's music on the film as it changes (host/music-fit.mjs): put in from the music tab, fitted in the same
// write as every edit, dipped after hearing as a step of its own, and the page's undo of both.
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript of the build, without types
import { withChanges } from '../../../vendor/video-kit/bundle.mjs'
// @ts-expect-error plain JavaScript of the host, without types
import { fitSteps, knowOwnEdits, ownSteps, stepsInTurn } from '../host/editor-page.mjs'
// @ts-expect-error plain JavaScript of the host, without types
import { holdMusic, musicGroups } from '../host/film-sound.mjs'
import {
  createMusicFitting,
  MUSIC_FILE,
  readWaits,
  WAITING,
  // @ts-expect-error plain JavaScript of the host, without types
} from '../host/music-fit.mjs'
// @ts-expect-error plain JavaScript of the host, without types
import { createSpeechHearing, HEARD_DIR, heardSoFar } from '../host/speech.mjs'

type Clip = {
  id: string
  src: string
  at?: number
  time?: [number, number]
  volume?: number
  overrides?: { fade?: [number, number]; volume?: number[][] }[]
  attrs?: Record<string, string>
}
type Film = { stage: { w: number; h: number }; tracks: { clips: Clip[] }[] }
type Heard = { kind: string; spans?: Map<string, [number, number][]>; reason?: string }

const TUNE = 'assets/city-sunshine.ogg'

/** the talk the trial uses: 48 s of picture, people speaking in it */
const talk = (): Film => ({
  stage: { w: 1280, h: 720 },
  tracks: [
    {
      clips: [
        { id: 'one', src: 'assets/talk.mp4', time: [0, 20] },
        { id: 'rocks', src: 'assets/rocks.mp4', at: 20, time: [0, 3] },
        { id: 'two', src: 'assets/talk.mp4', at: 23, time: [20, 45] },
      ],
    },
  ],
})
/** as the kit puts a piece of the music tab in: the whole file, at the playhead */
const withKitTune = (film: Film, at = 0): Film => ({
  ...film,
  tracks: [
    ...film.tracks,
    { clips: [{ id: 'city-sunshine', src: TUNE, ...(at ? { at } : {}), time: [0, 185.006] }] },
  ],
})
const music = (film: Film) => film.tracks.flatMap((t) => t.clips).filter((c) => c.src === TUNE)
const lineOf = (clip: Clip) => clip.overrides?.find((o) => o.volume)?.volume ?? null
const endOf = (clip: Clip) => (clip.at ?? 0) + clip.time![1] - clip.time![0]

let base = ''
beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'music-fit-'))
})
afterAll(async () => {
  // the hearing the last edits asked for runs a moment after them
  await new Promise((done) => setTimeout(done, 500))
  await rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

let projects = 0
/** a project with the talk's files, and what was heard in them so far (file seconds) */
async function project(
  heard: Record<string, [number, number][]> = {},
  more: string[] = [],
): Promise<string> {
  const root = join(base, `p${++projects}`)
  await mkdir(join(root, 'assets'), { recursive: true })
  for (const name of ['talk.mp4', 'rocks.mp4', ...more]) {
    await writeFile(join(root, 'assets', name), `the picture of ${name}`)
  }
  let n = 0
  for (const [src, spans] of Object.entries(heard)) {
    const now = await stat(join(root, src))
    const words = spans.map(([start, end]) => ({ token: 'word', start, end }))
    await mkdir(join(root, HEARD_DIR), { recursive: true })
    await writeFile(
      join(root, HEARD_DIR, `kept${++n}.json`),
      JSON.stringify({ src, size: now.size, mtimeMs: now.mtimeMs, text: 'words', words }),
    )
  }
  return root
}

/** the server around the fitting: the film on disk, its steps, the hearing and what the shell is told */
function server(root: string, film: Film | null, heard: () => Heard = () => ({ kind: 'none' })) {
  const state = { film, asked: [] as { explicit: boolean }[], told: [] as [string, unknown][] }
  const steps: { before: Film; after: Film; back: (f: Film) => Film }[] = []
  const fitting = createMusicFitting({
    heardSpeech: async (_root: string, { explicit }: { explicit: boolean }) => {
      state.asked.push({ explicit })
      return heard()
    },
    latest: async () => state.film,
    step: async ({
      change,
      back,
    }: {
      change: (v: Film) => Film | null
      back: (f: Film) => Film
    }) => {
      const next = change(structuredClone(state.film!))
      if (!next) return null
      steps.push({ before: state.film!, after: next, back })
      state.film = next
      return { token: `t${steps.length}`, film: JSON.stringify(next) }
    },
    tell: (op: string, args: unknown) => state.told.push([op, args]),
    hasModel: async () => true,
    showsProject: async () => true,
  })
  /** an edit written, the music fitted in it, as the kit's write does */
  const edit = (next: Film, { undo = false } = {}) => {
    state.film = fitting.fit(root, state.film, next, { undo })
    return state.film!
  }
  return { fitting, state, steps, edit }
}

describe('a piece of the music tab, put in', () => {
  it('becomes a song of the app in the same write: to the end of the picture, faded, laid low', async () => {
    const root = await project()
    const { edit } = server(root, talk())
    const film = edit(withKitTune(talk()))
    const [clip, ...more] = music(film)
    expect(more).toEqual([])
    expect(clip.id).toBe('city-sunshine')
    expect(clip.time).toEqual([0, 48])
    expect(clip.volume).toBe(0.35)
    expect(clip.overrides?.[0].fade).toEqual([1, 2])
    expect(clip.attrs?.['data-ieum-music']).toBe('1')
    // the picture is where it was: the music never makes the film longer
    expect(Math.max(...film.tracks.flatMap((t) => t.clips).map(endOf))).toBe(48)
  })

  it('starts where it was put, and from the start when that is the end of the film', async () => {
    const root = await project()
    expect(music(server(root, talk()).edit(withKitTune(talk(), 10)))[0].at).toBe(10)
    expect(music(server(root, talk()).edit(withKitTune(talk(), 47.5)))[0].at).toBeUndefined()
  })

  it('waits for the speech to be heard, outside the film, when it was not yet', async () => {
    const root = await project()
    const { edit } = server(root, talk())
    const film = edit(withKitTune(talk()))
    expect(lineOf(music(film)[0])).toBeNull()
    expect(readWaits(root)).toEqual({ 1: { src: TUNE, state: 'pending' } })
    expect(JSON.stringify(film)).not.toContain('pending')
  })

  it('dips at once, in the same write, when all the speech was heard already', async () => {
    const root = await project({ 'assets/talk.mp4': [[5, 10]], 'assets/rocks.mp4': [] })
    const { edit } = server(root, talk())
    const film = edit(withKitTune(talk()))
    expect(lineOf(music(film)[0])).not.toBeNull()
    expect(readWaits(root)).toEqual({ 1: { src: TUNE, state: 'done' } })
  })

  it("leaves the person's own sound files and other sounds as they are", async () => {
    const root = await project()
    const own = withKitTune(talk())
    own.tracks[1].clips[0] = { id: 'mine', src: 'assets/mine.mp3', time: [0, 100] }
    expect(server(root, talk()).edit(own)).toEqual(own)
    expect(existsSync(join(root, MUSIC_FILE))).toBe(false)
  })

  it('is not made one of the app when an undo puts it back', async () => {
    const root = await project()
    const back = withKitTune(talk())
    expect(server(root, talk()).edit(back, { undo: true })).toEqual(back)
  })
})

describe('an edit of the picture', () => {
  it('has the music follow it in the same write, its dips at the speech heard', async () => {
    const root = await project({ 'assets/talk.mp4': [[22, 30]], 'assets/rocks.mp4': [] })
    const { edit } = server(root, talk())
    const added = edit(withKitTune(talk()))
    const cut = structuredClone(added)
    cut.tracks[0].clips.pop()
    const film = edit(cut)
    expect(music(film)[0].time).toEqual([0, 23])
    expect(music(film)[0].overrides?.[0].fade).toEqual([1, 2])
    // the speech at 22 s of the file was in the clip taken out: no dip is left there
    expect(lineOf(music(film)[0])).toBeNull()
    // the film as it was before the cut, written again by an undo, is fitted already: nothing changes
    expect(edit(structuredClone(added), { undo: true })).toEqual(added)
  })

  it('changes nothing in a film fitted already', async () => {
    const root = await project({ 'assets/talk.mp4': [[5, 10]], 'assets/rocks.mp4': [] })
    const { edit } = server(root, talk())
    const added = edit(withKitTune(talk()))
    expect(edit(structuredClone(added))).toEqual(added)
  })

  it('keeps the dips of a song whose volume the person changed, and follows its length', async () => {
    const root = await project({ 'assets/talk.mp4': [[5, 10]], 'assets/rocks.mp4': [] })
    const { edit } = server(root, talk())
    const louder = edit(withKitTune(talk()))
    music(louder)[0].volume = 0.6
    music(louder)[0].overrides = [{ fade: [1, 2] }]
    edit(louder)
    const cut = structuredClone(louder)
    cut.tracks[0].clips.pop()
    const film = edit(cut)
    expect(music(film)[0].time).toEqual([0, 23])
    expect(music(film)[0].volume).toBe(0.6)
    expect(lineOf(music(film)[0])).toBeNull()
  })

  it('reads only what was heard from the files as they are now', async () => {
    const root = await project({ 'assets/talk.mp4': [[1, 2]] })
    expect(heardSoFar(root)).toEqual(new Map([['assets/talk.mp4', [[1, 2]]]]))
    await writeFile(join(root, 'assets', 'talk.mp4'), 'another recording')
    expect(heardSoFar(root)).toEqual(new Map())
  })
})

describe('which clips the music waits on', () => {
  it('reads what was heard in a file whose name has % or # in it', async () => {
    const odd = (src: string): Film => ({
      stage: { w: 1280, h: 720 },
      tracks: [{ clips: [{ id: 'one', src, time: [0, 20] }] }],
    })
    for (const name of ['50% take.mp4', 'take #2.mp4']) {
      const src = `assets/${name}`
      const root = await project({ [src]: [[5, 10]] }, [name])
      const { edit } = server(root, odd(src))
      const film = edit(withKitTune(odd(src)))
      expect(music(film)[0].time).toEqual([0, 20])
      expect(lineOf(music(film)[0])).not.toBeNull()
      expect(readWaits(root)['1'].state).toBe('done')
    }
  })

  it('waits on every kind of video the kit plays, not only the common ones', async () => {
    const root = await project({ 'assets/talk.mp4': [[5, 10]], 'assets/rocks.mp4': [] }, [
      'old.ogv',
    ])
    const withOld = (): Film => {
      const film = talk()
      film.tracks.push({ clips: [{ id: 'old', src: 'assets/old.ogv', time: [0, 5] }] })
      return film
    }
    const { edit } = server(root, withOld())
    edit(withKitTune(withOld()))
    expect(readWaits(root)['1'].state).toBe('pending')
  })

  it('stops looking at a video once it is found to have no sound', async () => {
    const root = await project({ 'assets/talk.mp4': [[5, 10]], 'assets/rocks.mp4': [] }, [
      'silent.mp4',
    ])
    const probed: string[] = []
    let models = 0
    let film: Film | null = talk()
    const fitting = createMusicFitting({
      heardSpeech: createSpeechHearing({
        askShell: async () => {
          throw new Error('nothing is to be heard')
        },
        ffmpeg: () => ({ done: Promise.resolve() }),
        available: true,
        probe: async (_root: string, src: string) => {
          probed.push(src)
          return { audio: src !== 'assets/silent.mp4' }
        },
      }),
      latest: async () => film,
      step: async () => null,
      hasModel: async () => {
        models++
        return true
      },
      showsProject: async () => true,
    })
    const edit = (next: Film) => (film = fitting.fit(root, film, next))
    const laid = edit(withKitTune(talk()))
    expect(readWaits(root)['1'].state).toBe('done')
    const withSilent = (): Film => {
      const next = structuredClone(laid)
      next.tracks.push({ clips: [{ id: 'quiet', src: 'assets/silent.mp4', time: [0, 5] }] })
      return next
    }
    for (let i = 0; i < 3; i++) {
      edit(withSilent())
      await new Promise((wait) => setTimeout(wait, 300))
      await fitting.settle(root)
    }
    expect(probed).toEqual(['assets/silent.mp4'])
    expect(models).toBe(0)
  })
})

describe('the dip once speech is heard', () => {
  it('is a step of its own, told to the page, and the wait is over', async () => {
    const root = await project()
    const spans = new Map([['assets/talk.mp4', [[5, 10]] as [number, number][]]])
    const { edit, fitting, state, steps } = server(root, talk(), () => ({ kind: 'heard', spans }))
    const added = edit(withKitTune(talk()))
    await fitting.settle(root)
    expect(steps).toHaveLength(1)
    expect(steps[0].before).toEqual(added)
    expect(lineOf(music(state.film!)[0])).not.toBeNull()
    expect(state.told.map(([op]) => op)).toEqual(['musicStep'])
    expect(state.asked).toEqual([{ explicit: false }])
    expect(readWaits(root)['1'].state).toBe('done')
  })

  it('survives a stop of the server and is made when the project opens again', async () => {
    const root = await project()
    const first = server(root, talk(), () => ({ kind: 'stopped' }))
    const added = first.edit(withKitTune(talk()))
    await first.fitting.settle(root)
    expect(readWaits(root)['1'].state).toBe('pending')
    const spans = new Map([['assets/talk.mp4', [[5, 10]] as [number, number][]]])
    const again = server(root, added, () => ({ kind: 'heard', spans }))
    await again.fitting.settle(root)
    expect(again.steps).toHaveLength(1)
    expect(readWaits(root)['1'].state).toBe('done')
  })

  it('is dropped for a song taken out (or its putting in undone) while it was heard', async () => {
    const root = await project()
    const { edit, fitting, state, steps } = server(root, talk(), () => ({
      kind: 'heard',
      spans: new Map([['assets/talk.mp4', [[5, 10]] as [number, number][]]]),
    }))
    edit(withKitTune(talk()))
    state.film = talk()
    await fitting.settle(root)
    expect(steps).toHaveLength(0)
    expect(state.asked).toEqual([])
    expect(readWaits(root)).toEqual({})
  })

  it('undone, stops that song dipping: later edits do not dip it again', async () => {
    const root = await project()
    const spans = new Map([['assets/talk.mp4', [[5, 10]] as [number, number][]]])
    const { edit, fitting, state, steps } = server(root, talk(), () => ({ kind: 'heard', spans }))
    edit(withKitTune(talk()))
    await fitting.settle(root)
    state.film = steps[0].back(structuredClone(steps[0].before))
    expect(musicGroups(state.film)[0].stoppedBy).toEqual(['volume'])
    // the speech is heard by now: a cut would dip a song that still dips
    await mkdir(join(root, HEARD_DIR), { recursive: true })
    const now = await stat(join(root, 'assets/talk.mp4'))
    await writeFile(
      join(root, HEARD_DIR, 'kept.json'),
      JSON.stringify({
        src: 'assets/talk.mp4',
        size: now.size,
        mtimeMs: now.mtimeMs,
        words: [{ start: 5, end: 10 }],
      }),
    )
    const cut = structuredClone(state.film)
    cut.tracks[0].clips.pop()
    const film = edit(cut)
    expect(music(film)[0].time).toEqual([0, 23])
    expect(lineOf(music(film)[0])).toBeNull()
  })

  it('marks a no to the model, and says a failure once', async () => {
    const root = await project()
    let answer: Heard = { kind: 'declined' }
    const { edit, fitting, state } = server(root, talk(), () => answer)
    edit(withKitTune(talk()))
    await fitting.settle(root)
    expect(readWaits(root)['1'].state).toBe('declined')
    answer = { kind: 'failed', reason: 'no engine' }
    edit(withKitTune(state.film!, 10))
    await fitting.settle(root)
    edit(withKitTune(state.film!, 20))
    await fitting.settle(root)
    expect(state.told).toEqual([['musicNote', { root, reason: 'no engine' }]])
  })
})

describe('a song the AI lays', () => {
  const lay = (fitting: ReturnType<typeof server>['fitting'], root: string) =>
    fitting.lay(root, talk(), { src: TUNE, at: 0, kind: 'library', fileLength: 185.006 })

  it('keeps nothing and hears nothing until its step is written', async () => {
    const root = await project()
    const { fitting, state, steps } = server(root, talk(), () => ({
      kind: 'heard',
      spans: new Map(),
    }))
    const done = lay(fitting, root)
    expect(done.group).toBe('1')
    expect(done.wait).toEqual({ group: '1', src: TUNE, state: 'pending' })
    // well past any timer: a hearing now would find the film without the song and drop its wait
    await new Promise((wait) => setTimeout(wait, 400))
    expect(readWaits(root)).toEqual({})
    expect(state.asked).toEqual([])
    expect(steps).toHaveLength(0)
  })

  it('waits for the hearing once it is written, and dips as a step of its own', async () => {
    const root = await project()
    const spans = new Map([['assets/talk.mp4', [[5, 10]] as [number, number][]]])
    const { fitting, state, steps } = server(root, talk(), () => ({ kind: 'heard', spans }))
    const done = lay(fitting, root)
    state.film = done.value
    await fitting.laid(root, [done.wait])
    expect(state.asked).toEqual([{ explicit: false }])
    expect(steps).toHaveLength(1)
    expect(steps[0].before).toEqual(done.value)
    expect(lineOf(music(state.film!)[0])).not.toBeNull()
    expect(readWaits(root)['1']).toEqual({ src: TUNE, state: 'done' })
  })

  it('dips at once when all the speech was heard, and only says so once written', async () => {
    const root = await project({ 'assets/talk.mp4': [[5, 10]], 'assets/rocks.mp4': [] })
    const { fitting, state, steps } = server(root, talk())
    const done = lay(fitting, root)
    expect(done.wait.state).toBe('done')
    expect(lineOf(music(done.value)[0])).not.toBeNull()
    expect(readWaits(root)).toEqual({})
    state.film = done.value
    await fitting.laid(root, [done.wait])
    expect(readWaits(root)['1'].state).toBe('done')
    expect(steps).toHaveLength(0)
  })
})

describe('what was heard for some files only', () => {
  it('does not dip a song waiting for its hearing, in its putting in or in later edits', async () => {
    const root = await project({ 'assets/talk.mp4': [[5, 10]] })
    const { edit } = server(root, talk())
    const added = edit(withKitTune(talk()))
    expect(readWaits(root)['1'].state).toBe('pending')
    expect(lineOf(music(added)[0])).toBeNull()
    const cut = structuredClone(added)
    cut.tracks[0].clips.pop()
    const film = edit(cut)
    expect(music(film)[0].time).toEqual([0, 23])
    expect(lineOf(music(film)[0])).toBeNull()
  })

  it('does not dip a song whose hearing failed or was declined, as the film changes', async () => {
    for (const state of ['failed', 'declined']) {
      const root = await project({ 'assets/talk.mp4': [[5, 10]] })
      const { edit } = server(root, talk())
      const added = edit(withKitTune(talk()))
      await writeFile(join(root, MUSIC_FILE), JSON.stringify({ dips: { 1: { src: TUNE, state } } }))
      const cut = structuredClone(added)
      cut.tracks[0].clips.pop()
      expect(lineOf(music(edit(cut))[0])).toBeNull()
    }
  })

  it('dips a song again once all of it was heard', async () => {
    const root = await project({ 'assets/talk.mp4': [[5, 10]] })
    const spans = new Map([
      ['assets/talk.mp4', [[5, 10]] as [number, number][]],
      ['assets/rocks.mp4', [] as [number, number][]],
    ])
    const { edit, fitting, state } = server(root, talk(), () => ({ kind: 'heard', spans }))
    edit(withKitTune(talk()))
    await fitting.settle(root)
    expect(readWaits(root)['1'].state).toBe('done')
    const cut = structuredClone(state.film!)
    cut.tracks[0].clips.pop()
    expect(lineOf(music(edit(cut))[0])).not.toBeNull()
  })
})

describe('a piece of the music tab put in before there is a picture', () => {
  const tuneAlone = (): Film => ({ stage: { w: 1280, h: 720 }, tracks: [] })

  it('stays as it was put, marked, and a split of it is no new song', async () => {
    const root = await project()
    const { edit } = server(root, tuneAlone())
    const film = edit(withKitTune(tuneAlone()))
    const [clip] = film.tracks[0].clips
    expect(clip.attrs).toEqual({ [WAITING]: '1' })
    expect(clip.time).toEqual([0, 185.006])
    const split = structuredClone(film)
    split.tracks[0].clips = [
      { ...clip, time: [0, 50] },
      { ...structuredClone(clip), id: 'city-sunshine-2', at: 50, time: [50, 185.006] },
    ]
    expect(edit(split)).toEqual(split)
    expect(existsSync(join(root, MUSIC_FILE))).toBe(false)
  })

  it('is fitted in the write that brings the picture, and never makes the film longer', async () => {
    const root = await project()
    const { edit } = server(root, tuneAlone())
    const waiting = edit(withKitTune(tuneAlone()))
    const split = structuredClone(waiting)
    const [clip] = split.tracks[0].clips
    split.tracks[0].clips = [
      { ...clip, time: [0, 50] },
      { ...structuredClone(clip), id: 'city-sunshine-2', at: 50, time: [50, 185.006] },
    ]
    const withPicture = { ...split, tracks: [...talk().tracks, ...split.tracks] }
    const film = edit(withPicture)
    const [song, ...more] = music(film)
    expect(more).toEqual([])
    expect(song.time).toEqual([0, 48])
    expect(song.attrs?.['data-ieum-music']).toBe('1')
    expect(song.attrs?.[WAITING]).toBeUndefined()
    expect(Math.max(...film.tracks.flatMap((t) => t.clips).map(endOf))).toBe(48)
  })
})

describe("the menu's dip", () => {
  const spans = new Map([['assets/talk.mp4', [[5, 10]] as [number, number][]]])

  it('says there is no music of the app to dip', async () => {
    const root = await project()
    const { fitting, state } = server(root, talk())
    expect(await fitting.dipNow(root, { clips: [] })).toEqual({ kind: 'noMusic' })
    expect(state.asked).toEqual([])
  })

  it('dips a picked song though it was stopped by hand, and asks for the model whatever was said', async () => {
    const root = await project()
    const { edit, fitting, state } = server(root, talk(), () => ({ kind: 'heard', spans }))
    state.film = holdMusic(edit(withKitTune(talk())), '1', 'volume')
    expect(await fitting.dipNow(root, { clips: ['city-sunshine'] })).toMatchObject({
      kind: 'dipped',
      token: expect.any(String),
    })
    expect(state.asked.at(-1)).toEqual({ explicit: true })
    expect(musicGroups(state.film)[0].dips).toBe(true)
    expect(lineOf(music(state.film!)[0])).not.toBeNull()
  })

  it('without a pick, dips only the songs that still dip', async () => {
    const root = await project()
    const { edit, fitting, state } = server(root, talk(), () => ({ kind: 'heard', spans }))
    state.film = holdMusic(edit(withKitTune(talk())), '1', 'volume')
    expect(await fitting.dipNow(root, { clips: ['one'] })).toEqual({ kind: 'unchanged' })
    expect(lineOf(music(state.film!)[0])).toBeNull()
  })

  it('tells what came of the hearing', async () => {
    const root = await project()
    const { edit, fitting } = server(root, talk(), () => ({ kind: 'none' }))
    edit(withKitTune(talk()))
    expect(await fitting.dipNow(root, { clips: [] })).toEqual({ kind: 'none' })
  })
})

describe("the page's step of an edit the music was fitted in", () => {
  /** the page, its parent and the messages between them */
  const page = () => {
    const heard: ((event: { source: unknown; data: unknown }) => void)[] = []
    const posted: unknown[] = []
    const win = {
      parent: { postMessage: (data: unknown) => posted.push(data) },
      addEventListener: (_type: string, handler: (typeof heard)[number]) => heard.push(handler),
      removeEventListener: (_type: string, handler: (typeof heard)[number]) =>
        heard.splice(heard.indexOf(handler), 1),
    } as Record<string, unknown> & { parent: object }
    knowOwnEdits(win, 5)
    fitSteps(win)
    ownSteps(win, 'dip-label')
    const tell = (data: unknown) => [...heard].forEach((h) => h({ source: win.parent, data }))
    return { win, posted, tell }
  }
  const clip = (id: string, at: number) => ({ id, src: 'assets/a.mp4', at })

  type Written = (s: unknown, w: unknown) => void
  const ops = [{ op: 'props', edits: [{ clip: 'v', prop: 'at', value: 1 }] }]

  it('undoes the film the server wrote back to the one it wrote it over, all it changed', () => {
    const { win } = page()
    const before = { tracks: [{ clips: [clip('v', 0), clip('m', 0)] }] }
    const over = { tracks: [{ clips: [clip('v', 0), clip('m', 0)] }] }
    const value = { tracks: [{ clips: [clip('v', 1), clip('m', 5), clip('m-2', 9)] }] }
    const step = { undo: ['kit'] as unknown[] }
    const asked: unknown[] = []
    const inverse = (...args: unknown[]) => (asked.push(args), ['ours'])
    const done = { value, ieumBefore: over, rebased: false }
    ;(win.ieumStepWritten as Written)(step, { record: 'do', done, before, ops, inverse })
    expect(step.undo).toEqual(['ours'])
    expect(asked).toEqual([
      [
        over,
        value,
        [
          ...ops,
          { op: 'fields', clip: 'v', fields: {} },
          { op: 'fields', clip: 'm', fields: {} },
          { op: 'fields', clip: 'm-2', fields: {} },
        ],
      ],
    ])
    // the server's film is the person's own: not a program's write over their edits
    expect((win.ieumOwnEdit as (f: unknown) => boolean)(value)).toBe(true)
  })

  it('works it out also behind another edit being written, and over a write the page had not shown', () => {
    const { win } = page()
    const before = { tracks: [{ clips: [clip('v', 0)] }] }
    // the app dipped the music just before: the server wrote the edit over that film
    const over = { tracks: [{ clips: [clip('v', 0), clip('m', 3)] }] }
    const value = { tracks: [{ clips: [clip('v', 1), clip('m', 3)] }] }
    const asked: unknown[][] = []
    const inverse = (...args: unknown[]) => (asked.push(args), ['ours'])
    const step = { undo: ['kit'] }
    ;(win.ieumStepWritten as Written)(step, {
      record: 'do',
      done: { value, ieumBefore: over, rebased: true },
      before,
      ops,
      inverse,
    })
    expect(step.undo).toEqual(['ours'])
    // what the other write did is not taken back with this edit
    expect(asked[0][0]).toBe(over)
    expect(asked[0][2]).toEqual([...ops, { op: 'fields', clip: 'v', fields: {} }])
  })

  it('works it out again when the step is made again, and knows the films of an undo as the own', () => {
    const { win } = page()
    const film = { tracks: [{ clips: [clip('v', 1)] }] }
    const back = { tracks: [{ clips: [clip('v', 0)] }] }
    const inverse = () => ['ours']
    const one = { undo: ['old'] }
    const fresh = { undo: ['kit'] }
    const written = win.ieumStepWritten as Written
    written(fresh, {
      record: 'redo',
      one,
      done: { value: film, ieumBefore: back },
      before: back,
      ops,
      inverse,
    })
    expect(one.undo).toEqual(['ours'])
    const undone = { tracks: [{ clips: [clip('v', 0), clip('m', 2)] }] }
    const kept = { undo: ['old'] }
    written(
      { undo: [] },
      { record: 'undo', one: kept, done: { value: undone }, before: film, ops, inverse },
    )
    expect(kept.undo).toEqual(['old'])
    expect((win.ieumOwnEdit as (f: unknown) => boolean)(undone)).toBe(true)
  })

  it('stays as the page made it when the server wrote nothing', () => {
    const { win } = page()
    const step = { undo: ['kit'] }
    ;(win.ieumStepWritten as Written)(step, {
      record: 'do',
      done: {},
      before: { tracks: [] },
      ops,
      inverse: () => ['ours'],
    })
    expect(step.undo).toEqual(['kit'])
  })

  it("keeps the app's dip in the project's history, its undo and redo asked of the parent", async () => {
    const { win, posted, tell } = page()
    const kept: [string, { undo: () => Promise<string | null> }][] = []
    win.ieumRecords = {
      p1: (label: string, outside: (typeof kept)[number][1]) => kept.push([label, outside]),
    }
    tell({ ieumOwnStep: { token: 't1', project: 'p1' } })
    tell({ ieumOwnStep: { token: 't2', project: 'another' } })
    expect(kept.map(([label]) => label)).toEqual(['dip-label'])
    const undone = kept[0][1].undo()
    expect(posted).toEqual([{ ieumStepAsk: { id: 1, kind: 'undo', token: 't1' } }])
    tell({ ieumStepAnswer: { id: 1, why: null } })
    expect(await undone).toBeNull()
  })
})

describe("the page's undo pressed while the edit before it is written", () => {
  const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
  const win = () => {
    const page = { setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) } as Record<
      string,
      unknown
    >
    fitSteps(page)
    stepsInTurn(page, 300)
    return page as Record<string, (...args: unknown[]) => unknown>
  }
  const film = (at: number) => ({ tracks: [{ clips: [{ id: 'v', src: 'assets/a.mp4', at }] }] })

  it('waits for the write, then for the film written to be shown, then takes that step', async () => {
    const page = win()
    const step: Record<string, unknown> = { undo: ['kit'] }
    const steps = { done: [step] as unknown[], undone: [] as unknown[] }
    let shown = film(0)
    let written!: () => void
    const queue = { current: new Promise<void>((done) => (written = done)) }
    let taken: unknown = 'not yet'
    const ready = (
      page.ieumStepReady(
        queue,
        'undo',
        () => steps,
        () => ({ value: shown }),
      ) as Promise<unknown>
    ).then((one) => (taken = one))
    await sleep(20)
    expect(taken).toBe('not yet')
    // the write is answered: the step is worked out from the film written, which the page shows a moment later
    page.ieumStepWritten(step, {
      record: 'do',
      done: { value: film(1), ieumBefore: film(0) },
      before: film(0),
      ops: [],
      inverse: () => ['ours'],
    })
    written()
    // a dip of the app's own is written meanwhile: it is not what the key was pressed for
    steps.done.push({ undo: [], outside: {} })
    await sleep(60)
    expect(taken).toBe('not yet')
    shown = film(1)
    await ready
    expect(taken).toBe(step)
    expect(step.undo).toEqual(['ours'])
  })

  it('goes on after a while when another write is shown, at once for a step of the app', async () => {
    const page = win()
    const queue = { current: Promise.resolve() }
    const step = { ieumShown: JSON.stringify(film(1)) }
    const started = Date.now()
    const steps = () => ({ done: [step], undone: [] })
    expect(await page.ieumStepReady(queue, 'undo', steps, () => ({ value: film(2) }))).toBe(step)
    expect(Date.now() - started).toBeGreaterThanOrEqual(250)
    const app = { undo: [] }
    const again = Date.now()
    const redo = () => ({ done: [], undone: [app] })
    expect(await page.ieumStepReady(queue, 'redo', redo, () => ({ value: film(2) }))).toBe(app)
    expect(Date.now() - again).toBeLessThan(100)
  })

  it('takes nothing when the step was taken or left out meanwhile, or there was none', async () => {
    const page = win()
    const step = { undo: [] }
    const steps = { done: [step] as unknown[], undone: [] as unknown[] }
    let written!: () => void
    const queue = { current: new Promise<void>((done) => (written = done)) }
    const ready = page.ieumStepReady(
      queue,
      'undo',
      () => steps,
      () => ({ value: film(0) }),
    )
    steps.done = []
    written()
    expect(await ready).toBeNull()
    const none = () => ({ done: [], undone: [] })
    expect(await page.ieumStepReady(queue, 'undo', none, () => null)).toBeNull()
  })
})

describe("the kit's code for it", () => {
  it("fits the music in the write of the person's edit", () => {
    const kit = 'const value = applyOps(start, ops);\n'
    const code = withChanges('plugins/film/server/film.mjs', kit)
    const run = (fit?: unknown) =>
      new Function(
        'globalThis',
        `const root='r',current={value:'old'},start='s',ops=[1],undo=false,applyOps=(s,o)=>s+o;${code}return value`,
      )({ ieumFilmEdit: fit })
    expect(run()).toBe('s1')
    expect(run((root: string, before: string, value: string) => `${root}${before}${value}`)).toBe(
      'rolds1',
    )
  })

  it("has the page's step learn of the film written, and the server say what it wrote it over", () => {
    const kit =
      'const gt={undo:fB(Nt,qe,je),redo:je,label:Te,at:Date.now(),...Dt?{outside:Dt}:{}};B(Be=>Ie==="do"?MS(Be,gt):We?qg(Be,We,Ie):Be);const ve=Q.current.then(async()=>{let Be;try{if(Be=await Yn.edit(e,U.current?.rev??null,je,Ie==="undo"),typeof Be?.rev!="string"||!Be.value)throw 1}catch(x){}P.current-=1;const pe={...st,rev:Be.view??Be.rev},Ce=P.current===0?Be.value:null;if(Ce){}'
    const code = withChanges('studio/ui/dist/assets/page.js', kit)
    expect(code).toContain(
      'Ce=P.current===0?Be.value:null;window.ieumStepWritten?.(gt,{record:Ie,one:We,done:Be,before:Nt,ops:je,inverse:fB});if(Ce)',
    )
    const server = withChanges(
      'plugins/film/server/film.mjs',
      'return { text: done.text, rev: done.rev, view: rebased ? 1 : 2 };',
    )
    expect(server).toBe(
      'return { ieumBefore: done.current.value ?? null, text: done.text, rev: done.rev, view: rebased ? 1 : 2 };',
    )
  })

  it("has the page's undo and redo wait for the writes going on, and take the step asked for", () => {
    const kit =
      'const mt=U.current;if(!mt||!je.length)return Promise.resolve(null);x();const Te=Q.current.then(async()=>{const Qe=await je.outside[Ie]()});y();ne=f.useCallback(()=>{Y.current(()=>{const je=SS(G.current,"undo");return je?Z(je,"undo"):void 0})},[Z]),ge=f.useCallback(()=>{Y.current(()=>{const je=SS(G.current,"redo");return je?Z(je,"redo"):void 0})},[Z])'
    const code = withChanges('studio/ui/dist/assets/page.js', kit)
    for (const kind of ['undo', 'redo']) {
      expect(code).toContain(
        `Y.current(async()=>{const je=window.ieumStepReady?await window.ieumStepReady(Q,"${kind}",()=>G.current,()=>U.current):SS(G.current,"${kind}");return je?Z(je,"${kind}"):void 0})`,
      )
    }
  })

  it("gives the page each project's history to keep the app's steps in", () => {
    const kit =
      'function aE(e,t,s,r,{presentOnDraw:a=!1}={}){const Le=1;return{film:l?.value??null,rev:l?.rev??null,edit:fe,record:Le,undo:ne}}'
    const code = withChanges('studio/ui/dist/assets/page.js', kit)
    expect(code).toContain('(window.ieumRecords??={})[e]=Le;return{film:')
  })
})

it('keeps what songs wait for in one small file of the project', async () => {
  const root = await project()
  server(root, talk()).edit(withKitTune(talk()))
  expect(JSON.parse(readFileSync(join(root, MUSIC_FILE), 'utf8'))).toEqual({
    dips: { 1: { src: TUNE, state: 'pending' } },
  })
})
