#!/usr/bin/env node
/**
 * Builds the native programs of this package, or runs their tests.
 *
 *   node scripts/build-native.mjs [--target <triple>] [...extra cargo args]
 *   node scripts/build-native.mjs --glibc <version> [...extra cargo args]
 *   node scripts/build-native.mjs --test [...extra cargo args]
 *
 * libopus is built with CMake. Where CMake or Ninja is not on PATH, the copies
 * inside the Visual Studio Build Tools are used.
 *
 * `--glibc` links for a Linux as old as that (x86_64 only) with cargo-zigbuild,
 * which has to be on PATH, and puts the programs where a plain build does.
 *
 * A release build remaps local path prefixes so none reach the programs, keeps
 * the static CRT on Windows (setting CARGO_ENCODED_RUSTFLAGS overrides
 * `.cargo/config.toml`), and fails if a local path is found all the same.
 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const REPO_ROOT = resolve(PACKAGE_DIR, '..', '..')
const NATIVE_DIR = join(PACKAGE_DIR, 'native')
const PROGRAMS = ['ieum-voice-tool', 'ieum-voice-recorder']

const args = process.argv.slice(2)
const testing = args[0] === '--test'
const glibc = args[0] === '--glibc' ? args[1] : null
if (args[0] === '--glibc' && !/^\d+\.\d+$/.test(glibc ?? '')) {
  throw new Error('--glibc needs a version such as 2.28')
}
const extraArgs = args.slice(testing ? 1 : glibc ? 2 : 0)

function parseTargetTriple(list) {
  const at = list.indexOf('--target')
  if (at >= 0) return list[at + 1] ?? null
  return list.find((a) => a.startsWith('--target='))?.slice('--target='.length) ?? null
}

function detectHostTriple(env) {
  const out = execFileSync('rustc', ['-vV'], { env, encoding: 'utf8' })
  return /^host:\s*(\S+)/m.exec(out)?.[1] ?? ''
}

function onPath(name, path) {
  const exe = process.platform === 'win32' ? `${name}.exe` : name
  return path.split(delimiter).some((dir) => dir && existsSync(join(dir, exe)))
}

/** The CMake and Ninja folders inside every Visual Studio that has them. */
function visualStudioTools() {
  const roots = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
  const places = []
  for (const root of roots.filter(Boolean)) {
    for (const year of ['2026', '2022', '2019']) {
      for (const edition of ['BuildTools', 'Community', 'Professional', 'Enterprise']) {
        const base = join(
          root,
          'Microsoft Visual Studio',
          year,
          edition,
          'Common7/IDE/CommonExtensions/Microsoft/CMake',
        )
        places.push({ cmake: join(base, 'CMake', 'bin'), ninja: join(base, 'Ninja') })
      }
    }
  }
  return places
}

function buildPath(cargoHome) {
  let path = process.env.PATH ?? ''
  const cargoBin = join(cargoHome, 'bin')
  if (existsSync(cargoBin) && !path.split(delimiter).includes(cargoBin)) {
    path = `${cargoBin}${delimiter}${path}`
  }
  if (process.platform === 'win32' && !(onPath('cmake', path) && onPath('ninja', path))) {
    const found = visualStudioTools().find((p) => existsSync(p.cmake) && existsSync(p.ninja))
    if (found) path = [found.cmake, found.ninja, path].join(delimiter)
  }
  if (!onPath('cmake', path)) {
    throw new Error('CMake is needed to build libopus and was not found')
  }
  return path
}

function existingRustflags() {
  if (process.env.CARGO_ENCODED_RUSTFLAGS) {
    return process.env.CARGO_ENCODED_RUSTFLAGS.split('\x1f').filter(Boolean)
  }
  return (process.env.RUSTFLAGS ?? '').trim().split(/\s+/).filter(Boolean)
}

function buildRustflags(prefixes, target) {
  const flags = existingRustflags()
  // rustc takes the last prefix that fits, so the broad ones come first.
  for (const [from, to] of prefixes) {
    for (const spelled of new Set([from, from.replace(/\\/g, '/')])) {
      flags.push(`--remap-path-prefix=${spelled}=${to}`)
    }
  }
  if (target.endsWith('-windows-msvc')) {
    flags.push('-C', 'target-feature=+crt-static')
    // link.exe would write the full path of the .pdb into the program.
    flags.push('-C', 'link-arg=/PDBALTPATH:%_PDB%')
  }
  if (glibc) {
    // The ALSA of the computer that builds needs a newer glibc itself. What these
    // programs need of glibc is another matter, and the package is checked for it.
    flags.push('-C', 'link-arg=-Wl,--allow-shlib-undefined')
  }
  return flags
}

