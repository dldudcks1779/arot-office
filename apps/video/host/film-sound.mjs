/**
 * Background music the app fits to a film: where its clips sit, how they fade, and how far they dip while people
 * speak. Pure: no clock, no kit, and no file but the app's list of sounds (sounds.mjs), which tells its own sounds
 * from the person's. Every function takes a film's value (`{ tracks }`, the kit's) and returns a new one; what it is
 * given is left as it was.
 *
 *   insertMusic(value, { src, fileLength, playhead, kind, spoken?, media? }) -> { value, group }
 *       puts a song in from the playhead (or 0) to the end of the picture, repeated or cut, faded, at MUSIC_LEVEL;
 *       managed songs crossing its start end there, ones at or after it go. `group`: its id, null when no picture.
 *   followMusic(value, { spoken?, media? })     fits every following song to the picture's end again; with `spoken`
 *       the dips are worked out anew in the same pass, without it they are carried along as they were.
 *   dipMusic(value, spoken, { force?, media? }) writes the dips while people speak on every song that still dips;
 *       `force` (a group id, a list of them, or true) dips a stopped song again, keeping its whole-clip level.
 *   spokenInFilm(value, heard, { media? })      where people speak in the film, from what was heard in each file.
 *   canHoldSpeech(clip, track)                  whether people may be heard speaking in a clip: the one rule of it.
 *   musicGroups(value, { media? })              each managed song: id, src, kind, follows, dips, stoppedBy, clips.
 *   holdMusic(value, group, 'length'|'volume')  stops one side of a song from outside (a dip taken back).
 *   pictureEnd(value, { media? })               the end of the film's picture: what music is fitted to.
 *   isManagedMusic(clip)
 * `media`: a Map of file -> { duration }, for a clip whose `time` does not say where it ends. `spoken`: film seconds,
 * [[from, to], ...].
 *
 * A song is one group: its clips (the repeats, and pieces the kit cut it into) share `data-ieum-music`. The kit keeps
 * `data-*` attributes and copies them to both halves of a split, so each piece carries what was written for the clip
 * it came from:
 *   data-ieum-music-span  "start end filmEnd total"  the song as last laid out, and the picture's end then
 *   data-ieum-music-sound "level fadeIn fadeOut seam" its level and fades
 *   data-ieum-music-clip  "at from to in out volume"  that clip as written
 *   data-ieum-music-dip   "low ramp a-b ..."          the stretches of its file it was dipped over (none: no line)
 *   data-ieum-music-hold  "length replaced volume"    sides that are stopped, for good
 * The whole-clip `volume` carries the level (MUSIC_LEVEL); the volume line only the dip, as a share of it (1 at rest,
 * DIP_LEVEL / MUSIC_LEVEL while people speak). The kit multiplies the two, so a level the person sets keeps its dips.
 *
 * What the person changed by hand, from the film alone. Length side: every piece must still be a part of the clip it
 * came from at speed 1, lie where that part was or earlier by no more than the picture got shorter since (a range
 * cut out of every track pulls later pieces in, each at least as far as the one before), and the song may have lost
 * no more time than the picture did. Anything else (a trim, a move, a deleted repeat, a new speed) is a hand change
 * and the song stops following. Volume side: each piece keeps the whole-clip level, the fades (at an edge the kit cut,
 * 0 or as written; shortened as the kit shortens them) and the dip line (every point on the line written, each
 * written point inside it there) it was given; otherwise the song stops dipping.
 */
import { librarySoundOf } from './sounds.mjs'

/** the share of its own level a song is laid at, under people's voices */
export const MUSIC_LEVEL = 0.35
/** the level while someone speaks */
export const DIP_LEVEL = 0.12
/** seconds of the fade in at a song's start, and out at its end */
export const FADE_IN = 1
export const FADE_OUT = 2
/** seconds each side of where a song repeats: short, so the join is not heard as a cut */
export const SEAM_FADE = 0.2
/** seconds a dip takes to go down before speech, and to come back after it */
export const DIP_RAMP = 0.3
/** pauses in speech shorter than this stay dipped: music bobbing up between words is worse than none */
export const DIP_BRIDGE = 0.6
/** a playhead this close to the end starts the music from 0: there is nothing left to put it under */
export const START_OVER = 1
/** less music than this is not worth a clip; a song may end this much before the picture */
export const MIN_PIECE = 0.1

/** the kit's limit of points in a volume line */
const VOLUME_KEYS_MAX = 1000
/** two times this close are one (film-ops.mjs): the rounding of thousandths over a few pieces */
const EPS = 0.004
const tidy = (n) => Math.round(n * 1000) / 1000
const level4 = (n) => Math.round(n * 10000) / 10000
const isNum = (n) => typeof n === 'number' && Number.isFinite(n)

