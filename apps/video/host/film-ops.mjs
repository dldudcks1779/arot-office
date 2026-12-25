/**
 * The edits an AI asks for, worked out on a film's value and its caption
 * lines. Times are seconds of the film unless a key says `source_`. A list is
 * all or nothing: the caller writes only a list in which every op was done.
 *
 * The small changes (split, move, set ...) are the kit's own `applyOps`, the
 * same the person's hand makes, so fades, keyframes and volume lines are cut
 * as they are there. This file only says which of them an op comes to.
 * Pure: no file, no clock. The kit's functions come in as `kit`.
 */

import { LOOK_OPS, filterOf, keyOf, transitionsOf } from './film-looks.mjs'
import { TITLE_OPS, isTitle, keepTitleEnds, titleOf } from './film-titles.mjs'
import { SOUND_OPS, songOf, soundsTable } from './film-sounds.mjs'

export class OpRefused extends Error {}
const refuse = (why) => {
  throw new OpRefused(why)
}

/**
 * Two times this close are one: what writing in thousandths leaves between the
 * ends of two pieces, also of a slowed clip, and less than half a frame.
 */
const EPS = 0.004
/** seconds as a film writes them, in thousandths: a cut is where its pieces will say they end */
const tidy = (n) => Math.round(n * 1000) / 1000
const isNum = (n) => typeof n === 'number' && Number.isFinite(n)

/**
 * @param {object} film `value` (changed in place), `cues` (the caption lines, each with its `label`; null: no caption
 *   track), `media` (Map of file -> { duration, w, h, audio }), `fps`, `readText` (a file of the project as text, or null),
 *   `taken` (Map of the app's sounds taken into the project: library id -> the project's file, null when it could not
 *   be had; film-sounds.mjs), `playhead` (film seconds, if known)
 * @param {object[]} ops
 * @param {{ applyOps: Function, clipKind: Function, plan?: object, standardColors?: object, layMusic?: Function }} kit
 *   `layMusic(value, { src, at, kind, fileLength })`: a song laid and fitted by the app (music-fit.mjs `lay`)
 * @returns {{ ok: boolean, results: { op: string, ok: boolean, text: string }[], cuesChanged: boolean, linesEdited: boolean, files: Map<string, string> }}
 *   `cuesChanged`: the caption lines are not as they were; `linesEdited`: by an op on the lines themselves, not only
 *   because they went along with the clips.
 *   `files`: what the changed film names and the project may not have yet
 */
export function applyFilmOps(film, ops, kit) {
  const results = []
  const work = createEditor(film, kit)
  for (const op of ops) {
    const name = String(op?.op ?? '')
    try {
      const run = Object.hasOwn(OPS, name) ? OPS[name] : refuse(`there is no op "${name}"`)
      results.push({ op: name, ok: true, text: run(work, op) })
    } catch (error) {
      // a rule of the kit (a clip that is gone, a file it cannot play) is a refusal too
      if (!(error instanceof OpRefused) && error?.name !== 'Error') throw error
      results.push({ op: name, ok: false, text: error.message })
      break
    }
  }
  if (results.every((r) => r.ok)) {
    const clash = work.overlap()
    if (clash) results.push({ op: 'check', ok: false, text: clash })
    keepTitleEnds(film.value)
  }
  return {
    ok: results.every((r) => r.ok),
    results,
    cuesChanged: work.cuesChanged(),
    linesEdited: work.linesEdited(),
    files: work.files,
  }
}

