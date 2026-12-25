import { describe, expect, it } from 'vitest'
import {
  DIP_LEVEL,
  FADE_IN,
  FADE_OUT,
  MUSIC_LEVEL,
  SEAM_FADE,
  canHoldSpeech,
  dipMusic,
  followMusic,
  holdMusic,
  insertMusic,
  musicGroups,
  pictureEnd,
  spokenInFilm,
  // @ts-expect-error plain JavaScript of the server process, without types
} from '../host/film-sound.mjs'

type Point = [number, number, string?]
interface Clip {
  id: string
  src: string
  at?: number
  time?: [number, number]
  speed?: number
  volume?: number
  disabled?: true
  overrides?: { at?: string; fade?: [number, number]; volume?: Point[] }[]
  attrs?: Record<string, string>
  [field: string]: unknown
}
interface Track {
  clips: Clip[]
  captions?: { src: string; kind: string }
  locked?: boolean
  muted?: boolean
  hidden?: boolean
}
interface Value {
  stage: { w: number; h: number }
  tracks: Track[]
}

const LOW = Math.round((DIP_LEVEL / MUSIC_LEVEL) * 10000) / 10000

const pic = (id: string, at: number, length: number, extra: Partial<Clip> = {}): Clip => ({
  id,
  src: `assets/${id}.mp4`,
  ...(at ? { at } : {}),
  time: [0, length],
  ...extra,
})
/** captions on top, then the pictures (one after another), then a narration the person brought */
const film = (lengths: number[] = [10, 10, 5], narration = true): Value => {
  let at = 0
  const clips = lengths.map((n, i) => {
    const clip = pic(`v${i + 1}`, at, n)
    at += n
    return clip
  })
  return {
    stage: { w: 1920, h: 1080 },
    tracks: [
      { clips: [], captions: { src: 'captions.vtt', kind: 'captions' } },
      { clips },
      ...(narration
        ? [
            {
              clips: [
                { id: 'voice', src: 'assets/voice.m4a', at: 2, time: [0, 6] as [number, number] },
              ],
            },
          ]
        : []),
    ],
  }
}

const music = (value: Value): Clip[] =>
  value.tracks
    .flatMap((t) => t.clips)
    .filter((c) => c.attrs?.['data-ieum-music'] !== undefined)
    .sort((a, b) => (a.at ?? 0) - (b.at ?? 0))
const own = (clip: Clip) => clip.overrides?.find((o) => o.at === undefined)
const fade = (clip: Clip) => own(clip)?.fade ?? [0, 0]
const line = (clip: Clip) => own(clip)?.volume ?? null
const shape = (value: Value) =>
  music(value).map((c) => ({ at: c.at ?? 0, time: c.time, fade: fade(c) }))
const add = (value: Value, extra: Record<string, unknown> = {}) =>
  insertMusic(value, {
    src: 'music/calm piano.mp3',
    fileLength: 10,
    playhead: 0,
    kind: 'library',
    ...extra,
  })

/* ── the kit's edits, as far as these rules meet them (the real ones: the kit's server/ops.mjs) ── */