const ATTR = {
  group: 'data-ieum-music',
  kind: 'data-ieum-music-kind',
  file: 'data-ieum-music-file',
  span: 'data-ieum-music-span',
  sound: 'data-ieum-music-sound',
  clip: 'data-ieum-music-clip',
  dip: 'data-ieum-music-dip',
  hold: 'data-ieum-music-hold',
}
const KINDS = ['library', 'background']

/* the kit's lists of what a file is (openfilm kernel media-kind.mjs), for telling sound from picture */
const SOUND_EXT = new Set([
  'mp3',
  'm4a',
  'qta',
  'wav',
  'aac',
  'ogg',
  'oga',
  'opus',
  'flac',
  'aif',
  'aiff',
  'aifc',
  'caf',
  'weba',
])
const STILL_EXT = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'avif',
  'gif',
  'bmp',
  'svg',
  'heic',
  'heif',
])
const VIDEO_EXT = new Set([
  'mp4',
  'm4v',
  'mov',
  'webm',
  'mkv',
  'avi',
  'ogv',
  'mts',
  'm2ts',
  'm2t',
  'dv',
  'mpg',
  'mpeg',
])
const extOf = (src) => {
  const s = String(src ?? '')
  const dot = s.lastIndexOf('.')
  return dot > 0 ? s.slice(dot + 1).toLowerCase() : ''
}
/** 'sound', 'video', 'still', 'page' or null, as the kit's kindOf: a video's sound alone is a sound */
export function kindOf(clip) {
  if (/\.html?$/i.test(String(clip?.src ?? ''))) return 'page'
  const ext = extOf(clip?.src)
  if (STILL_EXT.has(ext)) return 'still'
  if (VIDEO_EXT.has(ext)) return clip.sound === true ? 'sound' : 'video'
  return SOUND_EXT.has(ext) ? 'sound' : null
}

export const isManagedMusic = (clip) => typeof clip?.attrs?.[ATTR.group] === 'string'

/**
 * Whether people may be heard speaking in `clip` on `track`: a video or a sound that plays, on a track that is heard
 * (not muted, not hidden; captions are no sound). Never a clip turned off, muted or at volume 0, the app's music it
 * fits, or a sound of the app's library (its effects and music). The one rule of it: what is heard for music
 * (speech.mjs), what music waits for (music-fit.mjs) and where it dips (spokenInFilm). A video file with no sound in
 * it is told only by looking into the file (speech.mjs).
 */
export function canHoldSpeech(clip, track) {
  if (!clip || track?.captions || track?.muted || track?.hidden) return false
  if (clip.disabled || clip.muted || (clip.volume !== undefined && !(clip.volume > 0))) return false
  if (isManagedMusic(clip) || librarySoundOf(clip.src) !== null) return false
  const kind = kindOf(clip)
  return kind === 'video' || kind === 'sound'
}

/** where a clip is: on the film [at, end), in its file [from, to); null when its end is not known */
function placed(clip, media) {
  const kind = kindOf(clip)
  const speed = clip.speed > 0 && kind !== 'still' ? clip.speed : 1
  const from = clip.time?.[0] ?? 0
  const to = clip.time?.[1] ?? media?.get?.(clip.src)?.duration
  if (!isNum(from) || !isNum(to) || !(to > from)) return null
  const at = clip.at ?? 0
  return { at, from, to, speed, end: tidy(at + (to - from) / speed), kind }
}

/** The end of the film's picture (videos, stills, pages): music never reaches past it. */
export function pictureEnd(value, { media } = {}) {
  let end = 0
  for (const track of value.tracks ?? []) {
    if (track.captions) continue
    for (const clip of track.clips) {
      const p = placed(clip, media)
      if (p && p.kind !== 'sound' && p.kind !== null) end = Math.max(end, p.end)
    }
  }
  return tidy(end)
}

/* ── a clip's own entry: its fades and volume line ───────────────────────── */

const ownOf = (clip) =>
  Array.isArray(clip.overrides)
    ? clip.overrides.find((o) => o && typeof o === 'object' && o.at === undefined)
    : undefined
function fadeOf(clip) {
  const f = ownOf(clip)?.fade
  return Array.isArray(f) && f.length === 2 && f.every(isNum) ? [f[0], f[1]] : [0, 0]
}
function lineOf(clip) {
  const v = ownOf(clip)?.volume
  return Array.isArray(v) && v.length ? v : null
}
/** sets the clip's own entry, keeping the others (a page's elements) */
function setOwn(clip, fade, line) {
  const others = (clip.overrides ?? []).filter((o) => o !== ownOf(clip))
  const own = {}
  if (fade[0] > 0 || fade[1] > 0) own.fade = [fade[0], fade[1]]
  if (line) own.volume = line
  const list = Object.keys(own).length ? [own, ...others] : others
  if (list.length) clip.overrides = list
  else delete clip.overrides
}
/** fades too long for their clip, shortened alike as the kit does after every edit (down to thousandths) */
function kitFitted(fade, length) {
  if (!(fade[0] + fade[1] > length + 1e-9)) return fade
  const k = Math.max(0, length) / (fade[0] + fade[1])
  return fade.map((v) => Math.floor(v * k * 1000) / 1000)
}

