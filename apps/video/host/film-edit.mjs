/**
 * Reads and changes a project's film for the app: the files around the pure
 * work in `film-ops.mjs`. One change is one step that can be taken back while
 * nothing else has changed the film since.
 */
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readFile, readdir, writeFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { backgroundColor } from './background-color.mjs'
import { applyFilmOps, filmTable } from './film-ops.mjs'
import { soundsAsked } from './film-sounds.mjs'
import { TITLE_ITEM } from './film-titles.mjs'
import { readWaits } from './music-fit.mjs'
import { srcFile } from './speech.mjs'

const CAPTIONS = 'captions.vtt'
/** how many steps can be taken back */
const KEPT_STEPS = 100
/** the most media files a read lists */
const MEDIA_MAX = 200

/**
 * The clip or caption line behind a block of the editor's timeline. A clip's
 * block ends in `#<track>.<place>`, both counted from 0 as the film's file has
 * them; a caption line's in `#<the line's id>`.
 */
export function shownClip({ value, cues }, block) {
  const [, track, place] = /#(\d+)\.(\d+)$/.exec(block) ?? []
  if (track !== undefined) return value.tracks[track]?.clips[place]?.id ?? null
  const line = /\.vtt#(.+)$/.exec(block)?.[1]
  return (line !== undefined && cues?.find((cue) => cue.id === line)?.label) || null
}

/** where the kit's own library is, as `takeSaved` names a thing of it */
const BUILT_IN = 'openfilm'

/** The playhead in film seconds from what the editor shows (`seen.clock`: hours, minutes, seconds, frames); null: not known. */
function playheadOf(seen, fps) {
  const [h, m, s, f] = (seen?.clock ?? []).map(Number)
  return f === undefined || ![h, m, s, f].every(Number.isFinite)
    ? null
    : h * 3600 + m * 60 + s + Math.round((f / fps) * 100) / 100
}

/** the kit's planner of transitions and filters (vendor/video-kit); without it an AI only has the other ops */
const EDIT_MODEL = '../../edit-model.mjs'
/** the kit's files for ordinary video color, by the names a project keeps them under */
const STANDARD_COLORS = ['in-rec709.ctf', 'out-rec709.ctf']

/**
 * `fit(root, before, value)`: the app's music fitted to a film the AI changed (music-fit.mjs), in the same step.
 * `lay(root, value, args)`: a song the AI lays, fitted (music-fit.mjs `lay`); `laid(root, waits)`: what the songs
 * laid wait for, kept and taken up once the step is written. Without them an AI cannot lay music.
 */