function levelAt(points: Point[] | null, x: number): number {
  if (!points?.length) return 1
  if (!(x > points[0]![0])) return points[0]![1]
  for (let i = 1; i < points.length; i++) {
    if (x < points[i]![0]) {
      const [a, va] = points[i - 1]!
      const [b, vb] = points[i]!
      const ca = Math.cbrt(va)
      const cb = Math.cbrt(vb)
      return (ca + ((cb - ca) * (x - a)) / (b - a)) ** 3
    }
  }
  return points[points.length - 1]![1]
}
/** the kit's volumeKeysWithin: the points in the part, and one on the line at each edge it goes on past */
function keysWithin(keys: Point[], lo: number, hi: number): Point[] {
  const eps = 1e-6
  const out = keys.filter(([s]) => s >= lo - eps && s <= hi + eps)
  const before = keys.filter(([s]) => s < lo - eps).at(-1)
  const after = keys.find(([s]) => s > hi + eps)
  const u = (v: number) => Math.round(v * 1e6) / 1e6
  if (before && !(out.length && Math.abs(out[0]![0] - lo) <= eps))
    out.unshift([lo, u(levelAt(keys, lo))])
  if (after && !(out.length && Math.abs(out.at(-1)![0] - hi) <= eps))
    out.push([hi, u(levelAt(keys, hi))])
  return out
}
let minted = 0
/** the kit's split at film second t: the fade in stays left, the fade out goes right, the volume line is cut */
function kitSplit(track: Track, clip: Clip, t: number): Clip {
  const at = clip.at ?? 0
  const [from, to] = clip.time!
  const speed = clip.speed ?? 1
  const mid = Math.round((from + (t - at) * speed) * 1000) / 1000
  const right: Clip = {
    ...structuredClone(clip),
    id: `${clip.id}-k${++minted}`,
    at: t,
    time: [mid, to],
  }
  clip.time = [from, mid]
  for (const [half, keep] of [
    [clip, 0],
    [right, 1],
  ] as const) {
    const o = own(half)
    if (o?.fade) o.fade = keep === 0 ? [o.fade[0], 0] : [0, o.fade[1]]
    if (o?.volume) o.volume = keysWithin(o.volume, half.time![0], half.time![1])
  }
  track.clips.splice(track.clips.indexOf(clip) + 1, 0, right)
  return right
}
/** the kit's fitFades: fades longer than their clip shortened alike, down to thousandths */
function kitFitFades(value: Value) {
  for (const clip of value.tracks.flatMap((t) => t.clips)) {
    const o = own(clip)
    if (!o?.fade || !clip.time) continue
    const length = (clip.time[1] - clip.time[0]) / (clip.speed ?? 1)
    if (!(o.fade[0] + o.fade[1] > length + 1e-9)) continue
    const k = length / (o.fade[0] + o.fade[1])
    o.fade = [Math.floor(o.fade[0] * k * 1000) / 1000, Math.floor(o.fade[1] * k * 1000) / 1000]
  }
}
const endOf = (c: Clip) => (c.at ?? 0) + (c.time![1] - c.time![0]) / (c.speed ?? 1)
/** the kit's range delete: every track loses [a, b) and what follows closes up */
function rangeDelete(source: Value, a: number, b: number): Value {
  const value = structuredClone(source)
  for (const track of value.tracks) {
    for (const t of [a, b]) {
      for (const clip of [...track.clips]) {
        if ((clip.at ?? 0) < t - 1e-9 && endOf(clip) > t + 1e-9) kitSplit(track, clip, t)
      }
    }
    track.clips = track.clips.filter((c) => !((c.at ?? 0) >= a - 1e-9 && endOf(c) <= b + 1e-9))
    for (const clip of track.clips) {
      if ((clip.at ?? 0) >= b - 1e-9) clip.at = Math.round(((clip.at ?? 0) - (b - a)) * 1000) / 1000
    }
  }
  kitFitFades(value)
  return value
}
const isThousandths = (n: number) => Math.abs(n * 1000 - Math.round(n * 1000)) < 1e-6
const allTimes = (value: Value) =>
  music(value).flatMap((c) => [
    c.at ?? 0,
    ...c.time!,
    ...fade(c),
    ...(line(c) ?? []).map((p) => p[0]),
  ])

