/**
 * Titles as an AI puts them on: words over the picture, in a look and with
 * motions of the app's list (titles.mjs). A title is the same clip the person's
 * click on a look makes, so the editor's panel changes every part of it. How
 * the words, a look and a motion are kept on it is the kit's (`kit.plan`).
 * Pure, as film-ops.mjs is: the page the clip shows is copied into the project
 * by film-edit.mjs.
 */
import { TITLE_LOOKS, TITLE_MOTIONS, motionVars } from './titles.mjs'

/** the title page in the kit's library, and where a project keeps it */
export const TITLE_ITEM = 'openfilm/text/text'
export const TITLE_PAGE = 'saved/openfilm/text-text/text.html'
const LAST = 5
/** what the panel lets the person change on it, as the kit's own title says it */
const PROPS = JSON.stringify([
  { name: 'Text', type: 'text', at: '.t' },
  { name: 'Color', type: 'var', var: '--color' },
  { name: 'Size', type: 'var', var: '--size' },
  { name: 'Font', type: 'var', var: '--font' },
  { name: 'Length', type: 'var', var: '--clip-length' },
])

/** the height of the letters, as a part of the picture's shorter side */
export const TITLE_SIZES = { small: 0.06, medium: 0.09, large: 0.14 }
/** where the middle of the words is, from the top of the picture */
export const TITLE_PLACES = { top: 0.16, center: 0.5, bottom: 0.8 }
/** what the page keeps around the words, in their size: above and below together, and at both sides */
const ROOM = { tall: 0.46, wide: 0.5 }
const LINE = 1.15
const WIDEST = 0.94

const plan = (e) =>
  e.kit.plan?.withWords ? e.kit.plan : e.refuse('titles are not part of this build')
export const isTitle = (clip) => clip.src.split('#')[0] === TITLE_PAGE

const em = (length) => (length?.endsWith('em') ? Number.parseFloat(length) || 0 : 0)
/** how wide a line is at most, in the size of its letters */
const wide = (line, spacing) =>
  [...line].reduce(
    (sum, c) => sum + spacing + (c === ' ' ? 0.35 : c.codePointAt(0) >= 0x1100 ? 1 : 0.64),
    0,
  )

/** The box that holds the words with letters `size` pixels tall, its middle at (x, y). */
function boxOf(words, vars, size, { x, y }, stage) {
  const [padY, padX = padY] = (vars['--box-pad'] ?? '0').split(/\s+/).map(em)
  const lines = words.split('\n')
  const across =
    Math.max(...lines.map((line) => wide(line, em(vars['--spacing'])))) + 2 * padX + ROOM.wide
  const down = LINE * lines.length + 2 * padY + ROOM.tall
  const letters = Math.min(size, (stage.w * WIDEST) / across, (stage.h * WIDEST) / down)
  const w = Math.ceil(letters * across)
  const h = Math.ceil(letters * down)
  const within = (middle, length, all) =>
    Math.round(Math.min(Math.max(middle - length / 2, 0), all - length))
  return {
    box: { x: within(x, w, stage.w), y: within(y, h, stage.h), w, h },
    share: `${Math.round((letters / h) * 1000) / 10}vh`,
  }
}

const oneOf = (e, what, name, list) =>
  list.find((item) => item.slug === name) ??
  e.refuse(
    `there is no ${what} "${name}"; it is one of ${list.map((i) => i.slug).join(', ')}, none`,
  )

/** The overrides with what `op` says of the look and the motions. */
function dressed(e, overrides, op) {
  const { withLook, withMotion } = plan(e)
  let list = overrides
  if (op.look !== undefined) {
    list = withLook(list, op.look === 'none' ? {} : oneOf(e, 'look', op.look, TITLE_LOOKS).vars)
  }
  for (const [slot, motions] of Object.entries(TITLE_MOTIONS)) {
    if (op[slot] === undefined) continue
    const picked = op[slot] === 'none' ? null : oneOf(e, `motion "${slot}"`, op[slot], motions)
    list = withMotion(list, slot, picked ? motionVars(slot, picked) : {})
  }
  return list
}

const choice = (e, op, key, choices) =>
  op[key] === undefined
    ? undefined
    : (choices[op[key]] ?? e.refuse(`${key} is one of ${Object.keys(choices).join(', ')}`))

const wordsOf = (e, text) =>
  typeof text === 'string' && text.trim() ? text.trim() : e.refuse('a title needs text')