function createEditor(film, kit) {
  const { value, media, fps } = film
  let touched = false
  let edited = false
  const frame = (t) => tidy(Math.round(t * fps) / fps)
  const kindOf = (clip) => kit.clipKind(clip.src)

  /** every clip with where it is: on the film [at, end), in its source [from, to) */
  const placed = (clip, track) => {
    const speed = clip.speed > 0 && kindOf(clip) !== 'still' ? clip.speed : 1
    const from = clip.time?.[0] ?? 0
    const to = clip.time?.[1] ?? media.get(clip.src)?.duration
    if (!isNum(to)) refuse(`the length of "${clip.id}" is not known`)
    const at = clip.at ?? 0
    return {
      clip,
      track,
      kind: kindOf(clip),
      at,
      end: tidy(at + (to - from) / speed),
      from,
      to,
      speed,
    }
  }
  const all = () => value.tracks.flatMap((track, t) => track.clips.map((clip) => placed(clip, t)))
  const find = (id) =>
    all().find((p) => p.clip.id === id) ?? refuse(`there is no clip "${id}"; read the video again`)
  const open = (p) => {
    if (value.tracks[p.track].locked) refuse(`track ${p.track + 1} is locked by the person`)
    return p
  }
  const kitOps = (...ops) => kit.applyOps(value, ops)
  const second = (op, key, { min = 0, optional = false } = {}) => {
    const n = op[key]
    if (n === undefined || n === null) return optional ? undefined : refuse(`${key} is missing`)
    if (!isNum(n) || n < min) refuse(`${key} must be a number of at least ${min}`)
    return n
  }

  /** cuts a clip at film second `t`; nothing when `t` is not inside it */
  const splitAt = (p, t) => {
    if (t <= p.at + EPS || t >= p.end - EPS) return null
    if (p.clip.reverse) refuse(`"${p.clip.id}" plays backwards and cannot be split here`)
    const middle = tidy(p.from + (t - p.at) * p.speed)
    const before = new Set(value.tracks.flatMap((track) => track.clips.map((c) => c.id)))
    kitOps({
      op: 'split',
      clip: p.clip.id,
      at: t,
      time: [p.from, middle],
      restTime: [middle, p.to],
    })
    return value.tracks[p.track].clips.find((c) => !before.has(c.id))?.id ?? null
  }

  const overlap = () => {
    for (const [t, track] of value.tracks.entries()) {
      const row = track.clips.map((clip) => placed(clip, t)).sort((a, b) => a.at - b.at)
      for (let i = 1; i < row.length; i++) {
        if (row[i].at < row[i - 1].end - 0.5 / fps) {
          return `"${row[i - 1].clip.id}" and "${row[i].clip.id}" would overlap on track ${t + 1}; use another track or another time`
        }
      }
    }
    return null
  }

  return {
    value,
    media,
    kit,
    refuse,
    files: new Map(),
    readText: film.readText ?? (() => null),
    taken: (id) => film.taken?.get(id) ?? null,
    playhead: Number.isFinite(film.playhead) ? film.playhead : null,
    frame,
    tidy,
    all,
    find,
    open,
    kitOps,
    second,
    splitAt,
    overlap,
    cues: () => film.cues ?? [],
    setCues: (cues) => {
      film.cues = cues.sort((a, b) => a.start - b.start)
      touched = true
      edited = true
    },
    /** the lines go along with the clips */
    moveCues: (cues) => {
      film.cues = cues.sort((a, b) => a.start - b.start)
      touched = true
    },
    cuesChanged: () => touched,
    linesEdited: () => edited,
    end: () => Math.max(0, ...all().map((p) => p.end)),
  }
}

/** Where a caption line goes when [from, to) is cut out of the film; null: it goes too. */
function cueWithout(cue, from, to) {
  const shift = (t) => (t <= from ? t : t >= to ? t - (to - from) : from)
  const start = tidy(shift(cue.start))
  const end = tidy(shift(cue.end))
  return end - start > 0.05 ? { ...cue, start, end } : null
}

const s = (n) => `${tidy(n).toFixed(2)}s`