describe('putting music in', () => {
  it('repeats a short song to the end of the picture, with fades and its seams softened', () => {
    const { value, group } = add(film())
    expect(group).toBe('1')
    expect(shape(value)).toEqual([
      { at: 0, time: [0, 10], fade: [FADE_IN, SEAM_FADE] },
      { at: 10, time: [0, 10], fade: [SEAM_FADE, SEAM_FADE] },
      { at: 20, time: [0, 5], fade: [SEAM_FADE, FADE_OUT] },
    ])
    for (const clip of music(value)) {
      expect(clip.volume).toBe(MUSIC_LEVEL)
      expect(clip.attrs!['data-ieum-music']).toBe('1')
      expect(clip.attrs!['data-ieum-music-kind']).toBe('library')
      expect(clip.src).toBe('music/calm piano.mp3')
    }
    // a track of its own, under the others; the person's narration is left as it was
    expect(value.tracks.at(-1)!.clips).toEqual(music(value))
    expect(value.tracks[2]!.clips).toEqual(film().tracks[2]!.clips)
    expect(pictureEnd(value)).toBe(25)
  })

  it('cuts a long song at the end of the picture', () => {
    const { value } = add(film(), { fileLength: 300 })
    expect(shape(value)).toEqual([{ at: 0, time: [0, 25], fade: [FADE_IN, FADE_OUT] }])
  })

  it('starts at the playhead, or at 0 when the playhead is at the end or within a second of it', () => {
    expect(shape(add(film(), { playhead: 7, fileLength: 300 }).value)[0]!.at).toBe(7)
    for (const playhead of [24.2, 25, 40, -3]) {
      expect(shape(add(film(), { playhead, fileLength: 300 }).value)[0]!.at).toBe(0)
    }
  })

  it('never makes the film longer and leaves nothing to put it in when there is no picture', () => {
    const { value } = add(film([3]), { fileLength: 300 })
    expect(Math.max(...music(value).map(endOf))).toBeLessThanOrEqual(3)
    const empty = { stage: { w: 1, h: 1 }, tracks: [{ clips: [] }] }
    expect(add(empty as Value)).toEqual({ value: empty, group: null })
  })

  it('takes a video file as its sound alone', () => {
    const { value } = add(film(), { src: 'assets/song.mp4', kind: 'background' })
    expect(music(value)[0]!.sound).toBe(true)
    expect(music(value)[0]!.attrs!['data-ieum-music-kind']).toBe('background')
  })

  it('ends a song the new one crosses there, with a fade, and keeps it from following', () => {
    const first = add(film(), { fileLength: 300 }).value
    const { value, group } = add(first, { playhead: 12, src: 'music/b.mp3', fileLength: 300 })
    expect(group).toBe('2')
    expect(shape(value)).toEqual([
      { at: 0, time: [0, 12], fade: [FADE_IN, FADE_OUT] },
      { at: 12, time: [0, 13], fade: [FADE_IN, FADE_OUT] },
    ])
    const [old, next] = musicGroups(value)
    expect(old).toMatchObject({ id: '1', follows: false, dips: true, stoppedBy: ['replaced'] })
    expect(next).toMatchObject({ id: '2', follows: true, dips: true, stoppedBy: [] })
    // the replaced one stays where it was when the film grows
    const longer = structuredClone(value)
    longer.tracks[1]!.clips.push(pic('v4', 25, 5))
    expect(shape(followMusic(longer))[0]).toEqual(shape(value)[0])
    expect(shape(followMusic(longer))[1]!.time).toEqual([0, 18])
  })

  it('takes out songs that start at or after the new start, even ones the person moved', () => {
    const first = add(film(), { playhead: 10, fileLength: 300 }).value
    const moved = structuredClone(first)
    music(moved)[0]!.at = 11
    const { value } = add(moved, { playhead: 4, src: 'music/b.mp3', fileLength: 300 })
    expect(music(value).map((c) => c.src)).toEqual(['music/b.mp3'])
    expect(value.tracks.filter((t) => !t.captions && !t.clips.length)).toEqual([])
    expect(value.tracks[2]!.clips[0]!.id).toBe('voice')
  })

  it('is the same every time', () => {
    expect(add(film())).toEqual(add(film()))
  })
})

