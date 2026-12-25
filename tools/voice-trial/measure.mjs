/**
 * What a trial recorded, laid beside what was played: every jump of the played
 * time is sound that is missing. Also on its own, for a trial that ran before:
 *
 *   node tools/voice-trial/measure.mjs <trial folder> <ieum-voice-tool of the tests>
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export async function measureTrial(out, tool) {
  const { playedSound, SOUND_S } = await import(pathToFileURL(join(out, 'signal.mjs')).href)
  const said = readFileSync(join(out, 'app.jsonl'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
  const session = said.findLast(({ data }) => data?.session)?.data.session
  const folder = join(out, 'data/voice/sessions', session ?? '-')
  if (!session || !existsSync(join(folder, 'session.json'))) return { session: false }
  const files = readdirSync(join(folder, 'audio'))
    .sort()
    .map((name) => join(folder, 'audio', name))
  const ins = files.flatMap((file) => ['--in', file])
  const { durationMs } = JSON.parse(execFileSync(tool, ['measure', ...ins], { encoding: 'utf8' }))
  const range = ['range', ...ins, '--from-ms', '0', '--to-ms', String(durationMs)]
  const bytes = execFileSync(tool, [...range, '--format', 's16'], { maxBuffer: 2 ** 31 - 1 })
  const recorded = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length >> 1)
  const { gaps, state, finishReason } = JSON.parse(
    readFileSync(join(folder, 'session.json'), 'utf8'),
  )
  const found = jumps(recorded, playedSound(16_000), SOUND_S * 16_000)
  return {
    session: true,
    recordedMs: durationMs,
    files: files.length,
    gaps,
    state,
    finishReason,
    jumps: found,
    missingMs: found.reduce((sum, { missingMs }) => sum + missingMs, 0),
  }
}

/**
 * Where the played time jumps in the recording, and by how much, to the sample.
 * The sound is played over and over: a jump of whole minutes cannot be told,
 * which the gaps of the session and the wall clock show instead.
 */
export function jumps(recorded, played, period) {
  const WINDOW = 2_400
  const HOP = 1_600
  const like = (at, from, step = 4) => {
    let [ab, aa, bb] = [0, 0, 0]
    for (let i = 0; i < WINDOW; i += step) {
      const x = recorded[at + i]
      const y = played[(((from + i) % period) + period) % period]
      ab += x * y
      aa += x * x
      bb += y * y
    }
    return ab / Math.sqrt(aa * bb + 1)
  }
  /** Where in the played sound the window at `at` lies, if anywhere. */
  const find = (at) => {
    let [best, place] = [0.9, null]
    for (let from = 0; from < period; from++) {
      if (like(at, from, 101) < 0.7) continue
      const fit = like(at, from)
      if (fit > best) [best, place] = [fit, from]
    }
    return place
  }
  /** The place near `expected` that fits best, to the sample; null where none does. */
  const follow = (at, expected) => {
    let [best, place] = [0.9, null]
    for (let d = -3; d <= 3; d++) {
      const fit = like(at, expected + d)
      if (fit > best) [best, place] = [fit, (expected + d + period) % period]
    }
    return place
  }
  const found = []
  /** The last window that fitted, and where it lay. */
  let last = null
  for (let at = 0; at + WINDOW <= recorded.length; at += HOP) {
    if (last) {
      const place = follow(at, last.place + (at - last.at))
      if (place !== null) {
        last = { at, place }
        continue
      }
    }
    // A window over a hole fits either side; only two windows that agree say where it goes on.
    const now = find(at)
    if (now === null || at + HOP + WINDOW > recorded.length) continue
    const next = follow(at + HOP, now + HOP)
    if (next === null) continue
    if (last) {
      const expected = (last.place + (at + HOP - last.at)) % period
      let missing = (next - expected + period) % period
      if (missing > period / 2) missing -= period
      found.push({
        atMs: Math.round((at / 16_000) * 1_000),
        missingMs: Math.round((missing / 16) * 10) / 10,
      })
    }
    last = { at: at + HOP, place: next }
    at += HOP
  }
  return found
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [out, tool] = process.argv.slice(2).map((path) => resolve(path))
  console.log(JSON.stringify(await measureTrial(out, tool), null, 2))
}
