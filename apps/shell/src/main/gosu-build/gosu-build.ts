/**
 * Runs the built-in hangeul-gosu skill's spec builder for the Hangul editor:
 *
 *   <bundled python> -E -s -B -X utf8 <skill>/tools/build.py <tmp>/spec.json <tmp>/out.hwpx
 *     --fit --check --json-result <tmp>/result.json
 *
 * with the skill folder as working folder, no shell, a minimal environment and
 * the app's page render command (GOSU_RENDER_CMD, object form). The command is
 * fixed: nothing from the spec reaches the command line, only the files the
 * app writes into its own temp folder.
 *
 * `-E -s -B -X utf8` instead of `-I`: `-I` also drops the script's folder from
 * sys.path, and build.py imports its sibling modules (utf8io, autofit) from
 * there. `-E` ignores inherited PYTHON* variables and `-s` the user site, as
 * `-I` would; the working folder is the app's own skill folder.
 *
 * The spec is checked and rewritten before anything runs:
 * - a picture is named only as `{"image": "<id>"}` with an id the app supplied;
 *   the file is copied into the temp folder and the object becomes that copy's path
 * - any other path-like string (absolute, drive, UNC, home, file: URL, `..`
 *   segment) and every `$data` file read is refused, with the spec locations
 * - `images` is forced to the temp folder's `images`; `fit_state`,
 *   `tight_state`, `toc_state`, `art_dir` and `template` are dropped (the
 *   build writes its own state next to its output in the temp folder)
 * - `preset` is taken only as a name
 * The engine treats any string that names an existing file as a picture or
 * data file in many places, which is why strings are checked wherever they are.
 *
 * No fixed overall time limit (owner rule): a run ends when it finishes, is
 * cancelled, its tab closes or the app quits; each of those ends the whole
 * process tree. The temp folder is always removed.
 *
 * No Electron import: ./index.ts supplies the app's pieces.
 */
import type { SpawnOptions } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { extname, isAbsolute, join } from 'node:path'

import type {
  GosuBuildFailure,
  GosuBuildFailureReason,
  GosuBuildRequest,
  GosuBuildResult,
  GosuCheckCounts,
} from '../../../../hwp/src/shared/gosu-build'
import { GOSU_PICTURE_EXTENSIONS } from '../../../../hwp/src/shared/gosu-build'
import { pythonChildEnv, type BundledPythonStatus } from '../bundled-python/bundled-python'

/** The variable the skill's render.py reads its render command from */
export const GOSU_RENDER_ENV = 'GOSU_RENDER_CMD'
/** Name prefix of each run's temp folder */
export const GOSU_TEMP_PREFIX = 'gosu-'
/** Picture file types the copy step accepts (by extension) */
export const GOSU_IMAGE_EXTENSIONS = GOSU_PICTURE_EXTENSIONS

/** Top-level keys whose values are paths the build would read or write; dropped, `images` forced */
const STRIPPED_TOP_KEYS = ['fit_state', 'tight_state', 'toc_state', 'art_dir', 'template'] as const
const PRESET_NAME = /^[a-z0-9][a-z0-9_-]*$/
const OUTPUT_TAIL = 2000

/** The interpreter flags; see the file comment for why not `-I` */
export const GOSU_PYTHON_FLAGS = ['-E', '-s', '-B', '-X', 'utf8'] as const

/** The smallest child-process surface the runner needs (node's ChildProcess fits) */
export interface GosuChild {
  readonly pid?: number | undefined
  stdout?: { on(event: 'data', listener: (chunk: Buffer | string) => void): unknown } | null
  stderr?: { on(event: 'data', listener: (chunk: Buffer | string) => void): unknown } | null
  once(event: 'close', listener: (code: number | null) => void): unknown
  once(event: 'error', listener: (err: Error) => void): unknown
}

