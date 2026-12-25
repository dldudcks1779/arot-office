/** Voice notes on trial: nothing of them is in a package before they are released. */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { LANGS } from '@genoffice/i18n'
import voiceRelease from '../../voice/release.json'

const require = createRequire(import.meta.url)
const shell = resolve(import.meta.dirname, '..')
const root = resolve(shell, '../..')
const read = (path: string): string => readFileSync(join(shell, path), 'utf8')

type Entry = { from: string; to: string }

/** The packaging config as it is with the switch on or off. */
function configOf(released: boolean, env: Record<string, string> = {}) {
  const load = (path: string, require_: (id: string) => unknown): any => {
    const module = { exports: {} as any }
    const process_ = { ...process, platform: 'linux', arch: 'x64', env }
    runInNewContext(read(path), { module, __dirname: shell, process: process_, require: require_ })
    return module.exports
  }
  const parts = load('voice-packaging.cjs', require)
  return load('electron-builder.cjs', (id) => {
    if (id.endsWith('voice-packaging.cjs')) return { ...parts, voiceReleased: () => released }
    const real = require(id)
    return id === 'node:fs' ? { ...real, existsSync: () => true } : real
  })
}

/** Where in a config something of voice notes is said. */
function tracesOf(value: unknown, at = ''): string[] {
  if (typeof value === 'string') {
    return /voice|speech|microphone|libasound|mac-info-strings/i.test(value) ? [at] : []
  }
  if (value === null || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([key, v]) => [
    ...tracesOf(key, `${at}/${key}`),
    ...tracesOf(v, `${at}/${key}`),
  ])
}

