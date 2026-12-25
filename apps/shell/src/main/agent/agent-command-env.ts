/**
 * What an agent session's program gets on top of its sanitised environment so
 * the commands it runs can use the app's own tools: the bundled Python first
 * on PATH (with its byte-code switch) and the app's window-less page render
 * (`GOSU_RENDER_CMD`: the object form `{"cmd": [...], "env": {...}}` of
 * nodeRenderPagesCommand in headless-render-pages.ts, the app binary run as
 * Node on Resources/render-pages, which starts inside Codex's sandbox). Nothing at all is added
 * when the bundled Python did not pass its self-check. No Electron import, so
 * the decision is testable.
 */
import { dirname, resolve } from 'node:path'
import type { AgentCommandEnv } from '@genoffice/ai-provider/agent-session'
import { BUNDLED_PYTHON_ENV, type BundledPythonStatus } from '../bundled-python/bundled-python'

/** The variable the hangeul-gosu skill's render.py reads its render command from */
export const RENDER_COMMAND_ENV = 'GOSU_RENDER_CMD'

export interface AppInstallHost {
  isPackaged: boolean
  /** process.execPath */
  execPath: string
  /** app.getAppPath() */
  appPath: string
  platform: NodeJS.Platform
}

/**
 * The folders the render command has to read and run from: a packaged app's
 * install folder (on macOS the bundle's `Contents`, which holds the binary,
 * its frameworks and resources: Resources/render-pages and Resources/wasm are
 * inside), or in a dev run the electron binary's folder and the app folder it
 * was started with (out/render-pages holds the script and a wasm copy).
 */
export function appInstallDirs(host: AppInstallHost): string[] {
  const binaryHome =
    host.platform === 'darwin' ? resolve(host.execPath, '..', '..') : dirname(host.execPath)
  return host.isPackaged ? [binaryHome] : [binaryHome, host.appPath]
}

export function agentCommandEnvOf(
  python: BundledPythonStatus,
  renderCommandJson: string,
  installDirs: readonly string[],
): AgentCommandEnv | undefined {
  if (!python.available || !python.binDir || !python.dir) return undefined
  return {
    pathPrepend: [python.binDir],
    vars: { ...BUNDLED_PYTHON_ENV, ...python.env, [RENDER_COMMAND_ENV]: renderCommandJson },
    // the whole runtime (on macOS and Linux its library sits beside bin/), and the app
    readableDirs: [python.dir, ...installDirs],
  }
}