export interface GosuBuildDeps {
  pythonStatus(): Promise<BundledPythonStatus>
  /** the hangeul-gosu skill folder (holds tools/build.py) */
  skillDir(): string
  /** GOSU_RENDER_CMD's value: nodeRenderPagesCommand(...).json */
  renderCommandJson(): string
  /** the app's temp folder (os.tmpdir()) */
  tempRoot(): string
  platform: NodeJS.Platform
  /** the app's environment; read only for the Windows system folder */
  hostEnv: NodeJS.ProcessEnv
  spawn(command: string, args: string[], options: SpawnOptions): GosuChild
  /** ends the child and everything it started */
  killTree(child: GosuChild): void
}

export interface GosuBuilder {
  build(request: GosuBuildRequest, signal?: AbortSignal): Promise<GosuBuildResult>
  /** ends every running build's process tree at once (app quit); synchronous */
  stopAll(): void
  /** how many builds have a process running */
  readonly running: number
}

function fail(
  reason: GosuBuildFailureReason,
  messages: string[],
  keys?: string[],
): GosuBuildFailure {
  return keys && keys.length > 0
    ? { ok: false, reason, messages, keys }
    : { ok: false, reason, messages }
}

/**
 * Strings the engine could take as a file outside the skill folder. Only path
 * shapes count: ordinary text that merely starts with "~", "/" or "A:"
 * ("~3월", "/5점", "A:정답") is kept.
 */
export function isPathLike(value: string): boolean {
  // a lone slash or backslash (a table cell's "/") names a folder, which no part can read as a file
  if (/^[\s\\/]*$/.test(value)) return false
  return (
    /^[A-Za-z]:([\\/]|$)/.test(value) || // drive root, or the drive alone
    /^[A-Za-z]:[\w.-]*\.[A-Za-z][A-Za-z0-9]{0,4}$/.test(value) || // drive-relative file (C:a.png)
    /^[\\/]{2}[\w.?$-]/.test(value) || // UNC, \\?\, //host
    /^\\[^\s\\/]/.test(value) || // root of the current drive (\Windows)
    /^\/[^\s\\/]+[\\/]/.test(value) || // a root path with a folder (/home/u/…)
    /^\/[^\s\\/]*\.[A-Za-z][A-Za-z0-9]{0,4}$/.test(value) || // a root file (/a.png)
    /^\/[\w.-]*[A-Za-z][\w.-]*$/.test(value) || // a root name (/etc, /swapfile)
    /^~([\\/]|$)/.test(value) || // home
    /^~[A-Za-z_][\w.-]*[\\/]/.test(value) || // another user's home (~user/…)
    /^file:/i.test(value) ||
    /(^|[\\/])\.\.([\\/]|$)/.test(value) // parent-folder segment
  )
}

interface RewriteState {
  images: Readonly<Record<string, string>>
  imageDir: string
  rejected: string[]
  unknown: string[]
  /** id → destination file in the temp folder */
  copies: Map<string, string>
}

function childPath(parent: string, key: string | number): string {
  if (typeof key === 'number') return `${parent}[${key}]`
  return /^[A-Za-z_$][\w$]*$/.test(key)
    ? parent
      ? `${parent}.${key}`
      : key
    : `${parent}[${JSON.stringify(key)}]`
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function rewrite(value: unknown, at: string, state: RewriteState): unknown {
  if (typeof value === 'string') {
    if (isPathLike(value)) state.rejected.push(at)
    return value
  }
  if (Array.isArray(value)) return value.map((item, i) => rewrite(item, childPath(at, i), state))
  if (!isPlainObject(value)) return value
  if ('image' in value) {
    const id = value.image
    if (Object.keys(value).length !== 1 || typeof id !== 'string') {
      // a picture is only ever {"image": "<id>"}; anything else here is not one
      state.rejected.push(at)
      return value
    }
    if (!Object.prototype.hasOwnProperty.call(state.images, id)) {
      state.unknown.push(at)
      return value
    }
    let dest = state.copies.get(id)
    if (!dest) {
      const ext = extname(state.images[id]!).toLowerCase()
      dest = join(state.imageDir, `image-${state.copies.size + 1}${ext}`)
      state.copies.set(id, dest)
    }
    return dest
  }
  if ('$data' in value) {
    // reads a spreadsheet from disk; no app-given form exists for data files
    state.rejected.push(childPath(at, '$data'))
    return value
  }
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value))
    out[key] = rewrite(item, childPath(at, key), state)
  return out
}

