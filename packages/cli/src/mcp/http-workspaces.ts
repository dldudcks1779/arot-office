import { randomBytes } from 'node:crypto'
import { lstatSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { copyFile } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve, sep, win32 } from 'node:path'
import { assertAllowed, isInside, protectMcpRoot, realizedPath, setMcpPathAccess } from '../fs'
import { observeBackgroundJobs, type BackgroundJob } from '../pdf-jobs'
import { CliError, EXIT, toJsonError } from '../result'
import { fetchToFile, isHttpUrl, ownFileId, type FileStore } from './files'
import { hasImplicitSiblingOutput } from './remote'
import { createContext, type McpContext, type McpToolScope, type Outcome } from './run'

const DECK_TTL_MS = 60 * 60_000
const MAX_DECKS = 100
const DECK_ID = /^deck-[a-f0-9]{32}$/
const DECK_TOOLS = new Set(['deck_start', 'deck_page', 'deck_build', 'deck_replace'])

interface Directory {
  path: string
  active: number
}

interface Deck {
  id: string
  directory: Directory
  touched: number
  ready: boolean
  queued: Promise<void>
}

interface Source {
  reference: string
  path: string
  uploadId?: string
}

type JobTool = 'pdf_ai_read' | 'pdf_translate' | 'epub_translate'

interface JobLease {
  source: Source
  hash: string
  directory: Directory
  tool: JobTool
  lang?: string
  doneAt?: number
  outputs: Map<string, string>
}

interface WorkspaceOptions {
  ttlMs?: number
  maxDecks?: number
  now?: () => number
}

const error = (
  name: string,
  reason: 'invalid_argument' | 'file_not_found' | 'resource_limit',
  message: string,
  suggestion?: string,
): Outcome => ({
  error: toJsonError(
    name,
    new CliError(reason === 'file_not_found' ? EXIT.file : EXIT.usage, message, undefined, {
      reason,
      suggestion,
    }),
  ),
})

function jobTool(name: string): name is JobTool {
  return name === 'pdf_ai_read' || name === 'pdf_translate' || name === 'epub_translate'
}

function statusFor(job: JobTool): string {
  return job === 'epub_translate' ? 'epub_status' : 'pdf_status'
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function deckPath(directory: string, value: string, allowAbsolute: boolean): string {
  if (!allowAbsolute && (isAbsolute(value) || win32.isAbsolute(value) || /^[a-z]:/i.test(value))) {
    throw new CliError(EXIT.usage, 'use a file path relative to this deck', undefined, {
      reason: 'invalid_argument',
    })
  }
  const candidate = resolve(directory, value)
  if (candidate === directory || !isInside(directory, candidate)) {
    throw new CliError(EXIT.usage, 'the file must be inside this deck workspace', undefined, {
      reason: 'invalid_argument',
    })
  }
  let path = directory
  for (const part of relative(directory, candidate).split(sep)) {
    path = join(path, part)
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new CliError(EXIT.usage, 'deck file paths cannot cross a symbolic link', undefined, {
        reason: 'invalid_argument',
      })
    }
  }
  return candidate
}

