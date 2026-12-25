// Titles: the app's looks and motions, what an AI may ask of them, and how an
// export lays them over the footage. How a look is kept on a clip is the kit's;
// that part runs on the real kit when it is built here.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript of the server process, without types
import { applyFilmOps, filmTable } from '../host/film-ops.mjs'
// @ts-expect-error plain JavaScript of the server process, without types
import { TITLE_PAGE } from '../host/film-titles.mjs'
// @ts-expect-error plain JavaScript of the server process, without types
import { liftTitles, stripsOf } from '../host/title-overlays.mjs'
// @ts-expect-error plain JavaScript of the server process, without types
import { TITLE_FONTS, TITLE_LOOKS, TITLE_MOTIONS, titleEntries } from '../host/titles.mjs'
import { VIDEO_TOOLS } from '../src/renderer/ai/video-skill'

interface Named {
  slug: string
  name: Record<string, string>
}
const FONTS = join(__dirname, '../library/text/text/files/fonts')
const KIT = join(__dirname, '../out/kit')
const motions = Object.values(TITLE_MOTIONS as Record<string, Named[]>).flat()

describe('the list', () => {
  it('names every look and motion once, in each language of the page, and tells the AI', () => {
    const told = VIDEO_TOOLS.map((tool) => tool.description).join('\n')
    const ids = titleEntries().map((item: { id: string }) => item.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const x of [...(TITLE_LOOKS as Named[]), ...motions]) {
      expect(Object.keys(x.name).sort()).toEqual(['en', 'es', 'ja', 'ko', 'zh-CN'])
      expect(Object.values(x.name).every(Boolean), x.slug).toBe(true)
      expect(told).toContain(x.slug)
    }
  })
  it('has every typeface but the first, the app’s own, with its license', () => {
    for (const { file } of TITLE_FONTS.slice(1)) {
      expect(existsSync(join(FONTS, file)), file).toBe(true)
      const license = file.replace(/(-Bold)?\.woff2$/, '-OFL.txt')
      expect(existsSync(join(FONTS, license)), license).toBe(true)
    }
  })
})

describe.skipIf(!existsSync(KIT))('what an AI asks of a title', () => {
  const load = async () => {
    const from = (path: string) => import(pathToFileURL(join(KIT, path)).href)
    const core = await from('node_modules/openfilm/plugins/film/lib/film-core.mjs')
    return { ...core, plan: await from('edit-model.mjs') }
  }
  const film = () => ({
    value: {
      stage: { w: 1280, h: 720 },
      tracks: [{ clips: [{ id: 'a', src: 'assets/a.mp4', time: [0, 20] }] }],
    },
    cues: null,
    media: new Map([['assets/a.mp4', { kind: 'video', duration: 20 }]]),
    fps: 30,
  })

  it('puts it over the picture, where and as it was asked', async () => {
    const kit = await load()
    const f = film()
    const done = applyFilmOps(
      f,
      [
        { op: 'add_title', text: '첫째 날', start: 1, end: 4, look: 'outline-yellow', in: 'pop' },
        { op: 'add_title', text: '서귀포', start: 5, place: 'bottom', size: 'small' },
        { op: 'add_title', text: '겹침', start: 2, end: 3 },
      ],
      kit,
    )
    expect(done.results.filter((r: { ok: boolean }) => !r.ok)).toEqual([])
    // two that do not meet share a track; the one over them has its own
    expect(f.value.tracks.map((t) => t.clips.map((c) => c.id))).toEqual([
      ['text-3'],
      ['text', 'text-2'],
      ['a'],
    ])
    const table = filmTable(f, kit)
    expect(table).toContain('title "첫째 날", look outline-yellow, in pop')
    expect(table).toContain('5-10')
    expect(table.split('Media in')[1]).not.toContain(TITLE_PAGE)
    for (const { box } of f.value.tracks[1]!.clips as unknown as {
      box: Record<string, number>
    }[]) {
      expect(box.x! >= 0 && box.x! + box.w! <= 1280 && box.y! >= 0 && box.y! + box.h! <= 720).toBe(
        true,
      )
    }
  })

  it('changes one, makes long words smaller, and ends its way out with a cut', async () => {
    const kit = await load()
    const f = film()
    const add = { op: 'add_title', text: '짧은 제목', start: 0, end: 6, size: 'large', out: 'sink' }
    applyFilmOps(f, [add], kit)
    const long = '아주 길어서 한 줄에 다 들어가기 어려운 제목을 크게 넣어 달라고 했을 때'
    const done = applyFilmOps(
      f,
      [
        { op: 'edit_title', clip: 'text', text: long, look: 'none', out: 'none' },
        { op: 'edit_title', clip: 'text', out: 'lift' },
        { op: 'cut_range', from: 4, to: 20 },
      ],
      kit,
    )
    expect(done.ok).toBe(true)
    const clip = f.value.tracks[0]!.clips[0] as unknown as {
      box: { w: number }
      overrides: { at: string; style?: Record<string, string> }[]
    }
    expect(clip.box.w).toBeLessThanOrEqual(1280 * 0.94 + 1)
    const vars = clip.overrides.find((o) => o.at === ':root')!.style!
    expect(vars).toMatchObject({ '--out': 'lift', '--clip-length': '4s' })
    expect(vars['--shadow']).toBeUndefined()
  })

  it('refuses what is not there, with the choices', async () => {
    const kit = await load()
    const told = (op: object) => applyFilmOps(film(), [op], kit).results[0].text
    expect(told({ op: 'add_title', text: 'x', start: 0, look: 'neon' })).toMatch(/outline-yellow/)
    expect(told({ op: 'add_title', text: 'x', start: 0, place: 'left' })).toMatch(/top, center/)
    expect(told({ op: 'add_title', text: ' ', start: 0 })).toMatch(/needs text/)
    expect(told({ op: 'edit_title', clip: 'a', text: 'x' })).toMatch(/not a title/)
  })
})

