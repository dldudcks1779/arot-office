import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { applyAndroidConfig, isV2TestAppEnabled } from '../scripts/apply-native-config.mjs'

const APP_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const REPO_ROOT = resolve(APP_DIR, '..', '..')
const WORKFLOW = readFileSync(
  join(REPO_ROOT, '.github', 'workflows', 'mobile-build.yml'),
  'utf8',
).replace(/\r\n/g, '\n')

const TEST_APP_LABEL = '이음오피스 2판 시험'
const TEMPLATE_MANIFEST =
  '<manifest><uses-permission android:name="android.permission.INTERNET" /><application android:label="@string/app_name"><activity android:label="@string/main_activity_title" android:name=".MainActivity"></activity></application></manifest>'
const TEMPLATE_GRADLE =
  'android {\n    namespace = "com.ieumoffice.mobile"\n    defaultConfig {\n        applicationId = "com.ieumoffice.mobile"\n    }\n}\n\napply(from = file("tauri.build.gradle.kts"))\n'
const TEMPLATE_STRINGS =
  '<resources>\n    <string name="app_name">"IeumOffice"</string>\n    <string name="main_activity_title">"IeumOffice"</string>\n</resources>'

describe('side-by-side test app (Android)', () => {
  let tmp: string
  let savedEnv: string | undefined

  beforeEach(() => {
    savedEnv = process.env.IEUM_ANDROID_V2_TEST
    delete process.env.IEUM_ANDROID_V2_TEST
    tmp = mkdtempSync(join(tmpdir(), 'ieum-v2-test-app-'))
    const main = join(tmp, 'android', 'app', 'src', 'main')
    mkdirSync(join(main, 'res', 'values'), { recursive: true })
    writeFileSync(join(main, 'AndroidManifest.xml'), TEMPLATE_MANIFEST, 'utf8')
    writeFileSync(join(main, 'res', 'values', 'strings.xml'), TEMPLATE_STRINGS, 'utf8')
    writeFileSync(join(tmp, 'android', 'app', 'build.gradle.kts'), TEMPLATE_GRADLE, 'utf8')
  })

  afterEach(() => {
    if (savedEnv === undefined) delete process.env.IEUM_ANDROID_V2_TEST
    else process.env.IEUM_ANDROID_V2_TEST = savedEnv
    rmSync(tmp, { recursive: true, force: true })
  })

  function apply(value?: string) {
    if (value === undefined) delete process.env.IEUM_ANDROID_V2_TEST
    else process.env.IEUM_ANDROID_V2_TEST = value
    return applyAndroidConfig(tmp)
  }

  function snapshot() {
    const app = join(tmp, 'android', 'app')
    const label = join(app, 'src', 'ieum-v2test', 'res', 'values', 'strings.xml')
    const labelKo = join(app, 'src', 'ieum-v2test', 'res', 'values-ko', 'strings.xml')
    const shortcuts = join(app, 'src', 'ieum-v2test', 'res', 'xml', 'ieum_shortcuts.xml')
    const overlayRes = join(app, 'src', 'ieum-v2test', 'res')
    return {
      manifest: readFileSync(join(app, 'src', 'main', 'AndroidManifest.xml'), 'utf8'),
      strings: readFileSync(join(app, 'src', 'main', 'res', 'values', 'strings.xml'), 'utf8'),
      gradle: readFileSync(join(app, 'build.gradle.kts'), 'utf8'),
      stringsKo: readFileSync(join(app, 'src', 'main', 'res', 'values-ko', 'strings.xml'), 'utf8'),
      mainShortcuts: readFileSync(
        join(app, 'src', 'main', 'res', 'xml', 'ieum_shortcuts.xml'),
        'utf8',
      ),
      label: existsSync(label) ? readFileSync(label, 'utf8') : null,
      labelKo: existsSync(labelKo) ? readFileSync(labelKo, 'utf8') : null,
      shortcuts: existsSync(shortcuts) ? readFileSync(shortcuts, 'utf8') : null,
      overlayEntries: existsSync(overlayRes) ? readdirSync(overlayRes).sort() : null,
      overlayDir: existsSync(join(app, 'src', 'ieum-v2test')),
    }
  }

  it('is off unless the build value says so, and rejects unknown values', () => {
    for (const value of [undefined, '', '0', 'false']) {
      expect(isV2TestAppEnabled({ IEUM_ANDROID_V2_TEST: value })).toBe(false)
    }
    for (const value of ['1', 'true']) {
      expect(isV2TestAppEnabled({ IEUM_ANDROID_V2_TEST: value })).toBe(true)
    }
    expect(() => isV2TestAppEnabled({ IEUM_ANDROID_V2_TEST: 'yes please' })).toThrow(
      /IEUM_ANDROID_V2_TEST/,
    )
  })

  it('off: keeps the v1 identifier, name, and permissions with no test-app trace', () => {
    expect(apply()).toMatchObject({ applied: true, v2Test: false })
    const off = snapshot()
    expect(off.gradle).toContain('applicationId = "com.ieumoffice.mobile"')
    expect(off.gradle).not.toMatch(/applicationIdSuffix|v2test/i)
    expect(off.strings).toBe(TEMPLATE_STRINGS)
    expect(off.overlayDir).toBe(false)
    expect(off.labelKo).toBeNull()
    expect(off.shortcuts).toBeNull()
    expect(off.mainShortcuts).toContain('android:targetPackage="com.ieumoffice.mobile"')
    expect(off.mainShortcuts).not.toContain('v2test')
    // The main project's Korean name comes from the shared native config, not the overlay.
    expect(off.stringsKo).toContain('<string name="app_name">"이음오피스"</string>')
    expect(off.manifest).not.toMatch(/v2test/i)
    expect(off.manifest.match(/<uses-permission/g)?.length).toBe(1)
    // Merged with the unchanged applicationId this is com.ieumoffice.mobile.fileprovider.
    expect(off.manifest).toContain('android:authorities="${applicationId}.fileprovider"')
    expect(off.manifest).not.toContain('com.ieumoffice.mobile')
  })

  it('on: adds the identifier suffix and the label, and leaves the namespace alone', () => {
    expect(apply('1')).toMatchObject({ applied: true, v2Test: true })
    const on = snapshot()
    expect(on.gradle.match(/applicationIdSuffix = "\.v2test"/g)?.length).toBe(1)
    expect(on.gradle).toContain('applicationId = "com.ieumoffice.mobile"')
    expect(on.gradle).toContain('namespace = "com.ieumoffice.mobile"')
    // Both build types use the overlay, which outranks src/main in the resource merge.
    for (const type of ['debug', 'release']) {
      expect(on.gradle).toContain(`getByName("${type}") { res.srcDir("src/ieum-v2test/res") }`)
    }
    expect(on.label).toContain(`<string name="app_name">"${TEST_APP_LABEL}"</string>`)
    expect(on.label).toContain(`<string name="main_activity_title">"${TEST_APP_LABEL}"</string>`)
    // values-ko overrides Korean labels, and xml overrides ieum_shortcuts.xml so the static
    // app-icon scan shortcut targets com.ieumoffice.mobile.v2test while keeping the trampoline
    // Activity on the unchanged com.ieumoffice.mobile.plugin Kotlin class name.
    expect(on.overlayEntries).toEqual(['values', 'values-ko', 'xml'])
    expect(on.labelKo).toBe(on.label)
    expect(on.labelKo).not.toContain('"이음오피스"')
    expect(on.shortcuts).toContain('android:targetPackage="com.ieumoffice.mobile.v2test"')
    expect(on.shortcuts).not.toContain('android:targetPackage="com.ieumoffice.mobile"')
    expect(on.shortcuts).toContain(
      'android:targetClass="com.ieumoffice.mobile.plugin.ScanShortcutActivity"',
    )
    expect(on.shortcuts).toContain('android:action="com.ieumoffice.mobile.action.SCAN"')
    expect(on.manifest).toContain('android:authorities="${applicationId}.fileprovider"')
  })

  it('is idempotent in both states and on-off-on restores each state byte for byte', () => {
    apply()
    const off = snapshot()
    apply()
    expect(snapshot()).toEqual(off)
    apply('1')
    const on = snapshot()
    apply('1')
    expect(snapshot()).toEqual(on)
    // Only Gradle and the overlay differ between the two states.
    expect(on.manifest).toBe(off.manifest)
    expect(on.strings).toBe(off.strings)
    expect(on.stringsKo).toBe(off.stringsKo)
    apply()
    expect(snapshot()).toEqual(off)
    apply('1')
    expect(snapshot()).toEqual(on)
  })

  it('turning it on first gives the same files as turning it on later', () => {
    apply('1')
    const onFirst = snapshot()
    apply()
    const off = snapshot()
    apply('1')
    expect(snapshot()).toEqual(onFirst)
    expect(off.gradle).not.toContain('V2TEST')
  })

  it('replaces the hard-coded v1 authority left by an earlier run', () => {
    apply()
    const path = join(tmp, 'android', 'app', 'src', 'main', 'AndroidManifest.xml')
    const fresh = readFileSync(path, 'utf8')
    writeFileSync(
      path,
      fresh.replace('${applicationId}.fileprovider', () => 'com.ieumoffice.mobile.fileprovider'),
      'utf8',
    )
    apply()
    expect(readFileSync(path, 'utf8')).toBe(fresh)
  })

  it('stops instead of building half a test app', () => {
    const gradle = join(tmp, 'android', 'app', 'build.gradle.kts')
    apply('1')
    writeFileSync(
      gradle,
      readFileSync(gradle, 'utf8').replace('// IEUM_MOBILE_V2TEST_END', ''),
      'utf8',
    )
    expect(() => apply()).toThrow(/V2TEST/)
    rmSync(gradle)
    expect(() => apply('1')).toThrow(/build\.gradle\.kts/)
  })

  it('the Tauri configuration stays on the v1 name and identifier', () => {
    const conf = JSON.parse(readFileSync(join(APP_DIR, 'src-tauri', 'tauri.conf.json'), 'utf8'))
    expect(conf.productName).toBe('IeumOffice')
    expect(conf.identifier).toBe('com.ieumoffice.mobile')
  })
})

