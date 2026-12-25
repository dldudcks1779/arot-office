// The AI's sound effects and music (host/film-sounds.mjs): named in any language, put in where asked, a song laid
// and fitted as the music tab lays one, what the table says of them, and the AI's "dip the music" tool.
import { describe, expect, it, vi } from 'vitest'
// @ts-expect-error plain JavaScript of the server process, without types
import { applyFilmOps, filmTable } from '../host/film-ops.mjs'
// @ts-expect-error plain JavaScript of the server process, without types
import { soundsAsked } from '../host/film-sounds.mjs'
// @ts-expect-error plain JavaScript of the server process, without types
import { holdMusic, insertMusic, musicGroups } from '../host/film-sound.mjs'
import { createVideoSkill, VIDEO_TOOLS, type VideoAiHost } from '../src/renderer/ai/video-skill'

interface Clip {
  id: string
  src: string
  at?: number
  time?: [number, number]
  attrs?: Record<string, string>
  [field: string]: unknown
}
type Track = { clips: Clip[]; locked?: boolean; captions?: unknown }
interface Film {
  value: { stage?: { w: number; h: number }; tracks: Track[] }
  cues: null
  media: Map<string, { kind: string; duration?: number; audio?: boolean }>
  fps: number
  taken?: Map<string, string | null>
  playhead?: number
  waits?: Record<string, { src: string; state: string }>
}

const kindOf = (src: string) =>
  /\.(ogg|mp3|wav|m4a)$/.test(src) ? 'sound' : /\.(png|jpg)$/.test(src) ? 'still' : 'video'

/** The kit's small changes these ops use: insert and set. The real ones are the kit's `applyOps`. */
function applyOps(value: Film['value'], ops: Record<string, any>[]): void {
  const newId = (src: string): string => {
    const base = /([^/]+)\.\w+$/.exec(src)![1]!
    const used = value.tracks.flatMap((t) => t.clips.map((c) => c.id))
    for (let n = 1; ; n++) {
      const id = n === 1 ? base : `${base}-${n}`
      if (!used.includes(id)) return id
    }
  }
  for (const op of ops) {
    if (op.op === 'insert') {
      const clip = { ...op.clip, id: newId(op.clip.src), at: op.at }
      if (op.newTrack !== undefined) value.tracks.splice(op.newTrack, 0, { clips: [clip] })
      else value.tracks[op.track]!.clips.push(clip)
    } else if (op.op === 'set') {
      const clip = value.tracks.flatMap((t) => t.clips).find((c) => c.id === op.clip)!
      if (op.value === null) delete clip[op.field]
      else clip[op.field] = op.value
    } else throw new Error(`no ${op.op} here`)
  }
}

const laid: Record<string, unknown>[] = []
/** music-fit.mjs `lay` without its files: the fitting itself */
const layMusic = (
  value: Film['value'],
  args: { src: string; at: number; kind: string; fileLength: number },
) => {
  laid.push(args)
  return insertMusic(value, {
    src: args.src,
    fileLength: args.fileLength,
    playhead: args.at,
    kind: args.kind,
  })
}
const kit = { applyOps, clipKind: kindOf, layMusic }

/** a talk of 48 s of picture, with the app's sounds the ops name already taken into the project */
const talk = (taken: Record<string, string | null> = {}): Film => ({
  value: {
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
  },
  cues: null,
  media: new Map([
    ['assets/talk.mp4', { kind: 'video', duration: 45, audio: true }],
    ['assets/rocks.mp4', { kind: 'video', duration: 3, audio: true }],
    ['assets/whoosh.ogg', { kind: 'sound', duration: 0.723 }],
    ['assets/cup-of-tea.ogg', { kind: 'sound', duration: 168.758 }],
    ['assets/my song.mp3', { kind: 'sound', duration: 30 }],
    ['assets/photo.png', { kind: 'still' }],
  ]),
  fps: 30,
  taken: new Map(
    Object.entries({
      'ieum-sounds/whoosh.ogg': 'assets/whoosh.ogg',
      'ieum-music/cup-of-tea.ogg': 'assets/cup-of-tea.ogg',
      ...taken,
    }),
  ),
})

const run = (film: Film, ...ops: Record<string, unknown>[]) => applyFilmOps(film, ops, kit)
const effects = (film: Film) =>
  film.value.tracks.flatMap((t, i) =>
    t.clips.filter((c) => c.src === 'assets/whoosh.ogg').map((c) => [c.id, i, c.at]),
  )