export type PreparedSpec =
  | {
      ok: true
      spec: Record<string, unknown>
      /** id → destination (in the temp folder's images/) */
      copies: Map<string, string>
      /** notes for the caller: dropped keys */
      notes: string[]
    }
  | { ok: false; failure: GosuBuildFailure }

/**
 * Parses and rewrites the spec (no disk access). `workDir` is the run's temp
 * folder: picture copies go to `<workDir>/images/`.
 */
export function prepareGosuSpec(
  text: string,
  images: Readonly<Record<string, string>>,
  workDir: string,
): PreparedSpec {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err)
    return { ok: false, failure: fail('invalid-spec', [`the spec is not valid JSON: ${why}`]) }
  }
  if (!isPlainObject(parsed)) {
    return { ok: false, failure: fail('invalid-spec', ['the spec must be a JSON object']) }
  }
  const top: Record<string, unknown> = { ...parsed }
  const notes: string[] = []
  const dropped = [...STRIPPED_TOP_KEYS, 'images'].filter((key) => key in top)
  for (const key of dropped) delete top[key]
  if (dropped.length > 0) {
    notes.push(
      `ignored ${dropped.join(', ')}: the app keeps the build's pictures and state in its own temp folder`,
    )
  }
  const rejected: string[] = []
  if ('preset' in top) {
    const preset = top.preset
    if (typeof preset !== 'string' || !PRESET_NAME.test(preset)) rejected.push('preset')
  }
  const state: RewriteState = {
    images,
    imageDir: join(workDir, 'images'),
    rejected,
    unknown: [],
    copies: new Map(),
  }
  const spec = rewrite(top, '', state) as Record<string, unknown>
  if (rejected.length > 0) {
    const keys = [...new Set(rejected)]
    return {
      ok: false,
      failure: fail(
        'rejected-paths',
        [
          `the spec may not name files or folders (${keys.join(', ')}). ` +
            'Name pictures only as {"image": "<id>"} with an id the app gave, ' +
            'give presets by name, and write data values into the spec instead of $data.',
        ],
        keys,
      ),
    }
  }
  if (state.unknown.length > 0) {
    const ids = state.unknown
    return {
      ok: false,
      failure: fail(
        'unknown-image',
        [`the spec names picture ids the app did not supply (${ids.join(', ')})`],
        ids,
      ),
    }
  }
  // the build reads pictures (by slot name) from here, relative to spec.json
  spec.images = 'images'
  return { ok: true, spec, copies: state.copies, notes }
}

/** The run's environment: nothing of the app's own beyond what the interpreter needs */
export function gosuChildEnv(options: {
  platform: NodeJS.Platform
  hostEnv: NodeJS.ProcessEnv
  python: BundledPythonStatus
  workDir: string
  renderCommandJson: string
}): Record<string, string> {
  const { platform, python, workDir } = options
  const env = pythonChildEnv({
    platform,
    hostEnv: options.hostEnv,
    binDir: python.binDir!,
    tempDir: workDir,
  })
  return {
    ...env,
    ...(python.env ?? {}),
    PYTHONDONTWRITEBYTECODE: '1',
    PYTHONUTF8: '1',
    [GOSU_RENDER_ENV]: options.renderCommandJson,
  }
}

/** The fixed argv after the interpreter */
export function gosuBuildArgs(skillDir: string, workDir: string): string[] {
  return [
    ...GOSU_PYTHON_FLAGS,
    join(skillDir, 'tools', 'build.py'),
    join(workDir, 'spec.json'),
    join(workDir, 'out.hwpx'),
    '--fit',
    '--check',
    '--json-result',
    join(workDir, 'result.json'),
  ]
}

interface SkillResult {
  ok: boolean
  pages: number | null
  pages_from: 'renderer' | 'estimate' | null
  fitted: boolean
  check: GosuCheckCounts | null
  messages: string[]
}

