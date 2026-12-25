#!/usr/bin/env node
/**
 * Before packaging: builds the voice programs and fetches the speech engine,
 * where apps/shell/voice-packaging.cjs picks them up. Does nothing until voice
 * notes are released (apps/voice/release.json).
 *
 * Follows the settings of the package: GENOFFICE_MAC_X64 (both Macs),
 * GENOFFICE_WIN_ARM64, and LINUX_GLIBC_FLOOR (the oldest glibc; needs
 * cargo-zigbuild). Building needs Rust and CMake, on Linux also the ALSA headers.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const run = (script, ...args) =>
  execFileSync(process.execPath, [join(ROOT, script), ...args], { cwd: ROOT, stdio: 'inherit' })
const RECORDER = 'packages/voice-recorder/scripts'
const KIT = 'vendor/speech-kit/prepare.mjs'

const { platform, env } = process
const bothMacs = platform === 'darwin' && env.GENOFFICE_MAC_X64 === '1'
const winArm64 = platform === 'win32' && env.GENOFFICE_WIN_ARM64 === '1'
const glibc = platform === 'linux' ? env.LINUX_GLIBC_FLOOR : undefined

if (!JSON.parse(readFileSync(join(ROOT, 'apps/voice/release.json'), 'utf8')).released) {
  console.log('voice notes are not released: nothing to prepare')
} else {
  if (bothMacs) run(`${RECORDER}/build-universal.mjs`)
  else if (winArm64) run(`${RECORDER}/build-native.mjs`, '--target', 'aarch64-pc-windows-msvc')
  else run(`${RECORDER}/build-native.mjs`, ...(glibc ? ['--glibc', glibc] : []))
  for (const arch of bothMacs ? ['arm64', 'x64'] : winArm64 ? ['arm64'] : [process.arch]) {
    run(KIT, '--arch', arch)
  }
}
