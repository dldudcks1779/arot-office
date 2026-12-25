/**
 * Makes the pack a person adds to get the video editor (decision 0254): the
 * prepared editing kit (apps/video/out/kit) and the media tools pinned in
 * vendor/ffmpeg/kit.json, in one zstd-compressed tar.
 *
 *   node vendor/video-kit/pack.mjs [--platform win32] [--arch x64] [--quick]
 *
 * Output, in apps/video/out/pack/:
 *   ieum-video-<platform>-<arch>-<id>.tar.zst   the pack
 *   pack.json                                   its entry for apps/video/release.json
 *
 * A development run offers the pack of pack.json in Settings. For a release,
 * the pack goes to a GitHub release and its entry, with that address, into
 * apps/video/release.json. `--quick` compresses less, for a try.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { constants, zstdCompressSync } from 'node:zlib'
import JSZip from 'jszip'
import { globToRegExp } from '../drawio/bundle.mjs'
import { KIT_OUT, prepareKit } from './bundle.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const FFMPEG = join(ROOT, 'vendor', 'ffmpeg')
const OUT = join(ROOT, 'apps', 'video', 'out', 'pack')
const BLOCK = 512

/** A name as a ustar header has it: 100 bytes, and up to 155 of its folders before them. */
function tarName(name) {
  if (Buffer.byteLength(name) <= 100) return { name, prefix: '' }
  for (let at = name.indexOf('/'); at > 0; at = name.indexOf('/', at + 1)) {
    const [prefix, rest] = [name.slice(0, at), name.slice(at + 1)]
    if (Buffer.byteLength(prefix) <= 155 && Buffer.byteLength(rest) <= 100) {
      return { name: rest, prefix }
    }
  }
  throw new Error(`the name is too long for a pack: ${name}`)
}

/** A tar of plain files. The same files give the same bytes: no times, no owners. */
export function tarOf(files) {
  const parts = []
  for (const { path, bytes, runs = false } of files) {
    const { name, prefix } = tarName(path)
    const header = Buffer.alloc(BLOCK)
    const octal = (value, length) => `${value.toString(8).padStart(length - 1, '0')}\0`
    header.write(name, 0)
    header.write(octal(runs ? 0o755 : 0o644, 8), 100)
    header.write(octal(0, 8), 108)
    header.write(octal(0, 8), 116)
    header.write(octal(bytes.length, 12), 124)
    header.write(octal(0, 12), 136)
    header.write('        ', 148)
    header.write('0', 156)
    header.write('ustar\0' + '00', 257)
    header.write(prefix, 345)
    const sum = header.reduce((all, byte) => all + byte, 0)
    header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148)
    parts.push(header, bytes, Buffer.alloc((BLOCK - (bytes.length % BLOCK)) % BLOCK))
  }
  parts.push(Buffer.alloc(2 * BLOCK))
  return Buffer.concat(parts)
}

function filesOf(dir, under) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== '.stamp')
    .map((entry) => join(entry.parentPath, entry.name))
    .map((file) => ({
      path: `${under}/${file.slice(dir.length + 1).replaceAll('\\', '/')}`,
      bytes: readFileSync(file),
    }))
}

async function mediaTools(platform) {
  const pinned = JSON.parse(readFileSync(join(FFMPEG, 'kit.json'), 'utf8'))[platform]
  if (!pinned) throw new Error(`vendor/ffmpeg/kit.json has no media tools for ${platform}`)
  const cached = join(FFMPEG, '.cache', `${pinned.sha256}.zip`)
  const hashed = (bytes) => createHash('sha256').update(bytes).digest('hex') === pinned.sha256
  let archive = existsSync(cached) ? readFileSync(cached) : null
  if (!archive || !hashed(archive)) {
    console.log(`media tools ${pinned.version}: downloading ...`)
    const response = await fetch(pinned.url)
    if (!response.ok) throw new Error(`${pinned.url}: HTTP ${response.status}`)
    archive = Buffer.from(await response.arrayBuffer())
    if (!hashed(archive)) throw new Error('the media tools are not the pinned ones')
    mkdirSync(dirname(cached), { recursive: true })
    writeFileSync(cached, archive)
  }
  const keep = pinned.keep.map(globToRegExp)
  const zip = await JSZip.loadAsync(archive)
  const found = []
  for (const entry of Object.values(zip.files)) {
    const path = entry.name.replace(/^[^/]+\//, '')
    if (entry.dir || !keep.some((pattern) => pattern.test(path))) continue
    const bytes = await entry.async('nodebuffer')
    found.push({ path: `ffmpeg/${path}`, bytes, runs: path.startsWith('bin/') })
  }
  for (const [i, pattern] of keep.entries()) {
    if (!found.some(({ path }) => pattern.test(path.slice('ffmpeg/'.length)))) {
      throw new Error(`the media tools have no ${pinned.keep[i]}`)
    }
  }
  return found
}

async function makePack({ platform, quick }) {
  await prepareKit()
  const files = [...filesOf(KIT_OUT, 'kit'), ...(await mediaTools(platform))].sort((a, b) =>
    a.path < b.path ? -1 : 1,
  )
  const tar = tarOf(files)
  const pack = zstdCompressSync(tar, {
    params: {
      [constants.ZSTD_c_compressionLevel]: quick ? 3 : 19,
      [constants.ZSTD_c_enableLongDistanceMatching]: 1,
      [constants.ZSTD_c_nbWorkers]: 6,
      [constants.ZSTD_c_checksumFlag]: 1,
    },
  })
  const sha256 = createHash('sha256').update(pack).digest('hex')
  rmSync(OUT, { recursive: true, force: true })
  mkdirSync(OUT, { recursive: true })
  const file = join(OUT, `ieum-video-${platform}-${sha256.slice(0, 16)}.tar.zst`)
  writeFileSync(file, pack)
  const entry = {
    url: pathToFileURL(file).href,
    bytes: pack.length,
    sha256,
    unpacked: tar.length,
  }
  writeFileSync(join(OUT, 'pack.json'), `${JSON.stringify({ [platform]: entry }, null, 2)}\n`)
  const mb = (bytes) => `${Math.round(bytes / 1e6)} MB`
  console.log(`${file}\n${files.length} files, ${mb(tar.length)}, packed ${mb(pack.length)}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({
    options: {
      platform: { type: 'string', default: process.platform },
      arch: { type: 'string', default: process.arch },
      quick: { type: 'boolean', default: false },
    },
  })
  try {
    await makePack({ platform: `${values.platform}-${values.arch}`, quick: values.quick })
  } catch (err) {
    console.error(`video pack: ${err.message}`)
    process.exit(1)
  }
}
