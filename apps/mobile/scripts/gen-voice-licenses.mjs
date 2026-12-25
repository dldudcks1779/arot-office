/**
 * The licenses of what is linked into the two libraries of voice notes
 * (plugins/tauri-plugin-ieum-mobile/voice and hear), written to apps/mobile/licenses.
 * Run it again when one of the two Cargo.lock files changes:
 *
 *   node apps/mobile/scripts/gen-voice-licenses.mjs
 *
 * The texts come from the crates themselves, in cargo's own copy of them.
 * tests/voice-recorder-native.test.ts tells when the list is out of date.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { licenseFiles } from '../../../tools/license-text.mjs'

const mobile = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const plugin = join(mobile, 'src-tauri/plugins/tauri-plugin-ieum-mobile')
const TARGETS = [
  'aarch64-linux-android',
  'armv7-linux-androideabi',
  'x86_64-linux-android',
  'i686-linux-android',
  'aarch64-apple-ios',
  'aarch64-apple-ios-sim',
]

const cargo = (folder, ...args) =>
  execFileSync(
    'cargo',
    [...args, '--locked', '--manifest-path', join(plugin, folder, 'Cargo.toml')],
    {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  )

/** @type {Map<string, { license: string, repository: string | null, dir: string }>} by name and version */
const crates = new Map()
for (const folder of ['voice', 'hear']) {
  const { packages } = JSON.parse(cargo(folder, 'metadata', '--format-version', '1'))
  const known = new Map(packages.map((p) => [`${p.name} ${p.version}`, p]))
  for (const target of TARGETS) {
    // Only what ends up in the library: no build scripts, no macros, no tests.
    const tree = ['tree', '-e', 'normal,no-proc-macro', '--target', target, '--prefix', 'none']
    for (const line of cargo(folder, ...tree, '--format', '{p}').split('\n')) {
      const [, name, version] = /^(\S+) v(\S+)/.exec(line) ?? []
      const found = known.get(`${name} ${version}`)
      if (!found || found.source === null) continue
      crates.set(`${name} ${version}`, {
        license: found.license,
        repository: found.repository,
        dir: dirname(found.manifest_path),
      })
    }
  }
}
const dirOf = (name) => [...crates].find(([crate]) => crate.startsWith(`${name} `))[1].dir

/** Where a crate leaves the choice, the MIT license is taken: it is the one with the copyright line. */
function termsOf(crate, dir) {
  const files = licenseFiles(dir)
  const mit = files.filter((file) => /MIT/i.test(file))
  const texts = (mit.length > 0 ? mit : files).map((file) => readFileSync(join(dir, file), 'utf8'))
  if (texts.length === 0) throw new Error(`no license text in ${crate}`)
  return texts.map((text) => text.replace(/\r\n/g, '\n').trim()).join('\n\n')
}

const names = [...crates.keys()].sort()
const byText = new Map()
for (const crate of names) {
  const text = termsOf(crate, crates.get(crate).dir)
  byText.set(text, [...(byText.get(text) ?? []), crate])
}
const apache = readFileSync(join(dirOf('claxon'), 'license'), 'utf8').trim()
const list = names.map((crate) => {
  const { license, repository } = crates.get(crate)
  return `  ${crate}  —  ${license}\n    ${repository}`
})
const texts = [...byText]
  .filter(([text]) => text !== apache)
  .map(([text, of]) => `${'-'.repeat(72)}\n${of.join(', ')}\n${'-'.repeat(72)}\n\n${text}`)

const write = (name, text) => writeFileSync(join(mobile, 'licenses', name), `${text}\n`)
write('Apache-2.0.txt', apache)
write('libopus.txt', readFileSync(join(dirOf('opusic-sys'), 'opus/COPYING'), 'utf8').trim())
// Two parts of ggml by others, whose terms stand only at the top of the code.
const engine = join(dirOf('transcribe-cpp-sys'), 'ggml/src/ggml-cpu')
const terms = (file, comment) => {
  const [found] =
    comment.exec(readFileSync(join(engine, file), 'utf8').replace(/\r\n/g, '\n')) ?? []
  if (!found?.includes('Copyright')) throw new Error(`no terms in ${file}`)
  return found.replace(/^\/\/ ?/gm, '').trim()
}
write(
  'ggml-parts.txt',
  `Parts of ggml by others.

llamafile/sgemm.cpp

${terms('llamafile/sgemm.cpp', /^(\/\/.*\n)+/)}

ops.cpp

${terms('ops.cpp', /^\/\/ YaRN algorithm.*\n(\/\/.*\n)*/m)}`,
)
write(
  'voice-crates.txt',
  `The Rust crates linked into the libraries that record, open sound files and write down
what was said. The Apache License, Version 2.0, is in full under "Apache-2.0".

${list.join('\n')}

${texts.join('\n\n')}`,
)
