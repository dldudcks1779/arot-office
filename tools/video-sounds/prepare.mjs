/**
 * Prepares the video editor's sounds from their original files: the same
 * loudness for all, Opus in Ogg, a waveform picture, and what the list
 * (`apps/video/sounds/sounds.json`) records of each.
 *
 *   node tools/video-sounds/prepare.mjs effects --from <dir>
 *   node tools/video-sounds/prepare.mjs music --from <dir> --out <dir>
 *
 * `--from` holds one original per sound, named by its slug (`pop.wav`,
 * `city-sunshine.mp3`). Music may pass a limiter to reach the loudness; an effect
 * is held back by its peak instead. Effects go into the app (`apps/video/sounds/effects/`);
 * music goes to `--out`, from where it is published to the release the list
 * names, and only its waveform picture into the app. The original's SHA-256 is
 * recorded too, so the file a sound was made from can be told again. Needs
 * `ffmpeg` and `ffprobe` on PATH.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SOUNDS = join(ROOT, 'apps', 'video', 'sounds')
const LIST = join(SOUNDS, 'sounds.json')

/** loudness every sound is set to: integrated LUFS, and the highest true peak */
export const LOUDNESS = -16
export const PEAK = -1
const BITRATE = '128k'
/** how far a short sound may pass its peak into a fast limiter to come nearer LOUDNESS (dB) */
const EFFECT_SQUEEZE = 6
/** a mono original on both sides at its own level (ffmpeg's own upmix lowers it by 3 dB) */
const BOTH_SIDES = 'pan=stereo|c0=c0|c1=c0,'

const channelsOf = (file) =>
  Number(
    spawnSyncText('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'a:0',
      '-show_entries',
      'stream=channels',
      '-of',
      'csv=p=0',
      file,
    ]).trim(),
  )
/** the release the music is published to; its files are named `<slug>.ogg` */
export const MUSIC_RELEASE =
  'https://github.com/pblsketch/ieumoffice/releases/download/video-music-1'

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** a program's output and error stream together (ffmpeg measures on the latter) */
function spawnSyncText(cmd, args) {
  const done = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 << 20 })
  if (done.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed:\n${done.stderr}`)
  return `${done.stdout}${done.stderr}`
}

/** Loudness by ffmpeg's summary, after `before` (filters): { lufs, peak } (peak in dBTP). */
function summary(file, before = '') {
  const child = spawnSyncText('ffmpeg', [
    '-hide_banner',
    '-nostats',
    '-i',
    file,
    '-map',
    '0:a:0',
    '-af',
    `${before}ebur128=peak=true`,
    '-f',
    'null',
    '-',
  ])
  const tail = child.slice(child.lastIndexOf('Summary:'))
  const lufs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(tail)?.[1])
  const peak = Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(tail)?.[1])
  if (!Number.isFinite(lufs) || !Number.isFinite(peak)) throw new Error(`no loudness for ${file}`)
  return { lufs, peak }
}

const seconds = (file) =>
  Number(
    spawnSyncText('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'csv=p=0',
      file,
    ]).trim(),
  )

/**
 * One sound: the gain that brings it to LOUDNESS without its peak going over
 * PEAK (a short, sharp sound is set by its peak), then Opus at 48 kHz, and its
 * waveform picture as the kit draws them (960 × 80, light on clear).
 */
export function prepareOne(source, out, wave, { limit = false } = {}) {
  const sides = channelsOf(source) === 1 ? BOTH_SIDES : ''
  const { lufs, peak } = summary(source, sides)
  // Music may lose a few loud instants to a limiter. A short, sharp sound (a
  // key, a knock) is mostly peak: it may pass into a fast limiter by at most
  // EFFECT_SQUEEZE, so it comes near the others and keeps most of its attack.
  const room = PEAK - 0.3 - peak
  const gain = limit ? LOUDNESS - lufs : Math.min(LOUDNESS - lufs, room + EFFECT_SQUEEZE)
  const hold =
    gain > room
      ? `,alimiter=limit=${10 ** ((PEAK - 1) / 20)}:attack=${limit ? 5 : 1}:release=${limit ? 80 : 40}:level=false`
      : ''
  mkdirSync(dirname(out), { recursive: true })
  spawnSyncText('ffmpeg', [
    '-hide_banner',
    '-y',
    '-i',
    source,
    '-map',
    '0:a:0',
    '-map_metadata',
    '-1',
    '-af',
    `${sides}volume=${gain.toFixed(2)}dB${hold},aresample=48000`,
    '-c:a',
    'libopus',
    '-b:a',
    BITRATE,
    out,
  ])
  mkdirSync(dirname(wave), { recursive: true })
  spawnSyncText('ffmpeg', [
    '-hide_banner',
    '-y',
    '-i',
    out,
    '-filter_complex',
    'aformat=channel_layouts=mono,showwavespic=s=960x80:colors=0xe6e6e6:scale=sqrt',
    '-frames:v',
    '1',
    wave,
  ])
  const after = summary(out)
  const bytes = readFileSync(out)
  return {
    durationMs: Math.round(seconds(out) * 1000),
    bytes: bytes.length,
    sha256: sha256(bytes),
    lufs: after.lufs,
    peak: after.peak,
  }
}

function originals(dir) {
  const found = new Map()
  for (const name of readdirSync(dir)) {
    const slug = name.replace(/\.[^.]+$/, '')
    if (found.has(slug)) throw new Error(`two originals for ${slug} in ${dir}`)
    found.set(slug, join(dir, name))
  }
  return found
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { from: { type: 'string' }, out: { type: 'string' }, only: { type: 'string' } },
  })
  const [what] = positionals
  if (!['effects', 'music'].includes(what) || !values.from || (what === 'music' && !values.out)) {
    console.error('usage: prepare.mjs effects --from <dir> | music --from <dir> --out <dir>')
    process.exit(2)
  }
  const list = JSON.parse(readFileSync(LIST, 'utf8'))
  const from = originals(values.from)
  const report = []
  for (const sound of what === 'effects' ? list.effects : list.music) {
    if (values.only && !values.only.split(',').includes(sound.slug)) continue
    const source = from.get(sound.slug)
    if (!source) {
      report.push(`${sound.slug}: no original, left as it was`)
      continue
    }
    const file =
      what === 'effects'
        ? join(SOUNDS, 'effects', `${sound.slug}.ogg`)
        : join(values.out, `${sound.slug}.ogg`)
    const wave = join(SOUNDS, what, 'waves', `${sound.slug}.png`)
    const made = prepareOne(source, file, wave, { limit: what === 'music' })
    sound.durationMs = made.durationMs
    sound.source = { ...sound.source, sha256: sha256(readFileSync(source)) }
    if (what === 'music') {
      sound.file = {
        url: `${MUSIC_RELEASE}/${sound.slug}.ogg`,
        bytes: made.bytes,
        sha256: made.sha256,
      }
    }
    report.push(
      `${sound.slug}: ${(made.durationMs / 1000).toFixed(2)} s, ${made.lufs} LUFS, peak ${made.peak} dBFS, ${made.bytes} bytes`,
    )
  }
  writeFileSync(LIST, `${JSON.stringify(list, null, 2)}\n`)
  console.log(report.join('\n'))
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main()
