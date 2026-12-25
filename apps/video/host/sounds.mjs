/**
 * The app's sound effects and music, as the kit's library lists them.
 *
 * One list (`../sounds/sounds.json`) holds every sound: its name in the
 * languages of the kit's page, its group, words that say what it is for, and
 * where it came from. Sound effects come with the app (`../sounds/effects/`);
 * a piece of music is fetched the first time it is heard or used, from the
 * address pinned beside it (`file`), and kept on this computer. Only sounds
 * anyone may share are listed: CC0 recordings, or sounds the app makes
 * itself (`made`, the recipe in `tools/video-sounds`).
 *
 * A sound's place in the kit's library is `ieum-sounds/<slug>.ogg` or
 * `ieum-music/<slug>.ogg`; its waveform picture is `waves/<slug>.png` beside
 * it. When the person adds one, the kit copies the file into the project's
 * `assets/` under the same name, so `<slug>.ogg` there is how a clip is known
 * to be one of these. The slugs of effects and music are therefore one set.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The app's folder of sounds: the list, the effects, and the music's waveform pictures. */
export const SOUNDS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'sounds')

export const EFFECTS_PLACE = 'ieum-sounds'
export const MUSIC_PLACE = 'ieum-music'
export const EXTENSION = '.ogg'

/** The list as it is written; read once. */
let list = null
export const soundList = () =>
  (list ??= JSON.parse(readFileSync(join(SOUNDS_DIR, 'sounds.json'), 'utf8')))

export const effectId = (slug) => `${EFFECTS_PLACE}/${slug}${EXTENSION}`
export const musicId = (slug) => `${MUSIC_PLACE}/${slug}${EXTENSION}`

/** Whether a sound is ready to be listed: an effect needs its file made, music its length known. */
const listed = (sound) => Number.isFinite(sound.durationMs) && sound.durationMs > 0

/** What the kit's library index gets: its groups, and one item per sound. */
export function soundEntries(sounds = soundList()) {
  const item = (cat, id, sound) => ({
    id,
    cat,
    group: sound.group,
    kind: 'sound',
    name: sound.name,
    durationMs: sound.durationMs,
    tags: sound.tags ?? [],
    ...((sound.author ?? sound.source?.author) ? { by: sound.author ?? sound.source.author } : {}),
    license: 'CC0-1.0',
  })
  return {
    groups: { sound: sounds.groups.sound, music: sounds.groups.music },
    items: [
      ...sounds.effects.filter(listed).map((s) => item('sound', effectId(s.slug), s)),
      ...sounds.music.filter(listed).map((s) => item('music', musicId(s.slug), s)),
    ],
  }
}

/**
 * Which of these sounds a clip plays, from its file (`assets/<slug>.ogg`, or a
 * place in the library): `{ kind: 'effect' | 'music', sound }`, or null for
 * any other file.
 */
export function librarySoundOf(src, sounds = soundList()) {
  const file = String(src ?? '').split('#')[0]
  const name = file.slice(file.lastIndexOf('/') + 1)
  if (!name.endsWith(EXTENSION)) return null
  const slug = name.slice(0, -EXTENSION.length)
  const effect = sounds.effects.find((s) => s.slug === slug)
  if (effect) return { kind: 'effect', sound: effect }
  const music = sounds.music.find((s) => s.slug === slug)
  return music ? { kind: 'music', sound: music } : null
}

/** A sound by its slug or by its name in any language, as an AI writes it. */
export function findSound(kind, words, sounds = soundList()) {
  const all = kind === 'music' ? sounds.music : sounds.effects
  const said = String(words ?? '')
    .trim()
    .toLowerCase()
  if (!said) return null
  return (
    all.find((s) => s.slug === said) ??
    all.find((s) => Object.values(s.name).some((n) => n.toLowerCase() === said)) ??
    null
  )
}
