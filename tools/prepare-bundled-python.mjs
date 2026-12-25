#!/usr/bin/env node
/**
 * Prepares the shared Python runtime the installers ship
 * (apps/shell/build/bundled-python.lock.json pins everything it uses).
 *
 *   node tools/prepare-bundled-python.mjs [--platform win32|darwin|linux] [--arch x64|arm64]
 *   node tools/prepare-bundled-python.mjs --lock      # refresh the wheel hashes from PyPI
 *
 * Output: apps/shell/python-runtime/<platform>-<arch>/ (gitignored), which
 * electron-builder copies to resources/python. Steps:
 *   1. download the python-build-standalone archive and check its SHA-256;
 *   2. install the pinned wheels (no dependency resolution, hashes required,
 *      binary wheels only) into its site-packages. pip runs on a Python that
 *      executes on this host: the target itself, or for another platform or
 *      arch the host's own pinned runtime kept in the cache, with pip's
 *      --platform options naming the target;
 *   3. trim what a runtime does not need (pip, headers, import libraries,
 *      Tcl/Tk, test folders, byte-code caches) and add the python / python3
 *      names agents look up on PATH;
 *   4. when the result runs on this host, import the self-check modules.
 * The folder is written only when every step succeeded; a stamp file makes a
 * second run with the same lock a no-op. Exit code 0 = ready, 1 = failed
 * (the packaging hook then ships that platform without Python).
 */

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const LOCK_PATH = join(REPO_ROOT, 'apps/shell/build/bundled-python.lock.json')
const DEFAULT_OUT = join(REPO_ROOT, 'apps/shell/python-runtime')
const STAMP = 'ieum-python.json'
// bump when the trim or shim steps change, so cached folders are rebuilt
const LAYOUT_VERSION = 2

// pip --platform values per target. pip widens a macOS tag to every older
// macOS version (and universal2); manylinux tags are listed one by one.
// macOS names 13.0: pypdfium2 (needed by pdfplumber) ships macOS 13 wheels
// only; every other pinned package resolves to an older-macOS wheel.
const PIP_PLATFORMS = {
  'win32-x64': ['win_amd64'],
  'darwin-arm64': ['macosx_13_0_arm64'],
  'darwin-x64': ['macosx_13_0_x86_64'],
  'linux-x64': [
    ...Array.from({ length: 12 }, (_, i) => `manylinux_2_${28 - i}_x86_64`),
    'manylinux2014_x86_64',
    'manylinux2010_x86_64',
    'manylinux1_x86_64',
  ],
}

function parseArgs(argv) {
  const out = { platform: process.platform, arch: process.arch, outDir: DEFAULT_OUT, lock: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--platform') out.platform = argv[++i]
    else if (a === '--arch') out.arch = argv[++i]
    else if (a === '--out') out.outDir = resolve(argv[++i])
    else if (a === '--lock') out.lock = true
    else throw new Error(`unknown argument ${a}`)
  }
  return out
}

const readLock = () => JSON.parse(readFileSync(LOCK_PATH, 'utf8'))

async function sha256File(file) {
  const hash = createHash('sha256')
  await pipeline(createReadStream(file), hash)
  return hash.digest('hex')
}

async function download(url, file, sha256) {
  if (existsSync(file) && (await sha256File(file)) === sha256) return
  mkdirSync(dirname(file), { recursive: true })
  const res = await fetch(url, { redirect: 'follow' })
  if (!res.ok || !res.body) throw new Error(`download failed (${res.status}): ${url}`)
  const part = `${file}.part`
  await pipeline(Readable.fromWeb(res.body), createWriteStream(part))
  const got = await sha256File(part)
  if (got !== sha256) {
    rmSync(part, { force: true })
    throw new Error(`SHA-256 mismatch for ${url}: expected ${sha256}, got ${got}`)
  }
  renameSync(part, file)
}

// Windows' own bsdtar: a Git-for-Windows GNU tar on PATH reads "C:\..." as a
// remote host name.
function tarCommand() {
  if (process.platform !== 'win32') return 'tar'
  const systemTar = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')
  return existsSync(systemTar) ? systemTar : 'tar'
}