export function createFilmEditor({
  fromKit,
  kitFile,
  fit = (_root, _before, value) => value,
  lay = null,
  laid = () => {},
}) {
  let kit
  const load = () =>
    (kit ??= Promise.all([
      fromKit('plugins/film/lib/film-core.mjs'),
      fromKit('plugins/film/lib/host.mjs'),
      fromKit('src/webvtt.mjs'),
      fromKit('plugins/film/lib/captions.mjs'),
      fromKit('plugins/film/server/caption-tracks.mjs'),
      fromKit('studio/server/saved.mjs'),
      existsSync(kitFile(EDIT_MODEL)) ? fromKit(EDIT_MODEL) : undefined,
    ]).then(([core, host, vtt, captions, tracks, saved, plan]) => ({
      ...core,
      mediaFacts: host.mediaFacts,
      ...vtt,
      madeOfSpeech: captions.madeOfSpeech,
      untouchedSpeech: captions.untouchedSpeech,
      takeSaved: saved.takeSaved,
      syncSpeechCaptions: tracks.syncSpeechCaptions,
      plan,
      standardColors: Object.fromEntries(
        STANDARD_COLORS.map((name) => [
          `looks/${name}`,
          readFileSync(kitFile(`src/color/transforms/${name}`), 'utf8'),
        ]),
      ),
    })))
  const steps = new Map()

  async function mediaOf(k, root, value) {
    const names = new Set(value.tracks.flatMap((t) => t.clips.map((c) => c.src)))
    const listed = await readdir(join(root, 'assets'), { recursive: true }).catch(() => [])
    for (const name of listed) {
      if (names.size >= MEDIA_MAX) break
      const file = `assets/${name.replaceAll('\\', '/')}`
      if (!file.includes('/.') && k.clipKind(file)) names.add(file)
    }
    const files = new Map()
    await Promise.all(
      [...names].map(async (src) => {
        const kind = k.clipKind(src)
        const path = join(root, decodeURI(src.split('#')[0]))
        const facts = kind === 'page' || !existsSync(path) ? null : await k.mediaFacts(path)
        files.set(src, { kind, ...(facts ?? {}) })
      }),
    )
    return new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1)))
  }

  /** the film with its caption lines and media, ready to be read or changed */
  async function open(root) {
    const k = await load()
    const film = await k.readProjectFilm(root)
    if (!film.value && film.text.trim()) throw new Error('the video file cannot be read')
    const value = structuredClone(film.value ?? k.EMPTY_FILM)
    const src = value.tracks.find((t) => t.captions)?.captions.src ?? null
    const captionText = src
      ? await readFile(join(root, decodeURI(src)), 'utf8').catch(() => '')
      : null
    const vtt = k.readVtt(captionText ?? 'WEBVTT\n')
    const cues = vtt.cues.map((cue, i) => ({
      ...cue,
      text: k.cuePlain(cue.text),
      raw: cue.text,
      label: `c${i + 1}`,
    }))
    const { fps } = await k.readProjectSettings(root)
    return {
      k,
      before: { film: film.value, captionText },
      src,
      vtt,
      state: {
        value,
        cues: src ? cues : null,
        media: await mediaOf(k, root, value),
        fps: fps > 0 ? fps : 30,
        readText: (path) => {
          const file = join(root, path)
          return existsSync(file) ? readFileSync(file, 'utf8') : null
        },
      },
    }
  }

  async function read({ path, name, seen }) {
    const { k, state } = await open(path)
    state.waits = readWaits(path)
    const playhead = playheadOf(seen, state.fps)
    const clips = (seen?.clips ?? []).map((block) => shownClip(state, block)).filter(Boolean)
    return { text: filmTable(state, k, { name, seen: seen && { clips, playhead } }) }
  }

  /** The color of the plain background in a clip's picture, read from the middle of it; null: none is plain. */
  async function backgroundOf({ path, clip: id }) {
    const k = await load()
    const { value } = await k.readProjectFilm(path)
    const clip = value?.tracks.flatMap((track) => track.clips).find((c) => c.id === id)
    if (!clip || !['video', 'still'].includes(k.clipKind(clip.src))) return null
    const [from, to] = clip.time ?? [0, 0]
    const still = k.clipKind(clip.src) === 'still'
    return backgroundColor(
      join(path, decodeURI(clip.src.split('#')[0])),
      still ? 0 : (from + to) / 2,
    )
  }

  /** An op that takes a background out and names no color: the color is the picture's own. */
  const withColors = (path, ops) =>
    Promise.all(
      ops.map(async (op) => {
        if (op?.op !== 'remove_color' || op.color !== undefined) return op
        const color = await backgroundOf({ path, clip: op.clips?.[0] ?? op.clip })
        return color ? { ...op, color } : op
      }),
    )

  /**
   * The app's sounds the ops name, taken into the project as the kit's library takes one (a song fetched first):
   * library id -> the project's file, null when it could not be had. `made`: the files this put there, which were
   * not there before (the kit reuses a file that is the same).
   */
  async function takeSounds(k, path, asked, made) {
    const taken = new Map()
    for (const id of asked) {
      const got = await k.takeSaved(path, `${BUILT_IN}/${id}`).catch(() => null)
      taken.set(id, typeof got?.path === 'string' ? got.path : null)
      if (typeof got?.path === 'string' && got.reused === false) made.push(got.path)
    }
    return taken
  }

  /** what a step that was refused took in, taken away again; a file the film names by now is left */
  async function untake(k, path, made) {
    if (!made.length) return
    const film = (await k.readProjectFilm(path).catch(() => null))?.value
    const named = new Set((film?.tracks ?? []).flatMap((t) => t.clips.map((c) => c.src)))
    for (const file of made) {
      const at = srcFile(path, file)
      if (at && !named.has(file)) await rm(at, { force: true }).catch(() => {})
    }
  }

  async function apply({ path, ops: asked, seen }) {
    const ops = await withColors(path, asked)
    const { k, before, src, vtt, state } = await open(path)
    state.playhead = playheadOf(seen, state.fps)
    const sounds = soundsAsked(ops)
    // the ops tried first as if every sound were had, on a copy: ops refused for another reason take nothing in,
    // and fetch no song
    if (sounds.length) {
      const trial = {
        ...state,
        value: structuredClone(state.value),
        cues: state.cues && structuredClone(state.cues),
        media: new Map(state.media),
        taken: new Map(sounds.map((id) => [id, `assets/${id.split('/').pop()}`])),
      }
      const tried = applyFilmOps(trial, ops, {
        ...k,
        layMusic: lay ? (value, args) => lay(path, value, args) : undefined,
      })
      if (!tried.ok) return { ok: false, results: tried.results }
    }
    const made = []
    const taken = await takeSounds(k, path, sounds, made)
    // a sound just taken in is among the media, however many files the project has
    try {
      for (const file of taken.values()) {
        if (!file || state.media.has(file)) continue
        const facts = await k.mediaFacts(join(path, decodeURI(file)))
        state.media.set(file, { kind: k.clipKind(file), ...(facts ?? {}) })
      }
    } catch (error) {
      await untake(k, path, made)
      throw error
    }
    state.taken = taken
    const plain = new Map((state.cues ?? []).map((c) => [c.label, c.text]))
    const waits = []
    const layMusic = lay
      ? (value, args) => {
          const done = lay(path, value, args)
          waits.push(done.wait)
          return done
        }
      : undefined
    const done = applyFilmOps(state, ops, { ...k, layMusic })
    if (!done.ok) {
      await untake(k, path, made)
      return { ok: false, results: done.results }
    }
    // the music follows what the AI did to the picture, in this one step
    state.value = fit(path, before.film, state.value)
    let captionFile = src
    let captionText = before.captionText
    // lines as they were made of what is said are made again of it below: moved here, they would
    // keep words that were cut and pass for the person's own, which no longer follow the film
    const remade = Boolean(src) && !done.linesEdited && k.untouchedSpeech(vtt)
    const ownLines = done.cuesChanged && !remade
    if (ownLines) {
      if (!src) {
        captionFile = existsSync(join(path, CAPTIONS))
          ? `captions-${randomUUID().slice(0, 8)}.vtt`
          : CAPTIONS
        k.applyOps(state.value, [
          { op: 'captions', at: 0, captions: { src: captionFile, kind: 'captions' } },
        ])
      }
      // a line whose words are as they were keeps its marks (word times, styles)
      const cues = state.cues.map(({ label, raw, ...cue }) => ({
        ...cue,
        text: raw !== undefined && plain.get(label) === cue.text ? raw : k.cueEscape(cue.text),
      }))
      captionText = k.writeVtt({ ...vtt, cues })
    }
    // what the film is about to name is there before it does; what is there already is the person's
    for (const [name, text] of done.files) {
      const file = join(path, name)
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, text, { flag: 'wx' }).catch((error) => {
        if (error.code !== 'EEXIST') throw error
      })
    }
    if (ops.some((op) => op?.op === 'add_title')) await k.takeSaved(path, TITLE_ITEM)
    const filmChanged = JSON.stringify(before.film) !== JSON.stringify(state.value)
    const writeCaptions = () => writeFile(join(path, decodeURI(captionFile)), captionText)
    // a new caption file is there before the film names it
    if (ownLines) await writeCaptions()
    if (filmChanged) {
      await k
        .changeProjectFilm(path, (_value, current) => {
          if (JSON.stringify(current.value) !== JSON.stringify(before.film)) {
            throw new Error('the person changed the video at the same time; read it again')
          }
          const { doc, problems } = k.readFilm(state.value)
          if (!doc) throw new Error(problems.join('\n'))
          return { value: state.value }
        })
        .catch(async (error) => {
          if (ownLines && src) await writeFile(join(path, decodeURI(src)), before.captionText)
          else if (ownLines) await rm(join(path, captionFile), { force: true })
          await untake(k, path, made)
          throw error
        })
      // captions of what is said move with the cuts: here, as a part of this step, or the
      // page does it a moment later and the step no longer finds the film as it left it
      if (src && k.madeOfSpeech(vtt)) {
        await k.syncSpeechCaptions(path, { label: '' })
        captionText = await readFile(join(path, decodeURI(src)), 'utf8')
      }
    }
    const after = { film: (await k.readProjectFilm(path)).value, captionText }
    // a song laid waits for the speech to be heard only now that it is in the film: a dip that comes of it is a
    // step of its own, after this one (and taken back with it: undo)
    if (waits.length) void laid(path, waits)
    const token = randomUUID()
    steps.set(token, { path, before, after, captionFile })
    if (steps.size > KEPT_STEPS) steps.delete(steps.keys().next().value)
    return {
      ok: true,
      results: done.results,
      changed: filmChanged || done.cuesChanged,
      token,
      film: JSON.stringify(after.film),
    }
  }

  /**
   * Captions of what is said, on the film: `hear` writes down what is not yet,
   * `sync` and `make` are the editing kit's (`speech.mjs`). One step, like `apply`.
   */
  async function captionsFromSpeech({ path, replace, hear, sync, make, label }) {
    const { k, before } = await open(path)
    const trackOf = async () => {
      const { value } = await k.readProjectFilm(path)
      const src = value?.tracks.find((t) => t.captions)?.captions.src
      const text = src && (await readFile(join(path, decodeURI(src)), 'utf8').catch(() => ''))
      return src ? { src, vtt: k.readVtt(text) } : null
    }
    const own = await trackOf()
    const ofSpeech = (track) => Boolean(track && k.madeOfSpeech(track.vtt))
    if (own?.vtt.cues.length && !ofSpeech(own) && !replace) {
      return {
        ok: false,
        text: 'The video already has caption lines that were not made from its speech. Ask the user whether to replace them, then call this again with replace: true.',
      }
    }
    const heard = await hear()
    if (heard.failed?.length && !heard.transcribed?.length) {
      return { ok: false, text: heard.failed[0].error }
    }
    if (!own || ofSpeech(own)) await sync()
    let now = await trackOf()
    if (!ofSpeech(now)) {
      const made = await make()
      if (!k.readVtt(made.text).cues.length) {
        await rm(join(path, decodeURI(made.src)), { force: true })
        return { ok: false, text: 'No speech was found in the sound of the video.' }
      }
      await k.changeProjectFilm(path, (value) => {
        const track = value.tracks.find((t) => t.captions)
        const captions = { src: made.src, kind: 'captions', label }
        if (track) track.captions = captions
        else k.applyOps(value, [{ op: 'captions', at: 0, captions }])
        return { value }
      })
      now = await trackOf()
    }
    const film = (await k.readProjectFilm(path)).value
    const changed = JSON.stringify(film) !== JSON.stringify(before.film)
    const token = randomUUID()
    if (changed) {
      // only the film is taken back: the file of the lines stays, and nothing names it
      const kept = { captionText: null }
      steps.set(token, {
        path,
        before: { film: before.film, ...kept },
        after: { film, ...kept },
        captionFile: null,
      })
    }
    const lines = now.vtt.cues.length
    return {
      ok: true,
      text: `${lines} caption lines were made from the speech. They follow later cuts by themselves.`,
      lines,
      changed,
      ...(changed ? { token } : {}),
      film: JSON.stringify(film),
    }
  }

  /** The film as it is once the writes going on are done (null: none yet, or one that does not read). */
  async function latest(path) {
    const k = await load()
    let value = null
    // the kit writes a project's film one write at a time: this waits for its turn, and writes nothing
    await k.changeProjectFilm(path, (_value, current) => {
      value = current.value ?? null
      return null
    })
    return value
  }

  /**
   * A change of the app's own (music dipped once speech was heard): `change(value)` returns the film it makes, or
   * null for none. One step, taken back as the AI's are; `back(film)`: what an undo writes in place of the film
   * before it. Null when nothing changed.
   */
  async function step({ path, change, back }) {
    const k = await load()
    let was = null
    const done = await k.changeProjectFilm(path, (value, current) => {
      const next = change(value)
      if (!next || JSON.stringify(next) === JSON.stringify(current.value)) return null
      const { doc, problems } = k.readFilm(next)
      if (!doc) throw new Error(problems.join('\n'))
      was = current.value
      return { value: next }
    })
    if (!done) return null
    const film = (await k.readProjectFilm(path)).value
    const token = randomUUID()
    const kept = { captionText: null }
    steps.set(token, {
      path,
      before: { film: was, ...kept },
      after: { film, ...kept },
      captionFile: null,
      back,
    })
    if (steps.size > KEPT_STEPS) steps.delete(steps.keys().next().value)
    return { token, film: JSON.stringify(film) }
  }

  /**
   * The app's own steps written over an AI's step since (a dip once the speech was heard, of a song it laid), each
   * as it left the film or as its undo did, back to the film the AI's step left: the newest first. Null when the
   * film is not that, as when the person changed it in between.
   */
  function ownOver(token, step, film) {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
    const all = [...steps.entries()]
    const later = all.slice(all.findIndex(([t]) => t === token) + 1)
    const taken = []
    let now = film
    for (const [t, own] of later.reverse()) {
      if (same(now, step.after.film)) break
      if (!own.back || own.path !== step.path) continue
      if (same(now, own.undone ?? own.after.film)) {
        now = own.before.film
        taken.push(t)
      }
    }
    return same(now, step.after.film) ? taken : null
  }

  /**
   * Takes a step back; false when the film is not as that step left it. An AI's step is also taken back over the
   * app's own steps that came after it alone (ownOver), in one write: those are gone with it.
   */
  async function undo({ token }) {
    const step = steps.get(token)
    if (!step || step.undone) return { undone: false }
    const k = await load()
    const { path, before, after, captionFile, back } = step
    const file = captionFile && join(path, decodeURI(captionFile))
    const now = file ? await readFile(file, 'utf8').catch(() => null) : null
    const same = (await k.readProjectFilm(path)).value
    const asLeft = JSON.stringify(same) === JSON.stringify(after.film)
    const over = back ? (asLeft ? [] : null) : ownOver(token, step, same)
    if (now !== after.captionText || !over) return { undone: false }
    for (const t of over) steps.delete(t)
    const restored = back ? back(structuredClone(before.film ?? k.EMPTY_FILM)) : before.film
    if (JSON.stringify(restored) !== JSON.stringify(same)) {
      await k.changeProjectFilm(
        path,
        // a film without keyframes says so, or the writer keeps the ones it finds
        () => ({ value: { keyframes: {}, ...structuredClone(restored ?? k.EMPTY_FILM) } }),
        { undo: true },
      )
    }
    if (file && before.captionText !== null) await writeFile(file, before.captionText)
    const film = (await k.readProjectFilm(path)).value
    // a step of the app's own can be made again (the page's redo); the AI's are not
    if (back) step.undone = film
    else steps.delete(token)
    return { undone: true, film: JSON.stringify(film) }
  }

  /** Makes a step of the app's own again, after its undo; false when the film changed since. */
  async function redo({ token }) {
    const step = steps.get(token)
    if (!step?.undone) return { redone: false }
    const k = await load()
    const now = (await k.readProjectFilm(step.path)).value
    if (JSON.stringify(now) !== JSON.stringify(step.undone)) return { redone: false }
    await k.changeProjectFilm(step.path, () => ({
      value: { keyframes: {}, ...structuredClone(step.after.film) },
    }))
    const film = (await k.readProjectFilm(step.path)).value
    step.after = { ...step.after, film }
    step.undone = null
    return { redone: true, film: JSON.stringify(film) }
  }

  return { read, apply, undo, redo, step, latest, captionsFromSpeech, backgroundOf }
}