/** the level of a line at x, between points with its cube root changing steadily (the kit's levelAt) */
function levelAt(points, x) {
  if (!points?.length) return 1
  if (!(x > points[0][0])) return points[0][1]
  for (let i = 1; i < points.length; i++) {
    if (x < points[i][0]) {
      const [a, va] = points[i - 1]
      const [b, vb] = points[i]
      const ca = Math.cbrt(va)
      return (ca + ((Math.cbrt(vb) - ca) * (x - a)) / (b - a)) ** 3
    }
  }
  return points[points.length - 1][1]
}
/** the points of a line inside [lo, hi], with one on the line at each edge it goes on past */
function within(points, lo, hi) {
  const out = points.filter(([s]) => s >= lo - 1e-9 && s <= hi + 1e-9).map(([s, v]) => [s, v])
  if (points.some(([s]) => s < lo - 1e-9) && !(out.length && Math.abs(out[0][0] - lo) < 1e-9))
    out.unshift([lo, level4(levelAt(points, lo))])
  if (points.some(([s]) => s > hi + 1e-9) && !(out.length && Math.abs(out.at(-1)[0] - hi) < 1e-9))
    out.push([hi, level4(levelAt(points, hi))])
  return out
}
/** a dip line in file seconds: down over `ramp` before each stretch, back up over `ramp` after it */
function dipPoints(spans, low, ramp) {
  const out = []
  for (const [a, b] of spans) {
    for (const p of [
      [tidy(a - ramp), 1],
      [a, low],
      [b, low],
      [tidy(b + ramp), 1],
    ]) {
      if (out.length && p[0] <= out.at(-1)[0] + 1e-9) continue
      out.push(p)
    }
  }
  return out
}

/** stretches in order, joined where they overlap or are less than `gap` apart */
function bridge(spans, gap) {
  const sorted = (spans ?? [])
    .filter((s) => Array.isArray(s) && isNum(s[0]) && isNum(s[1]) && s[1] > s[0])
    .map(([a, b]) => [a, b])
    .sort((x, y) => x[0] - y[0] || x[1] - y[1])
  const out = []
  for (const s of sorted) {
    const last = out.at(-1)
    if (last && s[0] - last[1] < gap) last[1] = Math.max(last[1], s[1])
    else out.push(s)
  }
  return out
}

/* ── records ─────────────────────────────────────────────────────────────── */

const numbers = (text, n) => {
  if (typeof text !== 'string') return null
  const v = text.trim().split(/\s+/).map(Number)
  return v.length === n && v.every(isNum) ? v : null
}
const write = (...ns) => ns.map((n) => String(n)).join(' ')
function readSpan(attrs) {
  const v = numbers(attrs[ATTR.span], 4)
  return v && { S: v[0], end: v[1], filmEnd: v[2], total: v[3] }
}
function readSound(attrs) {
  const v = numbers(attrs[ATTR.sound], 4)
  return v && { level: v[0], fin: v[1], fout: v[2], seam: v[3] }
}
function readClip(attrs) {
  const v = numbers(attrs[ATTR.clip], 6)
  return v && { at: v[0], from: v[1], to: v[2], in: v[3], out: v[4], volume: v[5] }
}
function readDip(attrs) {
  const text = attrs[ATTR.dip]
  if (typeof text !== 'string') return { low: 1, ramp: 0, spans: [] }
  const [low, ramp, ...rest] = text.trim().split(/\s+/)
  const spans = rest.map((s) => s.split('-').map(Number))
  if (
    !isNum(Number(low)) ||
    !isNum(Number(ramp)) ||
    spans.some((s) => s.length !== 2 || !s.every(isNum))
  )
    return null
  return { low: Number(low), ramp: Number(ramp), spans }
}
const HOLDS = ['length', 'replaced', 'volume']
const readHolds = (attrs) =>
  String(attrs[ATTR.hold] ?? '')
    .split(/\s+/)
    .filter((h) => HOLDS.includes(h))
function writeHolds(clip, holds) {
  const text = HOLDS.filter((h) => holds.has(h)).join(' ')
  if (text) clip.attrs[ATTR.hold] = text
  else delete clip.attrs[ATTR.hold]
}
const clipRecord = (p) => {
  const [fin, fout] = fadeOf(p.clip)
  return write(p.at, p.from, p.to, fin, fout, p.clip.volume ?? 1)
}

/* ── groups ──────────────────────────────────────────────────────────────── */

