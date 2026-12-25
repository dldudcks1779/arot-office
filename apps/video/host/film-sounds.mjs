/**
 * Sound effects and music as an AI puts them in: the app's own sounds (sounds.mjs), named by their slug or by their
 * name in any language of the list. An effect goes in where it is asked and stays as it is, as one put in from the
 * effects tab does. A song is laid as one put in from the music tab is, and the app fits it from then on
 * (music-fit.mjs `lay`): to the end of the picture, faded, low, dipped while people speak.
 *
 * Pure, as film-ops.mjs is. The files come into the project before the ops run (film-edit.mjs takes each sound the
 * ops name, as the kit's library does, and fetches a song first): an op finds the project's copy in `film.taken`
 * (library id -> the project's file, null when it could not be had). The laying is `kit.layMusic`.
 */
import { MIN_PIECE, MUSIC_LEVEL, isManagedMusic, musicGroups } from './film-sound.mjs'
import { effectId, findSound, librarySoundOf, musicId, soundList } from './sounds.mjs'

/** Two times this close are one (film-ops.mjs). */
const EPS = 0.004
const tidy = (n) => Math.round(n * 1000) / 1000
const isNum = (n) => typeof n === 'number' && Number.isFinite(n)
const s = (n) => `${tidy(n).toFixed(2)}s`
/** a sound's seconds, as short as the table writes them */
const secs = (ms) => String(Math.round(ms / 100) / 10)

/** The sounds an AI may name: those the list has ready (sounds.mjs `soundEntries`). */
const ready = (list) => list.filter((sound) => isNum(sound.durationMs) && sound.durationMs > 0)
const effects = () => ready(soundList().effects)
const songs = () => ready(soundList().music)

const groupName = (cat, id) => {
  const group = soundList().groups[cat]?.find((g) => g.id === id)
  return group ? `${id} (${group.name.ko})` : id
}

/** The app's library ids of the sounds a list of ops names, to be taken into the project before the ops run. */
export function soundsAsked(ops) {
  const ids = new Set()
  for (const op of Array.isArray(ops) ? ops : []) {
    if (op?.op === 'add_sound') {
      const sound = findSound('effect', op.sound)
      if (sound) ids.add(effectId(sound.slug))
    } else if (op?.op === 'lay_music' && op.music !== undefined) {
      const song = findSound('music', op.music)
      if (song) ids.add(musicId(song.slug))
    }
  }
  return [...ids]
}

/** A sound of the list by what the AI called it; refused with every name it could have used. */
function pick(e, kind, words) {
  const found = findSound(kind, words)
  if (found && ready([found]).length) return found
  const other = findSound(kind === 'music' ? 'effect' : 'music', words)
  if (other) {
    e.refuse(
      kind === 'music'
        ? `"${words}" is a sound effect, not music; use add_sound for it`
        : `"${words}" is music, not a sound effect; use lay_music for it`,
    )
  }
  const names = (kind === 'music' ? songs() : effects())
    .map((x) => `${x.slug} (${x.name.ko} / ${x.name.en})`)
    .join(', ')
  return e.refuse(
    `there is no ${kind === 'music' ? 'music' : 'sound effect'} "${words ?? ''}"; it is one of ${names}`,
  )
}

/** A track only the app's sound effects are on: the place for one more. */
const effectsTrack = (track) =>
  !track.captions &&
  !track.locked &&
  track.clips.length > 0 &&
  track.clips.every((clip) => librarySoundOf(clip.src)?.kind === 'effect' && !isManagedMusic(clip))

/** the film as the kit's `value` is: changed in place, as every op changes it */
function replaceValue(value, next) {
  for (const key of Object.keys(value)) delete value[key]
  Object.assign(value, next)
}

/** What a song is called in what the AI is told: the list's name, or the file it plays. */
function songName(src) {
  const known = librarySoundOf(src)
  return known?.kind === 'music' ? `${known.sound.slug} (${known.sound.name.ko})` : src
}

