/**
 * The app's music on the film as the film changes: the files, the hearing and the kit around the pure work in
 * `film-sound.mjs`.
 *
 *   const music = createMusicFitting({ heardSpeech, latest, step, tell, hasModel, showsProject })
 *
 *   music.fit(root, before, value, { undo })   sync. Runs inside the write of every edit of the film: the person's
 *       (the kit's editProjectFilm, through `globalThis.ieumFilmEdit`, vendor/video-kit/bundle.mjs) and the AI's
 *       (film-edit.mjs). A piece of the app's music the person just put in from the music tab becomes a song the app
 *       fits (insertMusic, replacing the songs from there on); then every song follows the end of the picture, and
 *       dips where people speak, as far as it was heard. The edit and its fitting are one write, so one undo takes
 *       both back. A film fitted already comes back as it was.
 *   music.lay(root, value, { src, at, kind, fileLength })   sync, inside a step too: puts a song in as the music tab
 *       does (`kind: 'background'` for a sound of the person's the AI is told to lay under the film).
 *       → { value, group, wait } (group null: there is no picture to put it under). Nothing is kept of it yet: the
 *       step may still be refused, and a hearing started before it is written would take the song for one gone.
 *   music.laid(root, waits)   once the step that laid songs is written: what they wait for (`wait` of each lay) is
 *       kept, and the hearing settles it.
 *   music.settle(root)   hears what songs put in are waiting for, and dips them as a step of their own (see below).
 *   music.dipNow(root, { clips })   the menu's "dip the music while people speak": the songs among `clips`, even
 *       ones stopped by hand, else every song that still dips; asks for the model whatever was said before.
 *       → { kind: 'dipped' | 'unchanged' | 'noMusic' | 'none' | 'declined' | 'off' | 'failed' | 'stopped', reason?,
 *         token?, film? }   (`token`, `film`: the dip's step, when it is 'dipped')
 *
 * What is waited for is kept outside the film, in the project (MUSIC_FILE): a song put in before its speech was
 * heard is `pending` there until it is dipped (`done`), the person said no to the model (`declined`) or hearing
 * failed (`failed`). The film's undo never brings a wait back, and one left when the server stopped is taken up
 * when the project is opened again (`settle`). A song gone from the film by then (removed, or its putting in undone)
 * is dropped from the list; what was heard stays for other songs.
 *
 * A dip made after hearing is a step of its own (`step`), told to the page (`tell`) so its undo takes it back. Undone,
 * that song stops dipping for good (as if its volume had been changed by hand) until the menu or the AI asks again.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  canHoldSpeech,
  dipMusic,
  followMusic,
  holdMusic,
  insertMusic,
  isManagedMusic,
  MIN_PIECE,
  musicGroups,
  pictureEnd,
  spokenInFilm,
} from './film-sound.mjs'
import { librarySoundOf } from './sounds.mjs'
import { heardSoFar } from './speech.mjs'

/** where a project keeps what its songs wait for */
export const MUSIC_FILE = '.ieum/music.json'

/** a piece of the music tab put in while the film had no picture: made a song of the app once it has one */
export const WAITING = 'data-ieum-music-wait'
/** a song's id on each of its clips (film-sound.mjs) */
const GROUP = 'data-ieum-music'

const clipsOf = (value) => (value?.tracks ?? []).flatMap((t) => t.clips ?? [])
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/* ── what songs wait for, kept beside the film ───────────────────────────── */

export function readWaits(root) {
  try {
    const kept = JSON.parse(readFileSync(join(root, MUSIC_FILE), 'utf8'))
    return kept && typeof kept.dips === 'object' && kept.dips ? kept.dips : {}
  } catch {
    return {}
  }
}

function writeWaits(root, dips) {
  const file = join(root, MUSIC_FILE)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(`${file}.part`, JSON.stringify({ dips }, null, 1))
  renameSync(`${file}.part`, file)
}

function setWaits(root, change) {
  const dips = readWaits(root)
  const next = change({ ...dips }) ?? dips
  if (!same(next, dips)) writeWaits(root, next)
}