/** A title's words and what it wears, as the table says them; null for another clip. */
export function titleOf(e, clip) {
  if (!isTitle(clip) || !e.kit.plan?.textWords) return null
  const { currentOf, textVars, textWords, LOOK_VARS, MOTION_VARS } = e.kit.plan
  const vars = textVars(clip.overrides)
  const look = currentOf(vars, TITLE_LOOKS, LOOK_VARS)
  const motions = Object.entries(TITLE_MOTIONS).flatMap(([slot, list]) => {
    const on = currentOf(
      vars,
      list.map((m) => ({ ...m, vars: motionVars(slot, m) })),
      MOTION_VARS[slot],
    )
    return on ? [`${slot} ${on.slug}`] : []
  })
  return [
    `title "${(textWords(clip.overrides) ?? '').replace(/\n/g, '\\n')}"`,
    look && `look ${look.slug}`,
    ...motions,
  ].filter(Boolean)
}

/** A title's way out ends with its clip: said again where a cut or a new length moved that end. */
export function keepTitleEnds(value) {
  for (const track of value.tracks) {
    for (const clip of track.clips.filter(isTitle)) {
      const style = clip.overrides?.find?.((o) => o?.at === ':root')?.style
      if (style?.['--clip-length'] && clip.time) style['--clip-length'] = `${clip.time[1]}s`
    }
  }
}

export const TITLE_OPS = {
  add_title(e, op) {
    const { withVars, withWords, textVars } = plan(e)
    const words = wordsOf(e, op.text)
    const start = e.frame(e.second(op, 'start'))
    const end = e.frame(e.second(op, 'end', { optional: true }) ?? start + LAST)
    if (!(end > start)) e.refuse('end must be after start')
    const stage = { w: 1920, h: 1080, ...e.value.stage }
    const size = choice(e, op, 'size', TITLE_SIZES) ?? TITLE_SIZES.medium
    const place = choice(e, op, 'place', TITLE_PLACES) ?? TITLE_PLACES.center
    const length = e.tidy(end - start)
    let overrides = dressed(e, [], { look: 'plain', ...op })
    const { box, share } = boxOf(
      words,
      textVars(overrides),
      size * Math.min(stage.w, stage.h),
      { x: stage.w / 2, y: stage.h * place },
      stage,
    )
    overrides = withVars(overrides, { '--size': share, '--clip-length': `${length}s` })
    overrides = withWords(overrides, words)
    const rows = e.all()
    const own = e.value.tracks.findIndex((track, t) => {
      const clips = rows.filter((p) => p.track === t)
      return (
        !track.locked &&
        !track.hidden &&
        clips.length > 0 &&
        clips.every((p) => isTitle(p.clip) && !(p.at < end && p.end > start))
      )
    })
    const top = e.value.tracks.findIndex((track) => !track.captions)
    const before = new Set(rows.map((p) => p.clip.id))
    e.kitOps({
      op: 'insert',
      clip: {
        src: TITLE_PAGE,
        time: [0, length],
        size: { w: box.w, h: box.h },
        box,
        overrides,
        attrs: { 'data-props': PROPS },
      },
      at: start,
      ...(own >= 0 ? { track: own } : { newTrack: top < 0 ? e.value.tracks.length : top }),
    })
    const made = e.all().find((p) => !before.has(p.clip.id))
    return `put the title in as "${made?.clip.id}" from ${start} to ${end} s`
  },

  edit_title(e, op) {
    const { withVars, withWords, textVars, textWords } = plan(e)
    const { clip } = e.open(e.find(op.clip))
    if (!isTitle(clip)) e.refuse(`"${op.clip}" is not a title`)
    const size = choice(e, op, 'size', TITLE_SIZES)
    const place = choice(e, op, 'place', TITLE_PLACES)
    const asked = ['text', 'look', 'in', 'loop', 'out', 'size', 'place']
    if (!asked.some((key) => op[key] !== undefined)) e.refuse('nothing to change')
    let overrides = dressed(e, clip.overrides ?? [], op)
    const words = op.text === undefined ? textWords(overrides) : wordsOf(e, op.text)
    if (op.text !== undefined) overrides = withWords(overrides, words)
    // a box the person has not placed is the whole picture: left as it is
    if (clip.box && words && (size ?? place ?? op.text ?? op.look) !== undefined) {
      const stage = { w: 1920, h: 1080, ...e.value.stage }
      const { box: was } = clip
      const vars = textVars(overrides)
      const now = ((Number.parseFloat(textVars(clip.overrides)['--size']) || 62) / 100) * was.h
      const { box, share } = boxOf(
        words,
        vars,
        size ? size * Math.min(stage.w, stage.h) : now,
        { x: was.x + was.w / 2, y: place ? stage.h * place : was.y + was.h / 2 },
        stage,
      )
      clip.box = { ...was, ...box }
      clip.size = { w: box.w, h: box.h }
      overrides = withVars(overrides, { '--size': share })
    }
    clip.overrides = overrides
    return `changed the title "${op.clip}"`
  },
}
