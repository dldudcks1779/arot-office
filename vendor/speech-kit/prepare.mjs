/**
 * Build step of whatever hears speech (the video editor, voice notes): puts the
 * engine at packages/speech/out/kit/<platform>-<arch>/, where packages/speech
 * looks for it.
 *
 *   node_modules/      transcribe.cpp (MIT) with its Node binding, and the
 *                      binding's own dependency
 *   <detector>.gguf    the small model that tells speech from other sound
 *   licenses/          of the detector and of the two models the app fetches
 *   .stamp             written last: without it there is no engine here
 *
 * Everything is pinned in kit.json by address and integrity hash. The part that
 * computes on a graphics card is left out: it is three quarters of the size and
 * no faster on the chips ordinary computers have. The two large models are not
 * here: the app fetches them when the person first asks (packages/speech/src/models.ts).
 *
 * A platform kit.json does not name gets nothing, and the app says that this
 * computer cannot write down speech. Any failure exits non-zero.
 *
 *   node vendor/speech-kit/prepare.mjs [--platform darwin] [--arch arm64]
 *
 * Without arguments it is the computer the build runs on.
 */
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { globToRegExp } from '../drawio/bundle.mjs'
import { ensurePackage, packageFiles } from '../video-kit/bundle.mjs'

const DIR = dirname(fileURLToPath(import.meta.url))
const KITS = join(DIR, '..', '..', 'packages', 'speech', 'out', 'kit')
const LICENSES = join(DIR, 'licenses')

async function prepare() {
  const { values } = parseArgs({
    options: { platform: { type: 'string' }, arch: { type: 'string' } },
  })
  const here = `${process.platform}-${process.arch}`
  const platform = `${values.platform ?? process.platform}-${values.arch ?? process.arch}`
  const config = JSON.parse(readFileSync(join(DIR, 'kit.json'), 'utf8'))
  const own = config.platforms[platform]
  if (!own) return console.log(`speech kit: none for ${platform}`)
  const out = join(KITS, platform)
  const stamp = createHash('sha256')
    .update(platform)
    .update(JSON.stringify(config))
    .update(readFileSync(fileURLToPath(import.meta.url)))
    .digest('hex')
  const stampFile = join(out, '.stamp')
  if (existsSync(stampFile) && readFileSync(stampFile, 'utf8') === stamp) return

  const left = config.remove.map(globToRegExp)
  const packages = [...config.common, ...own]
  const fetched = await Promise.all(
    [...packages, config.detector].map((one) =>
      ensurePackage(one, { cacheDir: join(DIR, '.cache') }),
    ),
  )
  rmSync(out, { recursive: true, force: true })
  let size = 0
  for (const [i, { name }] of packages.entries()) {
    for (const { path, bytes } of packageFiles(fetched[i])) {
      if (left.some((pattern) => pattern.test(path))) continue
      const file = join(out, 'node_modules', ...name.split('/'), ...path.split('/'))
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, bytes)
      size += bytes.length
    }
  }
  writeFileSync(join(out, config.detector.file), fetched.at(-1))
  cpSync(LICENSES, join(out, 'licenses'), { recursive: true })
  if (platform === here) {
    // what was left out was not needed: the engine loads
    const engine = join(out, 'node_modules', 'transcribe-cpp', 'dist', 'index.js')
    const { getAvailableBackends } = await import(pathToFileURL(engine).href)
    if (!getAvailableBackends().some(({ kind }) => kind === 'cpu')) {
      throw new Error('the engine does not run on this computer')
    }
  }
  writeFileSync(stampFile, stamp)
  console.log(`speech kit: ${Math.round(size / 1e6)} MB for ${platform}`)
}

try {
  await prepare()
} catch (err) {
  console.error(`speech kit: ${err.message}`)
  process.exit(1)
}
