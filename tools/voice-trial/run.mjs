#!/usr/bin/env node
/**
 * The PC trial of voice notes (section 16 of the specification): the app of this
 * checkout, its windows hidden, records with the recorder of the tests, which
 * plays a known sound in place of the microphone. Meanwhile it does what the
 * plan says, and at the end what was recorded is laid beside what was played.
 * It never opens a microphone and never touches an installed app.
 *
 *   node tools/voice-trial/run.mjs --out <folder> --recorder <test build> [--minutes 3]
 *     [--steps docs@20,window@30,kill-app@60,kill-recorder@90]
 *     [--models <folder with both models>] [--other-sound <file>] [--every 5]
 *
 * Steps are a name and the second of the recording when it is done: docs, window,
 * detach-doc, detach-voice, other-note (needs --models and --other-sound),
 * crash-page, crash-other, kill-app, kill-recorder. Without steps it only records,
 * for whatever a person does to the computer meanwhile (`app.jsonl` says how the
 * recording is every few seconds). Writes `result.json` into the folder.
 *
 * The recorder of the tests: `CARGO_TARGET_DIR=<dir> node
 * packages/voice-recorder/scripts/build-native.mjs --test --no-run`, then
 * <dir>/debug/ieum-voice-recorder.exe. Electron must not run as Node.
 */
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, linkSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { buildSync } from 'esbuild'
import { measureTrial } from './measure.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const HERE = join(ROOT, 'tools/voice-trial')
const { values } = parseArgs({
  options: {
    out: { type: 'string' },
    recorder: { type: 'string' },
    minutes: { type: 'string', default: '3' },
    steps: { type: 'string', default: '' },
    models: { type: 'string' },
    'other-sound': { type: 'string' },
    every: { type: 'string', default: '5' },
  },
})
const out = resolve(values.out ?? '')
const recorder = resolve(values.recorder ?? '')
if (!values.out || existsSync(join(out, 'app.jsonl'))) throw new Error('--out: a new folder')
if (!readFileSync(recorder).includes('IEUM_VOICE_TEST_INPUT')) {
  throw new Error('--recorder: only the recorder of the tests, which opens no microphone')
}
const tool = join(dirname(recorder), `ieum-voice-tool${process.platform === 'win32' ? '.exe' : ''}`)
const own = (pid) => {
  if (!Number.isInteger(pid) || pid <= 4 || pid === process.pid) throw new Error(`pid ${pid}`)
  return pid
}