/** Returns the text of one named step, from its name line up to the next step or job. */
function step(name: string): string {
  const start = WORKFLOW.indexOf(`      - name: ${name}\n`)
  if (start < 0) throw new Error(`No step named ${name}`)
  const rest = WORKFLOW.slice(start + 1)
  const end = rest.search(/\n {6}- name: |\n {2}\S/)
  return end < 0 ? rest : rest.slice(0, end + 1)
}

/** The folded or single-line `if:` expression of a step. */
function condition(text: string): string {
  const match = /\n {8}if: >-\n((?: {10}.*\n?)+)/.exec(text) ?? /\n {8}if: (?!>)(.*)/.exec(text)
  if (!match) throw new Error('Step has no if condition')
  return match[1].replace(/\s+/g, ' ').trim()
}

type Value = string | boolean | undefined

/**
 * Evaluates the subset of the Actions expression language this workflow uses:
 * `||` and `&&` without nesting, `==`, `startsWith(a, b)`, and context lookups.
 */
function evaluate(expression: string, context: Record<string, Value>): boolean {
  const operand = (text: string): Value => {
    const value = text.trim()
    if (/^'[^']*'$/.test(value)) return value.slice(1, -1)
    if (value === 'true') return true
    if (value === 'false') return false
    if (/^[a-z_]+(\.[A-Za-z0-9_]+)+$/.test(value)) return context[value] ?? ''
    throw new Error(`Unsupported operand: ${value}`)
  }
  const term = (text: string): boolean => {
    const value = text.trim()
    const call = /^startsWith\((.+), (.+)\)$/.exec(value)
    if (call) return String(operand(call[1])).startsWith(String(operand(call[2])))
    const sides = value.split('==')
    if (sides.length === 2) return operand(sides[0]) === operand(sides[1])
    throw new Error(`Unsupported term: ${value}`)
  }
  return expression.split('||').some((any) => any.split('&&').every(term))
}

