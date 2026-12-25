/**
 * Transitions and filters as an AI puts them on. What they do to the film is
 * planned by the kit's own page code (`kit.plan`, bundled by
 * vendor/video-kit), so the result is what the person's click on the same tile
 * makes, and the editor shows it and takes it off as its own.
 *
 * Most transitions lay the start of the next clip over the end of the last
 * one: the next clip is cut in two, its first part goes on the track above,
 * and everything after closes up by the transition's length.
 * Pure, as film-ops.mjs is: files to write are handed back in `e.files`.
 */
import { FILTERS, TRANSITIONS, filterId } from './library.mjs'

const WHITE = 'transitions/white.html'
const FADE_SECONDS = 0.5
const LONGEST = 5
/** a transition's length is the film's, its frames rounded */
const ms = (seconds) => Math.round(seconds * 1000)
const plan = (e) => e.kit.plan ?? e.refuse('transitions and filters are not part of this build')
const ownFade = (clip) => clip.overrides?.find?.((o) => o && o.at === undefined)?.fade ?? [0, 0]

/** The timeline as the kit's planner takes it. */
function modelOf(e) {
  const rows = e.all()
  return e.value.tracks.map((track, index) => {
    const clips = rows.filter((p) => p.track === index).sort((a, b) => a.at - b.at)
    const sound = clips.length > 0 && clips.every((p) => p.kind === 'sound')
    return {
      index,
      role: sound ? 'audio' : 'video',
      ...(track.locked ? { locked: true } : {}),
      ...(track.captions ? { captions: true } : {}),
      clips: clips.map((p) => ({
        id: p.clip.id,
        startMs: ms(p.at),
        endMs: ms(p.end),
        inMs: ms(p.from),
        speed: p.speed,
        sourceMs: ms(e.media.get(p.clip.src)?.duration ?? Infinity),
        ...(p.kind === 'still' ? { still: true } : {}),
        ...(p.clip.reverse ? { reverse: true } : {}),
        ...(p.clip.attrs?.['data-link'] ? { link: p.clip.attrs['data-link'] } : {}),
      })),
    }
  })
}

function factsOf(e) {
  const facts = new Map(
    e.all().map(({ clip, kind }) => {
      const move = plan(e).cutMovesOn(clip.style).in
      const src = clip.src.split('#')[0]
      return [
        clip.id,
        {
          picture: kind !== 'sound',
          fade: ownFade(clip).map(ms),
          src,
          ...(src === WHITE ? { white: true } : {}),
          ...(move ? { moveIn: { slug: move.slug, ms: ms(move.secs) } } : {}),
        },
      ]
    }),
  )
  return (id) => facts.get(id)
}

/** The transitions on the film: `{ slug, from, to, start, seconds, ... }`, `to` the clip that goes on after it. */
export function transitionsOf(e) {
  if (!e.kit.plan) return []
  return e.kit.plan.findTransitions(modelOf(e), factsOf(e)).map((found) => ({
    found,
    slug: found.move ?? found.kind,
    from: found.a,
    to: found.rest ?? found.b,
    head: found.rest ? found.b : null,
    start: found.startMs / 1000,
    seconds: (found.endMs - found.startMs) / 1000,
  }))
}