/** Extracts the archive's top-level python/ folder to dest. */
function extractRuntime(archive, dest) {
  const work = `${dest}.extract`
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  execFileSync(tarCommand(), ['-xzf', archive, '-C', work], { stdio: 'inherit' })
  rmSync(dest, { recursive: true, force: true })
  renameSync(join(work, 'python'), dest)
  rmSync(work, { recursive: true, force: true })
}

const isWin = (key) => key.startsWith('win32-')
const exeIn = (dir, key) => (isWin(key) ? join(dir, 'python.exe') : join(dir, 'bin', 'python3'))
const sitePackages = (dir, key, pyMinor) =>
  isWin(key)
    ? join(dir, 'Lib', 'site-packages')
    : join(dir, 'lib', `python${pyMinor}`, 'site-packages')

/** A pip that runs on this machine: the host's pinned runtime, untrimmed, in the cache. */
async function hostRunner(lock, cacheDir) {
  const hostKey = `${process.platform}-${process.arch}`
  const runtime = lock.runtimes[hostKey]
  if (!runtime) throw new Error(`no pinned Python runtime runs on this host (${hostKey})`)
  const dir = join(cacheDir, `runner-${hostKey}`)
  const exe = exeIn(dir, hostKey)
  if (!existsSync(exe)) {
    const archive = join(cacheDir, runtime.url.split('/').pop())
    await download(runtime.url, archive, runtime.sha256)
    extractRuntime(archive, dir)
  }
  return exe
}

/**
 * The pin for one target: a package may name another version for a target
 * its current release has no wheel for (overrides: { "<platform>-<arch>": { version, sha256 } }).
 */
const pinFor = (p, key) => p.overrides?.[key] ?? p

function requirementsText(lock, key) {
  return (
    lock.packages
      .map((p) => {
        const pin = pinFor(p, key)
        return `${p.name}==${pin.version} ${pin.sha256.map((h) => `--hash=sha256:${h}`).join(' ')}`
      })
      .join('\n') + '\n'
  )
}

function installWheels(runner, lock, key, site, cacheDir, stagingRoot) {
  const req = join(stagingRoot, 'requirements.txt')
  writeFileSync(req, requirementsText(lock, key))
  const [major, minor] = lock.python.split('.')
  const args = [
    '-I',
    '-m',
    'pip',
    'install',
    '--disable-pip-version-check',
    '--no-input',
    '--no-deps',
    '--require-hashes',
    '--only-binary=:all:',
    '--no-compile',
    '--target',
    site,
    '--python-version',
    `${major}.${minor}`,
    '--implementation',
    'cp',
    '--abi',
    `cp${major}${minor}`,
    ...PIP_PLATFORMS[key].flatMap((p) => ['--platform', p]),
    '--cache-dir',
    join(cacheDir, 'pip'),
    '-r',
    req,
  ]
  execFileSync(runner, args, { stdio: 'inherit' })
  rmSync(req, { force: true })
}

function removeAll(paths) {
  for (const p of paths) rmSync(p, { recursive: true, force: true })
}

/** Folder names that never ship anywhere in the tree. */
const PRUNED_DIR_NAMES = new Set(['__pycache__', 'test', 'tests'])

function pruneTree(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    const st = lstatSync(p)
    if (!st.isDirectory()) continue
    if (PRUNED_DIR_NAMES.has(name)) rmSync(p, { recursive: true, force: true })
    else pruneTree(p)
  }
}

