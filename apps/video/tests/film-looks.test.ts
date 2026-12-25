// The app's transitions and filters: the list itself, how the build puts it
// into the kit's library, and what the AI's ops refuse without a planner. The
// plans are the kit's own; they are run on the real kit when it is built here.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript of the server process, without types
import { applyFilmOps, filmTable } from '../host/film-ops.mjs'
// @ts-expect-error plain JavaScript of the server process, without types
import { FILTERS, SAMPLE, TRANSITIONS, libraryEntries, transitionId } from '../host/library.mjs'
// @ts-expect-error plain JavaScript of the build, without types
import { titleEntries } from '../host/titles.mjs'
// @ts-expect-error plain JavaScript of the build, without types
import { edgeColor } from '../host/background-color.mjs'
// @ts-expect-error plain JavaScript of the server process, without types
import { ownWords } from '../host/own-words.mjs'
// @ts-expect-error plain JavaScript of the build, without types
import { withOwnLibrary } from '../../../vendor/video-kit/bundle.mjs'
import { VIDEO_TOOLS } from '../src/renderer/ai/video-skill'

const PICTURES = join(__dirname, '../library')
const KIT = join(__dirname, '../out/kit')

interface Half {
  name: string
  body: string
}
interface Transition {
  slug: string
  group: string
  planned: string
  name: Record<string, string>
  move?: { in: Half; out?: Half }
}
interface Filter {
  slug: string
  group: string
  name: Record<string, string>
  grade: { mix?: number[]; sat?: number; [curve: string]: number[] | number | undefined }
}

