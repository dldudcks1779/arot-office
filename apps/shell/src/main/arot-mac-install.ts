import { execFile, spawn } from 'node:child_process'
import { lstatSync, mkdtempSync, readdirSync, rmdirSync, rmSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

const name = 'arot-office'
const bundleName = name + '.app'
const executable = join('Contents', 'MacOS', name)
const execute = promisify(execFile)
type Run = (command: string, args: string[]) => Promise<string>
const runCommand: Run = async (command, args) =>
  (await execute(command, args, { timeout: 180_000 })).stdout.trim()

export interface StagedMacUpdate {
  readonly bundle: string
  readonly directory: string
  readonly currentHash: string
  readonly nextHash: string
}

// An in-process, single-use handle only. Never accept an install path from IPC
// or an earlier session's cache, even for cleanup.
const pending = new WeakSet<StagedMacUpdate>()

function removeStage(directory: string): void {
  try {
    rmSync(directory, { recursive: true, force: true })
  } catch {
    // Leave an inaccessible temporary copy alone.
  }
}

export function discardArotMacUpdate(update: StagedMacUpdate): void {
  if (pending.delete(update)) removeStage(update.directory)
}

function requireNewer(current: string, next: string): void {
  const stable = /^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/
  if (!stable.test(current) || !stable.test(next)) throw Error('Invalid version')
  const previous = current.split('.').map(Number)
  const delta = next.split('.').map((part, i) => Number(part) - previous[i])
  if ((delta.find(Boolean) ?? 0) <= 0) throw Error('A newer version is required')
}

async function inspectApp(bundle: string, arch: string, run: Run) {
  const binary = join(bundle, executable)
  const plist = join(bundle, 'Contents', 'Info.plist')
  if (
    !lstatSync(bundle).isDirectory() ||
    !lstatSync(join(bundle, 'Contents')).isDirectory() ||
    !lstatSync(dirname(binary)).isDirectory() ||
    !lstatSync(binary).isFile() ||
    !lstatSync(plist).isFile()
  )
    throw Error('Unexpected application layout')

  const read = (key: string) => run('/usr/libexec/PlistBuddy', ['-c', 'Print :' + key, plist])
  if (
    (await read('CFBundleIdentifier')) !== 'local.arot.office' ||
    (await read('CFBundleExecutable')) !== name ||
    (await read('CFBundlePackageType')) !== 'APPL'
  )
    throw Error('Unexpected application identity')
  const version = await read('CFBundleShortVersionString')
  // Both releases have a thin 64-bit executable. Reading the Mach-O header
  // lets these checks run without Xcode's command-line tools (lipo).
  const file = await open(binary, 'r')
  try {
    const header = Buffer.alloc(8)
    const cpu = arch === 'x64' ? 0x01000007 : 0x0100000c
    if (
      (await file.read(header)).bytesRead !== 8 ||
      header.readUInt32LE(0) !== 0xfeedfacf ||
      header.readUInt32LE(4) !== cpu
    )
      throw Error('Wrong application architecture')
  } finally {
    await file.close()
  }
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle])
  // The signed executable includes the resource seal. Pin it again just before
  // replacement in case either application changes while the user edits files.
  const hash = (await run('/usr/bin/shasum', ['-a', '256', binary])).split(/\s/)[0]
  if (!/^[a-f0-9]{64}$/.test(hash)) throw Error('Missing executable digest')
  return { version, hash }
}

// An interrupted attach may already have mounted the disk. Retry a busy
// mount once without forcing unrelated readers off the volume.
async function detachImage(run: Run, mount: string, originalDevice: number): Promise<void> {
  try {
    await run('/usr/bin/hdiutil', ['detach', mount])
  } catch (error) {
    if (lstatSync(mount).dev === originalDevice) throw error
    await delay(500)
    await run('/usr/bin/hdiutil', ['detach', mount])
  }
}