export const SOUND_OPS = {
  add_sound(e, op) {
    const sound = pick(e, 'effect', op.sound)
    const src =
      e.taken(effectId(sound.slug)) ??
      e.refuse(`the sound effect "${sound.slug}" is missing from the app`)
    const length = tidy(e.media.get(src)?.duration ?? sound.durationMs / 1000)
    const asked = Array.isArray(op.at) ? op.at : op.at === undefined ? [] : [op.at]
    if (!asked.length) e.refuse('at is missing: the film second, or a list of them')
    const end = e.end()
    if (!(end > 0)) e.refuse('the video has no clips yet')
    const times = [
      ...new Set(
        asked.map((t) => {
          if (!isNum(t) || t < 0 || t >= end) {
            e.refuse(`at is a film second from 0 to before the end of the video (${s(end)})`)
          }
          return e.frame(t)
        }),
      ),
    ].sort((a, b) => a - b)
    const put = []
    for (const at of times) {
      const free = (t) =>
        !e.all().some((p) => p.track === t && p.at < at + length - EPS && p.end > at + EPS)
      const track = e.value.tracks.findIndex((t, i) => effectsTrack(t) && free(i))
      const before = new Set(e.all().map((p) => p.clip.id))
      e.kitOps({
        op: 'insert',
        clip: { src, time: [0, length] },
        at,
        ...(track >= 0 ? { track } : { newTrack: e.value.tracks.length }),
      })
      const made = e.all().find((p) => !before.has(p.clip.id))
      put.push(`"${made?.clip.id}" at ${s(at)} on track ${(made?.track ?? 0) + 1}`)
    }
    return `put the sound effect ${sound.slug} (${sound.name.ko}, ${s(length)}) in: ${put.join(', ')}`
  },

  lay_music(e, op) {
    const lay = e.kit.layMusic ?? e.refuse('music is not part of this build')
    if ((op.music === undefined) === (op.file === undefined)) {
      e.refuse('name either music (a song of the app) or file (a sound file of the media list)')
    }
    let src
    let fileLength
    let kind = 'library'
    if (op.music !== undefined) {
      const song = pick(e, 'music', op.music)
      src =
        e.taken(musicId(song.slug)) ??
        e.refuse(
          `"${song.slug}" could not be downloaded: the computer is not connected to the internet. Nothing was changed. The user can bring in a music file of their own and have it laid under the video (lay_music with file).`,
        )
      fileLength = e.media.get(src)?.duration ?? song.durationMs / 1000
    } else {
      src = String(op.file)
      const facts =
        e.media.get(src) ??
        e.refuse(`"${src}" is not in the project; use a file from the media list`)
      if (!['sound', 'video'].includes(facts.kind) || facts.audio === false) {
        e.refuse(`"${src}" has no sound to lay under the video`)
      }
      fileLength = isNum(facts.duration)
        ? facts.duration
        : e.refuse(`the length of "${src}" is not known`)
      // a song of the app's list the person put among the media is the app's music still
      if (librarySoundOf(src)?.kind !== 'music') kind = 'background'
    }
    if (!(fileLength >= MIN_PIECE)) e.refuse(`"${src}" is too short to lay under the video`)
    const at = e.second(op, 'at', { optional: true }) ?? e.playhead ?? 0
    const was = new Map(musicGroups(e.value).map((g) => [g.id, g]))
    const done = lay(e.value, { src, at, kind, fileLength })
    if (done.group === null) {
      e.refuse('there is no picture to lay music under yet; put a video or a picture in first')
    }
    replaceValue(e.value, done.value)
    const groups = musicGroups(e.value)
    const song = groups.find((g) => g.id === done.group)
    const ended = groups.filter(
      (g) =>
        g.id !== song.id &&
        g.stoppedBy.includes('replaced') &&
        !was.get(g.id)?.stoppedBy.includes('replaced'),
    )
    const gone = [...was.keys()].filter((id) => !groups.some((g) => g.id === id))
    const said = [
      `laid ${songName(src)} as song ${song.id}, from ${s(song.start)} to ${s(song.end)} (the end of the picture), in ${song.clips.length} clips (${song.clips.map((id) => `"${id}"`).join(', ')})`,
      `volume ${MUSIC_LEVEL}, faded in and out`,
      'it follows the length of the video, and dips while people speak once the app has heard where they do',
      ...(ended.length ? [`songs ${ended.map((g) => g.id).join(', ')} end where it starts`] : []),
      ...(gone.length ? [`songs ${gone.join(', ')} that came later were taken out`] : []),
    ]
    return said.join('; ')
  },
}

/**
 * What the table says of the app's sounds: the list to pick from, and each song the app fits with what is still
 * done to it. `waits`: what songs wait for (music-fit.mjs `readWaits`), by song.
 */
export function soundsTable(value, { waits = {} } = {}) {
  const out = ['Sound effects of the app, for add_sound (name Korean-name seconds), by group:']
  const byGroup = new Map()
  for (const x of effects()) byGroup.set(x.group, [...(byGroup.get(x.group) ?? []), x])
  for (const [group, list] of byGroup) {
    out.push(
      `- ${groupName('sound', group)}: ${list.map((x) => `${x.slug} ${x.name.ko} ${secs(x.durationMs)}`).join(' | ')}`,
    )
  }
  out.push('', 'Music of the app, for lay_music (name | Korean name | group | seconds | suits):')
  for (const x of songs()) {
    out.push(
      `- ${x.slug} | ${x.name.ko} | ${groupName('music', x.group)} | ${Math.round(x.durationMs / 1000)} | ${(x.tags ?? []).join(', ')}`,
    )
  }
  const groups = musicGroups(value)
  if (!groups.length) return out.join('\n')
  out.push(
    '',
    'Songs the app fits (song | plays | film from-to s | clips | what the app still does):',
  )
  for (const g of groups) {
    const wait = waits[g.id]?.src === g.src ? waits[g.id].state : null
    const length = g.stoppedBy.includes('locked')
      ? 'on a locked track: left as it is'
      : g.stoppedBy.includes('replaced')
        ? 'a later song took over: ends where it does'
        : g.stoppedBy.includes('length')
          ? 'length changed by hand: no longer follows the video'
          : 'follows the length of the video'
    const dips = !g.dips
      ? g.stoppedBy.includes('locked')
        ? null
        : 'volume changed by hand: no longer dips while people speak'
      : wait === 'pending'
        ? 'will dip while people speak once their speech is heard'
        : wait === 'declined'
          ? 'does not dip: the user did not download the speech model'
          : wait === 'failed'
            ? 'does not dip: hearing the speech failed'
            : 'dips while people speak'
    out.push(
      `${g.id} | ${songName(g.src)}${g.kind === 'background' ? ' (laid as background)' : ''} | ${tidy(g.start)}-${tidy(g.end)} | ${g.clips.join(', ')} | ${[length, dips].filter(Boolean).join('; ')}`,
    )
  }
  return out.join('\n')
}

/** The song of the app a clip is a part of, as the clip's row of the table notes it; null for another clip. */
export function songOf(value, clip) {
  if (!isManagedMusic(clip)) return null
  const group = musicGroups(value).find((g) => g.clips.includes(clip.id))
  return group ? `music of the app, song ${group.id}` : null
}
