#!/usr/bin/env node
/**
 * Builds the voice programs for a release on a Mac: both CPUs in one file each,
 * at native/target/release/. The two Mac packages ship the same files.
 *
 * Every slice goes through build-native.mjs, which keeps local paths out of it.
 * Needs both targets:
 *   rustup target add x86_64-apple-darwin aarch64-apple-darwin
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const scripts = dirname(fileURLToPath(import.meta.url))
const target = join(scripts, '..', 'native', 'target')
const TRIPLES = ['x86_64-apple-darwin', 'aarch64-apple-darwin']
const PROGRAMS = ['ieum-voice-tool', 'ieum-voice-recorder']

if (process.platform !== 'darwin') throw new Error('macOS only: this needs lipo')

const buildNative = join(scripts, 'build-native.mjs')
for (const triple of TRIPLES) {
  const args = [buildNative, '--target', triple, ...process.argv.slice(2)]
  execFileSync(process.execPath, args, { stdio: 'inherit' })
}
mkdirSync(join(target, 'release'), { recursive: true })
for (const name of PROGRAMS) {
  const out = join(target, 'release', name)
  const slices = TRIPLES.map((triple) => join(target, triple, 'release', name))
  // may be a hard link to cargo's own copy
  rmSync(out, { force: true })
  execFileSync('lipo', ['-create', ...slices, '-output', out], { stdio: 'inherit' })
  const held = execFileSync('lipo', ['-archs', out], { encoding: 'utf8' }).trim().split(/\s+/)
  if (!held.includes('x86_64') || !held.includes('arm64')) {
    throw new Error(`${name} holds [${held.join(', ')}], not both CPUs`)
  }
  console.log(`[voice-native] ${out} (${held.join(', ')})`)
}