// The played sound: a tone that hops to another pitch twenty times a second, for a minute.
const signal = join(out, 'signal.mjs')
mkdirSync(out, { recursive: true })
buildSync({
  entryPoints: [join(ROOT, 'packages/voice-recorder/tests/room/signal.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: signal,
})
const { playedSound } = await import(pathToFileURL(signal).href)
const sound = join(out, 'played.raw')
writeFileSync(sound, Buffer.from(playedSound(48_000).buffer))

const at = (name) => {
  const dir = join(out, name)
  mkdirSync(dir, { recursive: true })
  return dir
}
const [data, home, tmp] = [at('data'), at('home'), at('tmp')]
writeFileSync(
  join(data, 'app-settings.json'),
  JSON.stringify({ onboardingSeen: true, editorPickSeen: true, aiFeatures: false }),
)
if (values.models) {
  mkdirSync(join(data, 'speech'), { recursive: true })
  for (const file of readdirSync(values.models)) {
    linkSync(join(values.models, file), join(data, 'speech', file))
  }
}

const origin = Date.now()
const startAt = origin + 12_000
const minutes = Number(values.minutes)
const steps = values.steps
  .split(',')
  .filter(Boolean)
  .map((step) => {
    const [run, second] = step.split('@')
    return { run, at: startAt + Number(second) * 1_000 }
  })
const plan = {
  steps: steps.filter(({ run }) => !run.startsWith('kill-')),
  endAt: startAt + minutes * 60_000,
  everyMs: Number(values.every) * 1_000,
  otherSound: values['other-sound'] && resolve(values['other-sound']),
}
writeFileSync(join(out, 'app.jsonl'), '')
const { ELECTRON_RUN_AS_NODE: _node, ...env } = process.env
const electron = createRequire(join(ROOT, 'apps/shell/package.json'))('electron')
spawn(electron, ['-r', join(HERE, 'hide.cjs'), join(ROOT, 'apps/shell')], {
  cwd: out,
  windowsHide: true,
  stdio: 'ignore',
  env: {
    ...env,
    TEMP: tmp,
    TMP: tmp,
    HOME: home,
    USERPROFILE: home,
    CODEX_HOME: at('home/codex'),
    GENOFFICE_USER_DATA: data,
    GENOFFICE_NO_SPARE_VIEW: '1',
    GENOFFICE_E2E: '1',
    GENOFFICE_LANG: 'ko',
    IEUM_VOICE_RECORDER: recorder,
    IEUM_VOICE_TEST_INPUT: JSON.stringify({ sound, origin, speed: 1 }),
    TRIAL_OUT: out,
    TRIAL_DRIVE: join(HERE, 'drive.cjs'),
    TRIAL_PLAN: JSON.stringify(plan),
  },
})

const said = () =>
  readFileSync(join(out, 'app.jsonl'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
/** The recorder of this trial: only it runs from the build of the tests named here. */
const recorderProcess = () => {
  const name = recorder.replaceAll("'", "''")
  const look = `Get-CimInstance Win32_Process -Filter "Name='ieum-voice-recorder.exe'" | Where-Object { $_.ExecutablePath -eq '${name}' } | ForEach-Object { $p = Get-Process -Id $_.ProcessId; "$($_.ProcessId) $($p.WorkingSet64) $($p.PrivateMemorySize64)" }`
  const line = execFileSync('powershell', ['-NoProfile', '-Command', look], { encoding: 'utf8' })
  const [pid, ws, own] = line.trim().split(/\s+/).map(Number)
  return pid ? { pid, ws, own } : null
}

const memory = []
const watching = setInterval(() => {
  const found = recorderProcess()
  if (found) memory.push({ at: Date.now() - startAt, ws: found.ws, own: found.own })
}, 30_000)
for (const { run, at: when } of steps.filter(({ run }) => run.startsWith('kill-'))) {
  await wait(Math.max(0, when - Date.now()))
  if (run === 'kill-app') {
    const pid = said().findLast(({ what }) => what === 'pid')?.data.main
    process.kill(own(pid), 'SIGKILL')
  } else process.kill(own(recorderProcess()?.pid), 'SIGKILL')
  writeFileSync(join(out, 'app.jsonl'), `${JSON.stringify({ at: Date.now(), what: run })}\n`, {
    flag: 'a',
  })
}
for (const end = plan.endAt + 5 * 60_000; !said().some(({ what }) => what === 'finished');) {
  if (Date.now() > end || said().some(({ what }) => what === 'drive-failed')) break
  await wait(2_000)
}
clearInterval(watching)
await wait(3_000)
const result = { minutes, steps: values.steps, memory }
// Whatever of this trial is left, also an app the recorder started again: they are known by their programs.
const left = `Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'ieum-voice-recorder.exe' -and $_.ExecutablePath -eq '${recorder.replaceAll("'", "''")}') -or ($_.Name -match '^electron' -and $_.CommandLine -like '*${join(HERE, 'hide.cjs').replaceAll("'", "''")}*') } | ForEach-Object { $_.ProcessId }`
const leftover = execFileSync('powershell', ['-NoProfile', '-Command', left], { encoding: 'utf8' })
result.leftOver = leftover.split(/\s+/).filter(Boolean).map(Number)
for (const pid of result.leftOver) process.kill(own(pid), 'SIGKILL')

Object.assign(result, await measureTrial(out, tool))
writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 2))
console.log(JSON.stringify({ ...result, memory: memory.length }))