describe('add_sound', () => {
  it('finds an effect by its slug, or by its name in Korean or English', () => {
    for (const sound of ['whoosh', '휙', 'Whoosh', ' WHOOSH ']) {
      const film = talk()
      const done = run(film, { op: 'add_sound', sound, at: 3 })
      expect(done.ok, sound).toBe(true)
      expect(effects(film)).toEqual([['whoosh', 1, 3]])
    }
  })

  it('puts it in at each time asked, as it is, on a track of the effects', () => {
    const film = talk()
    const done = run(film, { op: 'add_sound', sound: '휙', at: [23, 20, 20] })
    expect(done.results[0].text).toContain('whoosh (휙, 0.72s)')
    expect(effects(film)).toEqual([
      ['whoosh', 1, 20],
      ['whoosh-2', 1, 23],
    ])
    const clip = film.value.tracks[1]!.clips[0]!
    expect(clip.time).toEqual([0, 0.723])
    expect(clip.volume).toBeUndefined()
    // a later one goes on the same track; one over another on a track of its own
    run(film, { op: 'add_sound', sound: 'whoosh', at: [30, 30.2] })
    expect(effects(film).map(([, track]) => track)).toEqual([1, 1, 1, 2])
  })

  it('refuses a name it does not have, with the names it does', () => {
    const film = talk()
    const done = run(film, { op: 'add_sound', sound: '펑', at: 3 })
    expect(done.ok).toBe(false)
    expect(done.results[0].text).toMatch(/^there is no sound effect "펑"; it is one of /)
    expect(done.results[0].text).toContain('whoosh (휙 / Whoosh)')
    expect(done.results[0].text).toContain('sad-trombone (뿌우 / Sad trombone)')
    expect(run(talk(), { op: 'add_sound', sound: '차 한 잔', at: 3 }).results[0].text).toContain(
      'is music, not a sound effect; use lay_music',
    )
  })

  it('refuses a time outside the video', () => {
    expect(run(talk(), { op: 'add_sound', sound: 'whoosh', at: [3, 48] }).results[0].text).toMatch(
      /^at is a film second from 0 to before the end of the video \(48\.00s\)/,
    )
    expect(run(talk(), { op: 'add_sound', sound: 'whoosh' }).ok).toBe(false)
  })
})

describe('lay_music', () => {
  it('lays a song of the app from the playhead to the end of the picture, fitted as the music tab does', () => {
    const film = { ...talk(), playhead: 10 }
    laid.length = 0
    const done = run(film, { op: 'lay_music', music: '차 한 잔' })
    expect(done.ok).toBe(true)
    expect(laid).toEqual([
      { src: 'assets/cup-of-tea.ogg', at: 10, kind: 'library', fileLength: 168.758 },
    ])
    const [song] = musicGroups(film.value)
    expect(song).toMatchObject({ id: '1', kind: 'library', start: 10, end: 48, follows: true })
    expect(done.results[0].text).toMatch(
      /^laid cup-of-tea \(차 한 잔\) as song 1, from 10\.00s to 48\.00s/,
    )
    // a later song takes over from where it starts
    const next = run(film, { op: 'lay_music', music: 'cup-of-tea', at: 30 })
    expect(next.results[0].text).toContain('songs 1 end where it starts')
  })

  it('says a song that could not be downloaded, and changes nothing', () => {
    const film = talk({ 'ieum-music/be-chillin.ogg': null })
    const before = structuredClone(film.value)
    const done = run(film, { op: 'lay_music', music: 'Be Chillin' })
    expect(done.ok).toBe(false)
    expect(done.results[0].text).toContain('could not be downloaded')
    expect(done.results[0].text).toContain('not connected to the internet')
    expect(done.results[0].text).toContain('music file of their own')
    expect(film.value).toEqual(before)
  })

  it("lays the person's own sound file as background music when it is named", () => {
    const film = talk()
    laid.length = 0
    expect(run(film, { op: 'lay_music', file: 'assets/my song.mp3', at: 0 }).ok).toBe(true)
    expect(laid).toEqual([{ src: 'assets/my song.mp3', at: 0, kind: 'background', fileLength: 30 }])
    // repeated to the end of the picture
    expect(musicGroups(film.value)[0]).toMatchObject({ kind: 'background', end: 48 })
    expect(musicGroups(film.value)[0].clips.length).toBe(2)
  })

  it('refuses what it cannot lay', () => {
    const refused = (op: Record<string, unknown>) => run(talk(), op).results[0].text
    expect(refused({ op: 'lay_music', music: 'nope' })).toMatch(
      /^there is no music "nope"; it is one of .*cup-of-tea \(차 한 잔 \/ A Cup of Tea\)/,
    )
    expect(refused({ op: 'lay_music', music: '휙' })).toContain('use add_sound')
    expect(refused({ op: 'lay_music', file: 'assets/photo.png' })).toContain('has no sound')
    expect(refused({ op: 'lay_music', file: 'assets/none.mp3' })).toContain('is not in the project')
    expect(refused({ op: 'lay_music' })).toContain('name either music')
    expect(
      applyFilmOps(talk(), [{ op: 'lay_music', music: 'cup-of-tea' }], {
        applyOps,
        clipKind: kindOf,
      }).results[0].text,
    ).toBe('music is not part of this build')
    const empty = { ...talk(), value: { tracks: [] } }
    expect(run(empty, { op: 'lay_music', music: 'cup-of-tea' }).results[0].text).toContain(
      'no picture to lay music under',
    )
  })
})