/** Reads build.py's result JSON; null when it is missing or not that shape */
export function readSkillResult(text: string): SkillResult | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!isPlainObject(raw) || typeof raw.ok !== 'boolean') return null
  const pages = typeof raw.pages === 'number' && Number.isFinite(raw.pages) ? raw.pages : null
  const from =
    raw.pages_from === 'renderer' || raw.pages_from === 'estimate' ? raw.pages_from : null
  const check =
    isPlainObject(raw.check) &&
    typeof raw.check.must_fix === 'number' &&
    typeof raw.check.to_review === 'number'
      ? { must_fix: raw.check.must_fix, to_review: raw.check.to_review }
      : null
  const messages = Array.isArray(raw.messages)
    ? raw.messages.filter((m): m is string => typeof m === 'string')
    : []
  return { ok: raw.ok, pages, pages_from: from, fitted: raw.fitted === true, check, messages }
}

function tail(text: string): string {
  return text.slice(-OUTPUT_TAIL).trim()
}

async function copyPictures(
  copies: Map<string, string>,
  images: Readonly<Record<string, string>>,
  imageDir: string,
): Promise<GosuBuildFailure | null> {
  await mkdir(imageDir, { recursive: true })
  for (const [id, dest] of copies) {
    const source = images[id]!
    const ext = extname(source).toLowerCase()
    if (!isAbsolute(source) || !(GOSU_IMAGE_EXTENSIONS as readonly string[]).includes(ext)) {
      return fail('bad-image', [`picture "${id}" is not an absolute path to a picture file`], [id])
    }
    try {
      if (!(await stat(source)).isFile()) throw new Error('not a file')
      await copyFile(source, dest)
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err)
      return fail('bad-image', [`picture "${id}" could not be read: ${why}`], [id])
    }
  }
  return null
}

