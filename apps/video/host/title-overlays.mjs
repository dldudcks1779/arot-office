/**
 * Titles in an export, laid over the footage as the captions are: as pictures
 * with alpha, drawn by the film's page with everything else hidden. A title
 * that stands still is one picture; while it comes in, goes out or moves, it is
 * a strip of them, one for each frame. So the footage under a title is read
 * from its file, and not drawn frame by frame.
 * Pure: the drawing is fast-export.mjs's.
 */
import { isTitle } from './film-titles.mjs'

/** a frame at the edge of a motion counts as moving, however its second was rounded */
const EPS = 1e-6
const seconds = (value) => Number.parseFloat(value) || 0
/** what only the picture under it can show: such a title is drawn with the footage */
const NEEDS_FOOTAGE = /mix-blend-mode|backdrop-filter|--(of|fx)-/

/** The frames a title is on at, [a, b), as the film's page has them: on from `at`, off at `end`. */
const framesOn = ({ at, end }, fps) => [
  Math.max(0, Math.ceil(at * fps - 1e-6)),
  Math.max(0, Math.ceil(end * fps - 1e-6)),
]

/** Whether the title is another picture at film second `t` than a frame before. */
function movesAt(clip, layer, t) {
  // a fade, keyframes or a style of its own: not looked into, so drawn for each frame
  if (clip.style || clip.overrides?.some((o) => o && o.at === undefined)) return true
  const vars = clip.overrides?.find((o) => o?.at === ':root')?.style ?? {}
  const on = (slot) => Boolean(vars[`--${slot}`]) && vars[`--${slot}`] !== 'none'
  if (on('loop')) return true
  // the page's own time, which its motions go by
  const own = (clip.time?.[0] ?? 0) + (t - layer.at) * (clip.speed > 0 ? clip.speed : 1)
  if (on('in') && own <= seconds(vars['--in-time'] ?? '0.5') + EPS) return true
  const leaves = seconds(vars['--clip-length'] ?? '3600') - seconds(vars['--out-time'] ?? '0.4')
  return on('out') && own >= leaves - EPS
}

/**
 * Takes the titles out of `layers` (the kit's reading of the film) and puts
 * them beside its captions: each a cue for as long as its picture is the same.
 * Returns the ids of those titles, and whether a frame has one that moves.
 */
export function liftTitles(layers, value, fps) {
  const clips = new Map(value.tracks.flatMap((track) => track.clips.map((c) => [c.id, c])))
  const titles = layers.layers.filter(({ id }) => {
    const clip = clips.get(id)
    return clip && isTitle(clip) && !clip.reverse && !NEEDS_FOOTAGE.test(clip.style ?? '')
  })
  const moving = new Set()
  // the kit names a picture by its track and the number of the cue: one list for a track
  const rows = new Map()
  for (const layer of titles) {
    const clip = clips.get(layer.id)
    const cues = rows.get(layer.track) ?? rows.set(layer.track, []).get(layer.track)
    const [a, b] = framesOn(layer, fps)
    let still = null
    for (let f = a; f < b; f++) {
      const moves = movesAt(clip, layer, f / fps)
      if (moves) moving.add(f)
      // between two frames, so that no rounding puts a frame on the wrong side
      const end = (f + 0.5) / fps
      if (!moves && still) still.end = end
      else cues.push((still = { start: (f - 0.5) / fps, end }))
      if (moves) still = null
    }
  }
  for (const [track, cues] of rows) layers.captions.tracks.push({ track, cues })
  layers.layers = layers.layers.filter((layer) => !titles.includes(layer))
  return { ids: titles.map((layer) => layer.id), moving: (frame) => moving.has(frame) }
}

/**
 * A part's pictures over the footage: those that stand still as they are, and
 * each stretch of moving ones, frame after frame, as one strip. `a`: the part's
 * first frame, which the kit counts its runs from.
 */
export function stripsOf(overlays, a, moving) {
  const still = []
  const frames = []
  for (const over of overlays) {
    if (!moving(over.at)) still.push(over)
    else for (const [from, to] of over.runs) for (let f = from; f < to; f++) frames.push(f)
  }
  const strips = []
  for (const f of frames.sort((x, y) => x - y)) {
    const last = strips.at(-1)
    if (last && last.runs[0][1] === f) last.runs[0][1] = f + 1
    else strips.push({ key: `strip ${a + f}`, at: a + f, runs: [[f, f + 1]] })
  }
  return { overlays: [...still, ...strips], strips }
}
