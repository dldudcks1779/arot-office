import { posix, win32 } from 'node:path'

/** What Electron knows about the running app. */
export interface AppFacts {
  platform: NodeJS.Platform
  /** `app.isPackaged` */
  packaged: boolean
  execPath: string
  /** `process.argv.slice(1)`: what a development run needs to find the app */
  args: string[]
  env: NodeJS.ProcessEnv
  /** `process.windowsStore`, with the application id in the package's manifest */
  store?: { applicationId: string }
}

/**
 * How a recorder starts the app again after a crash. Files that were given to
 * the app are left out: it opens its tabs again by itself.
 */
export function relaunchCommand(app: AppFacts): string[] {
  if (!app.packaged) return [app.execPath, ...app.args]
  if (app.platform === 'win32' && app.store) {
    // The folder changes with every update; the family name does not. It is the
    // first and the last part of <name>_<version>_<arch>_<resource>_<publisher>.
    const folder = app.execPath.split('\\').find((_, i, all) => all[i - 1] === 'WindowsApps')
    const parts = folder?.split('_')
    if (parts && parts.length >= 5) {
      const family = `${parts[0]}_${parts.at(-1)}`
      const explorer = win32.join(app.env.SystemRoot ?? 'C:\\Windows', 'explorer.exe')
      return [explorer, `shell:AppsFolder\\${family}!${app.store.applicationId}`]
    }
  }
  if (app.platform === 'darwin') {
    // <name>.app/Contents/MacOS/<name>; opened this way the app keeps its own
    // name for the microphone's permission
    const bundle = posix.resolve(app.execPath, '../../..')
    if (bundle.endsWith('.app')) return ['/usr/bin/open', '-n', bundle]
  }
  if (app.platform === 'linux' && app.env.APPIMAGE) return [app.env.APPIMAGE]
  return [app.execPath]
}

/** The part of Electron's `systemPreferences` that is needed here. */
export interface MicrophonePreferences {
  getMediaAccessStatus(kind: 'microphone'): string
  askForMediaAccess?(kind: 'microphone'): Promise<boolean>
}

/**
 * Whether the app may use the microphone. On a Mac this asks the person the
 * first time, and it has to come first: a recorder that opens the microphone
 * before that waits without a word, and is not told of a no.
 */
export async function mayUseMicrophone(
  preferences: MicrophonePreferences,
  platform: NodeJS.Platform = process.platform,
): Promise<boolean> {
  if (platform === 'darwin') return (await preferences.askForMediaAccess?.('microphone')) ?? false
  if (platform !== 'win32') return true
  return !['denied', 'restricted'].includes(preferences.getMediaAccessStatus('microphone'))
}

/** The surroundings a recorder gets, and through it the app it starts again. */
export function recorderEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const { ELECTRON_RUN_AS_NODE: _node, LD_LIBRARY_PATH: _libraries, APPDIR: _image, ...rest } = env
  return rest
}