export function createGosuBuilder(deps: GosuBuildDeps): GosuBuilder {
  /** running children → their stop (marks the run cancelled, ends the tree) */
  const live = new Map<GosuChild, () => void>()

  const run = async (
    request: GosuBuildRequest,
    workDir: string,
    signal: AbortSignal | undefined,
  ): Promise<GosuBuildResult> => {
    const python = await deps.pythonStatus()
    if (!python.available || !python.exe || !python.binDir) {
      return fail('unavailable', [
        `the bundled Python is not available: ${python.reason ?? 'unknown reason'}`,
      ])
    }
    const images = request.images ?? {}
    const prepared = prepareGosuSpec(request.spec, images, workDir)
    if (!prepared.ok) return prepared.failure
    if (signal?.aborted) return fail('cancelled', ['the build was cancelled'])
    const copyFailure = await copyPictures(prepared.copies, images, join(workDir, 'images'))
    if (copyFailure) return copyFailure
    await writeFile(join(workDir, 'spec.json'), JSON.stringify(prepared.spec), 'utf8')
    if (signal?.aborted) return fail('cancelled', ['the build was cancelled'])

    const skillDir = deps.skillDir()
    const env = gosuChildEnv({
      platform: deps.platform,
      hostEnv: deps.hostEnv,
      python,
      workDir,
      renderCommandJson: deps.renderCommandJson(),
    })
    let stdout = ''
    let stderr = ''
    let cancelled = false
    const exit = await new Promise<{ code: number | null; error?: string }>((resolve) => {
      let child: GosuChild
      try {
        child = deps.spawn(python.exe!, gosuBuildArgs(skillDir, workDir), {
          cwd: skillDir,
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
          shell: false,
          windowsHide: true,
          // POSIX: its own process group, so the whole group can be ended
          detached: deps.platform !== 'win32',
        })
      } catch (err) {
        resolve({ code: null, error: err instanceof Error ? err.message : String(err) })
        return
      }
      let settled = false
      const onAbort = (): void => {
        if (cancelled) return
        cancelled = true
        deps.killTree(child)
      }
      live.set(child, onAbort)
      const finish = (result: { code: number | null; error?: string }): void => {
        if (settled) return
        settled = true
        live.delete(child)
        signal?.removeEventListener('abort', onAbort)
        resolve(result)
      }
      child.stdout?.on('data', (chunk) => {
        stdout = (stdout + String(chunk)).slice(-OUTPUT_TAIL)
      })
      child.stderr?.on('data', (chunk) => {
        stderr = (stderr + String(chunk)).slice(-OUTPUT_TAIL)
      })
      child.once('error', (err) => {
        // a child that never started emits no close
        if (child.pid === undefined) finish({ code: null, error: err.message })
      })
      child.once('close', (code) => finish({ code }))
      if (signal?.aborted) onAbort()
      else signal?.addEventListener('abort', onAbort, { once: true })
    })
    if (cancelled) return fail('cancelled', ['the build was cancelled'])
    if (exit.error !== undefined) {
      return fail('failed', [`the build could not start: ${exit.error}`])
    }

    let result: SkillResult | null
    try {
      result = readSkillResult(await readFile(join(workDir, 'result.json'), 'utf8'))
    } catch {
      result = null
    }
    const detail = [tail(stderr), tail(stdout)].filter(Boolean)
    if (!result) {
      return fail('build-failed', [
        `the build ended with exit code ${exit.code} and wrote no result`,
        ...detail,
      ])
    }
    if (!result.ok) {
      return fail('build-failed', result.messages.length > 0 ? result.messages : detail)
    }
    let bytes: Uint8Array
    try {
      bytes = new Uint8Array(await readFile(join(workDir, 'out.hwpx')))
    } catch {
      return fail('build-failed', ['the build reported success but wrote no document', ...detail])
    }
    // the check counts alone do not say what to fix: hand over the report's item lines
    const findings =
      result.check && result.check.must_fix + result.check.to_review > 0
        ? checkReportFindings(
            await readFile(join(workDir, 'out.hwpx.check.txt'), 'utf8').catch(() => ''),
          )
        : []
    return {
      ok: true,
      bytes,
      pages: result.pages,
      pages_from: result.pages_from,
      fitted: result.fitted,
      check: result.check,
      messages: [...prepared.notes, ...result.messages, ...findings],
    }
  }

  return {
    async build(request, signal) {
      if (signal?.aborted) return fail('cancelled', ['the build was cancelled'])
      let workDir: string
      try {
        workDir = await mkdtemp(join(deps.tempRoot(), GOSU_TEMP_PREFIX))
      } catch (err) {
        const why = err instanceof Error ? err.message : String(err)
        return fail('failed', [`no temp folder could be made: ${why}`])
      }
      try {
        return await run(request, workDir, signal)
      } catch (err) {
        const why = err instanceof Error ? err.message : String(err)
        return fail('failed', [why])
      } finally {
        await rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(
          () => undefined,
        )
      }
    },
    stopAll() {
      for (const stop of [...live.values()]) {
        try {
          stop()
        } catch {
          /* keep ending the others */
        }
      }
    },
    get running() {
      return live.size
    },
  }
}

const MAX_FINDINGS = 40

/**
 * The item lines of the skill's check report (<out>.check.txt): what is under
 * each tool's section headings, without the headings, the per-tool tallies
 * and the all-clear lines, prefixed with the tool that found it.
 */
export function checkReportFindings(report: string): string[] {
  const out: string[] = []
  let tool = ''
  for (const raw of report.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const head = /^#####\s+(\S+)/.exec(line)
    if (head) {
      tool = head[1]!.replace(/\.py$/, '')
      continue
    }
    if (line.startsWith('==') || line === 'OK') continue
    // tallies like "반드시 고침 0 · 살펴봄 0", "다시 볼 수치 0곳" or "near-miss 0" carry no item
    if (/^[^:]*\s\d+\S*(\s*[·|]\s*[^:]*\s\d+\S*)*$/.test(line)) continue
    out.push(tool ? `[${tool}] ${line}` : line)
    if (out.length >= MAX_FINDINGS) break
  }
  return out
}