/** Each op: its work, and what it says it did. */
export const OPS = {
  split(e, op) {
    const p = e.open(e.find(op.clip))
    const t = e.frame(e.second(op, 'at'))
    const id =
      e.splitAt(p, t) ?? refuse(`${s(t)} is not inside "${op.clip}" (${s(p.at)} to ${s(p.end)})`)
    return `split "${op.clip}" at ${s(t)}; the later part is "${id}"`
  },

  cut_range(e, op) {
    const from = e.frame(e.second(op, 'from'))
    const to = e.frame(Math.min(e.second(op, 'to'), e.end()))
    if (!(to > from)) refuse('to must be after from, inside the video')
    const locked = e.value.tracks.findIndex((t) => t.locked && t.clips.length)
    if (locked >= 0)
      refuse(`track ${locked + 1} is locked by the person, so the whole video cannot close up`)
    // the earlier part of a clip keeps its id; the later part is remembered by it
    const later = new Map()
    for (const t of [to, from]) {
      for (const p of e.all()) {
        const id = e.splitAt(p, t)
        if (id && t === to) later.set(p.clip.id, id)
      }
    }
    let gone = 0
    for (const p of e.all()) {
      if (p.at >= from - EPS && p.end <= to + EPS) {
        e.kitOps({ op: 'remove', clip: p.clip.id })
        gone++
      }
    }
    const renamed = []
    for (const [id, rest] of later) {
      // only the later part is left: it takes the id, so the next op still finds the clip
      const left = e.all().find((p) => p.clip.id === rest)
      const moves = Object.keys(e.value.keyframes ?? {}).some((name) =>
        name.startsWith(`${rest}--`),
      )
      if (left && !moves && !e.all().some((p) => p.clip.id === id)) left.clip.id = id
      else if (left) renamed.push(`what follows in "${id}" is now "${rest}"`)
    }
    for (const p of e.all()) {
      if (p.at >= to - EPS) e.kitOps({ op: 'move', clip: p.clip.id, at: tidy(p.at - (to - from)) })
    }
    if (e.cues().length) e.moveCues(e.cues().flatMap((c) => cueWithout(c, from, to) ?? []))
    return `cut ${s(from)} to ${s(to)} out of every track and closed the gap (${gone} pieces)${renamed.length ? `; ${renamed.join(', ')}` : ''}`
  },

  remove(e, op) {
    const p = e.open(e.find(op.clip))
    e.kitOps({ op: 'remove', clip: op.clip })
    return `removed "${op.clip}"; ${s(p.at)} to ${s(p.end)} on track ${p.track + 1} is empty now`
  },

  move(e, op) {
    const p = e.open(e.find(op.clip))
    const at = e.frame(e.second(op, 'at'))
    const track = op.track === undefined ? p.track : trackIndex(e, op.track)
    e.kitOps({ op: 'move', clip: op.clip, at, track })
    return `moved "${op.clip}" to ${s(at)} on track ${track + 1}`
  },

  order(e, op) {
    const ids = Array.isArray(op.clips) ? op.clips : []
    if (ids.length < 2 || new Set(ids).size !== ids.length)
      refuse('clips must name two or more different clips')
    const picked = ids.map((id) => e.open(e.find(id)))
    if (picked.some((p) => p.track !== picked[0].track)) refuse('the clips must be on one track')
    const first = Math.min(...picked.map((p) => p.at))
    const cues = e.cues()
    const moved = new Map()
    let at = first
    for (const p of picked) {
      for (const cue of cues) {
        if (cue.start >= p.at - EPS && cue.start < p.end - EPS) {
          moved.set(cue, {
            ...cue,
            start: tidy(cue.start + at - p.at),
            end: tidy(cue.end + at - p.at),
          })
        }
      }
      e.kitOps({ op: 'move', clip: p.clip.id, at: tidy(at) })
      at = tidy(at + p.end - p.at)
    }
    if (moved.size) e.moveCues(cues.map((cue) => moved.get(cue) ?? cue))
    return `put ${ids.map((id) => `"${id}"`).join(', ')} one after another from ${s(first)}; caption lines went with them`
  },

  insert(e, op) {
    const file = String(op.file ?? '')
    const facts =
      e.media.get(file) ?? refuse(`"${file}" is not in the project; use a file from the media list`)
    const kind = facts.kind
    const from = e.second(op, 'source_from', { optional: true }) ?? 0
    const to =
      e.second(op, 'source_to', { optional: true }) ??
      (kind === 'still' ? from + 4 : facts.duration)
    if (!(to > from) || (kind !== 'still' && to > facts.duration + 0.05)) {
      refuse(`source_from and source_to must lie inside the file (0 to ${s(facts.duration ?? 0)})`)
    }
    const track = op.track === undefined ? null : trackIndex(e, op.track)
    const row = e.all().filter((p) => (track === null ? p.kind === kind : p.track === track))
    const at = e.frame(
      e.second(op, 'at', { optional: true }) ?? Math.max(0, ...row.map((p) => p.end)),
    )
    const end = at + (to - from)
    const free = (t) => !e.all().some((p) => p.track === t && p.at < end - EPS && p.end > at + EPS)
    const like = [...new Set(row.map((p) => p.track))].find(
      (t) => free(t) && !e.value.tracks[t].locked,
    )
    const place =
      track !== null
        ? { track }
        : like !== undefined
          ? { track: like }
          : { newTrack: kind === 'sound' ? e.value.tracks.length : firstPicture(e) }
    const before = new Set(e.all().map((p) => p.clip.id))
    e.kitOps({ op: 'insert', clip: { src: file, time: [from, tidy(to)] }, at, ...place })
    const made = e.all().find((p) => !before.has(p.clip.id))
    return `put ${file} in as "${made?.clip.id}" at ${s(at)} on track ${(made?.track ?? 0) + 1}`
  },

  set(e, op) {
    const p = e.open(e.find(op.clip))
    const said = []
    const source = [
      e.second(op, 'source_from', { optional: true }),
      e.second(op, 'source_to', { optional: true }),
    ]
    if (source.some((n) => n !== undefined)) {
      const [from, to] = [source[0] ?? p.from, source[1] ?? p.to]
      const length = e.media.get(p.clip.src)?.duration
      if (!(to > from) || (p.kind !== 'still' && to > length + 0.05)) {
        refuse(`the part of the file must lie inside it (0 to ${s(length ?? to)})`)
      }
      e.kitOps({ op: 'set', clip: op.clip, field: 'time', value: [from, to] })
      said.push(`plays ${s(from)} to ${s(to)} of its file`)
    }
    if (op.speed !== undefined) {
      if (!isNum(op.speed) || op.speed < 0.1 || op.speed > 100 || p.kind === 'still')
        refuse('speed is 0.1 to 100, for video and sound')
      e.kitOps({
        op: 'set',
        clip: op.clip,
        field: 'speed',
        value: op.speed === 1 ? null : op.speed,
      })
      said.push(`speed ${op.speed}`)
    }
    if (op.volume !== undefined) {
      if (!isNum(op.volume) || op.volume < 0 || op.volume > 4)
        refuse('volume is 0 (silent) to 4, 1 as recorded')
      e.kitOps({
        op: 'set',
        clip: op.clip,
        field: 'volume',
        value: op.volume === 1 ? null : op.volume,
      })
      said.push(`volume ${op.volume}`)
    }
    if (op.fade_in !== undefined || op.fade_out !== undefined) {
      const own = p.clip.overrides?.find?.((o) => o && o.at === undefined)?.fade ?? [0, 0]
      const fade = [
        e.second(op, 'fade_in', { optional: true }) ?? own[0],
        e.second(op, 'fade_out', { optional: true }) ?? own[1],
      ]
      e.kitOps({ op: 'props', edits: [{ clip: op.clip, prop: 'fade', value: fade }] })
      said.push(`fades in ${s(fade[0])}, out ${s(fade[1])}`)
    }
    return said.length ? `"${op.clip}": ${said.join(', ')}` : refuse('nothing to set')
  },

  set_captions(e, op) {
    if (!Array.isArray(op.lines)) refuse('lines is missing')
    e.setCues(op.lines.map((line, i) => newCue(e, line, `c${i + 1}`)))
    return `${op.lines.length} caption lines`
  },

  add_caption(e, op) {
    const used = new Set(e.cues().map((c) => c.label))
    let n = used.size + 1
    while (used.has(`c${n}`)) n++
    e.setCues([...e.cues(), newCue(e, op, `c${n}`)])
    return `added caption c${n}`
  },

  edit_caption(e, op) {
    const cue =
      e.cues().find((c) => c.label === op.caption) ?? refuse(`there is no caption "${op.caption}"`)
    const next = newCue(e, { start: cue.start, end: cue.end, text: cue.text, ...op }, cue.label)
    e.setCues(e.cues().map((c) => (c === cue ? { ...cue, ...next } : c)))
    return `changed caption ${op.caption}`
  },

  remove_caption(e, op) {
    const left = e.cues().filter((c) => c.label !== op.caption)
    if (left.length === e.cues().length) refuse(`there is no caption "${op.caption}"`)
    e.setCues(left)
    return `removed caption ${op.caption}`
  },

  ...LOOK_OPS,
  ...TITLE_OPS,
  ...SOUND_OPS,

  set_frame(e, op) {
    const size = [op.width, op.height]
    if (size.some((n) => !Number.isInteger(n) || n < 64 || n > 8192 || n % 2))
      refuse('width and height are even whole pixels, 64 to 8192')
    e.kitOps({ op: 'stage', w: op.width, h: op.height })
    return `the picture is ${op.width} x ${op.height}`
  },
}

