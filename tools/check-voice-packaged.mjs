#!/usr/bin/env node
/**
 * Looks into a packed app: nothing of voice notes is there before they are
 * released (apps/voice/release.json), and all of it afterwards. Then the parts
 * are also run, as far as this computer can; no microphone is opened.
 *
 *   node tools/check-voice-packaged.mjs <resources folder> [--arch arm64]
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    arch: { type: 'string', default: process.arch },
    // for the test of this check, whatever apps/voice/release.json says
    'as-released': { type: 'boolean', default: false },
    'as-unreleased': { type: 'boolean', default: false },
  },
})
const dir = resolve(positionals[0] ?? '')
const { platform } = process
const { arch } = values
const exe = platform === 'win32' ? '.exe' : ''
const released =
  values['as-released'] ||
  (!values['as-unreleased'] &&
    JSON.parse(readFileSync(join(ROOT, 'apps/voice/release.json'), 'utf8')).released)

const fail = (message) => {
  console.error(`::error::voice notes: ${message}`)
  process.exit(1)
}
if (!existsSync(join(dir, 'native'))) fail(`${dir} is not the resources folder of a packed app`)

function checkAbsent() {
  const found = readdirSync(join(dir, 'native'))
    .filter((name) => name.startsWith('ieum-voice'))
    .map((name) => `native/${name}`)
  for (const path of ['speech/host', 'speech/kit', 'modules/voice', 'voice.ico']) {
    if (existsSync(join(dir, path))) found.push(path)
  }
  const plist = join(dir, '..', 'Info.plist')
  if (existsSync(plist) && readFileSync(plist, 'utf8').includes('voicenote')) found.push(plist)
  if (found.length > 0) fail(`not released, but in the package: ${found.join(', ')}`)
}

const kit = join('speech/kit', `${platform}-${arch}`)
const engine = join(kit, 'node_modules/transcribe-cpp/dist/index.js')
const tool = `native/ieum-voice-tool${exe}`
const recorder = `native/ieum-voice-recorder${exe}`

function checkPresent() {
  const wanted = [recorder, tool, 'speech/host/run.mjs', 'modules/voice']
  // the only one without an engine
  const hasKit = !(platform === 'win32' && arch === 'arm64')
  if (hasKit) wanted.push(join(kit, '.stamp'), engine)
  if (hasKit && platform === 'win32') {
    const beside = join(kit, 'node_modules/@transcribe-cpp/win32-x64-cpu-vulkan')
    for (const name of ['msvcp140', 'vcruntime140', 'vcruntime140_1']) {
      wanted.push(join(beside, `${name}.dll`))
    }
  }
  const missing = wanted.filter((path) => !existsSync(join(dir, path)))
  if (missing.length > 0) fail(`missing in the package: ${missing.join(', ')}`)
  if (platform === 'darwin') {
    // without it, a Mac gives both of them silence for a microphone
    for (const path of [recorder, '../MacOS/IeumOffice']) {
      const signed = spawnSync('codesign', ['-d', '--entitlements', ':-', join(dir, path)])
      if (!String(signed.stdout).includes('device.audio-input')) {
        fail(`${path} may not ask for the microphone`)
      }
    }
  }
  return hasKit
}

/** One second of a tone into Opus and back: what is packed can be run. */
function runPrograms() {
  const work = mkdtempSync(join(tmpdir(), 'voice-'))
  try {
    const pcm = Buffer.alloc(48_000 * 2)
    for (let i = 0; i < 48_000; i++) {
      pcm.writeInt16LE(Math.round(9000 * Math.sin(i / 19)), i * 2)
    }
    const file = join(work, '0001.opus')
    const sound = ['--pcm', 's16', '--rate', '48000', '--channels', '1']
    const made = spawnSync(join(dir, tool), ['convert', ...sound, '--opus', file], { input: pcm })
    if (made.status !== 0) fail(`${tool} ended with ${made.status ?? made.error}`)
    const range = ['range', '--in', file, '--from-ms', '0', '--to-ms', '500']
    const back = spawnSync(join(dir, tool), range)
    if (back.stdout?.length !== 500 * 16 * 2) fail(`${tool} gave no sound back`)
    // without an order it says so and opens no microphone
    const { status, error } = spawnSync(join(dir, recorder), [], { timeout: 20_000 })
    if (status !== 2) fail(`${recorder} ended with ${status ?? error}`)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

async function runEngine() {
  const { getAvailableBackends } = await import(pathToFileURL(join(dir, engine)).href)
  if (!getAvailableBackends().some(({ kind }) => kind === 'cpu')) fail('the engine does not run')
  if (platform !== 'win32') return
  const { sharedObjects } = process.report.getReport()
  const runtime = sharedObjects.find((path) => /msvcp140\.dll$/i.test(path))
  if (!runtime?.toLowerCase().includes('transcribe-cpp')) {
    fail(`the engine took the Visual C++ runtime from ${runtime}`)
  }
}

if (released) {
  const hasKit = checkPresent()
  if (arch === process.arch) {
    runPrograms()
    if (hasKit) await runEngine()
  }
  console.log(`voice notes: all there (${platform}-${arch})`)
} else {
  checkAbsent()
  console.log('voice notes: not released, and nothing of them is in the package')
}