describe('mobile-build workflow for the v2 line', () => {
  const V2_EXPRESSION =
    /\n {6}IEUM_MOBILE_V2_REF: \$\{\{ (.+) \}\}\n/.exec(WORKFLOW)?.[1] ?? 'missing'
  const isV2 = (ref_name: string, head_ref = '', base_ref = '') =>
    evaluate(V2_EXPRESSION, {
      'github.ref_name': ref_name,
      'github.head_ref': head_ref,
      'github.base_ref': base_ref,
    })

  it('runs on pushes to and pull requests into feat/mobile-v2-base as well as before', () => {
    expect(WORKFLOW).toContain(
      "  push:\n    branches: [main, 'dryforge/mobile-*', feat/mobile-v2-base]\n",
    )
    expect(WORKFLOW).toContain('  pull_request:\n    branches: [main, feat/mobile-v2-base]\n')
  })

  it('recognizes v2 pushes, dispatches, pull requests from v2, and pull requests into v2', () => {
    expect(isV2('feat/mobile-v2-base')).toBe(true)
    expect(isV2('feat/mobile-v2')).toBe(true)
    expect(isV2('feat/mobile-v2-other')).toBe(true)
    expect(isV2('710/merge', 'feat/mobile-v2-base', 'main')).toBe(true)
    expect(isV2('711/merge', 'mv2/task-b', 'feat/mobile-v2-base')).toBe(true)
  })

  it('leaves a main push, a main pull request, and the other trigger branches unchanged', () => {
    expect(isV2('main')).toBe(false)
    expect(isV2('712/merge', 'feat/mobile-ai-consent', 'main')).toBe(false)
    expect(isV2('dryforge/mobile-x')).toBe(false)
  })

  it('never hands the release signing or Play secrets to the build on v2 refs', () => {
    const build = step('Build and sign Android APK and AAB (release features, no dev loopback)')
    for (const name of [
      'ANDROID_KEYSTORE_BASE64',
      'ANDROID_KEYSTORE_PASSWORD',
      'ANDROID_KEY_ALIAS',
      'ANDROID_KEY_PASSWORD',
      'GOOGLE_PLAY_SERVICE_ACCOUNT_JSON',
    ]) {
      expect(build).toContain(
        `          ${name}: \${{ env.IEUM_MOBILE_V2_REF == 'false' && secrets.${name} || '' }}\n`,
      )
    }
    // The shell repeats the gate, and the test-signed branch is the one that reports no AAB.
    expect(build).toContain(
      'if [ "${IEUM_MOBILE_V2_REF:-}" = "false" ] && [ -n "${ANDROID_KEYSTORE_BASE64:-}" ]',
    )
    const [release, testSigned] = build.split('\n          else\n')
    expect(release).toContain('has_aab=true')
    expect(testSigned).toContain('has_aab=false')
    expect(testSigned).not.toContain('--aab')
    // Outside the build step only the gated Play upload may read a secret.
    expect(WORKFLOW.match(/secrets\.ANDROID_/g)?.length).toBe(4)
    expect(WORKFLOW.match(/secrets\.GOOGLE_PLAY_/g)?.length).toBe(2)
  })

  it('keeps the versionCode rule and does not turn the test app on in CI', () => {
    expect(WORKFLOW).toContain('IEUM_ANDROID_VERSION_CODE=$((1000 + GITHUB_RUN_NUMBER))')
    expect(WORKFLOW).not.toContain('IEUM_ANDROID_V2_TEST')
  })

  it('stores the AAB only when one was built outside the v2 refs', () => {
    const expression = condition(step('Upload Play-ready signed Android AAB'))
    const run = (v2: string | undefined, has: string) =>
      evaluate(expression, {
        'env.IEUM_MOBILE_V2_REF': v2,
        'steps.android_build.outputs.has_aab': has,
      })
    expect(run('false', 'true')).toBe(true)
    expect(run('false', 'false')).toBe(false)
    expect(run('true', 'true')).toBe(false)
    expect(run(undefined, 'true')).toBe(false)
  })

  describe('Play internal testing', () => {
    const CHECK = 'Verify AAB application identifier'
    const UPLOAD = 'Upload signed AAB to Google Play Internal Testing'
    const allowed: Record<string, Value> = {
      'github.event_name': 'workflow_dispatch',
      'github.ref': 'refs/heads/main',
      'inputs.publish_play_internal': true,
      'env.IEUM_MOBILE_V2_REF': 'false',
      'steps.android_build.outputs.has_aab': 'true',
      'steps.android_build.outputs.has_play_sa': 'true',
      'steps.aab_identifier.outputs.verified': 'true',
    }

    it('uploads only from refs/heads/main with a verified identifier', () => {
      const upload = condition(step(UPLOAD))
      const check = condition(step(CHECK))
      expect(upload).not.toContain('||')
      expect(check).not.toContain('||')
      expect(evaluate(upload, allowed)).toBe(true)
      expect(evaluate(check, allowed)).toBe(true)
      for (const ref of [
        'refs/heads/feat/mobile-v2-base',
        'refs/heads/dryforge/mobile-x',
        'refs/tags/main',
        'refs/pull/1/merge',
      ]) {
        expect(evaluate(upload, { ...allowed, 'github.ref': ref })).toBe(false)
        expect(evaluate(check, { ...allowed, 'github.ref': ref })).toBe(false)
      }
      for (const event of ['push', 'pull_request']) {
        expect(evaluate(upload, { ...allowed, 'github.event_name': event })).toBe(false)
      }
      for (const [key, value] of [
        ['inputs.publish_play_internal', false],
        ['env.IEUM_MOBILE_V2_REF', 'true'],
        ['steps.android_build.outputs.has_aab', 'false'],
        ['steps.android_build.outputs.has_play_sa', 'false'],
        ['steps.aab_identifier.outputs.verified', undefined],
      ] as const) {
        expect(evaluate(upload, { ...allowed, [key]: value })).toBe(false)
      }
    })

    it('checks the same bundle it uploads, before uploading it', () => {
      expect(WORKFLOW.indexOf(`name: ${CHECK}`)).toBeLessThan(WORKFLOW.indexOf(`name: ${UPLOAD}`))
      const aab = 'apps/mobile/dist-aab/ieumoffice-mobile-arm64.aab'
      expect(step(CHECK)).toContain(`AAB: ${aab}\n`)
      expect(step(UPLOAD)).toContain(`releaseFiles: ${aab}\n`)
      expect(step(UPLOAD)).toContain('packageName: com.ieumoffice.mobile\n')
      const check = step(CHECK)
      expect(check).toContain('id: aab_identifier\n')
      expect(check).toContain('set -euo pipefail')
      expect(check).toContain('base/manifest/AndroidManifest.xml')
      expect(check).toContain('aapt2" dump packagename')
      expect(check).not.toContain('continue-on-error')
      expect(check).not.toContain('|| true')
    })

    // Runs the real script of the step with a stub aapt2, so the fail-closed paths are exercised.
    it.skipIf(process.platform === 'win32')('fails closed when the identifier is wrong', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'ieum-aab-check-'))
      try {
        const script = step(CHECK)
          .split('        run: |\n')[1]
          .replace(/^ {10}/gm, '')
        const tools = join(tmp, 'sdk', 'build-tools', '36.0.0')
        mkdirSync(tools, { recursive: true })
        writeFileSync(
          join(tools, 'aapt2'),
          '#!/bin/sh\n[ -n "$FAKE_ID" ] || exit 1\necho "$FAKE_ID"\n',
          { mode: 0o755 },
        )
        const bundle = join(tmp, 'bundle')
        mkdirSync(join(bundle, 'base', 'manifest'), { recursive: true })
        writeFileSync(join(bundle, 'base', 'manifest', 'AndroidManifest.xml'), 'proto')
        writeFileSync(join(bundle, 'base', 'resources.pb'), 'proto')
        expect(spawnSync('zip', ['-qr', '../good.aab', 'base'], { cwd: bundle }).status).toBe(0)
        const run = (id: string, ref: string, aab: string) => {
          const output = join(tmp, 'output')
          writeFileSync(output, '')
          const result = spawnSync('bash', ['-c', script], {
            cwd: tmp,
            env: {
              ...process.env,
              ANDROID_HOME: join(tmp, 'sdk'),
              RUNNER_TEMP: tmp,
              GITHUB_OUTPUT: output,
              GITHUB_REF: ref,
              AAB: aab,
              FAKE_ID: id,
            },
          })
          return { ok: result.status === 0, verified: readFileSync(output, 'utf8') }
        }
        const main = 'refs/heads/main'
        expect(run('com.ieumoffice.mobile', main, 'good.aab')).toEqual({
          ok: true,
          verified: 'verified=true\n',
        })
        for (const [id, ref, aab] of [
          ['com.ieumoffice.mobile.v2test', main, 'good.aab'],
          ['', main, 'good.aab'],
          ['com.ieumoffice.mobile', main, 'missing.aab'],
          ['com.ieumoffice.mobile', 'refs/heads/Main', 'good.aab'],
        ]) {
          expect(run(id, ref, aab)).toEqual({ ok: false, verified: '' })
        }
      } finally {
        rmSync(tmp, { recursive: true, force: true })
      }
    })
  })
})