describe('in an export', () => {
  const title = (id: string, at: number, vars: Record<string, string>, more = {}) => ({
    id,
    at,
    src: TITLE_PAGE,
    time: [0, 2],
    overrides: [{ at: ':root', style: { '--clip-length': '2s', ...vars } }],
    ...more,
  })
  const read = (...clips: ReturnType<typeof title>[]) => {
    const footage = { id: 'a', track: 1, at: 0, end: 10 }
    const layers = {
      layers: [...clips.map((c) => ({ id: c.id, track: 0, at: c.at, end: c.at + 2 })), footage],
      captions: { tracks: [] as { track: number; cues: { start: number; end: number }[] }[] },
    }
    return { layers, ...liftTitles(layers, { tracks: [{ clips }, { clips: [] }] }, 10) }
  }

  it('is one picture while it stands still, and one a frame while it moves', () => {
    const still = title('s', 0, {})
    const comes = title('c', 4, { '--in': 'pop', '--in-time': '0.4s' })
    const { layers, ids, moving } = read(still, comes)
    expect(ids).toEqual(['s', 'c'])
    expect(layers.layers.map((l) => l.id)).toEqual(['a'])
    // the kit tells pictures of a track apart by the cue's number: all titles of a track in one list
    expect(layers.captions.tracks).toHaveLength(1)
    const { cues } = layers.captions.tracks[0]!
    expect(cues).toHaveLength(1 + 5 + 1)
    expect(cues[0]).toEqual({ start: -0.05, end: 1.95 })
    expect([39, 40, 44, 45].map(moving)).toEqual([false, true, true, false])
  })

  it('moves all the time in a loop, and toward its end on its way out', () => {
    const { moving } = read(
      title('l', 0, { '--loop': 'float' }),
      title('o', 4, { '--out': 'sink', '--out-time': '0.4s' }),
    )
    expect([0, 10, 19, 40, 55, 56, 59].map(moving)).toEqual([
      true,
      true,
      true,
      false,
      false,
      true,
      true,
    ])
  })

  it('is left to the page where it mixes with the picture under it', () => {
    const { layers, ids } = read(title('m', 0, {}, { style: 'mix-blend-mode: screen' }))
    expect(ids).toEqual([])
    expect(layers.layers).toHaveLength(2)
  })

  it('has its moving pictures in strips, and the still ones as they are', () => {
    const overlays = [
      { key: '0:0', at: 100, runs: [[0, 1]] },
      { key: '0:1', at: 101, runs: [[1, 2]] },
      { key: '0:2', at: 102, runs: [[2, 20]] },
      { key: '0:3', at: 120, runs: [[20, 21]] },
    ]
    const laid = stripsOf(overlays, 100, (f: number) => f < 102 || f === 120)
    expect(laid.strips.map((s: { runs: number[][] }) => s.runs)).toEqual([[[0, 2]], [[20, 21]]])
    expect(laid.overlays.map((o: { key: string }) => o.key)).toEqual([
      '0:2',
      'strip 100',
      'strip 120',
    ])
  })
})