describe('following the length of the film', () => {
  const fitted = () => add(film(), { fileLength: 300 }).value

  it('cuts the music when the picture gets shorter and refades its end', () => {
    const value = fitted()
    value.tracks[1]!.clips[2]!.time = [0, 2]
    expect(shape(followMusic(value))).toEqual([{ at: 0, time: [0, 22], fade: [FADE_IN, FADE_OUT] }])
  })

  it('adds repeats when the picture gets longer', () => {
    const value = add(film()).value
    value.tracks[1]!.clips.push(pic('v4', 25, 12))
    expect(shape(followMusic(value))).toEqual([
      { at: 0, time: [0, 10], fade: [FADE_IN, SEAM_FADE] },
      { at: 10, time: [0, 10], fade: [SEAM_FADE, SEAM_FADE] },
      { at: 20, time: [0, 10], fade: [SEAM_FADE, SEAM_FADE] },
      { at: 30, time: [0, 7], fade: [SEAM_FADE, FADE_OUT] },
    ])
  })

  it('follows a transition that pulls the pictures earlier, and a sped-up clip', () => {
    const value = fitted()
    value.tracks[1]!.clips[2]!.at = 19
    expect(shape(followMusic(value))[0]!.time).toEqual([0, 24])
    value.tracks[1]!.clips[2]!.speed = 2
    expect(shape(followMusic(value))[0]!.time).toEqual([0, 21.5])
  })

  it('joins up the music again after a range delete on every track', () => {
    const value = add(film([10, 10, 5]), { fileLength: 30 }).value
    const cut = rangeDelete(value, 5, 8)
    expect(music(cut)).toHaveLength(2)
    expect(musicGroups(cut)[0]).toMatchObject({ follows: true, dips: true, stoppedBy: [] })
    expect(shape(followMusic(cut))).toEqual([{ at: 0, time: [0, 22], fade: [FADE_IN, FADE_OUT] }])
  })

  it('joins up a range delete that takes the start of the music and one across a seam', () => {
    const late = add(film(), { playhead: 4, fileLength: 300 }).value
    expect(shape(followMusic(rangeDelete(late, 2, 6)))).toEqual([
      { at: 2, time: [2, 21], fade: [FADE_IN, FADE_OUT] },
    ])
    const repeated = add(film()).value
    expect(shape(followMusic(rangeDelete(repeated, 8, 12)))).toEqual([
      { at: 0, time: [0, 10], fade: [FADE_IN, SEAM_FADE] },
      { at: 10, time: [0, 10], fade: [SEAM_FADE, SEAM_FADE] },
      { at: 20, time: [0, 1], fade: [0.09, 0.909] },
    ])
  })

  it('stops following a song whose length the person changed by hand', () => {
    const value = fitted()
    music(value)[0]!.time = [0, 20]
    expect(musicGroups(value)[0]).toMatchObject({
      follows: false,
      dips: true,
      stoppedBy: ['length'],
    })
    value.tracks[1]!.clips.push(pic('v4', 25, 5))
    const after = followMusic(value)
    expect(shape(after)[0]!.time).toEqual([0, 20])
    expect(music(after)[0]!.attrs!['data-ieum-music-hold']).toBe('length')
  })

  it('stops following a song the person moved', () => {
    for (const at of [1, 0.5]) {
      const value = add(film(), { playhead: 2, fileLength: 300 }).value
      music(value)[0]!.at = at
      expect(musicGroups(value)[0]!.follows).toBe(false)
    }
  })

  it('stops following when the person deletes a repeat', () => {
    const value = add(film()).value
    const track = value.tracks.at(-1)!
    track.clips = track.clips.slice(0, 2)
    expect(musicGroups(value)[0]!.stoppedBy).toEqual(['length'])
  })

  it('still cuts a held song at the end of the picture', () => {
    const value = fitted()
    music(value)[0]!.time = [0, 20]
    value.tracks[1]!.clips.pop()
    value.tracks[1]!.clips[1]!.time = [0, 5]
    expect(shape(followMusic(value))).toEqual([{ at: 0, time: [0, 15], fade: [FADE_IN, FADE_OUT] }])
  })

  it('keeps a split the person made that changes nothing heard', () => {
    const value = fitted()
    const track = value.tracks.at(-1)!
    kitSplit(track, track.clips[0]!, 9)
    expect(followMusic(value)).toEqual(value)
    track.clips.pop()
    expect(musicGroups(value)[0]!.follows).toBe(false)
  })

  it('takes out music that now starts after the picture ends', () => {
    const value = add(film(), { playhead: 20, fileLength: 300 }).value
    value.tracks[1]!.clips.pop()
    expect(music(followMusic(value))).toEqual([])
    expect(followMusic(value).tracks).toHaveLength(3)
  })

  it('leaves a song on a locked track as it is, but for cutting it at the end of the picture', () => {
    const value = fitted()
    value.tracks.at(-1)!.locked = true
    expect(followMusic(value)).toEqual(value)
    value.tracks[1]!.clips.pop()
    const after = followMusic(value)
    expect(shape(after)).toEqual([{ at: 0, time: [0, 20], fade: [FADE_IN, FADE_OUT] }])
    expect(after.tracks.at(-1)!.locked).toBe(true)
    expect(musicGroups(after)[0]).toMatchObject({
      follows: false,
      dips: false,
      stoppedBy: ['locked'],
    })
    // nothing else is done to it: its dips stay as they were, and it is steady from then on
    expect(followMusic(after)).toEqual(after)
    expect(dipMusic(after, [[1, 3]])).toEqual(after)
  })

  it('never lets a song on a locked track reach past the picture when another goes in', () => {
    const value = fitted()
    value.tracks.at(-1)!.locked = true
    value.tracks[1]!.clips.pop()
    const { value: added } = add(value, { playhead: 0, fileLength: 300 })
    const locked = added.tracks.find((t) => t.locked)!
    expect(locked.clips.map((c) => c.time)).toEqual([[0, 20]])
    expect(musicGroups(added).map((g: { stoppedBy: string[] }) => g.stoppedBy)).toEqual([
      ['locked'],
      [],
    ])
  })
})