function piece(clip, track) {
  const at = clip.at ?? 0
  const from = clip.time?.[0] ?? 0
  const to = clip.time?.[1] ?? from
  const speed = clip.speed > 0 ? clip.speed : 1
  return {
    clip,
    track,
    at,
    from,
    to,
    speed,
    end: tidy(at + (to - from) / speed),
    rec: readClip(clip.attrs),
    dip: readDip(clip.attrs),
  }
}

/** the managed songs, in the order of their ids, each with its pieces in film order */
function readGroups(value) {
  const groups = new Map()
  for (const track of value.tracks) {
    for (const clip of track.clips) {
      if (!isManagedMusic(clip)) continue
      const id = clip.attrs[ATTR.group]
      if (!groups.has(id)) groups.set(id, { id, pieces: [] })
      groups.get(id).pieces.push(piece(clip, track))
    }
  }
  const list = [...groups.values()].sort(
    (a, b) => Number(a.id) - Number(b.id) || (a.id < b.id ? -1 : 1),
  )
  for (const g of list) {
    g.pieces.sort((a, b) => a.at - b.at || a.from - b.from)
    const attrs = g.pieces[0].clip.attrs
    g.kind = attrs[ATTR.kind]
    g.fileLength = Number(attrs[ATTR.file])
    g.span = readSpan(attrs)
    g.sound = readSound(attrs)
    g.holds = new Set(g.pieces.flatMap((p) => readHolds(p.clip.attrs)))
    g.locked = g.pieces.some((p) => p.track.locked)
  }
  return list
}

/** the person moved, trimmed, sped up or took out part of the song (see the rule at the top) */
function lengthChanged(g, E) {
  const { span } = g
  if (!span || !(g.fileLength > 0)) return true
  const lost = Math.max(0, span.filmEnd - E)
  const slack = EPS + 0.001 * g.pieces.length
  let before = Infinity
  let have = 0
  for (const p of g.pieces) {
    const r = p.rec
    if (!r || p.speed !== 1 || p.clip.reverse) return true
    if (p.from < r.from - EPS || p.to > r.to + EPS) return true
    const shift = p.at - (r.at + (p.from - r.from))
    if (shift > EPS || shift < -lost - EPS || shift > before + EPS) return true
    before = shift
    have += p.to - p.from
  }
  return span.total - have > lost + slack
}

const near = (a, b, tol = 0.0015) => Math.abs(a - b) <= tol

/** the person changed the song's level, a fade or its volume line (see the rule at the top) */
function volumeChanged(g) {
  if (!g.sound) return true
  for (const p of g.pieces) {
    const r = p.rec
    if (!r || !p.dip || p.clip.disabled) return true
    if (Math.abs((p.clip.volume ?? 1) - r.volume) > 1e-6) return true
    if (!fadesAsWritten(p)) return true
    if (!lineAsWritten(p)) return true
  }
  return false
}
/** at an edge the kit cut, its fade went to the other half (0); a trim keeps it */
function fadesAsWritten(p) {
  const r = p.rec
  const ins = p.from > r.from + EPS ? [r.in, 0] : [r.in]
  const outs = p.to < r.to - EPS ? [r.out, 0] : [r.out]
  const actual = fadeOf(p.clip)
  const length = (p.to - p.from) / p.speed
  for (const i of ins) {
    for (const o of outs) {
      for (const f of [[i, o], kitFitted([i, o], length)]) {
        if (near(actual[0], f[0]) && near(actual[1], f[1])) return true
      }
    }
  }
  return false
}
/** every point of the piece's line lies on the line written, and every point written inside it is there */
function lineAsWritten(p) {
  const expected = dipPoints(p.dip.spans, p.dip.low, p.dip.ramp)
  const actual = lineOf(p.clip)
  const inside = expected.filter(([s]) => s > p.from + 0.002 && s < p.to - 0.002)
  if (!actual) return !inside.length && near(levelAt(expected, p.from), 1, 0.002)
  if (!expected.length) return false
  for (const q of actual) {
    if (!Array.isArray(q) || q[2] || !near(levelAt(expected, q[0]), q[1], 0.002)) return false
  }
  return inside.every(([s]) => actual.some((q) => near(q[0], s, 0.002)))
}

function detectHolds(g, E) {
  const holds = new Set(g.holds)
  if (!holds.has('length') && !holds.has('replaced') && lengthChanged(g, E)) holds.add('length')
  if (!holds.has('volume') && volumeChanged(g)) holds.add('volume')
  return holds
}

