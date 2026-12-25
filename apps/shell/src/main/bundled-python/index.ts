/**
 * The app's instance of the bundled Python check (see ./bundled-python.ts
 * for the folder layout and the status shape).
 */

import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { app } from 'electron'
import { createBundledPython, type BundledPythonStatus, type RunResult } from './bundled-python'

export {
  BUNDLED_PYTHON_ENV,
  BUNDLED_PYTHON_OFF_ENV,
  type BundledPythonStatus,
} from './bundled-python'

const STDERR_TAIL = 2000

/** self-checks still running, ended on app quit */
const running = new Set<ChildProcess>()

/**
 * Runs the interpreter without a shell or window, with only `env` (never the
 * app's own environment); resolves (never rejects) with its outcome.
 */
export function runPython(
  exe: string,
  args: string[],
  timeoutMs: number,
  env: Record<string, string>,
): Promise<RunResult> {
  return new Promise((resolve) => {
    let stderr = ''
    let settled = false
    const finish = (r: RunResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      running.delete(child)
      resolve(r)
    }
    const child = spawn(exe, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
      shell: false,
      env,
    })
    running.add(child)
    const timer = setTimeout(() => {
      child.kill()
      finish({ code: null, detail: `timed out after ${timeoutMs} ms` })
    }, timeoutMs)
    child.stderr?.setEncoding('utf8')
    child.stderr?.on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-STDERR_TAIL)
    })
    child.on('error', (err) => finish({ code: null, detail: err.message }))
    child.on('close', (code) => finish({ code, detail: stderr.trim() }))
  })
}

let instance: ReturnType<typeof createBundledPython> | null = null

function bundledPython(): ReturnType<typeof createBundledPython> {
  instance ??= createBundledPython({
    platform: process.platform,
    arch: process.arch,
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appPath: app.getAppPath(),
    env: process.env,
    tempDir: tmpdir(),
    exists: existsSync,
    run: runPython,
  })
  return instance
}

/** Starts the self-check in the background (app launch); never blocks. */
export function startBundledPythonCheck(): void {
  bundledPython().start()
}

/** The run's verdict; awaits the self-check if it is still running. */
export function bundledPythonStatus(): Promise<BundledPythonStatus> {
  return bundledPython().status()
}

/** Ends a self-check still running (app quit); safe to call more than once */
export function stopBundledPythonCheck(): void {
  for (const child of running) {
    try {
      child.kill()
    } catch {
      // already gone
    }
  }
  running.clear()
}
