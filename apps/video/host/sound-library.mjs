/**
 * The app's sounds in the kit's library, read at run time.
 *
 * The kit's library (`studio/server/library.mjs` in the kit) reads its index
 * and finds its files in its own folder. Two hooks put there by the build
 * (`CHANGES` in vendor/video-kit/bundle.mjs) ask `globalThis.ieumSounds` first,
 * which the server process sets before it loads the kit (studio-host.mjs). So
 * the sounds come with the app, not with the pack the person adds: changing one
 * needs no new pack, and the music fetched later is kept outside the pack's
 * folder, where a new pack does not wipe it.
 *
 *   ieum-sounds/<slug>.ogg, ieum-sounds/waves/<slug>.png   the app's effects/
 *   ieum-music/waves/<slug>.png                           the app's music/waves/
 *   ieum-music/<slug>.ogg                                 the folder music is fetched into
 *
 * A place is never out of its folder: no `..`, no absolute path, no link that
 * leads out, as the kit's own `inside()` refuses. Music not fetched yet is not
 * there (null), so the kit does not offer it as a file. Two more hooks there
 * fetch it first: the kit counts a piece of music among what is fetched before
 * it is put in (`fetches`), and fetches it through the app (`fetch`). Only the
 * app's main process connects outside; this process asks it.
 */
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'
import { EFFECTS_PLACE, EXTENSION, MUSIC_PLACE, soundEntries } from './sounds.mjs'

/** A piece of music's place, by its name: `ieum-music/<slug>.ogg`. */
const MUSIC_FILE = new RegExp(`^${MUSIC_PLACE}/([a-z0-9][a-z0-9-]*)\\${EXTENSION}$`)
const musicSlug = (rel) => (typeof rel === 'string' && MUSIC_FILE.exec(rel)?.[1]) || null

/** One name of a place: letters, digits, dots, dashes and underscores, never `.` or `..`. */
const PART = /^[\w-][\w.-]*$/

/** `rel` under `root` as a file there, or null: never one out of it, nor one that is not there. */
function fileIn(root, rel) {
  if (!root) return null
  const parts = rel.split('/')
  if (!parts.every((part) => PART.test(part) && part !== '..')) return null
  const at = join(root, ...parts)
  const out = (path) => !path || path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path)
  if (out(relative(root, at)) || !existsSync(at)) return null
  try {
    if (out(relative(realpathSync(root), realpathSync(at)))) return null
    return statSync(at).isFile() ? at : null
  } catch {
    return null
  }
}

/**
 * The sounds as the kit's index lists them. An item's maker (`by`) is left
 * out: the kit's page takes a thing with one for a Community maker's, and
 * hides it until the person adds that maker's pack. The kit credits what asks
 * for it by `credit`, which these CC0 sounds have none of.
 */
function readList(soundsDir) {
  const { groups, items } = soundEntries(
    JSON.parse(readFileSync(join(soundsDir, 'sounds.json'), 'utf8')),
  )
  return { groups, items: items.map(({ by: _maker, ...item }) => item) }
}

/**
 * What the kit's library asks of the app's sounds.
 * `soundsDir`: the app's folder of sounds (sounds.json, effects/, music/waves/);
 * `musicDir`: the folder music is fetched into, if any;
 * `fetchMusic(slug)`: has the app fetch a piece into it (`{ ok }`), if it can.
 */
export function soundLibrary({ soundsDir, musicDir, fetchMusic = null }) {
  /** read when the kit first reads its index */
  let sounds = null
  const listed = () => (sounds ??= readList(soundsDir))
  /** the index as merged for each index the kit read: the kit keeps its own merge while it is the same */
  const merged = new WeakMap()
  /** the pieces being fetched, by name: two asking at once wait for one */
  const fetching = new Map()

  const library = {
    /** The kit's index with the sounds' groups and items after its own; one of the kit's of the same id stays. */
    index(own) {
      if (!own || typeof own !== 'object') return own
      const was = merged.get(own)
      if (was) return was
      const items = Array.isArray(own.items) ? own.items : []
      const ids = new Set(items.map((item) => item?.id))
      const groups = { ...(own.groups ?? {}) }
      for (const [cat, list] of Object.entries(listed().groups)) {
        groups[cat] = [...(groups[cat] ?? []), ...list]
      }
      const index = {
        ...own,
        groups,
        items: [...items, ...listed().items.filter((item) => !ids.has(item.id))],
      }
      merged.set(own, index)
      return index
    },

    /**
     * A place of the library that is one of the sounds: its file (a string),
     * or null when it is not there; undefined for any other place, which the
     * kit finds as it does.
     */
    locate(rel) {
      if (typeof rel !== 'string') return undefined
      const [place, ...rest] = rel.split('/')
      if (place !== EFFECTS_PLACE && place !== MUSIC_PLACE) return undefined
      const inPlace = rest.join('/')
      if (!inPlace || rel.includes('\0') || rel.includes('\\')) return null
      if (place === EFFECTS_PLACE) return fileIn(join(soundsDir, 'effects'), inPlace)
      if (rest[0] === 'waves') return fileIn(join(soundsDir, 'music'), inPlace)
      // a piece of music is one file in its folder, as it is fetched
      if (rest.length !== 1 || !inPlace.endsWith(EXTENSION)) return null
      return fileIn(musicDir, inPlace)
    },

    /** Whether a place is a piece of music, fetched before it is heard or put in. */
    fetches(rel) {
      return musicSlug(rel) !== null
    },

    /**
     * A piece of music fetched first when it is not here: its file, or null
     * when it could not be fetched; undefined for any other place, which the
     * kit fetches as it does.
     */
    fetch(rel) {
      const slug = musicSlug(rel)
      if (slug === null) return undefined
      const here = library.locate(rel)
      if (here || !fetchMusic) return Promise.resolve(here ?? null)
      const was = fetching.get(slug)
      if (was) return was
      const job = Promise.resolve()
        .then(() => fetchMusic(slug))
        .then(
          () => library.locate(rel) ?? null,
          () => null,
        )
        .finally(() => fetching.delete(slug))
      fetching.set(slug, job)
      return job
    },
  }
  return library
}