/** the song's fades: as written, but the person's where they set the first or last one by hand */
function groupFades(g) {
  const s = g.sound ?? { fin: FADE_IN, fout: FADE_OUT }
  const fades = [s.fin, s.fout]
  const first = g.pieces[0]
  const last = g.pieces.at(-1)
  for (const [side, p] of [
    [0, first],
    [1, last],
  ]) {
    const r = p.rec
    if (!r) continue
    const atEdge = side === 0 ? Math.abs(p.from - r.from) <= EPS : Math.abs(p.to - r.to) <= EPS
    const actual = fadeOf(p.clip)[side]
    const written = [r.in, r.out]
    const shrunk = kitFitted(written, (p.to - p.from) / p.speed)[side]
    if (atEdge && !near(actual, written[side]) && !near(actual, shrunk)) fades[side] = actual
  }
  return fades
}

/* ── laying a song out ───────────────────────────────────────────────────── */

/** a song from `S` (its file from `startFrom`) to `E`, repeated end to end: each clip's place and fades */
function layout(S, startFrom, L, E, [fin, fout], seam) {
  const out = []
  let t = tidy(S)
  let f = L - startFrom < MIN_PIECE ? 0 : tidy(startFrom)
  while (E - t >= MIN_PIECE - 1e-9) {
    const length = tidy(Math.min(L - f, E - t))
    if (length < MIN_PIECE - 1e-9) break
    out.push({ at: t, from: f, to: tidy(f + length) })
    t = tidy(t + length)
    f = 0
  }
  out.forEach((c, i) => {
    const fade = [i === 0 ? fin : seam, i === out.length - 1 ? fout : seam]
    c.fade = kitFitted(fade, c.to - c.from)
  })
  return out
}

/** the pieces heard as the layout: pieces the kit split and nothing else changed count as one */
function sameLayout(pieces, canon) {
  const segments = []
  for (const p of pieces) {
    const fade = fadeOf(p.clip)
    const last = segments.at(-1)
    if (
      last &&
      p.speed === 1 &&
      near(last.end, p.at) &&
      near(last.to, p.from) &&
      last.fade[1] === 0 &&
      fade[0] === 0
    ) {
      last.end = p.end
      last.to = p.to
      last.fade[1] = fade[1]
    } else segments.push({ at: p.at, end: p.end, from: p.from, to: p.to, speed: p.speed, fade })
  }
  return (
    segments.length === canon.length &&
    segments.every(
      (s, i) =>
        s.speed === 1 &&
        near(s.at, canon[i].at) &&
        near(s.from, canon[i].from) &&
        near(s.to, canon[i].to) &&
        near(s.fade[0], canon[i].fade[0]) &&
        near(s.fade[1], canon[i].fade[1]),
    )
  )
}

/** a track for [from, to): `prefer` if nothing else is there, else one of only managed music, else a new one */
function trackFor(value, from, to, prefer) {
  const free = (track) =>
    !track.captions &&
    !track.locked &&
    track.clips.every((c) => {
      const p = placed(c)
      return !p || p.end <= from + EPS || p.at >= to - EPS
    })
  if (prefer && value.tracks.includes(prefer) && free(prefer)) return prefer
  const like = value.tracks.find(
    (track) => free(track) && !track.muted && !track.hidden && track.clips.every(isManagedMusic),
  )
  if (like) return like
  const track = { clips: [] }
  value.tracks.push(track)
  return track
}
const sortTrack = (track) => track.clips.sort((a, b) => (a.at ?? 0) - (b.at ?? 0))

/** a clip id the kit would take: the file's name, then -2, -3 ... */
function mintId(value, src) {
  const name = String(src)
    .split(/[\\/]/)
    .pop()
    .replace(/\.[^.]*$/, '')
  let base = name.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '')
  if (!/^[A-Za-z]/.test(base)) base = `music${base ? `-${base}` : ''}`
  const used = new Set(value.tracks.flatMap((t) => t.clips.map((c) => c.id)))
  for (let n = 1; ; n++) {
    const id = n === 1 ? base : `${base}-${n}`
    if (!used.has(id)) return id
  }
}

function removeClip(p) {
  const i = p.track.clips.indexOf(p.clip)
  if (i >= 0) p.track.clips.splice(i, 1)
}
/** tracks this left empty go, as the kit drops empty tracks */
function dropEmptied(value, emptied) {
  value.tracks = value.tracks.filter((t) => t.captions || t.clips.length || !emptied.has(t))
}

/** cuts a piece to end at film second `t`, fading out over `fadeOut`; false: too little is left, it went */
function endAt(p, t, fadeOut) {
  if (t - p.at < MIN_PIECE - 1e-9) {
    removeClip(p)
    return false
  }
  p.to = tidy(p.from + (t - p.at) * p.speed)
  p.end = tidy(t)
  p.clip.time = [p.from, p.to]
  setOwn(p.clip, kitFitted([fadeOf(p.clip)[0], fadeOut], (p.to - p.from) / p.speed), lineOf(p.clip))
  return true
}