/* ── the fitting ─────────────────────────────────────────────────────────── */

/** clips of the app's music the kit just put in (the music tab): new in this edit, not fitted yet */
function newlyPut(before, value) {
  const was = new Set(clipsOf(before).map((c) => c.id))
  return clipsOf(value)
    .filter(
      (c) =>
        !was.has(c.id) &&
        !isManagedMusic(c) &&
        !c.attrs?.[WAITING] &&
        librarySoundOf(c.src)?.kind === 'music',
    )
    .sort((a, b) => (a.at ?? 0) - (b.at ?? 0))
}

/** the song's seconds: the kit's own reading of the file when it put the whole of it in, else the list's */
function lengthOf(clip) {
  const [from, to] = clip.time ?? []
  if (from === 0 && Number.isFinite(to) && to > 0) return to
  const ms = librarySoundOf(clip.src)?.sound.durationMs
  return Number.isFinite(ms) && ms > 0 ? ms / 1000 : null
}

/**
 * whether every clip that can hold speech (canHoldSpeech) was heard, or found to have no sound (speech.mjs): then a
 * song put in now dips at once
 */
function allHeard(value, heard) {
  for (const track of value.tracks ?? []) {
    for (const clip of track.clips) {
      if (canHoldSpeech(clip, track) && !heard.has(clip.src)) return false
    }
  }
  return true
}

