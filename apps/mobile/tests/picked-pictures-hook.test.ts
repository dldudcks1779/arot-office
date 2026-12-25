// The photo picker hook in the generated MainActivity: without it the web view
// gets the picker's own addresses and refuses some photos at random.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { applyMainActivityHook } from '../scripts/apply-native-config.mjs'

const PLUGIN = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../src-tauri/plugins/tauri-plugin-ieum-mobile/android/src/main',
)
// what `tauri android init` writes
const TEMPLATE = `package com.ieumoffice.mobile

import android.os.Bundle
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }
}
`

const roots: string[] = []
function project(source: string | null): { main: string; file: string } {
  const main = mkdtempSync(join(tmpdir(), 'ieum-main-activity-'))
  roots.push(main)
  const dir = join(main, 'java', 'com', 'ieumoffice', 'mobile')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'MainActivity.kt')
  if (source !== null) writeFileSync(file, source)
  return { main, file }
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('the photo picker hook', () => {
  it('goes inside MainActivity once, however often the script runs', () => {
    const { main, file } = project(TEMPLATE)
    applyMainActivityHook(main)
    const once = readFileSync(file, 'utf8')
    expect(once).toContain('enableEdgeToEdge()')
    expect(once.match(/override fun onActivityResult/g)).toHaveLength(1)
    expect(once).toContain('com.ieumoffice.mobile.plugin.PickedPictures.stable(this, data)')
    expect(once.trimEnd().endsWith('// IEUM_MOBILE_PICKED_PICTURES_END\n}')).toBe(true)
    applyMainActivityHook(main)
    expect(readFileSync(file, 'utf8')).toBe(once)
  })

  it('fails the build when there is no MainActivity to put it in', () => {
    expect(() => applyMainActivityHook(project(null).main)).toThrow(/MainActivity/)
    expect(() => applyMainActivityHook(project('package a\n').main)).toThrow(/MainActivity/)
  })

  it('names a provider only the app itself can read', () => {
    const manifest = readFileSync(join(PLUGIN, 'AndroidManifest.xml'), 'utf8')
    const provider = manifest.match(/<provider[^>]*PickedPictureProvider"[^>]*>/)?.[0]
    expect(provider).toContain('android:authorities="${applicationId}.picked"')
    expect(provider).toContain('android:exported="false"')
    const kotlin = readFileSync(
      join(PLUGIN, 'java/com/ieumoffice/mobile/plugin/PickedPictures.kt'),
      'utf8',
    )
    expect(kotlin).toContain('.authority("${context.packageName}.picked")')
  })
})
