import { describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript of the server process, without types
import { applyFilmOps, filmTable } from '../host/film-ops.mjs'
// @ts-expect-error plain JavaScript of the server process, without types
import { shownClip } from '../host/film-edit.mjs'

interface Clip {
  id: string
  src: string
  at?: number
  time?: [number, number]
  [field: string]: unknown
}
interface Film {
  value: { stage?: { w: number; h: number }; tracks: Record<string, unknown>[] }
  cues: { label: string; start: number; end: number; text: string }[] | null
  media: Map<string, { kind: string; duration?: number; w?: number; h?: number }>
  fps: number
}

/** The kit's small changes, as far as these edits use them. The real ones are the kit's `applyOps`. */
function applyOps(
  value: { tracks: { clips: Clip[] }[]; stage?: unknown },
  ops: Record<string, any>[],
): void {
  const find = (id: string) => {
    for (const track of value.tracks) {
      const i = track.clips.findIndex((c) => c.id === id)
      if (i >= 0) return { track, i, clip: track.clips[i]! }
    }
    throw new Error(`no ${id}`)
  }
  const newId = (src: string): string => {
    const base = /([^/]+)\.\w+$/.exec(src)![1]!
    const used = value.tracks.flatMap((t) => t.clips.map((c) => c.id))
    for (let n = 1; ; n++) {
      const id = n === 1 ? base : `${base}-${n}`
      if (!used.includes(id)) return id
    }
  }
  const sort = (clips: Clip[]) => clips.sort((a, b) => (a.at ?? 0) - (b.at ?? 0))
  for (const op of ops) {
    if (op.op === 'stage') value.stage = { w: op.w, h: op.h }
    else if (op.op === 'set') {
      const { clip } = find(op.clip)
      if (op.value === null) delete clip[op.field]
      else clip[op.field] = op.value
    } else if (op.op === 'props') {
      find(op.edits[0].clip).clip.overrides = [{ fade: op.edits[0].value }]
    } else if (op.op === 'remove') {
      const { track, i } = find(op.clip)
      track.clips.splice(i, 1)
    } else if (op.op === 'move') {
      const { track, i, clip } = find(op.clip)
      track.clips.splice(i, 1)
      const to = op.track === undefined ? track : value.tracks[op.track]!
      to.clips.push({ ...clip, at: op.at })
      sort(to.clips)
    } else if (op.op === 'split') {
      const { track, i, clip } = find(op.clip)
      const rest = { ...structuredClone(clip), id: newId(clip.src), at: op.at, time: op.restTime }
      clip.time = op.time
      track.clips.splice(i + 1, 0, rest)
    } else if (op.op === 'insert') {
      const clip = { ...op.clip, id: newId(op.clip.src), at: op.at }
      if (op.newTrack !== undefined) value.tracks.splice(op.newTrack, 0, { clips: [clip] })
      else sort([...(value.tracks[op.track]!.clips = [...value.tracks[op.track]!.clips, clip])])
    }
  }
}
const kindOf = { mp4: 'video', mp3: 'sound', png: 'still' } as Record<string, string>
const kit = { applyOps, clipKind: (src: string) => kindOf[src.split('.').pop()!] ?? null }

const film = (): Film => ({
  value: {
    tracks: [
      { clips: [], captions: { src: 'c.vtt' } },
      {
        clips: [
          { id: 'a', src: 'assets/a.mp4', time: [2, 10] },
          { id: 'b', src: 'assets/b.mp4', at: 8, time: [5, 15] },
        ],
      },
    ],
  },
  cues: [
    { label: 'c1', start: 1, end: 5, text: 'one' },
    { label: 'c2', start: 6, end: 12, text: 'two' },
    { label: 'c3', start: 14, end: 16, text: 'three' },
  ],
  media: new Map([
    ['assets/a.mp4', { kind: 'video', duration: 20 }],
    ['assets/b.mp4', { kind: 'video', duration: 20 }],
    ['assets/song.mp3', { kind: 'sound', duration: 30 }],
  ]),
  fps: 30,
})
const places = (f: Film) =>
  (f.value.tracks as { clips: Clip[] }[]).flatMap((t) =>
    t.clips.map((c) => `${c.id}@${c.at ?? 0} ${c.time!.join('-')}`),
  )
const lines = (f: Film) => f.cues!.map((c) => `${c.label} ${c.start}-${c.end}`)
const run = (f: Film, ...ops: object[]) => applyFilmOps(f, ops, kit)

describe('cut_range', () => {
  it('takes the seconds out of the clips and the captions, and closes the gap', () => {
    const f = film()
    expect(run(f, { op: 'cut_range', from: 4, to: 10 }).ok).toBe(true)
    expect(places(f)).toEqual(['a@0 2-6', 'b@4 7-15'])
    expect(lines(f)).toEqual(['c1 1-4', 'c2 4-6', 'c3 8-10'])
  })
  it('keeps the name of a clip whose beginning was cut off, for the next op of the list', () => {
    const f = film()
    const done = run(f, { op: 'cut_range', from: 4, to: 10 }, { op: 'order', clips: ['b', 'a'] })
    expect(done.ok).toBe(true)
    expect(places(f)).toEqual(['b@0 7-15', 'a@8 2-6'])
  })
  it('leaves nothing of a part between frames that are no whole thousandths', () => {
    const f = film()
    f.fps = 30
    f.value.tracks[1]!.clips[0]!.speed = 0.25
    f.value.tracks[1]!.clips[1]!.at = 32
    expect(run(f, { op: 'cut_range', from: 8.48, to: 11.98 }).ok).toBe(true)
    expect(f.value.tracks[1]!.clips).toHaveLength(3)
    expect(run(f, { op: 'cut_range', from: 26.01, to: 30.34 }).ok).toBe(true)
    expect(f.value.tracks[1]!.clips).toHaveLength(3)
  })
  it('drops a caption line that was wholly inside', () => {
    const f = film()
    run(f, { op: 'cut_range', from: 13, to: 17 })
    expect(lines(f)).toEqual(['c1 1-5', 'c2 6-12'])
  })
  it('is refused while a track is locked', () => {
    const f = film()
    f.value.tracks[1]!.locked = true
    expect(run(f, { op: 'cut_range', from: 1, to: 2 }).ok).toBe(false)
  })
})

it('tells lines that only went with the clips from lines that were edited', () => {
  expect(run(film(), { op: 'cut_range', from: 4, to: 10 })).toMatchObject({
    cuesChanged: true,
    linesEdited: false,
  })
  expect(
    run(
      film(),
      { op: 'cut_range', from: 4, to: 10 },
      { op: 'edit_caption', caption: 'c1', text: 'x' },
    ),
  ).toMatchObject({ cuesChanged: true, linesEdited: true })
})

it('moves caption lines with their clips when the order changes', () => {
  const f = film()
  expect(run(f, { op: 'order', clips: ['b', 'a'] }).ok).toBe(true)
  expect(places(f)).toEqual(['b@0 5-15', 'a@10 2-10'])
  expect(lines(f)).toEqual(['c3 6-8', 'c1 11-15', 'c2 16-22'])
})

it('splits in film time, also at another speed', () => {
  const f = film()
  expect(run(f, { op: 'set', clip: 'b', speed: 2 }, { op: 'split', clip: 'b', at: 10 }).ok).toBe(
    true,
  )
  expect(places(f)).toEqual(['a@0 2-10', 'b@8 5-9', 'b-2@10 9-15'])
})

it('puts sound on a track of its own, under the pictures', () => {
  const f = film()
  expect(run(f, { op: 'insert', file: 'assets/song.mp3', at: 0, source_to: 18 }).ok).toBe(true)
  expect(f.value.tracks).toHaveLength(3)
  expect(places(f).at(-1)).toBe('song@0 0-18')
})

describe('what is refused, with the reason', () => {
  it.each([
    [{ op: 'nonsense' }, 'there is no op'],
    [{ op: 'constructor' }, 'there is no op'],
    [{ op: 'remove', clip: 'gone' }, 'there is no clip "gone"'],
    [{ op: 'split', clip: 'a', at: 9 }, 'is not inside "a"'],
    [{ op: 'move', clip: 'a', at: 9 }, 'would overlap'],
    [{ op: 'insert', file: '../secret.mp4' }, 'is not in the project'],
    [{ op: 'set', clip: 'a', source_to: 99 }, 'must lie inside'],
    [{ op: 'set', clip: 'a' }, 'nothing to set'],
    [{ op: 'set', clip: 'a', volume: Number.NaN }, 'volume is'],
    [{ op: 'edit_caption', caption: 'c9', text: 'x' }, 'there is no caption'],
    [{ op: 'add_caption', start: 5, end: 5, text: 'x' }, 'must be after'],
    [{ op: 'set_frame', width: 101, height: 100 }, 'even whole pixels'],
  ])('%j', (op, why) => {
    const done = run(film(), op)
    expect(done.ok).toBe(false)
    expect(done.results.at(-1).text).toContain(why)
  })
  it('stops at the first refused op', () => {
    const done = run(film(), { op: 'remove', clip: 'gone' }, { op: 'remove', clip: 'a' })
    expect(done.results).toHaveLength(1)
  })
})

it('reads as a table a model can act on', () => {
  const text: string = filmTable(film(), kit, { name: 'trip', seen: { clips: ['b'], playhead: 9 } })
  expect(text).toContain('Video: trip | 18 s | 1920x1080 | 30 fps')
  expect(text).toContain('b | 2 | video | assets/b.mp4 | 8-18 | 5-15 |')
  expect(text).toContain('c2 | 6-12 | two')
  expect(text).toContain('assets/song.mp3 | sound | 30 | - | no')
  expect(text).toContain('Selected: b | Playhead: 9 s')
})

it('finds the clip or caption behind a block of the timeline', () => {
  const f = { ...film(), cues: [{ id: '7', label: 'c1' }] }
  expect(shownClip(f, 'b#1.1')).toBe('b')
  expect(shownClip(f, 'captions:c.vtt#7')).toBe('c1')
  expect(shownClip(f, 'x#9.9')).toBeNull()
  expect(shownClip(f, 'elsewhere')).toBeNull()
})