describe('the list', () => {
  const all = [...(TRANSITIONS as Transition[]), ...(FILTERS as Filter[])]

  it('names every thing once, in each language of the page', () => {
    expect(new Set(all.map((x) => x.slug)).size).toBe(all.length)
    for (const x of all) {
      expect(x.slug).toMatch(/^[a-z]+(-[a-z]+)*$/)
      expect(Object.keys(x.name).sort()).toEqual(['en', 'es', 'ja', 'ko', 'zh-CN'])
      expect(Object.values(x.name).every(Boolean), x.slug).toBe(true)
    }
  })

  it('has its groups, and a picture for every card', () => {
    const { groups } = libraryEntries()
    const ids = (cat: string) => groups[cat].map((g: { id: string }) => g.id)
    for (const t of TRANSITIONS as Transition[]) {
      expect(ids('transition')).toContain(t.group)
      for (const file of ['poster.jpg', 'preview.mp4']) {
        expect(existsSync(join(PICTURES, transitionId(t), file)), `${t.slug} ${file}`).toBe(true)
      }
    }
    for (const f of FILTERS as Filter[]) expect(ids('filter')).toContain(f.group)
    expect(existsSync(join(PICTURES, SAMPLE))).toBe(true)
  })

  it('moves by what a film lets keyframes move, and ends with the shot in its place', () => {
    for (const t of (TRANSITIONS as Transition[]).filter((x) => x.move)) {
      for (const [edge, half] of Object.entries(t.move!)) {
        expect(half.name).toBe(`motion-cut-${edge}-${t.slug}`)
        const used = [...half.body.matchAll(/([a-z-]+):/g)].map((m) => m[1])
        expect(['translate', 'scale', 'opacity', 'clip-path']).toEqual(
          expect.arrayContaining([...new Set(used)]),
        )
      }
      expect(t.move!.in.body).toMatch(/ to \{ /)
    }
  })

  it('keeps every curve of a filter rising, between black and white', () => {
    for (const f of FILTERS as Filter[]) {
      for (const curve of ['all', 'r', 'g', 'b']) {
        const points = f.grade[curve] as number[] | undefined
        points?.forEach((y, i) => {
          expect(y >= 0 && y <= 1, `${f.slug} ${curve}`).toBe(true)
          if (i) expect(y, `${f.slug} ${curve}`).toBeGreaterThan(points[i - 1]!)
        })
      }
      if (f.grade.mix) expect(f.grade.mix).toHaveLength(12)
    }
  })

  it('is what the AI is told', () => {
    const told = VIDEO_TOOLS.map((tool) => tool.description).join('\n')
    for (const x of all) expect(told).toContain(x.slug)
  })
})

describe('the library of the kit', () => {
  it('gets the things beside its own, and never in place of one', () => {
    const text = { id: 'text/text', cat: 'text' }
    const index = withOwnLibrary({ version: 1, groups: { text: [] }, items: [text] })
    expect(index.items[0]).toEqual(text)
    expect(index.items).toHaveLength(
      1 + titleEntries().length + TRANSITIONS.length + FILTERS.length,
    )
    expect(Object.keys(index.groups)).toEqual(['text', 'transition', 'filter'])
    expect(() => withOwnLibrary(index)).toThrow(/of its own/)
  })
})

const film = () => ({
  value: {
    stage: { w: 1920, h: 1080 },
    tracks: [
      { clips: [], captions: { src: 'ko.vtt', kind: 'captions' } },
      {
        clips: [
          { id: 'a', src: 'assets/a.mp4', time: [2, 10] },
          { id: 'b', src: 'assets/b.mp4', time: [5, 15], at: 8 },
          { id: 'c', src: 'assets/c.mp4', time: [0, 12], at: 18 },
        ],
      },
    ],
  } as { tracks: { clips: Record<string, unknown>[] }[]; keyframes?: Record<string, string> },
  cues: [
    { id: '', settings: '', label: 'c1', start: 1, end: 8.5, text: 'first' },
    { id: '', settings: '', label: 'c2', start: 9, end: 12, text: 'second' },
  ],
  media: new Map(
    ['a', 'b', 'c'].map((n) => [
      `assets/${n}.mp4`,
      { kind: 'video', duration: 20, w: 1920, h: 1080 },
    ]),
  ),
  fps: 30,
})
const clipKind = (src: string) => (/\.mp4$/.test(src) ? 'video' : 'page')

it('says so when the build has no planner', () => {
  const kit = { clipKind, applyOps: () => undefined }
  const { ok, results } = applyFilmOps(film(), [{ op: 'filter', name: 'film' }], kit)
  expect(ok).toBe(false)
  expect(results[0].text).toMatch(/not part of this build/)
  expect(filmTable(film(), kit)).toContain('assets/b.mp4')
})

// the kit is there after `npm run build -w @genoffice/video`; CI's unit tests run without it
describe.runIf(existsSync(join(KIT, 'edit-model.mjs')))('on the kit', async () => {
  const load = (path: string) => import(/* @vite-ignore */ pathToFileURL(join(KIT, path)).href)
  const core = existsSync(KIT)
    ? await load('node_modules/openfilm/plugins/film/lib/film-core.mjs')
    : {}
  const plan = existsSync(KIT) ? await load('edit-model.mjs') : undefined
  const kit = { ...core, clipKind, plan, standardColors: {} }
  const run = (state: ReturnType<typeof film>, ...ops: unknown[]) => applyFilmOps(state, ops, kit)
  const clips = (state: ReturnType<typeof film>) => state.value.tracks.flatMap((t) => t.clips)

  it('puts every transition on and takes it off without a trace', () => {
    for (const { slug } of TRANSITIONS as Transition[]) {
      const state = film()
      state.cues[0]!.end = 8
      const before = filmTable(state, kit)
      expect(run(state, { op: 'transition', clip: 'b', name: slug }).ok, slug).toBe(true)
      expect(filmTable(state, kit), slug).toContain(`transition ${slug} `)
      expect(run(state, { op: 'transition', clip: 'b', name: 'none' }).ok, slug).toBe(true)
      expect(filmTable(state, kit), slug).toBe(before)
      expect(clips(state).some((c) => c.style)).toBe(false)
    }
  })

  it('brings what follows, and its caption lines, forward by the overlap', () => {
    const state = film()
    run(state, { op: 'transition', clip: 'b', name: 'push-left', seconds: 1 })
    expect(clips(state).find((c) => c.id === 'c')?.at).toBe(17)
    expect(state.cues.map((c) => [c.start, c.end])).toEqual([
      [1, 8],
      [8, 11],
    ])
    // one in another's place: a dip lays nothing over, so the second comes back
    run(state, { op: 'transition', clip: 'b-2', name: 'dip-black' })
    expect(clips(state).find((c) => c.id === 'c')?.at).toBe(18)
    expect(state.cues[1]?.start).toBe(9)
  })

  it('gives a filter to both parts of a shot cut for a transition', () => {
    const state = film()
    run(state, { op: 'transition', clip: 'b', name: 'circle' })
    const { files } = run(state, { op: 'filter', clips: ['b-2'], name: 'mono', strength: 0.5 })
    expect([...files.keys()]).toEqual(['looks/filter-mono-50.ctf'])
    expect(filmTable(state, kit).match(/filter mono at 0\.5/g)).toHaveLength(2)
    run(state, { op: 'filter', name: 'none' })
    expect(filmTable(state, kit)).not.toContain('filter')
  })

  it('refuses a cut that is not there', () => {
    expect(run(film(), { op: 'transition', clip: 'a', name: 'circle' }).ok).toBe(false)
    expect(run(film(), { op: 'transition', clip: 'b', name: 'star' }).ok).toBe(false)
    expect(run(film(), { op: 'filter', name: 'film', strength: 2 }).ok).toBe(false)
  })
})

describe('a background of one color', () => {
  /** a 64 x 36 picture: `edge` at its border, a person in the middle and below */
  const picture = (edge: (x: number, y: number) => number[]) => {
    const pixels = new Uint8Array(64 * 36 * 3)
    for (let y = 0; y < 36; y++) {
      for (let x = 0; x < 64; x++) {
        const person = (Math.abs(x - 32) < 14 && y > 5) || y > 25
        pixels.set(person ? [200, 150, 120] : edge(x, y), (y * 64 + x) * 3)
      }
    }
    return pixels
  }
  it('is read from the edge, also where the cloth is darker toward a corner', () => {
    const cloth = picture((x) =>
      [30, 185, 60].map((v) => Math.round(v * (1 - Math.abs(x - 32) / 90))),
    )
    expect(edgeColor(cloth)).toMatch(/^#[12].[89a-b].[234].$/)
  })
  it('is not there in a picture of many colors', () => {
    const colors = [
      [200, 40, 40],
      [40, 60, 200],
      [220, 200, 40],
      [30, 160, 60],
      [128, 128, 128],
      [160, 40, 180],
    ]
    expect(edgeColor(picture((x, y) => colors[(x * 7 + y * 3) % 6]!))).toBeNull()
  })
  it("says a piece of music could not be fetched, and that one of the person's own can be used", () => {
    expect(ownWords('ko')['assetDrawer.networkRetry']).toBe(
      '인터넷에 연결되지 않아 받지 못했습니다. 내 음악 파일을 가져와 쓸 수 있습니다.',
    )
    expect(ownWords('en')['assetDrawer.networkRetry']).toMatch(/internet/i)
    // a language the page does not have reads English, as the page itself does
    expect(ownWords('tr')).toEqual(ownWords('en'))
  })
  it('has the same words in every language of the page', () => {
    const keys = Object.keys(ownWords('en')).sort()
    for (const lang of ['ko', 'ja', 'zh-CN', 'es'])
      expect(Object.keys(ownWords(lang)).sort()).toEqual(keys)
  })
  it.skipIf(!existsSync(KIT))('is taken out by the AI, changed, and brought back', async () => {
    const from = (path: string) => import(pathToFileURL(join(KIT, path)).href)
    const core = await from('node_modules/openfilm/plugins/film/lib/film-core.mjs')
    const kit = { ...core, plan: await from('edit-model.mjs') }
    const f = {
      value: {
        tracks: [
          { clips: [{ id: 'a', src: 'assets/a.mp4', time: [0, 4], style: 'opacity: 0.9' }] },
        ],
      },
      cues: null,
      media: new Map([['assets/a.mp4', { kind: 'video', duration: 4 }]]),
      fps: 30,
    }
    const run = (op: object) => applyFilmOps(f, [{ op: 'remove_color', clips: ['a'], ...op }], kit)
    expect(run({ color: '#17942e' }).ok).toBe(true)
    expect(filmTable(f, kit)).toContain('color #17942e taken out')
    expect(run({ strength: 0.5 }).ok).toBe(true)
    expect(f.value.tracks[0]!.clips[0]!.style).toMatch(/color: #17942e.*tolerance: 0\.5/)
    expect(run({ color: 'green' }).results[0].text).toMatch(/like #00ff00/)
    expect(run({ color: 'none' }).ok).toBe(true)
    expect(f.value.tracks[0]!.clips[0]!.style).toBe('opacity: 0.9')
  })
})