export function createMusicFitting({
  heardSpeech,
  latest,
  step,
  tell = () => {},
  hasModel = async () => false,
  showsProject = async () => true,
  log = () => {},
}) {
  /**
   * A song put in at `at` (playhead seconds), fitted. It dips at once when all the speech in the film was heard;
   * else it waits for the hearing (`pending`) and is laid without dips: what was heard of some files would dip it
   * only in part.
   */
  function put(root, value, { src, at, kind, fileLength }, heard, { kept = true } = {}) {
    const waits = !allHeard(value, heard)
    const spoken = !waits && heard.size > 0 ? spokenInFilm(value, heard) : undefined
    const done = insertMusic(value, { src, fileLength, playhead: at ?? 0, kind, spoken })
    // laid by the AI: kept once its step is written (laid)
    if (!kept) {
      const wait =
        done.group === null ? null : { group: done.group, src, state: waits ? 'pending' : 'done' }
      return { ...done, wait }
    }
    if (done.group !== null) {
      setWaits(root, (dips) => ({
        ...dips,
        [done.group]: { src, state: waits ? 'pending' : 'done' },
      }))
      if (waits) later(root)
    }
    return done
  }

  /**
   * The music tab's pieces in the film, made songs of the app: those just put in, and those put in while the film
   * had no picture (marked WAITING, which the kit copies to both halves of a split), once it has one. With no
   * picture there is nothing to fit to: they stay as the person put them, marked.
   */
  function putTunes(root, before, value, heard) {
    const fresh = newlyPut(before, value)
    const waiting = clipsOf(value).filter((c) => c.attrs?.[WAITING] && !isManagedMusic(c))
    if (!fresh.length && !waiting.length) return value
    if (!(pictureEnd(value) >= MIN_PIECE)) {
      if (!fresh.length) return value
      const next = structuredClone(value)
      const ids = new Set(fresh.map((c) => c.id))
      for (const clip of clipsOf(next)) {
        if (ids.has(clip.id)) clip.attrs = { ...clip.attrs, [WAITING]: '1' }
      }
      return next
    }
    // of a piece that waited and was split meanwhile, its first part stands for it
    const first = new Map()
    for (const clip of [...waiting].sort((a, b) => (a.at ?? 0) - (b.at ?? 0))) {
      if (!first.has(clip.src)) first.set(clip.src, clip)
    }
    const tunes = [...first.values(), ...fresh].sort((a, b) => (a.at ?? 0) - (b.at ?? 0))
    const gone = new Set([...waiting, ...fresh].map((c) => c.id))
    let next = structuredClone(value)
    for (const track of next.tracks) track.clips = track.clips.filter((c) => !gone.has(c.id))
    next.tracks = next.tracks.filter((t) => t.clips.length || t.captions)
    for (const clip of tunes) {
      const fileLength = lengthOf(clip)
      if (!fileLength) continue
      const at = clip.at ?? 0
      next = put(root, next, { src: clip.src, at, kind: 'library', fileLength }, heard).value
    }
    return next
  }

  /**
   * Every song fitted to the picture again. A song whose dip is done dips anew where people speak, as far as that
   * was heard; one that waits for its hearing, or never had one (the person said no, it failed), keeps its dips as
   * they are: what was heard for other songs is not a dip of its.
   */
  function follow(root, value, heard) {
    const carried = followMusic(value)
    if (!heard.size) return carried
    const waits = readWaits(root)
    const fresh = new Set(
      musicGroups(carried)
        .filter((g) => waits[g.id]?.state === 'done' && waits[g.id]?.src === g.src)
        .map((g) => g.id),
    )
    if (!fresh.size) return carried
    const dipped = followMusic(value, { spoken: spokenInFilm(value, heard) })
    const ids = (film) => JSON.stringify(clipsOf(film).map((c) => c.id))
    // the two lay the songs out alike, and differ in the dips alone
    if (ids(dipped) !== ids(carried)) return carried
    const anew = new Map(clipsOf(dipped).map((c) => [c.id, c]))
    for (const track of carried.tracks) {
      track.clips = track.clips.map((c) =>
        isManagedMusic(c) && fresh.has(c.attrs[GROUP]) ? anew.get(c.id) : c,
      )
    }
    return carried
  }

  function fit(root, before, edited, { undo = false } = {}) {
    try {
      const heard = heardSoFar(root)
      const value = undo ? edited : putTunes(root, before, edited, heard)
      if (!clipsOf(value).some(isManagedMusic)) return value
      const fitted = follow(root, value, heard)
      // speech not heard yet, in footage new to the film: heard once the edit is written
      if (!allHeard(fitted, heard)) later(root)
      return fitted
    } catch (error) {
      // the person's edit is written as it is: music is never the reason it fails
      log(`music not fitted: ${error?.stack ?? error}`)
      return edited
    }
  }

  function lay(root, value, { src, at = 0, kind = 'library', fileLength }) {
    return put(root, value, { src, at, kind, fileLength }, heardSoFar(root), { kept: false })
  }

  /** the waits of songs laid by a step now written, kept; then what they wait for is settled */
  function laid(root, waits) {
    const list = (waits ?? []).filter(Boolean)
    if (list.length) {
      setWaits(root, (dips) => {
        for (const { group, src, state } of list) dips[group] = { src, state }
        return dips
      })
    }
    return settle(root)
  }

  /* ── hearing, then a step of its own ───────────────────────────────────── */

  const going = new Map()
  const failedOnce = new Set()
  const timers = new Map()

  /** settle once the edit being written is: the write is in its own turn after this */
  function later(root) {
    clearTimeout(timers.get(root))
    const timer = setTimeout(() => {
      timers.delete(root)
      void settle(root)
    }, 200)
    // nothing keeps the process for it: a wait left when it ends is in MUSIC_FILE
    timer.unref?.()
    timers.set(root, timer)
  }

  /** the dips written as a step the page's undo takes back; undone, those songs dip no more */
  async function dipStep(root, spans, { force, label } = {}) {
    let touched = []
    const done = await step({
      path: root,
      label,
      change: (value) => {
        const next = dipMusic(value, spokenInFilm(value, spans), force ? { force } : {})
        const was = new Map(musicGroups(value).map((g) => [g.id, g]))
        touched = musicGroups(next)
          .filter((g) => {
            const old = was.get(g.id)
            const pieces = (film, ids) => clipsOf(film).filter((c) => ids.includes(c.id))
            return !old || !same(pieces(value, old.clips), pieces(next, g.clips))
          })
          .map((g) => g.id)
        return touched.length ? next : null
      },
      back: (film) => touched.reduce((v, group) => holdMusic(v, group, 'volume'), film),
    })
    if (done) tell('musicStep', { root, token: done.token, film: done.film })
    return done
  }

  /** what songs put in wait for, heard and dipped; and new footage's speech, when the model is here */
  async function settleNow(root) {
    let value = await latest(root)
    if (!value) return
    const groups = new Map(musicGroups(value).map((g) => [g.id, g]))
    // songs gone from the film wait for nothing
    setWaits(root, (dips) => {
      for (const [id, wait] of Object.entries(dips)) {
        if (groups.get(id)?.src !== wait.src) delete dips[id]
      }
      return dips
    })
    const waiting = Object.entries(readWaits(root))
      .filter(([, wait]) => wait.state === 'pending')
      .map(([id]) => id)
    if (!waiting.length) {
      // footage new to the film: heard only when the model is here (never asked for), and only for songs that dip
      if (![...groups.values()].some((g) => g.dips)) return
      if (allHeard(value, heardSoFar(root))) return
      // nothing left to hear (a video without sound is found so once, and kept as heard): no model to ask about
      if (heardSpeech.toHear && !(await heardSpeech.toHear(root, { film: value })).length) return
      if (!(await hasModel())) return
    }
    if (!(await showsProject(root))) return
    const result = await heardSpeech(root, { film: value, explicit: false })
    const mark = (state) =>
      setWaits(root, (dips) => {
        for (const id of waiting) if (dips[id]) dips[id] = { ...dips[id], state }
        return dips
      })
    if (result.kind === 'heard') {
      await dipStep(root, result.spans)
      // every song that dips was dipped at all of the speech: from now on it dips anew as the film changes
      const now = await latest(root)
      setWaits(root, (dips) => {
        for (const g of musicGroups(now ?? { tracks: [] })) {
          if (g.dips || waiting.includes(g.id)) dips[g.id] = { src: g.src, state: 'done' }
        }
        return dips
      })
    } else if (result.kind === 'none' || result.kind === 'off') mark('done')
    else if (result.kind === 'declined') mark('declined')
    else if (result.kind === 'failed') {
      mark('failed')
      if (!failedOnce.has(root)) {
        failedOnce.add(root)
        tell('musicNote', { root, reason: result.reason })
      }
    }
    // stopped: still pending, taken up when the project is opened again
  }

  /** one at a time for a project; asked again while it runs, it runs once more after */
  function settle(root) {
    const was = going.get(root)
    if (was) {
      was.again = true
      return was.done
    }
    const run = { again: false, done: null }
    run.done = (async () => {
      try {
        do {
          run.again = false
          await settleNow(root)
        } while (run.again)
      } catch (error) {
        log(`music not dipped: ${error?.stack ?? error}`)
      } finally {
        going.delete(root)
      }
    })()
    going.set(root, run)
    return run.done
  }

  async function dipNow(root, { clips = [] } = {}) {
    const value = await latest(root)
    const groups = value ? musicGroups(value) : []
    if (!groups.length) return { kind: 'noMusic' }
    const picked = groups.filter((g) => g.clips.some((id) => clips.includes(id))).map((g) => g.id)
    const result = await heardSpeech(root, { film: value, explicit: true })
    if (result.kind !== 'heard') return result
    const done = await dipStep(root, result.spans, {
      force: picked.length ? picked : undefined,
    })
    const targets = picked.length ? picked : groups.filter((g) => g.dips).map((g) => g.id)
    setWaits(root, (dips) => {
      for (const id of targets) {
        const src = groups.find((g) => g.id === id)?.src
        dips[id] = { src, state: 'done' }
      }
      return dips
    })
    // the step's token: the AI's panel takes it back as the page's undo does
    return done ? { kind: 'dipped', token: done.token, film: done.film } : { kind: 'unchanged' }
  }

  return { fit, lay, laid, settle, dipNow }
}
