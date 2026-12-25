import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  findRecorderProgram,
  findVoiceTool,
  mayUseMicrophone,
  readyRecorderProgram,
  relaunchCommand,
  type AppFacts,
} from '../src'
import { kill, killTree } from './room/room'
import { recorderEnv } from '../src/app'

const app = (facts: Partial<AppFacts>): AppFacts => ({
  platform: 'linux',
  packaged: true,
  execPath: '/opt/app/app',
  args: [],
  env: {},
  ...facts,
})

describe('starting the app again', () => {
  it('uses the program itself where that stays in its place', () => {
    const execPath = 'C:\\Apps\\App.exe'
    expect(relaunchCommand(app({ platform: 'win32', execPath, args: ['C:\\x.docx'] }))).toEqual([
      execPath,
    ])
    expect(relaunchCommand(app({}))).toEqual(['/opt/app/app'])
  })

  it('asks Windows for an app from the store, whose folder changes', () => {
    const facts = app({
      platform: 'win32',
      execPath: 'C:\\Program Files\\WindowsApps\\Some.App_1.2.3.0_x64__abc123def\\app\\App.exe',
      env: { SystemRoot: 'D:\\Windows' },
      store: { applicationId: 'App' },
    })
    expect(relaunchCommand(facts)).toEqual([
      'D:\\Windows\\explorer.exe',
      'shell:AppsFolder\\Some.App_abc123def!App',
    ])
  })

  it('opens the bundle on a Mac and the image on Linux', () => {
    const execPath = '/Applications/An App.app/Contents/MacOS/An App'
    expect(relaunchCommand(app({ platform: 'darwin', execPath }))).toEqual([
      '/usr/bin/open',
      '-n',
      '/Applications/An App.app',
    ])
    const env = { APPIMAGE: '/home/me/App.AppImage' }
    expect(relaunchCommand(app({ execPath: '/tmp/.mount_x/app', env }))).toEqual([env.APPIMAGE])
  })

  it('keeps the arguments of a development run', () => {
    expect(relaunchCommand(app({ packaged: false, args: ['.'] }))).toEqual(['/opt/app/app', '.'])
  })

  it('leaves out what belongs to the app that is gone', () => {
    const env = { PATH: 'x', ELECTRON_RUN_AS_NODE: '1', LD_LIBRARY_PATH: 'y', APPDIR: 'z' }
    expect(recorderEnv(env)).toEqual({ PATH: 'x' })
  })
})

describe('the permission for the microphone', () => {
  const says = (status: string, asked = false) => ({
    getMediaAccessStatus: () => status,
    askForMediaAccess: () => Promise.resolve(asked),
  })
  it('is asked for on a Mac and looked up on Windows', async () => {
    expect(await mayUseMicrophone(says('not-determined', true), 'darwin')).toBe(true)
    expect(await mayUseMicrophone(says('denied', false), 'darwin')).toBe(false)
    expect(await mayUseMicrophone(says('denied'), 'win32')).toBe(false)
    expect(await mayUseMicrophone(says('granted'), 'win32')).toBe(true)
    expect(await mayUseMicrophone(says('unknown'), 'linux')).toBe(true)
  })
})

describe('the program', () => {
  const has = (...paths: string[]) => ({
    exists: (p: string) => paths.includes(p),
    platform: 'win32' as const,
    from: [join('repo', 'apps', 'shell')],
    env: {},
  })
  const release = ['packages', 'voice-recorder', 'native', 'target', 'release']

  it('is the installed one, or one that was named, and never one that is found', () => {
    const installed = join('res', 'native', 'ieum-voice-recorder.exe')
    const built = join('repo', ...release, 'ieum-voice-recorder.exe')
    const mine = join('elsewhere', 'mine.exe')
    const env = { IEUM_VOICE_RECORDER: mine }
    expect(findRecorderProgram({ ...has(installed), resourcesPath: 'res' })).toBe(installed)
    expect(findRecorderProgram({ ...has(mine), env, resourcesPath: 'res' })).toBeNull()
    expect(findRecorderProgram(has(built))).toBeNull()
    expect(findRecorderProgram({ ...has(mine), env })).toBe(mine)
    expect(findRecorderProgram({ ...has(built), env })).toBeNull()
  })

  it('that only reads sounds is found in this repository as well', () => {
    const installed = join('res', 'native', 'ieum-voice-tool.exe')
    const built = join('repo', ...release, 'ieum-voice-tool.exe')
    expect(findVoiceTool({ ...has(installed), resourcesPath: 'res' })).toBe(installed)
    expect(findVoiceTool({ ...has(built), resourcesPath: 'res' })).toBeNull()
    expect(findVoiceTool(has(built))).toBe(built)
    expect(findVoiceTool(has())).toBeNull()
  })

  it('is copied beside the recordings on Linux, once for each version', async () => {
    const home = mkdtempSync(join(tmpdir(), 'home-'))
    const program = join(home, 'original')
    writeFileSync(program, 'one')
    expect(await readyRecorderProgram(program, home, 'win32')).toBe(program)
    const first = await readyRecorderProgram(program, home, 'linux')
    expect(first).not.toBe(program)
    expect(await readyRecorderProgram(program, home, 'linux')).toBe(first)
    writeFileSync(program, 'two')
    const second = await readyRecorderProgram(program, home, 'linux')
    expect(readFileSync(second, 'utf8')).toBe('two')
    expect(readdirSync(join(home, 'program'))).toHaveLength(1)
    // where it cannot be copied, the original has to do
    expect(await readyRecorderProgram(join(home, 'gone'), home, 'linux')).toBe(join(home, 'gone'))
    rmSync(home, { recursive: true })
  })

  it('that ships knows nothing of the sound file the tests play', () => {
    const target = join(__dirname, '../native/target')
    const exe = `ieum-voice-recorder${process.platform === 'win32' ? '.exe' : ''}`
    const release = readFileSync(join(target, 'release', exe))
    const debug = readFileSync(join(target, 'debug', exe))
    for (const word of ['IEUM_VOICE_TEST_INPUT', 'test-1', 'unplug', 'disk-free']) {
      expect(debug.includes(word), word).toBe(true)
      expect(release.includes(word), word).toBe(false)
    }
  })
})

describe('the tests', () => {
  it('end nothing but a process they have', () => {
    const none = [undefined, null, '', 0, -1, 1, 4, Number.NaN, 1.5, process.pid]
    for (const pid of none) {
      expect(() => kill(pid), String(pid)).toThrow('not a process to end')
      expect(() => killTree(pid), String(pid)).toThrow('not a process to end')
    }
  })
})
