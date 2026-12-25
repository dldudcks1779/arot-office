/**
 * The part of THIRD-PARTY-NOTICES.txt about voice notes. It is written once they
 * are released (apps/voice/release.json); gen-third-party-notices.mjs calls it.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { licenseText } from './license-text.mjs'

/** Visual Studio's Redist.txt names these files as ones that may be passed on. */
const VC_RUNTIME = `msvcp140.dll, vcruntime140.dll and vcruntime140_1.dll lie beside the speech engine in
the Windows package. Copyright (c) Microsoft Corporation. All rights reserved.

They are "Distributable Code" of Microsoft Visual Studio and are passed on unmodified
under its license terms, as a part of this application only. The licenses of this
application and of the other components do not apply to them: you may use them only
together with this application, and may not remove their notices, reverse engineer,
decompile or disassemble them except where the law allows it, or pass them on by
themselves. Microsoft gives no warranty for them and is not liable for damages in
connection with this application.`

const read = (path) => readFileSync(path, 'utf8').trim()

/** the licenses inside one prepared engine (vendor/speech-kit/prepare.mjs) */
function engineTexts(kit) {
  const modules = join(kit, 'node_modules')
  const texts = new Map()
  for (const name of ['transcribe-cpp', 'koffi']) {
    texts.set(name, licenseText(name, join(modules, name)))
  }
  const native = join(modules, '@transcribe-cpp')
  for (const name of existsSync(native) ? readdirSync(native) : []) {
    const dir = join(native, name, 'licenses')
    for (const file of existsSync(dir) ? readdirSync(dir).sort() : []) {
      texts.set(`transcribe-cpp, ${file}`, read(join(dir, file)))
    }
  }
  return texts
}

/**
 * @param {{
 *   root: string,
 *   crates: { name: string, dir: string | null }[] | null,
 *   crateSection: (crates: object[]) => string,
 *   sub: (title: string) => string,
 *   gap: (message: string) => void,
 *   hasEngine: boolean,
 * }} with_ `hasEngine`: false for the one package without it, Windows on ARM
 */
export function voiceSection({ root, crates, crateSection, sub, gap, hasEngine }) {
  let out = `
ieum-voice-recorder and ieum-voice-tool (packages/voice-recorder/native) ship in
resources/native. They are built with the crates below and with libopus.
`
  if (crates === null) {
    gap('cargo metadata failed for packages/voice-recorder/native (is cargo on PATH?)')
    out += '\ncargo metadata unavailable at generation time; see'
    out += ' packages/voice-recorder/native/Cargo.lock for the full crate list.\n'
  } else {
    out += crateSection(crates)
    const opus = crates.find(({ name }) => name === 'opusic-sys')?.dir
    const copying = join(opus ?? '', 'opus', 'COPYING')
    if (opus && existsSync(copying)) {
      out += sub('libopus — BSD-3-Clause') + `${read(copying)}\n`
    } else {
      gap('the license of libopus was not found (opusic-sys/opus/COPYING)')
    }
  }
  if (!hasEngine) return out

  const kits = join(root, 'packages/speech/out/kit')
  const texts = new Map()
  for (const name of existsSync(kits) ? readdirSync(kits) : []) {
    if (!existsSync(join(kits, name, '.stamp'))) continue
    for (const [title, text] of engineTexts(join(kits, name))) if (text) texts.set(title, text)
  }
  if (!texts.has('transcribe-cpp') || !texts.has('koffi')) {
    gap('the speech engine is not prepared (run "node tools/prepare-voice.mjs")')
  }
  for (const [title, text] of texts) out += sub(`Speech engine: ${title}`) + `${text}\n`

  out += sub('Speech models')
  out += `
Silero VAD ships with the speech engine. The other two are not in this package: the app
fetches them when the person first asks to have speech written down.
`
  const licenses = join(root, 'vendor/speech-kit/licenses')
  for (const file of readdirSync(licenses).sort()) {
    out += sub(`Speech models: ${file}`) + `${read(join(licenses, file))}\n`
  }
  return out + sub('Microsoft Visual C++ runtime (Windows)') + `${VC_RUNTIME}\n`
}
