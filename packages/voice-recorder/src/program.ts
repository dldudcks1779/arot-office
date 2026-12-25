import { createHash, randomUUID } from 'node:crypto'
import { constants, existsSync } from 'node:fs'
import { access, chmod, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const NAME = 'ieum-voice-recorder'
const TOOL = 'ieum-voice-tool'
/** Names the recorder of a run that is not an installed app. */
const PATH_VARIABLE = 'IEUM_VOICE_RECORDER'

export interface ProgramPlaces {
  /** Electron's `process.resourcesPath`, for an installed app only */
  resourcesPath?: string
  platform?: NodeJS.Platform
  exists?: (path: string) => boolean
  env?: NodeJS.ProcessEnv
  /** where the search for a build of this repository begins; for the tool only */
  from?: string[]
}

const named = (name: string, { platform = process.platform }: ProgramPlaces): string =>
  platform === 'win32' ? `${name}.exe` : name

function installed(name: string, places: ProgramPlaces): string | null {
  const path = join(places.resourcesPath ?? '', 'native', named(name, places))
  return places.resourcesPath && (places.exists ?? existsSync)(path) ? path : null
}

/**
 * The recorder of an installed app. Any other run, a test above all, gets one only
 * by naming it in `IEUM_VOICE_RECORDER`: a recorder that was merely lying
 * there would open the real microphone of whoever works on this computer.
 */
export function findRecorderProgram(places: ProgramPlaces = {}): string | null {
  if (places.resourcesPath) return installed(NAME, places)
  const path = (places.env ?? process.env)[PATH_VARIABLE]
  return path && (places.exists ?? existsSync)(path) ? path : null
}

/**
 * `ieum-voice-tool` of an installed app, or the one built in this repository. It
 * reads and converts sound files and cannot record.
 */
export function findVoiceTool(places: ProgramPlaces = {}): string | null {
  if (places.resourcesPath) return installed(TOOL, places)
  const exists = places.exists ?? existsSync
  const target = ['packages', 'voice-recorder', 'native', 'target', 'release']
  const built = join(...target, named(TOOL, places))
  for (const start of places.from ?? [dirname(fileURLToPath(import.meta.url)), process.cwd()]) {
    for (let dir = start; ; dir = dirname(dir)) {
      const path = join(dir, built)
      if (exists(path)) return path
      if (dirname(dir) === dir) break
    }
  }
  return null
}

/**
 * The program as it is to be started. On Linux an app may live in an image that
 * disappears with it, and a recorder that died could not be started again. There
 * it is copied beside the recordings first, under a name of its own for every
 * version, so that a running one is never written over.
 */
export async function readyRecorderProgram(
  program: string,
  home: string,
  platform: NodeJS.Platform = process.platform,
): Promise<string> {
  if (platform !== 'linux') return program
  try {
    const bytes = await readFile(program)
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16)
    const dir = join(home, 'program')
    const copy = join(dir, `${NAME}-${hash}`)
    if (!existsSync(copy)) {
      await mkdir(dir, { recursive: true, mode: 0o700 })
      const temporary = join(dir, randomUUID())
      await writeFile(temporary, bytes)
      await chmod(temporary, 0o700)
      await rename(temporary, copy)
    }
    // some home folders do not run programs
    await access(copy, constants.X_OK)
    for (const other of await readdir(dir)) {
      if (join(dir, other) !== copy) await rm(join(dir, other), { force: true })
    }
    return copy
  } catch {
    return program
  }
}