function presentDeck(outcome: Outcome, deck: Deck): Outcome {
  const path = deck.directory.path
  const spellings = new Set([path, path.replace(/\\/g, '/'), path.replace(/\//g, '\\')])
  const rewrite = (value: unknown): unknown => {
    if (typeof value === 'string') {
      for (const spelling of spellings) {
        value = (value as string)
          .replaceAll(spelling + '/', '')
          .replaceAll(spelling + '\\', '')
          .replaceAll(spelling, '.')
      }
      return value
    }
    if (Array.isArray(value)) return value.map(rewrite)
    const fields = record(value)
    if (!fields) return value
    return Object.fromEntries(Object.entries(fields).map(([key, item]) => [key, rewrite(item)]))
  }
  const view = rewrite(outcome) as Outcome
  if (view.ok?.detail && 'deck' in view.ok.detail) view.ok.detail.deck = deck.id
  if (view.error?.detail && 'deck' in view.error.detail) view.error.detail.deck = deck.id
  const url = record(outcome.ok)?.output_url
  if (view.ok?.detail && typeof url === 'string' && typeof view.ok.detail.next === 'string') {
    view.ok.detail.next = 'use ' + url + ' as file for slides_render and slides_audit'
  }
  return view
}

/** Server-owned state for the stateless HTTP transport. No state is keyed on a client or connection. */
export function createHttpWorkspaces(files: FileStore, options: WorkspaceOptions = {}) {
  const ttl = options.ttlMs ?? DECK_TTL_MS
  const maxDecks = options.maxDecks ?? MAX_DECKS
  const now = options.now ?? Date.now
  const root = mkdtempSync(join(files.root, 'modern-'))
  const unprotect = protectMcpRoot(root)
  const directories = new Set<Directory>()
  const decks = new Map<string, Deck>()
  const jobs = new Set<JobLease>()
  let closed = false

  function allocate(): Directory {
    const directory = { path: mkdtempSync(join(root, 'work-')), active: 0 }
    directories.add(directory)
    return directory
  }

  function retire(directory: Directory): void {
    try {
      rmSync(directory.path, { recursive: true, force: true, maxRetries: 2 })
      directories.delete(directory)
    } catch (err) {
      if (!['EBUSY', 'EACCES', 'EPERM'].includes((err as NodeJS.ErrnoException).code ?? '')) {
        throw err
      }
      // An antivirus scan can briefly hold the directory. Leave it for the next sweep.
    }
  }

  function hasLiveOutputs(job: JobLease, time: number): boolean {
    for (const id of job.outputs.values()) if (files.live(id, time, false)) return true
    return false
  }

  function sweep(): void {
    if (closed) return
    const time = now()
    for (const [id, deck] of decks) {
      if (!deck.directory.active && time - deck.touched > ttl) decks.delete(id)
    }
    for (const job of jobs) {
      if (
        job.doneAt !== undefined &&
        time - job.doneAt > files.ttlMs &&
        !hasLiveOutputs(job, time)
      ) {
        jobs.delete(job)
      }
    }
    const retained = new Set([
      ...[...decks.values()].map((deck) => deck.directory),
      ...[...jobs].map((job) => job.directory),
    ])
    for (const directory of directories) {
      if (
        !directory.active &&
        !retained.has(directory) &&
        !files.retainsFilesUnder(directory.path)
      ) {
        retire(directory)
      }
    }
  }

  const sweeper = setInterval(sweep, Math.min(ttl, files.ttlMs, 5 * 60_000))
  sweeper.unref()

  function publishJobOutputs(job: JobLease, values: readonly string[], call: McpContext): void {
    if (closed) return
    for (const path of values) {
      try {
        assertAllowed(path, call.env, 'read')
        if (!statSync(path).isFile()) continue
        job.outputs.set(path, files.expose(path).id)
      } catch {
        // Existing CLI status retains its recorded path if the file is already gone.
      }
    }
  }

  function retainJob(
    source: Source,
    directory: Directory,
    tool: JobTool,
    lang: string | undefined,
    background: BackgroundJob,
    call: McpContext,
  ): void {
    const job: JobLease = {
      source,
      hash: background.documentHash,
      directory,
      tool,
      lang,
      outputs: new Map(),
    }
    jobs.add(job)
    const publish = () => publishJobOutputs(job, background.outputs ?? [], call)
    void background.finished
      .then(publish, publish)
      .finally(() => {
        job.doneAt = now()
        sweep()
      })
      .catch((err: unknown) => call.log('could not publish MCP job outputs: ' + String(err)))
  }

  function presentStatus(
    outcome: Outcome,
    name: string,
    source: Source,
    hash: string,
    base: string | undefined,
  ): Outcome {
    const detail = outcome.ok?.detail
    if (!detail || !base) return outcome
    const matching = [...jobs].filter(
      (job) =>
        statusFor(job.tool) === name &&
        job.source.reference === source.reference &&
        job.hash === hash,
    )
    const attach = (
      original: Record<string, unknown>,
      tool: JobTool,
      lang: string | undefined,
    ): Record<string, unknown> => {
      const published = new Map<string, string>()
      for (const job of matching) {
        if (job.tool === tool && job.lang === lang) {
          for (const [path, id] of job.outputs) published.set(path, id)
        }
      }
      const links = stringArray(original.outputs).flatMap((path) => {
        const id = published.get(path)
        const file = id ? files.live(id, now()) : undefined
        return file ? [{ path, url: files.urlFor(file, base) }] : []
      })
      return links.length ? { ...original, output_urls: links } : original
    }
    const view = { ...detail }
    const aiRead = record(detail.ai_read)
    const aiJob = record(aiRead?.job)
    if (aiRead && aiJob) view.ai_read = { ...aiRead, job: attach(aiJob, 'pdf_ai_read', undefined) }
    if (Array.isArray(detail.translations)) {
      view.translations = detail.translations.map((value) => {
        const item = record(value)
        const job = record(item?.job)
        const lang = typeof item?.lang === 'string' ? item.lang : undefined
        return item && job
          ? {
              ...item,
              job: attach(job, name === 'epub_status' ? 'epub_translate' : 'pdf_translate', lang),
            }
          : value
      })
    }
    return { ok: { ...outcome.ok!, detail: view } }
  }

  const scope: McpToolScope = async (name, incoming, ctx, invoke, respond) => {
    sweep()
    if (closed) {
      return respond(error(name, 'file_not_found', 'the HTTP workspace is closed'), ctx)
    }

    const args = { ...incoming }
    const isDeck = DECK_TOOLS.has(name)
    let deck: Deck | undefined
    let releaseQueue: (() => void) | undefined
    let waitForPrevious: Promise<void> | undefined

    if (name === 'deck_start') {
      if (decks.size >= maxDecks) {
        return respond(error(name, 'resource_limit', 'too many active deck workspaces'), ctx)
      }
      const id = 'deck-' + randomBytes(16).toString('hex')
      deck = { id, directory: allocate(), touched: now(), ready: false, queued: Promise.resolve() }
      decks.set(id, deck)
    } else if (isDeck) {
      if (typeof args.dir !== 'string' || !DECK_ID.test(args.dir)) {
        return respond(
          error(name, 'invalid_argument', 'use the deck handle returned by deck_start'),
          ctx,
        )
      }
      deck = decks.get(args.dir)
      if (!deck?.ready) {
        return respond(
          error(
            name,
            'file_not_found',
            'the deck workspace has expired or is unknown',
            'start again with deck_start',
          ),
          ctx,
        )
      }
      waitForPrevious = deck.queued
      deck.queued = new Promise<void>((resolve) => {
        releaseQueue = resolve
      })
    }

    const directory = deck?.directory ?? allocate()
    directory.active++
    const pins: (() => void)[] = []
    try {
      await waitForPrevious
      const call = createContext({
        ...ctx,
        cwd: directory.path,
        scratchDir: directory.path,
        env: { ...ctx.env },
      })
      const granted = new Set<string>()
      setMcpPathAccess(call.env, directory.path, granted)

      if (deck) {
        try {
          args.dir = directory.path
          if (name === 'deck_build') {
            const path = deckPath(directory.path, String(args.out ?? 'deck.pptx'), false)
            if (args.out !== undefined) args.out = path
          }
          if (name === 'deck_replace') {
            const input = String(args.pptx ?? 'deck.pptx')
            if (isHttpUrl(input)) {
              const id = ownFileId(input, ctx.baseUrl)
              const stored = id ? files.live(id, now(), false) : undefined
              if (!stored || !isInside(directory.path, stored.path)) {
                return respond(
                  error(name, 'invalid_argument', 'use a file URL issued for this deck'),
                  call,
                )
              }
              args.pptx = deckPath(directory.path, stored.path, true)
              files.live(stored.id, now())
              pins.push(files.pin(stored.path))
            } else {
              const path = deckPath(directory.path, input, false)
              if (args.pptx !== undefined) args.pptx = path
            }
          }
        } catch (err) {
          const failure =
            err instanceof CliError
              ? err
              : new CliError(EXIT.conversion, err instanceof Error ? err.message : String(err))
          return respond({ error: toJsonError(name, failure) }, call, (raw) =>
            presentDeck(raw, deck),
          )
        }
        const outcome = await invoke(args, call)
        if (name === 'deck_start' && outcome.ok) deck.ready = true
        return await respond(outcome, call, (raw) => presentDeck(raw, deck))
      }

      const approvedJob = jobTool(name) && args.yes === true
      const implicitSiblingOutput = hasImplicitSiblingOutput(name, args)
      const isStatus = name === 'epub_status' || name === 'pdf_status'
      let source: Source | undefined

      call.fileInput = async (value, key) => {
        const id = ownFileId(value, ctx.baseUrl)
        let path: string
        let reference: string
        if (id) {
          const stored = files.live(id, now())
          if (stored) {
            path = stored.path
            pins.push(files.pin(path))
          } else {
            const leased =
              isStatus &&
              [...jobs]
                .reverse()
                .find((job) => statusFor(job.tool) === name && job.source.uploadId === id)
            if (!leased) throw new Error('the file URL has expired; upload the input again')
            path = leased.source.path
            leased.directory.active++
            pins.push(() => {
              leased.directory.active--
            })
          }
          reference = 'upload:' + id
          if (key === 'file' && (approvedJob || (implicitSiblingOutput && isInside(root, path)))) {
            // Authorize only the source read while copying. Outputs belong to this request.
            const original = realizedPath(path)
            const copy = join(directory.path, basename(path))
            granted.add(original)
            try {
              assertAllowed(path, call.env, 'read')
              await copyFile(path, copy)
            } finally {
              granted.delete(original)
            }
            path = copy
          }
          granted.add(realizedPath(path))
        } else if (isHttpUrl(value)) {
          reference = new URL(value).href
          path = await fetchToFile(value, directory.path)
        } else {
          path = assertAllowed(resolve(call.cwd, value), ctx.env, 'read')
          reference = 'path:' + realizedPath(path)
        }

        if (key === 'file' && (approvedJob || isStatus)) {
          source = { path, reference, uploadId: id }
        }
        return path
      }

      const started: BackgroundJob[] = []
      let readHash: string | undefined
      let outcome: Outcome
      try {
        outcome =
          approvedJob || isStatus
            ? await observeBackgroundJobs(
                {
                  started: (background) => started.push(background),
                  read: (hash) => {
                    readHash = hash
                  },
                },
                () => invoke(args, call),
              )
            : await invoke(args, call)
      } finally {
        if (source && jobTool(name)) {
          const lang = typeof args.to === 'string' ? args.to : undefined
          for (const background of started)
            retainJob(source, directory, name, lang, background, call)
        }
      }
      const input = source
      const hash = readHash
      return await respond(
        outcome,
        call,
        isStatus && input && hash
          ? (raw) => presentStatus(raw, name, input, hash, ctx.baseUrl)
          : undefined,
      )
    } finally {
      try {
        for (const release of pins) release()
      } finally {
        directory.active--
        if (deck) {
          if (!deck.ready) decks.delete(deck.id)
          else deck.touched = now()
        }
        releaseQueue?.()
        sweep()
      }
    }
  }

  function close(): void {
    if (closed) return
    closed = true
    clearInterval(sweeper)
    decks.clear()
    jobs.clear()
    directories.clear()
    try {
      rmSync(root, { recursive: true, force: true })
    } finally {
      unprotect()
    }
  }

  return { scope, close }
}
