import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const PLUGIN_ANDROID_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'src-tauri',
  'plugins',
  'tauri-plugin-ieum-mobile',
  'android',
  'src',
  'main',
)

const MANIFEST = readFileSync(resolve(PLUGIN_ANDROID_ROOT, 'AndroidManifest.xml'), 'utf8')
const PLUGIN_KT = readFileSync(
  resolve(PLUGIN_ANDROID_ROOT, 'java/com/ieumoffice/mobile/plugin/IeumScanPlugin.kt'),
  'utf8',
)
const RUNTIME_KT = readFileSync(
  resolve(PLUGIN_ANDROID_ROOT, 'java/com/ieumoffice/mobile/plugin/MlKitScanRuntime.kt'),
  'utf8',
)

describe('Android ML Kit lazy initialization guard', () => {
  it('removes MlKitInitProvider from the plugin manifest with matching authorities', () => {
    expect(MANIFEST).toContain('xmlns:tools="http://schemas.android.com/tools"')
    expect(MANIFEST).toContain('android:name="com.google.mlkit.common.internal.MlKitInitProvider"')
    expect(MANIFEST).toContain('android:authorities="${applicationId}.mlkitinitprovider"')
    expect(MANIFEST).toContain('tools:node="remove"')
  })

  it('keeps IeumScanPlugin free of ML Kit and datatransport imports', () => {
    expect(PLUGIN_KT).not.toContain('com.google.mlkit')
    expect(PLUGIN_KT).not.toContain('com.google.android.datatransport')
  })

  it('initializes ML Kit lazily inside MlKitScanRuntime before scanner and OCR calls', () => {
    expect(RUNTIME_KT).toContain('import com.google.mlkit.common.MlKit')
    expect(RUNTIME_KT).toContain('@Volatile')
    expect(RUNTIME_KT).toContain('MlKit.initialize(context.applicationContext)')
    expect(RUNTIME_KT).toContain('catch (err: IllegalStateException)')
    expect(RUNTIME_KT).toContain('ensureMlKitInitialized(activity.applicationContext)')
    expect(RUNTIME_KT).toContain('ensureMlKitInitialized(context.applicationContext)')
  })
})