describe('the sounds a list of ops takes into the project first', () => {
  it('are the effects and songs it names, once each, by any of their names', () => {
    expect(
      soundsAsked([
        { op: 'add_sound', sound: '휙', at: 1 },
        { op: 'add_sound', sound: 'Whoosh', at: 2 },
        { op: 'lay_music', music: '잔잔한 음악' },
        { op: 'lay_music', music: 'A Cup of Tea' },
        { op: 'lay_music', file: 'assets/x.mp3' },
        { op: 'split' },
      ]),
    ).toEqual(['ieum-sounds/whoosh.ogg', 'ieum-music/cup-of-tea.ogg'])
  })
})

describe('the table', () => {
  const tableOf = (film: Film) => filmTable(film, kit, { name: 'talk' }) as string

  it('lists the sounds to pick from, by group, with their lengths', () => {
    const text = tableOf(talk())
    expect(text).toContain('Sound effects of the app, for add_sound')
    expect(text).toMatch(/- transition \(전환\): whoosh 휙 0\.7 \| whoosh-long 휘이익 1\.3/)
    expect(text).toContain(
      '- cup-of-tea | 차 한 잔 | calm (잔잔한) | 169 | lofi, cozy, study, cafe',
    )
    expect(text).not.toContain('Songs the app fits')
  })

  it('says of each song what the app still does to it', () => {
    const film = talk()
    run(film, { op: 'lay_music', music: 'cup-of-tea', at: 0 })
    film.waits = { '1': { src: 'assets/cup-of-tea.ogg', state: 'pending' } }
    expect(tableOf(film)).toContain(
      '1 | cup-of-tea (차 한 잔) | 0-48 | cup-of-tea | follows the length of the video; will dip while people speak once their speech is heard',
    )
    expect(tableOf(film)).toMatch(
      /cup-of-tea \| 2 \| sound \| assets\/cup-of-tea\.ogg .*music of the app, song 1/,
    )
    film.waits['1']!.state = 'done'
    expect(tableOf(film)).toContain('follows the length of the video; dips while people speak')
    film.value = holdMusic(film.value, '1', 'volume')
    expect(tableOf(film)).toContain('volume changed by hand: no longer dips while people speak')
    film.value = holdMusic(film.value, '1', 'length')
    expect(tableOf(film)).toContain('length changed by hand: no longer follows the video')
  })
})

describe("the AI's tools", () => {
  it('offer the sound ops and dipping the music', () => {
    const apply = VIDEO_TOOLS.find((t) => t.name === 'apply_video_ops')!
    const props = (apply.inputSchema as any).properties.ops.items.properties
    expect(props.op.enum).toEqual(expect.arrayContaining(['add_sound', 'lay_music']))
    expect(props.at.anyOf).toEqual([
      { type: 'number' },
      { type: 'array', items: { type: 'number' } },
    ])
    expect(VIDEO_TOOLS.map((t) => t.name)).toContain('dip_music')
  })

  const skillWith = (dipped: Awaited<ReturnType<VideoAiHost['dipMusic']>>) => {
    const onApplied = vi.fn()
    const host = {
      ready: () => true,
      read: async () => 'Video: talk',
      dipMusic: vi.fn(async () => dipped),
      stopCaptionSpeech: vi.fn(),
    } as unknown as VideoAiHost
    const skill = createVideoSkill({ host: () => host, context: () => '', onApplied })
    return { skill, host, onApplied }
  }

  it('dip the music as the menu does, and the panel can take the dip back', async () => {
    const { skill, host, onApplied } = skillWith({ kind: 'dipped', token: 't9', film: '{}' })
    const out = await skill.executeTool!({ id: '1', name: 'dip_music', input: { clips: ['m'] } })
    expect(host.dipMusic).toHaveBeenCalledWith(['m'])
    expect(onApplied).toHaveBeenCalledWith('t9', 1)
    expect(out).toMatchObject({ mutated: true })
    expect(out.output).toContain('now dips while people speak')
  })

  it('say why the music did not dip', async () => {
    const { skill, onApplied } = skillWith({ kind: 'declined' })
    const out = await skill.executeTool!({ id: '1', name: 'dip_music', input: {} })
    expect(out).toMatchObject({ isError: true })
    expect(out.output).toContain('chose not to download the speech model')
    expect(onApplied).not.toHaveBeenCalled()
    const failed = await skillWith({ kind: 'failed', reason: 'no runtime' }).skill.executeTool!({
      id: '1',
      name: 'dip_music',
      input: {},
    })
    expect(failed.output).toContain('Hearing the speech failed: no runtime')
  })
})