/** The caller has authenticated the release and verified its DMG against GitHub's SHA-256. */
export async function stageArotMacUpdate(
  { dmg, version }: { dmg: string; version: string },
  {
    execPath = process.execPath,
    arch = process.arch,
    run = runCommand,
  }: { execPath?: string; arch?: string; run?: Run } = {},
): Promise<StagedMacUpdate> {
  const bundle = dirname(dirname(dirname(execPath)))
  if (
    !isAbsolute(execPath) ||
    basename(bundle) !== bundleName ||
    execPath !== join(bundle, executable) ||
    /[\\/]AppTranslocation[\\/]/.test(bundle) ||
    !isAbsolute(dmg) ||
    !lstatSync(dmg).isFile() ||
    (arch !== 'arm64' && arch !== 'x64')
  )
    throw Error('This installation cannot be updated in place')

  const current = await inspectApp(bundle, arch, run)
  requireNewer(current.version, version)
  // mkdtemp creates a private sibling on the same volume, and fails on a
  // read-only image or a protected installation. Never request elevation.
  const directory = mkdtempSync(join(dirname(bundle), '.arot-office-update-'))
  const staged = join(directory, bundleName)
  try {
    const mount = mkdtempSync(join(tmpdir(), 'arot-mount-'))
    const originalDevice = lstatSync(mount).dev
    let attached = false
    try {
      try {
        await run('/usr/bin/hdiutil', [
          'attach',
          '-readonly',
          '-nobrowse',
          '-mountpoint',
          mount,
          dmg,
        ])
        attached = true
        const source = join(mount, bundleName)
        const apps = readdirSync(mount).filter((file) => file.endsWith('.app'))
        if (apps.length !== 1 || !lstatSync(source).isDirectory())
          throw Error('Unexpected disk image')
        await run('/usr/bin/ditto', [source, staged])
      } finally {
        if (attached || lstatSync(mount).dev !== originalDevice) {
          await detachImage(run, mount, originalDevice)
        }
      }
    } finally {
      // Never recursively remove a mount point, even after an attach timeout.
      try {
        rmdirSync(mount)
      } catch {
        /* detached or still in use */
      }
    }
    const next = await inspectApp(staged, arch, run)
    if (next.version !== version) throw Error('Release and application versions differ')
    const update = Object.freeze({
      bundle,
      directory,
      currentHash: current.hash,
      nextHash: next.hash,
    })
    pending.add(update)
    return update
  } catch (error) {
    removeStage(directory)
    throw error
  }
}

// Static command, all paths and digests are positional arguments. Keep the
// original in the private directory until replacement and optional open both
// succeed. If restoration itself fails, leave that backup in place.
const swap = `set -u
pid=$1 app=$2 dir=$3 current=$4 next=$5 restart=$6 opener=$7
staged="$dir/arot-office.app"
old="$dir/previous.app"
absent() { [ ! -e "$1" ] && [ ! -L "$1" ]; }
check() {
  [ -d "$1" ] && [ ! -L "$1" ] &&
    [ "$(/usr/bin/shasum -a 256 "$1/Contents/MacOS/arot-office" | /usr/bin/cut -d ' ' -f 1)" = "$2" ] &&
    /usr/bin/codesign --verify --deep --strict "$1"
}
n=0
while kill -0 "$pid" 2>/dev/null; do
  n=$((n + 1))
  [ "$n" -le 600 ] || exit 1
  /bin/sleep 0.1
done
[ -d "$dir" ] && [ ! -L "$dir" ] && absent "$old" || exit 1
check "$app" "$current" && check "$staged" "$next" || exit 1
rollback() {
  trap - EXIT HUP INT TERM
  if [ -d "$old" ]; then
    if absent "$staged" && [ -d "$app" ]; then /bin/mv "$app" "$staged" || exit 1; fi
    absent "$app" && /bin/mv "$old" "$app" || exit 1
  fi
  if check "$app" "$current"; then
    if [ "$restart" = 1 ]; then "$opener" "$app" --args --updated; fi
    /bin/rm -rf "$staged" && /bin/rmdir "$dir"
  fi
  exit 1
}
trap rollback EXIT HUP INT TERM
/bin/mv "$app" "$old" || exit 1
absent "$app" && /bin/mv "$staged" "$app" || exit 1
if [ "$restart" = 1 ]; then "$opener" "$app" --args --updated || exit 1; fi
trap - EXIT HUP INT TERM
/bin/rm -rf "$old" && /bin/rmdir "$dir"
`

/** Called synchronously only at confirmed quit. The helper never closes the app. */
export function launchArotMacUpdate(update: StagedMacUpdate, restart = true): boolean {
  if (!pending.has(update)) return false
  try {
    const child = spawn(
      '/bin/sh',
      [
        '-c',
        swap,
        'arot-update',
        String(process.pid),
        update.bundle,
        update.directory,
        update.currentHash,
        update.nextHash,
        restart ? '1' : '0',
        '/usr/bin/open',
      ],
      { detached: true, stdio: 'ignore', cwd: '/', env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin' } },
    )
    child.on('error', () => {})
    child.unref()
    if (child.pid === undefined) return false
    pending.delete(update)
    return true
  } catch {
    return false
  }
}