/**
 * A song kept from reaching past the picture's end `E` and nothing else: pieces past it go, one across it ends there
 * with the song's fade out. The pieces left, in order.
 */
function cutAtPicture(g, E, fadeOut) {
  const left = []
  for (const p of g.pieces) {
    if (p.end <= E + EPS) left.push(p)
    else if (p.at < E - EPS && endAt(p, E, fadeOut)) {
      p.clip.attrs[ATTR.clip] = clipRecord(p)
      left.push(p)
    } else removeClip(p)
  }
  return left
}

/**
 * A song on a locked track, which the app otherwise leaves as it is: cut at the picture's end, as music never makes
 * the film longer than its picture. What it is written to span follows the cut, so it follows again once unlocked.
 */
function cutLocked(g, E) {
  if (!g.pieces.some((p) => p.end > E + EPS)) return
  const left = cutAtPicture(g, E, groupFades(g)[1])
  if (!left.length) return
  const total = tidy(left.reduce((sum, p) => sum + (p.to - p.from) / p.speed, 0))
  for (const p of left) p.clip.attrs[ATTR.span] = write(left[0].at, left.at(-1).end, E, total)
}

/** the song's clips laid out anew; the level and a hand-drawn line come from the piece that played there */
function relay(value, g, canon, keepLines) {
  const old = g.pieces
  for (const p of old) removeClip(p)
  const first = old[0].clip
  const track = trackFor(
    value,
    canon[0].at,
    canon.at(-1).at + canon.at(-1).to - canon.at(-1).from,
    old[0].track,
  )
  return canon.map((c, i) => {
    const end = c.at + (c.to - c.from)
    let source = old[0]
    let most = -1
    for (const p of old) {
      const overlap = Math.min(end, p.end) - Math.max(c.at, p.at)
      if (overlap > most + 1e-9) {
        most = overlap
        source = p
      }
    }
    const clip = {
      id: old[i]?.clip.id ?? mintId(value, first.src),
      src: first.src,
      ...(first.sound ? { sound: true } : {}),
      ...(first.stream ? { stream: first.stream } : {}),
      ...(c.at ? { at: c.at } : {}),
      time: [c.from, c.to],
      ...((source.clip.volume ?? 1) !== 1 ? { volume: source.clip.volume } : {}),
      attrs: { ...first.attrs },
    }
    const line = keepLines && lineOf(source.clip) ? within(lineOf(source.clip), c.from, c.to) : null
    setOwn(clip, c.fade, line && line.length ? line : null)
    track.clips.push(clip)
    sortTrack(track)
    return piece(clip, track)
  })
}

/** where a song was dipped, in film seconds, from what its pieces carry */
function carried(pieces) {
  const spans = []
  for (const p of pieces) {
    for (const [a, b] of p.dip?.spans ?? []) {
      spans.push([p.at + (a - p.from) / p.speed, p.at + (b - p.from) / p.speed])
    }
  }
  return spans
}

/** the dip line of one piece for speech at `spans` (film seconds, bridged); the stretches it was made from */
function dipLine(p, spans) {
  const low = level4(DIP_LEVEL / MUSIC_LEVEL)
  const ramp = tidy(DIP_RAMP * p.speed)
  let file = []
  for (const [a, b] of spans) {
    if (b + DIP_RAMP <= p.at + EPS || a - DIP_RAMP >= p.end - EPS) continue
    const span = [tidy(p.from + (a - p.at) * p.speed), tidy(p.from + (b - p.at) * p.speed)]
    const last = file.at(-1)
    // after rounding to the file's seconds, ramps that would cross join up
    if (last && span[0] - last[1] < 2 * ramp - 1e-9) last[1] = Math.max(last[1], span[1])
    else file.push(span)
  }
  // more speech than a line can have points for: the shortest pauses are bridged first
  while (file.length * 4 > VOLUME_KEYS_MAX - 2) {
    let at = 1
    for (let i = 2; i < file.length; i++) {
      if (file[i][0] - file[i - 1][1] < file[at][0] - file[at - 1][1] - 1e-9) at = i
    }
    file[at - 1][1] = file[at][1]
    file.splice(at, 1)
  }
  const line = within(dipPoints(file, low, ramp), p.from, p.to)
  if (!line.length || line.every(([, v]) => near(v, 1, 1e-6))) file = []
  return {
    line: file.length ? line : null,
    record: file.length ? `${write(low, ramp)} ${file.map((s) => s.join('-')).join(' ')}` : null,
  }
}
function setDip(p, spans) {
  const { line, record } = dipLine(p, spans)
  setOwn(p.clip, fadeOf(p.clip), line)
  if (record) p.clip.attrs[ATTR.dip] = record
  else delete p.clip.attrs[ATTR.dip]
}

const isForced = (force, id) =>
  force === true || force === id || (Array.isArray(force) && force.includes(id))