/** The filter a clip wears: `{ slug, strength }` or null. */
export function filterOf(e, clip) {
  if (!e.kit.plan) return null
  const { clipFilter, declared, gradeOf } = e.kit.plan
  const color = clipFilter({ id: clip.id, style: clip.style })
  if (color) return { slug: color.slug, strength: color.amount }
  for (const property of ['filter', 'backdrop-filter']) {
    const worn = gradeOf(declared(clip.style ?? '', property))
    if (worn) return { slug: worn.id.replace(/^filters\//, ''), strength: worn.amount }
  }
  return null
}

const KEY = {
  on: '--of-cutout',
  way: '--of-cutout-mode',
  color: '--of-cutout-color',
  tolerance: '--of-cutout-key-tolerance',
  spill: '--of-cutout-despill',
  trim: '--of-cutout-shrink',
}
/** where a key starts (the page's switch as well): the kit's own values leave a rim of the cloth */
export const KEY_START = { tolerance: '.35', spill: '.8', trim: '.15' }
/** the kit's way of taking a background out by its color */
const BY_COLOR = '3'

/** The color taken out of a clip's picture; null: none. */
export function keyOf(e, clip) {
  if (!e.kit.plan || !clip.style) return null
  const said = (name) => e.kit.plan.declared(clip.style, name)
  if (said(KEY.on) !== '1' || said(KEY.way) !== BY_COLOR) return null
  return said(KEY.color) || '#00ff00'
}

/** Caption lines that start once the next shot is on keep to it when the film closes up or opens. */
function captionsFollow(e, cut, by) {
  if (!e.cues().length || Math.abs(by) < 0.001) return
  const round = (n) => Math.round(n * 1000) / 1000
  const moved = e
    .cues()
    .map((cue) =>
      cue.start >= cut - 0.001
        ? { ...cue, start: round(cue.start + by), end: round(cue.end + by) }
        : { ...cue },
    )
  moved.sort((a, b) => a.start - b.start)
  for (let i = 1; i < moved.length; i++) {
    // a line that ran on into the next shot gives way to that shot's first line
    const before = moved[i - 1]
    if (before.end > moved[i].start && before.start < moved[i].start - 0.1) {
      before.end = moved[i].start
    }
  }
  e.moveCues(moved)
}

export const LOOK_OPS = {
  remove_color(e, op) {
    const ids = Array.isArray(op.clips) && op.clips.length ? op.clips : [op.clip]
    const off = op.color === 'none'
    if (!off && op.color !== undefined && !/^#[0-9a-f]{6}$/i.test(op.color)) {
      e.refuse('color is like #00ff00, or none')
    }
    const tolerance = e.second(op, 'strength', { optional: true })
    if (tolerance > 1) e.refuse('strength is 0 to 1')
    const k = plan(e)
    const picked = ids.map((id) => e.open(e.find(id)))
    if (picked.some((p) => p.kind === 'sound')) e.refuse('a sound has no picture')
    const edits = picked.map(({ clip }) => {
      const fresh = !keyOf(e, clip)
      const set = off
        ? Object.fromEntries(Object.values(KEY).map((name) => [name, null]))
        : {
            [KEY.on]: '1',
            [KEY.way]: BY_COLOR,
            ...(fresh || op.color ? { [KEY.color]: op.color ?? '#00ff00' } : {}),
            ...(fresh
              ? {
                  [KEY.tolerance]: KEY_START.tolerance,
                  [KEY.spill]: KEY_START.spill,
                  [KEY.trim]: KEY_START.trim,
                }
              : {}),
            ...(tolerance === undefined ? {} : { [KEY.tolerance]: String(tolerance) }),
          }
      const style = k.withDeclarations(clip.style ?? '', set)
      return { clip: clip.id, prop: 'style', value: style || null }
    })
    e.kitOps({ op: 'props', edits })
    const named = ids.map((id) => `"${id}"`).join(', ')
    return off
      ? `the background of ${named} is shown again`
      : `took the color ${op.color ?? '#00ff00'} out of ${named}; the track below shows there`
  },

  transition(e, op) {
    const p = e.open(e.find(op.clip))
    const want = TRANSITIONS.find((t) => t.slug === op.name)
    if (!want && op.name !== 'none') {
      e.refuse(`name is none or one of ${TRANSITIONS.map((t) => t.slug).join(', ')}`)
    }
    if (p.kind === 'sound') e.refuse('a transition goes between two pictures, not sounds')
    const k = plan(e)
    const model = modelOf(e)
    const facts = factsOf(e)
    const there = transitionsOf(e).find((t) => t.to === op.clip || t.head === op.clip)
    const b = there?.to ?? op.clip
    const row = model[e.find(b).track]
    const a =
      there?.from ??
      row.clips.find((c) => Math.abs(c.endMs - ms(p.at)) <= 20 && c.id !== b)?.id ??
      null
    if (!want && !there) e.refuse(`there is no transition before "${op.clip}"`)
    if (!a) {
      e.refuse(`nothing ends where "${op.clip}" starts on its track, so there is no cut to change`)
    }
    const seconds = e.second(op, 'seconds', { optional: true })
    if (seconds !== undefined && (seconds < 0.1 || seconds > LONGEST)) {
      e.refuse(`seconds is 0.1 to ${LONGEST}`)
    }
    const length = e.frame(seconds ?? want?.move?.in.secs ?? FADE_SECONDS)
    const cut = there && there.head ? there.start : p.at
    const endBefore = e.find(b).end
    const onMain = e.find(a).track === k.mainTrackOf(model)
    const how = { ripple: onMain, linked: true, whiteSrc: WHITE }
    const done = want
      ? k.planTransition(model, facts, want.planned, { a, b }, ms(length), how)
      : k.planRemoveTransition(model, facts, there.found, how)
    if (done.error) {
      e.refuse(
        {
          locked: 'a clip it would change is locked by the person',
          short: 'the clips are too short for it',
        }[done.error] ?? `no transition can go before "${op.clip}"`,
      )
    }
    const looks = restyled(e, k, { want, there, done, a, b })
    e.kitOps(...done.ops)
    if (want?.move) {
      e.kitOps({
        op: 'keyframes',
        set: Object.fromEntries(Object.values(want.move).map((half) => [half.name, half.body])),
      })
    }
    if (looks.length) e.kitOps({ op: 'props', edits: looks })
    if (want?.slug === 'dip-white') e.files.set(WHITE, k.WHITE_PAGE)
    const rest = done.pieces?.find((piece) => piece.head === b)?.rest
    // the shot after the cut goes by its rest's name while it is cut in two, by its own when it is whole
    const shown = new Map(e.all().map((x) => [x.clip.id, x]))
    const now = shown.get(rest) ?? shown.get(b) ?? shown.get(there?.head)
    captionsFollow(e, cut, now ? now.end - endBefore : 0)
    if (!want) return `took the transition between "${a}" and "${now?.clip.id ?? b}" off`
    const made = (done.lapMs ?? ms(length)) / 1000
    return `${want.slug} of ${made.toFixed(2)}s between "${a}" and "${now?.clip.id ?? b}"${
      rest
        ? `; "${b}" is now its first ${made.toFixed(2)}s, over the cut, and "${rest}" the rest`
        : ''
    }${now && now.end < endBefore - 0.001 ? `; what follows starts ${made.toFixed(2)}s earlier, caption lines too` : ''}`
  },

  filter(e, op) {
    const want = FILTERS.find((f) => f.slug === op.name)
    if (!want && op.name !== 'none') {
      e.refuse(`name is none or one of ${FILTERS.map((f) => f.slug).join(', ')}`)
    }
    const strength = e.second(op, 'strength', { optional: true }) ?? 1
    if (strength > 1) e.refuse('strength is 0 to 1')
    const ids = Array.isArray(op.clips) && op.clips.length ? op.clips : null
    const picked = ids
      ? ids.map((id) => e.open(e.find(id)))
      : e.all().filter((p) => p.kind === 'video' || p.kind === 'still')
    if (!picked.length || picked.some((p) => p.kind === 'sound')) {
      e.refuse('a filter goes on pictures; name the clips')
    }
    // a shot cut for a transition is one shot: both its parts take the filter
    const whole = new Set(picked.map((p) => p.clip.id))
    for (const t of transitionsOf(e)) {
      if (t.head && (whole.has(t.head) || whole.has(t.to))) whole.add(t.head).add(t.to)
    }
    const k = plan(e)
    const grade = want && { id: filterId(want.slug), title: want.name.en, grade: want.grade }
    const edits = []
    const clips = [...whole].map((id) => e.open(e.find(id)))
    const color = clips.filter((p) => p.kind === 'video')
    if (color.length) {
      const written = k.filterWrite(
        color.map(({ clip }) => ({ id: clip.id, style: clip.style })),
        e.readText,
        grade,
        strength,
        e.kit.standardColors,
      )
      for (const file of written.files) e.files.set(file.path, file.text)
      for (const { id, style } of written.styles) {
        edits.push({ clip: id, prop: 'style', value: style || null })
      }
    }
    for (const { clip } of clips.filter((p) => p.kind !== 'video')) {
      const look = grade && k.gradeFilter(grade.id, grade.grade, strength)
      const worn = k.declared(clip.style ?? '', 'filter')
      const style = k.withDeclarations(clip.style ?? '', { filter: k.withGrade(worn, look) })
      edits.push({ clip: clip.id, prop: 'style', value: style || null })
    }
    e.kitOps({ op: 'props', edits })
    const named = clips.map((p) => `"${p.clip.id}"`).join(', ')
    return want ? `filter ${want.slug} at ${strength} on ${named}` : `took the filter off ${named}`
  },
}

/**
 * The clips' ways in and out when a transition comes or goes, as the kit's
 * page writes them in the same step: the first part of a cut shot keeps its way
 * in, the rest its ways out, and a move's two halves are as long as the overlap.
 */
function restyled(e, k, { want, there, done, a, b }) {
  const edits = []
  const styleOf = (id) => e.find(id).clip.style ?? ''
  const put = (clip, value, was) => {
    if (value !== was) edits.push({ clip, prop: 'style', value: value || null })
  }
  const seconds = (done.lapMs ?? 0) / 1000
  const half = (style, edge, move) =>
    k.withCutMove(
      style,
      edge,
      move && seconds > 0 ? { name: move.name, secs: seconds, ease: move.ease } : null,
    )
  if (!want) {
    put(a, half(styleOf(a), 'out', null), styleOf(a))
    const { head, to } = there
    const whole = head ? k.joinedStyle(styleOf(head), styleOf(to)) : half(styleOf(to), 'in', null)
    put(head ?? to, whole, styleOf(head ?? to))
    return edits
  }
  const pieces = done.pieces ?? []
  for (const { head, rest } of pieces) {
    edits.push({ clip: rest, prop: 'style', value: k.restStyle(styleOf(head)) || null })
  }
  const out = done.replaced?.a ?? a
  // a transition taken off in the same step leaves its first part's name on the whole shot
  const into = done.replaced?.b ?? b
  put(out, half(styleOf(out), 'out', want.move?.out), styleOf(out))
  const cut = pieces.some((piece) => piece.head === into)
  const inner = cut ? k.headStyle(styleOf(into)) : styleOf(into)
  put(into, half(inner, 'in', want.move?.in), styleOf(into))
  for (const { head } of pieces) {
    if (head !== into) put(head, k.headStyle(styleOf(head)), styleOf(head))
  }
  return edits
}
