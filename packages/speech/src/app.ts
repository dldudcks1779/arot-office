/** The one `Speech` of the app, put together from what Electron gives the main process. */
import { join } from 'node:path'
import type { Message } from './messages'
import type { HostProcess } from './process'
import { Speech } from './speech'

/** What is used of Electron, so that this package does not need it. */
export interface ElectronParts {
  app: {
    isPackaged: boolean
    getAppPath(): string
    getPath(name: 'userData'): string
  }
  net: { fetch(url: string, init?: RequestInit): Promise<Response> }
  utilityProcess: {
    fork(script: string, args: string[], options: object): ElectronChild
  }
}

interface ElectronChild {
  pid: number | undefined
  kill(): boolean
  postMessage(message: unknown): void
  on(event: 'spawn', handler: () => void): unknown
  on(event: 'message', handler: (message: Message) => void): unknown
  on(event: 'exit', handler: (code: number) => void): unknown
}

/**
 * Where the parts lie. An installer has `speech/host` and
 * `speech/kit/<platform>-<arch>` among its resources; a development run uses
 * this package's own folders.
 */
export function speechPlaces({ app }: Pick<ElectronParts, 'app'>, resources: string) {
  const root = app.isPackaged
    ? join(resources, 'speech')
    : join(app.getAppPath(), '..', '..', 'packages', 'speech')
  const kits = app.isPackaged ? join(root, 'kit') : join(root, 'out', 'kit')
  return { host: join(root, 'host'), kit: join(kits, `${process.platform}-${process.arch}`) }
}

const startIn =
  (utilityProcess: ElectronParts['utilityProcess']) =>
  (script: string): HostProcess => {
    // What the engine prints may name files, so nobody keeps it.
    const child = utilityProcess.fork(script, [], { serviceName: 'ieum-speech', stdio: 'ignore' })
    return {
      pid: () => child.pid,
      onSpawn: (handler) => void child.on('spawn', handler),
      send: (task) => child.postMessage(task),
      onMessage: (handler) => void child.on('message', handler),
      onExit: (handler) => void child.on('exit', handler),
      kill: () => void child.kill(),
    }
  }

let one: Speech | undefined

/** Notes and the video editor share it, and with it the models and the line. */
export function appSpeech(electron: ElectronParts): Speech {
  const { app, net, utilityProcess } = electron
  one ??= new Speech({
    ...speechPlaces(electron, (process as { resourcesPath?: string }).resourcesPath ?? ''),
    models: join(app.getPath('userData'), 'speech'),
    // where the video editor kept the transcription model while it was alone
    olderModels: [join(app.getPath('userData'), 'video', 'speech')],
    fetch: (url, init) => net.fetch(url, init),
    start: startIn(utilityProcess),
  })
  return one
}