describe('dipping the music while people speak', () => {
  it('writes the line in the seconds of each clip, bridging short pauses', () => {
    const value = dipMusic(add(film()).value, [
      [3, 5],
      [5.4, 7],
      [12, 13],
    ])
    const [first, second, third] = music(value)
    expect(line(first!)).toEqual([
      [2.7, 1],
      [3, LOW],
      [7, LOW],
      [7.3, 1],
    ])
    expect(line(second!)).toEqual([
      [1.7, 1],
      [2, LOW],
      [3, LOW],
      [3.3, 1],
    ])
    expect(line(third!)).toBeNull()
    expect(first!.volume).toBe(MUSIC_LEVEL)
    expect(fade(first!)).toEqual([FADE_IN, SEAM_FADE])
  })

  it('cuts the line at the edges of a clip', () => {
    const value = dipMusic(add(film()).value, [[9.9, 10.5]])
    const [first, second] = music(value)
    expect(line(first!)!.slice(0, 2)).toEqual([
      [9.6, 1],
      [9.9, LOW],
    ])
    expect(line(first!)!.at(-1)).toEqual([10, LOW])
    expect(line(second!)).toEqual([
      [0, LOW],
      [0.5, LOW],
      [0.8, 1],
    ])
  })

  it('turns film seconds into the seconds of a sped-up file', () => {
    const value = add(film(), { fileLength: 300 }).value
    music(value)[0]!.speed = 2
    music(value)[0]!.time = [0, 50]
    const dipped = dipMusic(value, [[4, 6]])
    expect(line(music(dipped)[0]!)).toEqual([
      [7.4, 1],
      [8, LOW],
      [12, LOW],
      [12.6, 1],
    ])
  })

  it('stops for a song whose volume the person changed, and follows it still', () => {
    const value = add(film(), { fileLength: 300 }).value
    music(value)[0]!.volume = 0.6
    expect(musicGroups(value)[0]).toMatchObject({
      follows: true,
      dips: false,
      stoppedBy: ['volume'],
    })
    expect(line(music(dipMusic(value, [[3, 4]]))[0]!)).toBeNull()
    value.tracks[1]!.clips.pop()
    const after = followMusic(value, { spoken: [[3, 4]] })
    expect(music(after)[0]).toMatchObject({ volume: 0.6, time: [0, 20] })
    expect(line(music(after)[0]!)).toBeNull()
  })

  it('takes a fade changed by hand as the volume side and keeps its length when following', () => {
    const value = add(film(), { fileLength: 300 }).value
    own(music(value)[0]!)!.fade = [1, 4]
    expect(musicGroups(value)[0]).toMatchObject({
      follows: true,
      dips: false,
      stoppedBy: ['volume'],
    })
    value.tracks[1]!.clips.pop()
    expect(shape(followMusic(value))).toEqual([{ at: 0, time: [0, 20], fade: [1, 4] }])
  })

  it('stops for a volume line changed by hand, until a dip is asked for again', () => {
    const dipped = dipMusic(add(film(), { fileLength: 300 }).value, [[3, 5]])
    const touched = structuredClone(dipped)
    line(music(touched)[0]!)![1]![1] = 0.8
    music(touched)[0]!.volume = 0.5
    expect(musicGroups(touched)[0]!.dips).toBe(false)
    expect(dipMusic(touched, [[10, 11]])).toEqual(holdMusic(touched, '1', 'volume'))
    const again = dipMusic(touched, [[10, 11]], { force: '1' })
    expect(musicGroups(again)[0]).toMatchObject({ dips: true, stoppedBy: [] })
    expect(music(again)[0]!.volume).toBe(0.5)
    expect(line(music(again)[0]!)).toEqual([
      [9.7, 1],
      [10, LOW],
      [11, LOW],
      [11.3, 1],
    ])
    expect(dipMusic(again, [[10, 11]])).toEqual(again)
  })

  it('can be stopped from outside, as when the dip is taken back', () => {
    const value = holdMusic(add(film()).value, '1', 'volume')
    expect(musicGroups(value)[0]!.dips).toBe(false)
    expect(line(music(dipMusic(value, [[3, 4]]))[0]!)).toBeNull()
  })

  it('does not take a range delete for a hand change of the volume', () => {
    const dipped = dipMusic(add(film(), { fileLength: 30 }).value, [
      [3, 6],
      [9, 12],
    ])
    const cut = rangeDelete(dipped, 4, 10)
    expect(musicGroups(cut)[0]).toMatchObject({ follows: true, dips: true })
    const spoken = [
      [3, 4],
      [4, 6],
    ]
    const fitted = followMusic(cut, { spoken })
    expect(shape(fitted)).toEqual([{ at: 0, time: [0, 19], fade: [FADE_IN, FADE_OUT] }])
    expect(line(music(fitted)[0]!)).toEqual([
      [2.7, 1],
      [3, LOW],
      [6, LOW],
      [6.3, 1],
    ])
    expect(followMusic(fitted, { spoken })).toEqual(fitted)
  })

  it('carries the dips along when following without new speech', () => {
    const dipped = dipMusic(add(film()).value, [[3, 5]])
    dipped.tracks[1]!.clips.push(pic('v4', 25, 10))
    const after = followMusic(dipped)
    expect(line(music(after)[0]!)).toEqual(line(music(dipped)[0]!))
    expect(music(after)).toHaveLength(4)
    expect(followMusic(after)).toEqual(after)
  })

  it('keeps under the most points a line can have', () => {
    const spoken = Array.from({ length: 400 }, (_, i) => [i * 0.8, i * 0.8 + 0.1])
    const value = dipMusic(add(film([400]), { fileLength: 400 }).value, spoken)
    const points = line(music(value)[0]!)!
    expect(points.length).toBeLessThanOrEqual(1000)
    expect(points.every((p, i) => i === 0 || p[0] > points[i - 1]![0])).toBe(true)
  })
})