function trim(dir, key, site, pyMinor) {
  const stdlib = isWin(key) ? join(dir, 'Lib') : join(dir, 'lib', `python${pyMinor}`)
  // pip and its bootstrap: the shipped runtime lives in a read-only, signed
  // app folder that nothing may install into
  removeAll(
    readdirSync(site)
      .filter((n) => /^pip([-_.]|$)/.test(n))
      .map((n) => join(site, n)),
  )
  // console scripts pip --target leaves beside the packages
  removeAll([join(site, 'bin'), join(stdlib, 'ensurepip')])
  // Tcl/Tk and the programs built on it
  removeAll(['tkinter', 'idlelib', 'turtledemo', 'turtle.py'].map((n) => join(stdlib, n)))
  if (isWin(key)) {
    removeAll(['Scripts', 'include', 'libs', 'tcl'].map((n) => join(dir, n)))
    removeAll(
      readdirSync(join(dir, 'DLLs'))
        .filter((n) => /^(_tkinter|tcl|tk)/i.test(n))
        .map((n) => join(dir, 'DLLs', n)),
    )
  } else {
    removeAll(['include', 'share'].map((n) => join(dir, n)))
    const lib = join(dir, 'lib')
    removeAll(
      readdirSync(lib)
        .filter((n) => /^(pkgconfig|tcl|tk|itcl|thread|libtcl|libtk)/.test(n))
        .map((n) => join(lib, n)),
    )
    // static libpython and Makefile: only for building extensions
    removeAll(
      readdirSync(stdlib)
        .filter((n) => n.startsWith('config-'))
        .map((n) => join(stdlib, n)),
    )
    // _dbm links Berkeley DB 6 (AGPL-3.0): dbm.ndbm is left out, dbm.dumb remains
    const dynload = join(stdlib, 'lib-dynload')
    removeAll(
      readdirSync(dynload)
        .filter((n) => /^(_tkinter|_dbm|_gdbm)/.test(n))
        .map((n) => join(dynload, n)),
    )
    const bin = join(dir, 'bin')
    removeAll(
      readdirSync(bin)
        .filter((n) => /^(pip|idle|2to3)/.test(n) || n.endsWith('-config'))
        .map((n) => join(bin, n)),
    )
  }
  pruneTree(dir)
}

/** python and python3 both resolve on PATH (agents call either). */
function addShims(dir, key, pyMinor) {
  if (isWin(key)) {
    // a real executable: PATH lookups for "python3" do not find a .cmd from
    // every caller; python.exe finds python3XX.dll and Lib\ next to itself
    copyFileSync(join(dir, 'python.exe'), join(dir, 'python3.exe'))
    return
  }
  const bin = join(dir, 'bin')
  const real = `python${pyMinor}`
  for (const name of ['python3', 'python']) {
    const p = join(bin, name)
    if (!existsSync(p)) symlinkSync(real, p)
  }
}

function dirSize(dir) {
  let total = 0
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    const st = lstatSync(p)
    total += st.isDirectory() ? dirSize(p) : st.size
  }
  return total
}

/** Runs the self-check import line; null when the binary cannot run on this host. */
function selfCheck(exe, modules, sameHost) {
  try {
    execFileSync(exe, ['-I', '-B', '-c', `import ${modules.join(', ')}`], {
      stdio: ['ignore', 'inherit', 'inherit'],
      timeout: 120_000,
    })
    return true
  } catch (err) {
    if (sameHost) throw new Error(`self-check failed: ${err.message}`, { cause: err })
    console.warn(`[bundled-python] could not run the self-check on this host: ${err.message}`)
    return null
  }
}

function fingerprint(lock, key) {
  return createHash('sha256')
    .update(
      JSON.stringify({
        layout: LAYOUT_VERSION,
        runtime: lock.runtimes[key],
        packages: lock.packages.map((p) => [p.name, pinFor(p, key).version, pinFor(p, key).sha256]),
        selfCheck: lock.selfCheck,
      }),
    )
    .digest('hex')
}