/** A track as the read table numbers them, from 1. */
function trackIndex(e, n) {
  if (!Number.isInteger(n) || !e.value.tracks[n - 1]) refuse(`there is no track ${n}`)
  const track = e.value.tracks[n - 1]
  if (track.captions) refuse(`track ${n} holds the captions`)
  if (track.locked) refuse(`track ${n} is locked by the person`)
  return n - 1
}

/** Where a new picture track goes: over the pictures, under the captions. */
function firstPicture(e) {
  const at = e.value.tracks.findIndex((track) => !track.captions)
  return at < 0 ? e.value.tracks.length : at
}

function newCue(e, line, label) {
  const start = e.second(line ?? {}, 'start')
  const end = e.second(line ?? {}, 'end')
  const text = typeof line.text === 'string' ? line.text.trim() : ''
  if (!(end > start)) refuse(`caption end must be after its start (${start} to ${end})`)
  if (!text) refuse('a caption line needs text')
  return { id: '', settings: '', label, start: tidy(start), end: tidy(end), text }
}

/** The film as a model reads it. `seen`: what the person has picked, and where the playhead is. */
export function filmTable(film, kit, { name = '', seen = null } = {}) {
  const e = createEditor(film, kit)
  const clips = e.all()
  const { w = 1920, h = 1080 } = film.value.stage ?? {}
  const n = (x) => String(tidy(Math.round(x * 1000) / 1000))
  const transitions = transitionsOf(e)
  const out = [
    `Video: ${name} | ${n(e.end())} s | ${w}x${h} | ${film.fps} fps`,
    '',
    'Clips (id | track | kind | file | film from-to s | file part s | notes), top track first:',
  ]
  for (const [t, track] of film.value.tracks.entries()) {
    if (track.captions) {
      out.push(`- track ${t + 1}: captions`)
      continue
    }
    const flags = ['locked', 'hidden', 'muted'].filter((f) => track[f])
    if (flags.length) out.push(`- track ${t + 1} is ${flags.join(', ')}`)
    for (const p of clips.filter((c) => c.track === t).sort((a, b) => a.at - b.at)) {
      const { clip } = p
      const fade = clip.overrides?.find?.((o) => o && o.at === undefined)?.fade
      const worn = filterOf(e, clip)
      const title = titleOf(e, clip)
      const key = keyOf(e, clip)
      const song = songOf(film.value, clip)
      const notes = [
        ...(title ?? []),
        song,
        p.speed !== 1 && `speed ${p.speed}`,
        clip.reverse && 'backwards',
        clip.volume !== undefined && `volume ${clip.volume}`,
        clip.muted && 'muted',
        clip.disabled && 'turned off',
        fade && `fade in ${fade[0]} out ${fade[1]}`,
        ...transitions.flatMap((x) => [
          x.to === clip.id && `transition ${x.slug} ${n(x.seconds)} s from "${x.from}"`,
          x.head === clip.id && `the first part of "${x.to}", over the cut`,
        ]),
        worn && `filter ${worn.slug}${worn.strength === 1 ? '' : ` at ${worn.strength}`}`,
        key && `color ${key} taken out`,
        clip.style && !worn && !key && 'has its own look',
      ].filter(Boolean)
      out.push(
        `${clip.id} | ${t + 1} | ${title ? 'title | -' : `${p.kind} | ${clip.src}`} | ${n(p.at)}-${n(p.end)} | ${n(p.from)}-${n(p.to)} | ${notes.join(', ')}`,
      )
    }
  }
  if (!clips.length) out.push('(no clips yet)')
  out.push('', 'Captions (id | from-to s | text):')
  for (const cue of e.cues()) {
    out.push(`${cue.label} | ${n(cue.start)}-${n(cue.end)} | ${cue.text.replace(/\n/g, '\\n')}`)
  }
  if (!e.cues().length) out.push('(none)')
  const used = new Set(clips.map((p) => p.clip.src))
  out.push('', 'Media in the project (file | kind | length s | size | in the video):')
  for (const [file, f] of film.media) {
    if (!f.kind || isTitle({ src: file })) continue
    out.push(
      `${file} | ${f.kind} | ${f.duration ? n(f.duration) : '-'} | ${f.w ? `${f.w}x${f.h}` : '-'} | ${used.has(file) ? 'yes' : 'no'}`,
    )
  }
  out.push('', soundsTable(film.value, { waits: film.waits ?? {} }))
  if (seen) {
    out.push(
      '',
      `Selected: ${seen.clips.length ? seen.clips.join(', ') : 'none'} | Playhead: ${seen.playhead ?? '-'} s`,
    )
  }
  return out.join('\n')
}