describe('where people speak', () => {
  it('maps the seconds of each file to the film through its cuts and speed', () => {
    const value = film([10, 10])
    value.tracks[1]!.clips[1] = pic('v2', 10, 0, { time: [5, 15], speed: 2 })
    value.tracks[1]!.clips.push(pic('v3', 15, 5, { disabled: true }))
    value.tracks.push({ clips: [{ id: 'quiet', src: 'assets/q.wav', time: [0, 9] }], muted: true })
    const heard = new Map([
      [
        'assets/v2.mp4',
        [
          [6, 8],
          [20, 21],
        ],
      ],
      ['assets/v3.mp4', [[0, 3]]],
      ['assets/voice.m4a', [[1, 2]]],
      ['assets/q.wav', [[0, 5]]],
    ])
    expect(spokenInFilm(value, heard)).toEqual([
      [3, 4],
      [10.5, 11.5],
    ])
  })

  it('hears every kind of video and sound, and never a muted clip, a hidden track or an effect', () => {
    const value = film([10], false)
    const sound = (id: string, src: string, extra: Partial<Clip> = {}): Track => ({
      clips: [{ id, src, time: [0, 10], ...extra }],
    })
    value.tracks.push(
      sound('old', 'assets/old.ogv'),
      sound('mac', 'assets/mac.aif'),
      sound('hushed', 'assets/hushed.wav', { muted: true }),
      { ...sound('hid', 'assets/hid.wav'), hidden: true },
      sound('fx', 'assets/whoosh.ogg'),
      sound('zero', 'assets/zero.wav', { volume: 0 }),
    )
    const heard = Object.fromEntries(
      ['old.ogv', 'mac.aif', 'hushed.wav', 'hid.wav', 'whoosh.ogg', 'zero.wav'].map((name, i) => [
        `assets/${name}`,
        [[i, i + 0.5]],
      ]),
    )
    expect(spokenInFilm(value, heard)).toEqual([
      [0, 0.5],
      [1, 1.5],
    ])
  })

  it('is one rule of which clips can hold speech', () => {
    const can = (clip: Partial<Clip>, track: Partial<Track> = {}) =>
      canHoldSpeech({ id: 'c', src: 'assets/talk.mp4', ...clip }, { clips: [], ...track })
    expect(can({})).toBe(true)
    expect(can({ src: 'assets/talk.m4a' })).toBe(true)
    expect(can({ src: 'assets/old.ogv' })).toBe(true)
    expect(can({ src: 'assets/photo.png' })).toBe(false)
    expect(can({ src: 'assets/page.html' })).toBe(false)
    expect(can({ src: 'assets/notes.txt' })).toBe(false)
    expect(can({ disabled: true })).toBe(false)
    expect(can({ muted: true })).toBe(false)
    expect(can({ volume: 0 })).toBe(false)
    expect(can({ volume: 0.2 })).toBe(true)
    expect(can({}, { muted: true })).toBe(false)
    expect(can({}, { hidden: true })).toBe(false)
    expect(can({}, { captions: { src: 'c.vtt', kind: 'captions' } })).toBe(false)
    expect(can({}, { locked: true })).toBe(true)
    expect(can({ src: 'assets/whoosh.ogg' })).toBe(false)
    expect(can({ src: 'assets/city-sunshine.ogg' })).toBe(false)
    expect(can({ attrs: { 'data-ieum-music': '1' } })).toBe(false)
  })

  it('never hears the managed music', () => {
    const value = add(film([10], false), { src: 'assets/talk.mp3', fileLength: 30 }).value
    expect(spokenInFilm(value, { 'assets/talk.mp3': [[0, 5]] })).toEqual([])
  })
})

describe('steadiness', () => {
  it('changes nothing on a film already fitted', () => {
    const spoken = [
      [3, 5],
      [12, 13],
    ]
    const fitted = dipMusic(add(film()).value, spoken)
    expect(followMusic(fitted)).toEqual(fitted)
    expect(followMusic(fitted, { spoken })).toEqual(fitted)
    expect(dipMusic(fitted, spoken)).toEqual(fitted)
  })

  it('does not change what it is given', () => {
    const value = add(film()).value
    const before = structuredClone(value)
    value.tracks[1]!.clips.pop()
    const kept = structuredClone(value)
    followMusic(value)
    dipMusic(value, [[1, 2]])
    expect(value).toEqual(kept)
    expect(before).not.toEqual(value)
  })

  it('writes times in thousandths, with no slivers', () => {
    const value = add(film([7.777, 3.3333]), { playhead: 1.2345, fileLength: 2.71828 }).value
    const dipped = followMusic(dipMusic(value, [[2.0001, 3.3]]))
    expect(allTimes(dipped).every(isThousandths)).toBe(true)
    for (const clip of music(dipped)) expect(clip.time![1] - clip.time![0]).toBeGreaterThan(0.05)
  })
})
