/**
 * What only the real models can show. Not part of the tests: it needs the kit
 * (`node vendor/speech-kit/prepare.mjs`), both models under their own names in
 * one folder, and for a packed sound `ieum-voice-tool`
 * (`npm run native:build -w @genoffice/voice-recorder`).
 *
 *   npx tsx packages/speech/scripts/check-models.ts <models> silence
 *       30 seconds without anybody speaking must give no text
 *
 *   npx tsx packages/speech/scripts/check-models.ts <models> hear <sound>
 *       [--minutes n]       only the beginning
 *       [--language ko]
 *       [--kill n]          ends the process in the middle of a piece, every n pieces, and goes on
 *       [--out file]        the records, as in heard.json
 *       Says how fast it was, how many voices turned out to be one person
 *       (`one person: 3` is one group of three voices), and the most memory each
 *       process took. The sound is anything `ieum-voice-tool` reads, or bare
 *       16 kHz numbers (.s16, .f32). Run one at a time, on a quiet computer.
 *
 * It prints counts and times, never what was said.
 */
import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { addRecord, heardLine, type Heard, type HeardRecord } from '@genoffice/voice-note'
import { Speech, type NoteToHear } from '../src'
import { nodeHost } from '../tests/node-host'

const ROOT = resolve(import.meta.dirname, '..')
const EXE = process.platform === 'win32' ? '.exe' : ''
const TOOL = resolve(ROOT, `../voice-recorder/native/target/release/ieum-voice-tool${EXE}`)

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    minutes: { type: 'string' },
    language: { type: 'string', default: 'auto' },
    kill: { type: 'string' },
    out: { type: 'string' },
  },
})
const [models = '', command, file = ''] = positionals

let kill = () => {}
/** The most memory each process took, in MB: all of it, and what no other can share. */
const peaks = new Map<string, [number, number]>()
let step = ''
const speech = new Speech({
  kit: join(ROOT, 'out', 'kit', `${process.platform}-${process.arch}`),
  host: join(ROOT, 'host'),
  models: resolve(models),
  olderModels: [],
  fetch: () => Promise.reject(new Error('put the models there first')),
  start: (script) => {
    const host = nodeHost(script)
    kill = () => host.kill()
    const name = `${step} ${host.pid()}`
    const watch = setInterval(() => memoryOf(host.pid()!, (now) => peaks.set(name, now)), 3000)
    host.onExit(() => clearInterval(watch))
    return host
  },
})

function memoryOf(pid: number, tell: (megabytes: [number, number]) => void) {
  if (process.platform !== 'win32') return
  const ask = `$p=Get-Process -Id ${pid};"$($p.PeakWorkingSet64) $($p.PeakPagedMemorySize64)"`
  execFile('powershell', ['-NoProfile', '-Command', ask], (error, out) => {
    const [all, own] = out
      .trim()
      .split(' ')
      .map((bytes) => Math.round(Number(bytes) / 1e6))
    if (!error && all && own) tell([all, own])
  })
}

async function hear(note: Omit<NoteToHear, 'known' | 'fromMs' | 'gaps'>, every = Infinity) {
  const got: { heard: Heard | null } = { heard: null }
  const records: HeardRecord[] = []
  for (;;) {
    let pieces = 0
    const { heard } = got
    const known = !heard ? 'nothing' : heard.stretches === null ? 'start' : 'voices'
    const fromMs = heard?.nextMs ?? 0
    try {
      await speech.hearNote(
        { ...note, gaps: [], known, fromMs },
        {
          signal: new AbortController().signal,
          onRecord: (record) => {
            got.heard = addRecord(got.heard, record)
            records.push(record)
            // a little into the next piece
            if (record.kind === 'piece' && ++pieces >= every) setTimeout(() => kill(), 1500)
          },
          onProgress: (progress) => (step = progress.step),
        },
      )
      return { heard: got.heard!, records }
    } catch (error) {
      if (pieces < every) throw error
      console.log(`ended at ${got.heard!.nextMs} ms, going on`)
    }
  }
}

if (command === 'silence') {
  const dir = mkdtempSync(join(tmpdir(), 'speech-check-'))
  let seed = 7
  const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5
  const kinds: Record<string, (i: number) => number> = {
    'digital silence': () => 0,
    'a quiet room': () => random() * 0.002,
    'a fan': (i) => random() * 0.02 + Math.sin(i / 42) * 0.01,
  }
  for (const [kind, sample] of Object.entries(kinds)) {
    const path = join(dir, 'silence.s16')
    const samples = Int16Array.from({ length: 30 * 16000 }, (_, i) => Math.round(sample(i) * 32768))
    writeFileSync(path, samples)
    for (const language of ['auto', 'ko', 'en']) {
      const sounds = [{ path, startMs: 0, durationMs: 30_000, raw: 's16' as const }]
      const { heard } = await hear({ sounds, durationMs: 30_000, language })
      const letters = heard.pieces.flatMap(({ words }) => words).length
      console.log(`${kind}, ${language}: ${letters} words, ${heard.stretches?.length} voices`)
      if (letters > 0) process.exitCode = 1
    }
  }
  rmSync(dir, { recursive: true, force: true })
} else if (command === 'hear' && file) {
  const raw = /\.(s16|f32)$/.exec(file)?.[1] as 's16' | 'f32' | undefined
  const whole = raw
    ? Math.floor(statSync(file).size / (raw === 's16' ? 32 : 64))
    : Number(
        JSON.parse(execFileSync(TOOL, ['measure', '--in', file], { encoding: 'utf8' })).durationMs,
      )
  const durationMs = Math.min(whole, Number(values.minutes ?? Infinity) * 60_000)
  const sounds = [{ path: file, startMs: 0, durationMs, ...(raw && { raw }) }]
  const began = performance.now()
  const note = { sounds, durationMs, language: values.language, tool: TOOL }
  const { heard, records } = await hear(note, Number(values.kill ?? Infinity))
  const seconds = (performance.now() - began) / 1000
  const stretches = heard.stretches ?? []
  const known = { known: 'voices', fromMs: durationMs, gaps: [] } as const
  let alike = heard.alike
  await speech.hearNote(
    { ...note, ...known, alike: 'only', stretches },
    {
      signal: new AbortController().signal,
      onRecord: (record) => {
        records.push(record)
        if (record.kind === 'alike') alike = record.groups
      },
      onProgress: (progress) => (step = progress.step),
    },
  )
  const toCompare = (performance.now() - began) / 1000 - seconds
  if (values.out) writeFileSync(values.out, records.map(heardLine).join(''))
  console.log(
    `${(durationMs / 60_000).toFixed(1)} minutes in ${seconds.toFixed(0)} s (${(durationMs / 1000 / seconds).toFixed(1)}x),`,
    `${heard.pieces.length} pieces, ${heard.pieces.flatMap(({ words }) => words).length} words,`,
    `${new Set(heard.stretches?.map(({ voice }) => voice)).size} voices, to the end: ${heard.nextMs === durationMs}`,
  )
  const sizes = alike?.map((group) => group.length)
  console.log(
    `  one person: ${sizes ? sizes.join(', ') || 'none' : 'no answer'}, in ${toCompare.toFixed(0)} s`,
  )
  for (const [name, [all, own]] of peaks) console.log(`  ${name}: ${all} MB, ${own} of its own`)
} else {
  console.log(readFileSync(import.meta.filename, 'utf8').split('*/')[0])
  process.exitCode = 2
}
