import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  discardArotMacUpdate,
  launchArotMacUpdate,
  stageArotMacUpdate,
} from '../src/main/arot-mac-install'

const bundleName = 'arot-office.app'
const executable = join('Contents', 'MacOS', 'arot-office')
let root: string
let bundle: string
let dmg: string

function makeBundle(target: string, arch: string) {
  mkdirSync(join(target, 'Contents', 'MacOS'), { recursive: true })
  writeFileSync(join(target, 'Contents', 'Info.plist'), '')
  const mach = Buffer.alloc(8)
  mach.writeUInt32LE(0xfeedfacf)
  mach.writeUInt32LE(arch === 'arm64' ? 0x0100000c : 0x01000007, 4)
  writeFileSync(join(target, executable), mach)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "arot test 'mac'-"))
  bundle = join(root, bundleName)
  dmg = join(root, 'release.dmg')
  writeFileSync(dmg, 'test')
})

afterEach(() => {
  rmSync(root, { force: true, recursive: true })
})

function host(
  options: {
    arch?: string
    candidateArch?: string
    version?: string
    fail?: string
    extraApp?: boolean
    id?: string
    binary?: string
    kind?: string
  } = {},
) {
  const arch = options.arch ?? 'arm64'
  makeBundle(bundle, arch)
  const calls: string[][] = []
  async function run(command: string, args: string[]) {
    calls.push([command, ...args])
    if (command === '/usr/bin/hdiutil') {
      if (args[0] === 'attach') {
        const mount = args[args.indexOf('-mountpoint') + 1]
        mkdirSync(join(mount, bundleName))
        if (options.extraApp) mkdirSync(join(mount, 'Another.app'))
      } else {
        rmSync(join(args[1], bundleName), { recursive: true })
        rmSync(join(args[1], 'Another.app'), { recursive: true, force: true })
        if (options.fail === 'detach') throw Error('detach')
      }
      return ''
    }
    if (command === '/usr/bin/ditto') {
      if (options.fail === 'copy') throw Error('copy')
      makeBundle(args[1], options.candidateArch ?? arch)
      return ''
    }
    const installed = args.at(-1)!.startsWith(bundle)
    if (command === '/usr/libexec/PlistBuddy') {
      switch (args[1]) {
        case 'Print :CFBundleIdentifier':
          return installed ? 'local.arot.office' : (options.id ?? 'local.arot.office')
        case 'Print :CFBundleExecutable':
          return installed ? 'arot-office' : (options.binary ?? 'arot-office')
        case 'Print :CFBundlePackageType':
          return installed ? 'APPL' : (options.kind ?? 'APPL')
        case 'Print :CFBundleShortVersionString':
          return installed ? '1.0.9' : (options.version ?? '1.0.10')
      }
    }
    if (command === '/usr/bin/codesign') {
      if (!installed && options.fail === 'signature') throw Error('signature')
      return ''
    }
    if (command === '/usr/bin/shasum') return (installed ? 'a' : 'b').repeat(64) + '  path'
    throw Error('Unexpected command ' + command)
  }
  return { run, calls, execPath: join(bundle, executable), arch }
}

describe('arot-office macOS DMG updates', () => {
  it.each(['arm64', 'x64'])(
    'stages a signed %s update privately, with one-use cleanup',
    async (arch) => {
      const mac = host({ arch })
      const update = await stageArotMacUpdate({ dmg, version: '1.0.10' }, mac)
      expect(mac.calls.find(([_, op]) => op === 'attach')).toEqual([
        '/usr/bin/hdiutil',
        'attach',
        '-readonly',
        '-nobrowse',
        '-mountpoint',
        expect.any(String),
        dmg,
      ])
      expect(mac.calls.some(([_, op]) => op === 'detach')).toBe(true)
      expect(mac.calls.filter(([file]) => file === '/usr/bin/codesign')).toEqual(
        [bundle, join(update.directory, bundleName)].map((path) => [
          '/usr/bin/codesign',
          '--verify',
          '--deep',
          '--strict',
          path,
        ]),
      )
      expect(update.currentHash).toBe('a'.repeat(64))
      expect(update.nextHash).toBe('b'.repeat(64))
      expect(update.directory.startsWith(join(root, '.arot-office-update-'))).toBe(true)
      expect(launchArotMacUpdate({ ...update })).toBe(false)
      discardArotMacUpdate({ ...update, directory: bundle })
      expect(existsSync(bundle)).toBe(true)
      discardArotMacUpdate(update)
      expect(launchArotMacUpdate(update)).toBe(false)
      expect(existsSync(update.directory)).toBe(false)
    },
  )

  it.each(['1.0.9', '1.0.4', '1.0.10-beta', 'v2.0.1', 'invalid'])(
    'never mounts the image for %s',
    async (version) => {
      const mac = host()
      await expect(stageArotMacUpdate({ dmg, version }, mac)).rejects.toThrow()
      expect(mac.calls.some(([file]) => file === '/usr/bin/hdiutil')).toBe(false)
    },
  )

  it.each([
    { id: 'someone.else' },
    { binary: 'other' },
    { kind: 'BNDL' },
    { version: '1.0.11' },
    { candidateArch: 'x64' },
    { extraApp: true },
    { fail: 'copy' },
    { fail: 'signature' },
    { fail: 'detach' },
  ])('fails closed and detaches on %j', async (options) => {
    const mac = host(options)
    await expect(stageArotMacUpdate({ dmg, version: '1.0.10' }, mac)).rejects.toThrow()
    expect(mac.calls.filter(([_, op]) => op === 'detach')).toHaveLength(1)
    expect(readdirSync(root).sort()).toEqual([bundleName, 'release.dmg'])
    expect(existsSync(mac.execPath)).toBe(true)
  })

  it('refuses a translocated or unrelated app without starting any process', async () => {
    const mac = host()
    for (const path of [
      join(root, 'AppTranslocation', 'xyz', bundleName, executable),
      join(root, 'Other.app', executable),
      join(root, 'arot-office'),
    ]) {
      await expect(
        stageArotMacUpdate({ dmg, version: '1.0.10' }, { ...mac, execPath: path }),
      ).rejects.toThrow('cannot be updated')
    }
    expect(mac.calls).toHaveLength(0)
  })
})
