/**
 * The Python runtime the installers ship (tools/prepare-bundled-python.mjs,
 * pins in apps/shell/build/bundled-python.lock.json).
 *
 * Layout
 *   packaged: <resources>/python/            (electron-builder extraResources)
 *   dev:      apps/shell/python-runtime/<platform>-<arch>/  (the prepare script's output)
 *   inside:   Windows  python.exe, python3.exe (a copy), Lib\site-packages\
 *             macOS / Linux  bin/python3, bin/python (symlinks), lib/python3.12/site-packages/
 *
 * API
 *   bundledPythonStatus(): Promise<BundledPythonStatus>
 *     available: true  -> dir (runtime root), binDir (prepend to PATH to make
 *                         `python` / `python3` resolve to it), exe (absolute
 *                         interpreter path) and env (variables to add when
 *                         running it: keeps byte-code caches out of the signed,
 *                         read-only install folder)
 *     available: false -> reason (no runtime in this build, self-check failed,
 *                         or IEUM_BUNDLED_PYTHON_OFF=1)
 *
 * The verdict comes from one self-check per app run: the interpreter imports
 * SELF_CHECK_MODULES. startBundledPythonCheck() starts it in the background at
 * launch; every caller awaits the same promise, so the verdict never changes
 * within a run.
 */

import { join, win32 } from 'node:path'
import { windowsSystemDir } from '@genoffice/ai-provider/subscription'

/** Set to 1 (tests, diagnosis) to make the runtime report unavailable without running it. */
export const BUNDLED_PYTHON_OFF_ENV = 'IEUM_BUNDLED_PYTHON_OFF'

/** Must equal "selfCheck" in apps/shell/build/bundled-python.lock.json (tests keep them in step). */
export const SELF_CHECK_MODULES = [
  'lxml',
  'PIL',
  'numpy',
  'resvg_py',
  'hwpx',
  'pypdf',
  'docx',
  'pptx',
  'openpyxl',
] as const

/** Cold imports without byte-code caches can take seconds on a scanned disk. */
export const SELF_CHECK_TIMEOUT_MS = 90_000

export interface BundledPythonStatus {
  available: boolean
  dir?: string
  binDir?: string
  exe?: string
  env?: Record<string, string>
  reason?: string
}

export interface RunResult {
  /** exit code; null when the process could not start or was killed */
  code: number | null
  /** stderr tail or the spawn error message */
  detail: string
}

export interface BundledPythonDeps {
  platform: NodeJS.Platform
  arch: string
  isPackaged: boolean
  /** process.resourcesPath */
  resourcesPath: string
  /** app.getAppPath(): apps/shell in dev */
  appPath: string
  env: NodeJS.ProcessEnv
  /** the folder the self-check may use as its temp and home folder */
  tempDir: string
  exists: (path: string) => boolean
  run: (
    exe: string,
    args: string[],
    timeoutMs: number,
    env: Record<string, string>,
  ) => Promise<RunResult>
}

export interface BundledPythonLayout {
  dir: string
  binDir: string
  exe: string
}

export function bundledPythonLayout(
  deps: Pick<BundledPythonDeps, 'platform' | 'arch' | 'isPackaged' | 'resourcesPath' | 'appPath'>,
): BundledPythonLayout {
  const dir = deps.isPackaged
    ? join(deps.resourcesPath, 'python')
    : join(deps.appPath, 'python-runtime', `${deps.platform}-${deps.arch}`)
  const binDir = deps.platform === 'win32' ? dir : join(dir, 'bin')
  const exe = deps.platform === 'win32' ? join(dir, 'python.exe') : join(binDir, 'python3')
  return { dir, binDir, exe }
}

/** Environment to add when running the bundled interpreter. */
export const BUNDLED_PYTHON_ENV: Readonly<Record<string, string>> = {
  PYTHONDONTWRITEBYTECODE: '1',
}

/**
 * The environment the bundled interpreter runs with: none of the app's own
 * variables, only what an interpreter needs (the system folders on Windows, a
 * PATH that starts at the Python folder, a temp folder, a home and a UTF-8
 * locale elsewhere). The self-check and the hangeul-gosu builds share it.
 */
export function pythonChildEnv(options: {
  platform: NodeJS.Platform
  hostEnv: NodeJS.ProcessEnv
  binDir: string
  tempDir: string
}): Record<string, string> {
  const { binDir, tempDir } = options
  if (options.platform === 'win32') {
    const root = win32.dirname(windowsSystemDir(options.hostEnv))
    return {
      SYSTEMROOT: root,
      WINDIR: root,
      PATH: [binDir, win32.join(root, 'System32'), root].join(';'),
      TEMP: tempDir,
      TMP: tempDir,
    }
  }
  return {
    PATH: [binDir, '/usr/bin', '/bin'].join(':'),
    HOME: tempDir,
    TMPDIR: tempDir,
    LANG: 'C.UTF-8',
  }
}

/** The import line; -I ignores PYTHON* variables and the user site, -B writes no caches. */
export function selfCheckArgs(): string[] {
  return ['-I', '-B', '-c', `import ${SELF_CHECK_MODULES.join(', ')}`]
}

async function check(deps: BundledPythonDeps): Promise<BundledPythonStatus> {
  if (deps.env[BUNDLED_PYTHON_OFF_ENV] === '1') {
    return { available: false, reason: `disabled by ${BUNDLED_PYTHON_OFF_ENV}=1` }
  }
  const layout = bundledPythonLayout(deps)
  if (!deps.exists(layout.exe)) {
    return {
      available: false,
      reason: `no bundled Python in this build (${layout.exe} is missing)`,
    }
  }
  let result: RunResult
  try {
    const env = {
      ...pythonChildEnv({
        platform: deps.platform,
        hostEnv: deps.env,
        binDir: layout.binDir,
        tempDir: deps.tempDir,
      }),
      ...BUNDLED_PYTHON_ENV,
    }
    result = await deps.run(layout.exe, selfCheckArgs(), SELF_CHECK_TIMEOUT_MS, env)
  } catch (err) {
    result = { code: null, detail: err instanceof Error ? err.message : String(err) }
  }
  if (result.code !== 0) {
    const how = result.code === null ? 'did not run' : `exited with ${result.code}`
    return {
      available: false,
      reason: `bundled Python self-check ${how}: ${result.detail}`.trim(),
    }
  }
  return { available: true, ...layout, env: { ...BUNDLED_PYTHON_ENV } }
}

/**
 * One verdict per instance: the first call starts the self-check, later
 * calls (and start()) return the same promise.
 */
export function createBundledPython(deps: BundledPythonDeps): {
  start: () => void
  status: () => Promise<BundledPythonStatus>
} {
  let verdict: Promise<BundledPythonStatus> | null = null
  const status = (): Promise<BundledPythonStatus> => {
    verdict ??= check(deps)
    return verdict
  }
  return {
    start: () => {
      void status()
    },
    status,
  }
}