async function prepare({ platform, arch, outDir }) {
  const key = `${platform}-${arch}`
  const lock = readLock()
  const runtime = lock.runtimes[key]
  if (!runtime || !PIP_PLATFORMS[key]) {
    throw new Error(`no pinned Python runtime for ${key}`)
  }
  const pyMinor = lock.python.split('.').slice(0, 2).join('.')
  const target = join(outDir, key)
  const fp = fingerprint(lock, key)
  const stampPath = join(target, STAMP)
  if (existsSync(stampPath) && existsSync(exeIn(target, key))) {
    try {
      if (JSON.parse(readFileSync(stampPath, 'utf8')).fingerprint === fp) {
        console.log(`[bundled-python] ${key} is up to date: ${target}`)
        return target
      }
    } catch {
      // unreadable stamp: rebuild
    }
  }
  const cacheDir = join(outDir, '.cache')
  const staging = join(outDir, `.staging-${key}`)
  rmSync(staging, { recursive: true, force: true })
  mkdirSync(staging, { recursive: true })
  const archive = join(cacheDir, runtime.url.split('/').pop())
  await download(runtime.url, archive, runtime.sha256)
  const dir = join(staging, 'python')
  extractRuntime(archive, dir)

  const hostKey = `${process.platform}-${process.arch}`
  const sameHost = hostKey === key
  // the target's own pip when it runs here (pip is trimmed only afterwards)
  const runner = sameHost ? exeIn(dir, key) : await hostRunner(lock, cacheDir)
  const site = sitePackages(dir, key, pyMinor)
  installWheels(runner, lock, key, site, cacheDir, staging)
  trim(dir, key, site, pyMinor)
  addShims(dir, key, pyMinor)
  const checked = selfCheck(exeIn(dir, key), lock.selfCheck, sameHost)

  writeFileSync(
    join(dir, STAMP),
    JSON.stringify(
      {
        fingerprint: fp,
        python: lock.python,
        release: lock.release,
        platform,
        arch,
        packages: lock.packages.map((p) => `${p.name}==${pinFor(p, key).version}`),
      },
      null,
      2,
    ) + '\n',
  )
  rmSync(target, { recursive: true, force: true })
  renameSync(dir, target)
  rmSync(staging, { recursive: true, force: true })
  const mb = (dirSize(target) / 1024 / 1024).toFixed(1)
  console.log(
    `[bundled-python] ${key} ready (${mb} MB unpacked, self-check ${
      checked === null ? 'skipped on this host' : 'passed'
    }): ${target}`,
  )
  return target
}

// ---------------------------------------------------------------------------
// --lock: refresh the sha256 lists from PyPI for the pinned versions. Only
// wheels a target can use are listed (pip accepts any listed hash).

function wheelFitsTargets(filename) {
  const m = /^.+?-[^-]+(?:-\d[^-]*)?-([^-]+)-([^-]+)-([^-]+)\.whl$/.exec(filename)
  if (!m) return false
  const [, py, abi, plats] = m
  const pyOk = py.split('.').some((t) => t === 'py3' || t === 'cp312' || /^cp3\d+$/.test(t))
  const abiOk = abi === 'none' || abi === 'abi3' || abi === 'cp312'
  if (abi === 'cp312' && !py.split('.').includes('cp312')) return false
  const platOk = plats
    .split('.')
    .some(
      (p) =>
        p === 'any' ||
        p === 'win_amd64' ||
        /^macosx_\d+_\d+_(arm64|x86_64|universal2)$/.test(p) ||
        /^manylinux(1|2010|2014|_2_\d+)_x86_64$/.test(p),
    )
  return pyOk && abiOk && platOk
}

async function refreshLock() {
  const lock = readLock()
  for (const p of lock.packages) {
    for (const pin of [p, ...Object.values(p.overrides ?? {})]) {
      const res = await fetch(`https://pypi.org/pypi/${p.name}/${pin.version}/json`)
      if (!res.ok) throw new Error(`PyPI ${p.name} ${pin.version}: ${res.status}`)
      const data = await res.json()
      const hashes = data.urls
        .filter((u) => u.packagetype === 'bdist_wheel' && wheelFitsTargets(u.filename))
        .map((u) => u.digests.sha256)
      if (hashes.length === 0) throw new Error(`no usable wheel for ${p.name} ${pin.version}`)
      pin.sha256 = [...new Set(hashes)].sort()
    }
  }
  writeFileSync(LOCK_PATH, JSON.stringify(lock, null, 2) + '\n')
  console.log(`[bundled-python] refreshed ${lock.packages.length} packages in ${LOCK_PATH}`)
}

const args = parseArgs(process.argv.slice(2))
try {
  if (args.lock) await refreshLock()
  else await prepare(args)
} catch (err) {
  console.error(`[bundled-python] ${err instanceof Error ? err.message : err}`)
  process.exit(1)
}