describe('a package', () => {
  it('has nothing of voice notes before they are released', () => {
    expect(tracesOf(configOf(false))).toEqual([])
    expect(tracesOf(configOf(false, { GENOFFICE_WIN_ARM64: '1' }))).toEqual([])
  })

  it('has all of them afterwards, and everything else as it was', () => {
    const [off, on] = [configOf(false), configOf(true)]
    const to = (entries: Entry[]) => entries.map((entry) => entry.to)
    const added = (pick: (config: any) => Entry[]) =>
      to(pick(on)).filter((path) => !to(pick(off)).includes(path))
    expect(added((c) => c.extraResources)).toEqual(['modules/voice', 'speech/host'])
    expect(added((c) => c.win.extraResources)).toEqual([
      'native/ieum-voice-recorder.exe',
      'native/ieum-voice-tool.exe',
      'speech/kit/win32-${arch}',
      'speech/kit/win32-${arch}/node_modules',
    ])
    expect(added((c) => c.mac.extraResources)).toEqual([
      'native/ieum-voice-recorder',
      'native/ieum-voice-tool',
      'speech/kit/darwin-${arch}',
      'speech/kit/darwin-${arch}/node_modules',
      '.',
    ])
    expect(added((c) => c.linux.extraResources)).toEqual([
      'native/ieum-voice-recorder',
      'native/ieum-voice-tool',
      'speech/kit/linux-${arch}',
      'speech/kit/linux-${arch}/node_modules',
    ])
    for (const os of ['win', 'mac', 'linux']) {
      const exts = on[os].fileAssociations.map((a: { ext: string }) => a.ext)
      expect(exts.filter((ext: string) => ext === 'voicenote')).toHaveLength(1)
      expect(exts).toHaveLength(off[os].fileAssociations.length + 1)
    }
    const win = on.win.fileAssociations.find((a: { ext: string }) => a.ext === 'voicenote')
    expect(win.name).toBe('IeumOffice.VoiceNote')
    expect(on.deb.depends).toEqual([...off.deb.depends, 'libasound2 | libasound2t64'])
    expect(on.mac.extendInfo.NSMicrophoneUsageDescription).toBeTruthy()
  })

  it('has no speech engine on Windows on ARM, where there is none', () => {
    const { win } = configOf(true, { GENOFFICE_WIN_ARM64: '1' })
    const voice = win.extraResources.filter((e: Entry) => /voice|speech/.test(e.from + e.to))
    expect(voice.map((e: Entry) => e.to)).toEqual([
      'native/ieum-voice-recorder.exe',
      'native/ieum-voice-tool.exe',
    ])
    for (const { from } of voice) expect(from).toContain('aarch64-pc-windows-msvc')
  })

  it('lets a Mac ask for the microphone, and changes no other right', () => {
    const on = configOf(true).mac
    expect(on.entitlementsInherit).toBe(on.entitlements)
    const microphone = /\s*<key>com\.apple\.security\.device\.audio-input<\/key>\s*<true\/>/
    expect(read(on.entitlements)).toMatch(microphone)
    expect(read(on.entitlements).replace(microphone, '')).toBe(
      read(configOf(false).mac.entitlements),
    )
    const languages = readdirSync(join(shell, 'build/mac-info-strings'))
    // those of the app, and Portuguese and Spanish in both of the folders that Electron has
    expect(languages).toHaveLength(LANGS.length + 2)
    for (const folder of languages) {
      const strings = read(`build/mac-info-strings/${folder}/InfoPlist.strings`)
      expect(strings).toMatch(/^"NSMicrophoneUsageDescription" = "[^"]+";\s*$/)
    }
  })

  it('from the Microsoft Store asks for the microphone once they are released', () => {
    const manifest = read('build/msstore/AppxManifest.xml')
    expect(manifest).not.toMatch(/microphone/i)
    // the schema wants device capabilities behind all the others
    expect(manifest).toMatch(/runFullTrust" \/>__DEVICE_CAPABILITIES__\s*<\/Capabilities>/)
    const script = readFileSync(join(root, 'scripts/package-msstore.ps1'), 'utf8')
    expect(script).toContain("Replace('__DEVICE_CAPABILITIES__'")
  })
})

describe('the Windows installer', () => {
  it('follows the same switch', () => {
    const script = read('build/installer.nsh')
    expect(/^!define GENOFFICE_VOICE_RELEASED$/m.test(script)).toBe(voiceRelease.released)
    const inside = [
      ...script.matchAll(/^ *!ifdef GENOFFICE_VOICE_RELEASED$([\s\S]*?)^ *!endif$/gm),
    ].map(([, body]) => body!.trim())
    expect(inside).toEqual([
      '!insertmacro GenOfficeFinishRecording',
      expect.stringContaining('".voicenote" "IeumOffice.VoiceNote"'),
    ])
    expect(script.match(/insertmacro GenOfficeFinishRecording/g)).toHaveLength(1)
    expect(script.match(/\.voicenote"/g)).toHaveLength(1)
  })

  // Only read: what this does to a computer when it is wrong is tried on none of ours.
  it('ends programs only in a folder that is its own', () => {
    const script = read('build/installer.nsh')
    const macro = (name: string): string =>
      new RegExp(`^!macro ${name}\\b.*$([\\s\\S]*?)^!macroend$`, 'm').exec(script)![1]!
    const check = macro('customCheckAppRunning')
    expect(check.trim()).toMatch(
      /^!include "installer-processes\.nsh"\s+!insertmacro GenOfficeMayEndPrograms\s+\$\{If\} \$R5 == 1\n[\s\S]*\$\{EndIf\}$/,
    )
    expect(check.indexOf('_CHECK_APP_RUNNING')).toBeGreaterThan(check.indexOf('== 1'))
    const guard = macro('GenOfficeMayEndPrograms')
    for (const shared of ['WINDIR', 'PROGRAMFILES', 'PROGRAMFILES64', 'LOCALAPPDATA', 'PROFILE']) {
      expect(guard).toContain(`$R2 == $${shared}\n`)
    }
    expect(guard).toContain('${If} $R3 < 4')
    expect(guard).toContain('${IfNot} ${FileExists} "$R2\\${APP_EXECUTABLE_FILENAME}"')
    // nothing else in here ends a program, and the one that does has compared the folder
    expect(script.match(/KILL_PROCESS|taskkill|Stop-Process/g)).toHaveLength(1)
    // What it calls looks for the folder and not for a name that begins like it.
    const processes = read('build/installer-processes.nsh').replace(/^;.*$/gm, '')
    expect(processes.match(/StartsWith\('\$INSTDIR\\'/g)).toHaveLength(2)
    expect(processes.match(/\$INSTDIR/g)).toHaveLength(2)
    expect(macro('GenOfficeFinishRecording')).toMatch(/\$R4 == "\$INSTDIR\\"[\s\S]*KILL_PROCESS/)
  })
})

describe('the notices about voice notes', () => {
  it('name what ships, and say what could not be found', async () => {
    const { voiceSection } = await import(pathToFileURL(join(root, 'tools/voice-notices.mjs')).href)
    const dir = mkdtempSync(join(tmpdir(), 'notices-'))
    const put = (path: string, text: string): void => {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), text)
    }
    try {
      const gaps: string[] = []
      const write = (hasEngine = true): string => {
        gaps.length = 0
        return voiceSection({
          ...{ root: dir, hasEngine, gap: (message: string) => gaps.push(message) },
          crates: [{ name: 'opusic-sys', dir: join(dir, 'crate') }],
          crateSection: () => 'the crates\n',
          sub: (title: string) => `[${title}]\n`,
        })
      }
      put('vendor/speech-kit/licenses/a-NOTICE.txt', 'of a model')
      write()
      expect(gaps).toHaveLength(2)
      put('crate/opus/COPYING', 'terms of libopus')
      const kit = 'packages/speech/out/kit/linux-x64'
      put(`${kit}/.stamp`, '')
      for (const name of ['transcribe-cpp', 'koffi']) {
        put(`${kit}/node_modules/${name}/LICENSE`, `terms of ${name}`)
      }
      put(`${kit}/node_modules/@transcribe-cpp/linux/licenses/LICENSE.ggml`, 'terms of ggml')
      const text = write()
      expect(gaps).toEqual([])
      for (const part of ['the crates', 'libopus', 'transcribe-cpp', 'koffi', 'ggml', 'a model']) {
        expect(text).toContain(part)
      }
      expect(text).toContain('msvcp140.dll')
      expect(write(false)).not.toContain('msvcp140.dll')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('the check of a packed app', () => {
  const check = (dir: string, released: boolean): string => {
    const args = [join(root, 'tools/check-voice-packaged.mjs'), dir]
    args.push(released ? '--as-released' : '--as-unreleased')
    try {
      execFileSync(process.execPath, args, { stdio: 'pipe' })
      return ''
    } catch (e) {
      return String((e as { stderr: Buffer }).stderr)
    }
  }

  it('finds what should not be there, and misses what should', () => {
    const dir = mkdtempSync(join(tmpdir(), 'packed-'))
    const put = (path: string): void => {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), '')
    }
    try {
      put('native/xlsx-sidecar')
      expect(check(dir, false)).toBe('')
      expect(check(dir, true)).toContain('ieum-voice-recorder')
      for (const path of [
        'native/ieum-voice-tool',
        'speech/host/run.mjs',
        'modules/voice/renderer/index.html',
      ]) {
        put(path)
        expect(check(dir, false), path).toContain(path.split('/').slice(0, 2).join('/'))
        rmSync(join(dir, path.split('/').slice(0, 2).join('/')), { recursive: true })
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