/**
 * The work of followMusic and dipMusic. `follow`: lay songs out to the picture's end; `spoken`: dip over these film
 * seconds (null: as the pieces carry it).
 */
function refit(source, { follow, spoken, force, media }) {
  const value = structuredClone(source)
  const E = pictureEnd(value, { media })
  const emptied = new Set(value.tracks.filter((t) => t.clips.some(isManagedMusic)))
  const speech = spoken ? bridge(spoken, DIP_BRIDGE) : null
  for (const g of readGroups(value)) {
    if (g.locked) {
      if (follow) cutLocked(g, E)
      continue
    }
    const holds = detectHolds(g, E)
    const forced = isForced(force, g.id)
    if (forced) holds.delete('volume')
    const fades = groupFades(g)
    const seam = g.sound?.seam ?? SEAM_FADE
    const spans = speech ?? bridge(carried(g.pieces), DIP_BRIDGE)
    const keepsVolume = holds.has('volume')
    let pieces = g.pieces
    if (follow && !holds.has('length') && !holds.has('replaced')) {
      const first = g.pieces[0]
      const canon = layout(first.at, first.from, g.fileLength, E, fades, seam)
      if (!canon.length) {
        for (const p of g.pieces) removeClip(p)
        pieces = []
      } else if (sameLayout(g.pieces, canon)) {
        // heard as written: kept, but a piece the picture pulled earlier is written down where it is now
        for (const p of pieces) {
          if (p.rec && !near(p.at - (p.rec.at + (p.from - p.rec.from)), 0, EPS))
            p.clip.attrs[ATTR.clip] = clipRecord(p)
        }
      } else {
        pieces = relay(value, g, canon, keepsVolume)
        for (const p of pieces) p.clip.attrs[ATTR.clip] = clipRecord(p)
      }
    } else if (follow) {
      // a stopped song is never lengthened or moved, only kept from reaching past the picture
      pieces = cutAtPicture(g, E, fades[1])
    }
    if (!pieces.length) continue
    if (!keepsVolume) for (const p of pieces) setDip(p, spans)
    if (forced) {
      for (const p of pieces) {
        const r = p.rec ?? { at: p.at, from: p.from, to: p.to }
        const [fin, fout] = fadeOf(p.clip)
        p.clip.attrs[ATTR.clip] = write(r.at, r.from, r.to, fin, fout, p.clip.volume ?? 1)
      }
    }
    const total = tidy(pieces.reduce((sum, p) => sum + (p.to - p.from) / p.speed, 0))
    for (const p of pieces) {
      if (follow) p.clip.attrs[ATTR.span] = write(pieces[0].at, pieces.at(-1).end, E, total)
      if (follow || forced)
        p.clip.attrs[ATTR.sound] = write(pieces[0].clip.volume ?? 1, fades[0], fades[1], seam)
      writeHolds(p.clip, holds)
    }
  }
  dropEmptied(value, emptied)
  return value
}

/* ── what other code calls ───────────────────────────────────────────────── */

/**
 * Puts a song in: from the playhead to the end of the picture (from 0 when the playhead is within START_OVER of
 * the end), repeated or cut to fit, faded, at MUSIC_LEVEL; dipped over `spoken` when it is known. Managed songs
 * crossing the new start end there with a fade and follow no more; ones starting at or after it go. Sounds the
 * person brought are not touched.
 * @returns {{ value: object, group: string | null }} `group`: null when there is no picture to put it under
 */