/**
 * The same for libopus, whose run-time checks name their source file. cl.exe has
 * one switch for it, which drops the prefix.
 */
function buildCflags(prefixes, target) {
  const [, , [cargoHome]] = prefixes
  const flags = target.endsWith('-windows-msvc')
    ? [`/d1trimfile:${cargoHome}\\`, `/d1trimfile:${cargoHome.replace(/\\/g, '/')}/`]
    : prefixes.map(([from, to]) => `-ffile-prefix-map=${from}=${to}`)
  return [process.env.CFLAGS, ...flags].filter(Boolean).join(' ')
}

function checkForLocalPathLeaks(path, prefixes, home) {
  const bytes = readFileSync(path)
  const user = basename(home)
  const leaks = new Set(prefixes.map(([from]) => from))
  if (user.length >= 2) {
    for (const parent of ['/Users/', '/home/', '\\Users\\']) leaks.add(parent + user)
  }
  for (const leak of leaks) {
    for (const spelled of [leak, leak.replace(/\\/g, '/')]) {
      if (bytes.includes(Buffer.from(spelled, 'utf8'))) {
        throw new Error(`${basename(path)} still contains a local path: ${spelled}`)
      }
    }
  }
  console.log(`[voice-native] built ${path} (${bytes.length} bytes, zero local path leaks)`)
}

const home = homedir()
const cargoHome = process.env.CARGO_HOME ?? join(home, '.cargo')
const rustupHome = process.env.RUSTUP_HOME ?? join(home, '.rustup')
const path = buildPath(cargoHome)
const env = { ...process.env }
// Windows calls it `Path`, and a copy of the environment would hold both.
for (const name of Object.keys(env)) if (name.toUpperCase() === 'PATH') delete env[name]
env.PATH = path

const common = [
  '--locked',
  '--manifest-path',
  'native/Cargo.toml',
  '--config',
  'native/.cargo/config.toml',
]
const run = (cargoArgs) => {
  console.log(`[voice-native] cargo ${cargoArgs.join(' ')}`)
  execFileSync('cargo', cargoArgs, { cwd: PACKAGE_DIR, env, stdio: 'inherit' })
}

if (testing) {
  // The recorder that the tests in TypeScript run, with a sound file for a
  // microphone. It lies in target/debug; what ships comes from target/release.
  const rehearsal = ['--features', 'ieum-voice-recorder/test-input']
  run(['build', '--workspace', ...rehearsal, ...common])
  run(['test', '--workspace', ...rehearsal, ...common, ...extraArgs])
} else {
  const requested = glibc ? 'x86_64-unknown-linux-gnu' : parseTargetTriple(extraArgs)
  const target = requested ?? detectHostTriple(env)
  const prefixes = [
    [home, '/home'],
    [REPO_ROOT, '/repo'],
    [cargoHome, '/cargo'],
    [rustupHome, '/rustup'],
    [NATIVE_DIR, '/voice'],
  ]
  env.CARGO_ENCODED_RUSTFLAGS = buildRustflags(prefixes, target).join('\x1f')
  delete env.RUSTFLAGS
  env.CFLAGS = buildCflags(prefixes, target)
  const how = glibc ? ['zigbuild', '--target', `${requested}.${glibc}`] : ['build']
  run([...how, '--release', ...common, ...extraArgs])
  const dir = join(NATIVE_DIR, 'target', requested ?? '', 'release')
  for (const name of PROGRAMS) {
    const path = join(dir, target.includes('windows') ? `${name}.exe` : name)
    if (!existsSync(path)) throw new Error(`Expected program missing: ${path}`)
    checkForLocalPathLeaks(path, prefixes, home)
    if (glibc) {
      const packed = join(NATIVE_DIR, 'target', 'release', name)
      // a hard link to cargo's own copy, which must stay what it is
      rmSync(packed, { force: true })
      copyFileSync(path, packed)
    }
  }
}