export function insertMusic(
  source,
  { src, fileLength, playhead = 0, kind = 'library', spoken, media } = {},
) {
  if (typeof src !== 'string' || !src) throw new TypeError('src names the song')
  if (!isNum(fileLength) || fileLength < MIN_PIECE)
    throw new RangeError('fileLength is the seconds of the song')
  if (!KINDS.includes(kind)) throw new RangeError(`kind is one of ${KINDS.join(', ')}`)
  const value = structuredClone(source)
  const E = pictureEnd(value, { media })
  if (!(E >= MIN_PIECE)) return { value, group: null }
  const S = isNum(playhead) && playhead >= 0 && playhead < E - START_OVER ? tidy(playhead) : 0
  const emptied = new Set(value.tracks.filter((t) => t.clips.some(isManagedMusic)))
  const groups = readGroups(value)
  for (const g of groups) {
    if (g.locked) {
      cutLocked(g, E)
      continue
    }
    const holds = detectHolds(g, E)
    const fadeOut = groupFades(g)[1]
    const left = []
    for (const p of g.pieces) {
      if (p.end <= S + EPS) {
        left.push(p)
        continue
      }
      holds.add('replaced')
      if (p.at >= S - EPS) removeClip(p)
      else if (endAt(p, S, fadeOut)) {
        p.clip.attrs[ATTR.clip] = clipRecord(p)
        left.push(p)
      }
    }
    for (const p of left) writeHolds(p.clip, holds)
  }

  const id = String(Math.max(0, ...groups.map((g) => Number(g.id)).filter(isNum)) + 1)
  const canon = layout(S, 0, fileLength, E, [FADE_IN, FADE_OUT], SEAM_FADE)
  const track = trackFor(value, S, canon.at(-1).at + canon.at(-1).to - canon.at(-1).from)
  const total = tidy(canon.reduce((sum, c) => sum + c.to - c.from, 0))
  const end = tidy(canon.at(-1).at + canon.at(-1).to - canon.at(-1).from)
  const speech = bridge(spoken ?? [], DIP_BRIDGE)
  for (const c of canon) {
    const clip = {
      id: mintId(value, src),
      src,
      ...(kindOf({ src }) === 'sound' ? {} : { sound: true }),
      ...(c.at ? { at: c.at } : {}),
      time: [c.from, c.to],
      volume: MUSIC_LEVEL,
      attrs: {
        [ATTR.group]: id,
        [ATTR.kind]: kind,
        [ATTR.file]: String(tidy(fileLength)),
        [ATTR.span]: write(S, end, E, total),
        [ATTR.sound]: write(MUSIC_LEVEL, FADE_IN, FADE_OUT, SEAM_FADE),
      },
    }
    setOwn(clip, c.fade, null)
    track.clips.push(clip)
    const p = piece(clip, track)
    clip.attrs[ATTR.clip] = clipRecord(p)
    setDip(p, speech)
  }
  sortTrack(track)
  dropEmptied(value, emptied)
  return { value, group: id }
}

/** Fits every following song to the picture's end again (and the dips with it); see the module's header. */
export function followMusic(value, { spoken, media } = {}) {
  return refit(value, { follow: true, spoken: spoken ?? null, force: null, media })
}

/** Dips every song that still dips while people speak (`spoken`, film seconds); see the module's header. */
export function dipMusic(value, spoken, { force, media } = {}) {
  return refit(value, { follow: false, spoken: spoken ?? [], force: force ?? null, media })
}

/** Stops one side of a song from outside: 'volume' (no more dips) or 'length' (no more following). */
export function holdMusic(source, group, side) {
  if (side !== 'length' && side !== 'volume') throw new RangeError('side is length or volume')
  const value = structuredClone(source)
  for (const g of readGroups(value)) {
    if (g.id !== group) continue
    for (const p of g.pieces) writeHolds(p.clip, new Set([...g.holds, side]))
  }
  return value
}

/**
 * The managed songs and what is still done to them. `stoppedBy`: 'length' (moved or trimmed by hand), 'replaced'
 * (a later song took over), 'volume' (level, fade or line changed by hand, or a dip taken back), 'locked'.
 */
export function musicGroups(value, { media } = {}) {
  const E = pictureEnd(value, { media })
  return readGroups(value).map((g) => {
    const holds = g.locked ? new Set(g.holds) : detectHolds(g, E)
    const stoppedBy = HOLDS.filter((h) => holds.has(h))
    if (g.locked) stoppedBy.push('locked')
    return {
      id: g.id,
      src: g.pieces[0].clip.src,
      kind: g.kind,
      follows: !g.locked && !holds.has('length') && !holds.has('replaced'),
      dips: !g.locked && !holds.has('volume'),
      stoppedBy,
      clips: g.pieces.map((p) => p.clip.id),
      start: g.pieces[0].at,
      end: Math.max(...g.pieces.map((p) => p.end)),
    }
  })
}

/**
 * Where people speak in the film now, from what was heard in each file (`heard`: a Map or object of file ->
 * [[from, to], ...] in the file's seconds), through the clips that play it: only clips that can hold speech
 * (canHoldSpeech).
 * @returns {[number, number][]} film seconds, in order, overlapping ones joined
 */
export function spokenInFilm(value, heard, { media } = {}) {
  const spansOf = (src) => (heard instanceof Map ? heard.get(src) : heard?.[src])
  const out = []
  for (const track of value.tracks) {
    for (const clip of track.clips) {
      if (!canHoldSpeech(clip, track)) continue
      const spans = spansOf(clip.src)
      const p = Array.isArray(spans) ? placed(clip, media) : null
      if (!p) continue
      for (const [a, b] of spans) {
        const lo = Math.max(a, p.from)
        const hi = Math.min(b, p.to)
        if (!(hi > lo)) continue
        const x = clip.reverse ? p.at + (p.to - hi) / p.speed : p.at + (lo - p.from) / p.speed
        const y = clip.reverse ? p.at + (p.to - lo) / p.speed : p.at + (hi - p.from) / p.speed
        out.push([tidy(x), tidy(y)])
      }
    }
  }
  return bridge(out, 0).filter(([a, b]) => b > a)
}
