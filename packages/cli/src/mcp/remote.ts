import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { copyFile, mkdtemp, rm } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { assertAllowed, realizedPath, setMcpPathAccess } from '../fs'
import { CliError, toJsonError, type JsonOk } from '../result'
import { fetchToFile, isHttpUrl, mimeOf, ownFileId } from './files'
import type { McpContext, Outcome } from './run'
import { PATH_KEYS, type ResolvedTool } from './tools'

/**
 * What changes when the client is on another machine (http mode): URL inputs
 * are fetched onto this side first, a missing `out` lands in the session
 * scratch directory, and every file a tool wrote is handed back as a download
 * URL plus, when small, the bytes themselves.
 */

const INLINE_MAX_BYTES = 2 * 1024 * 1024

const legacyInputs = new WeakMap<
  McpContext,
  (path: string, deriveSibling: boolean) => Promise<string>
>()

export function hasImplicitSiblingOutput(name: string, args: Record<string, unknown>): boolean {
  return (
    args.out === undefined &&
    (name === 'convert' || name === 'pdf_translate' || name === 'epub_translate')
  )
}

export async function materializeInputs(
  tool: ResolvedTool,
  args: Record<string, unknown>,
  ctx: McpContext,
): Promise<void> {
  const legacy = legacyInputs.get(ctx)
  const deriveSibling = legacy !== undefined && hasImplicitSiblingOutput(tool.name, args)
  const keys = [
    ...(tool.positionals ?? []).filter((p) => PATH_KEYS.has(p.key)).map((p) => p.key),
    ...tool.params.filter((p) => p.kind === 'string' && PATH_KEYS.has(p.option)).map((p) => p.key),
  ]
  for (const key of keys) {
    const value = args[key]
    if (typeof value !== 'string') continue
    if (ctx.fileInput) args[key] = await ctx.fileInput(value, key)
    else if (isHttpUrl(value)) {
      args[key] = await inputFile(
        value,
        ctx,
        legacy && ((path) => legacy(path, key === 'file' && deriveSibling)),
      )
    }
  }
}

async function inputFile(
  value: string,
  ctx: McpContext,
  materialize?: (path: string) => Promise<string>,
): Promise<string> {
  const fileId = ownFileId(value, ctx.baseUrl)
  if (!fileId || !ctx.files) return fetchToFile(value, ctx.scratchDir)
  const stored = ctx.files.live(fileId)
  if (!stored) throw new Error('the file URL has expired; upload the input again')
  return materialize ? materialize(stored.path) : stored.path
}

function needsScopedRead(path: string, ctx: McpContext): boolean {
  try {
    assertAllowed(path, ctx.env, 'read')
    return false
  } catch (err) {
    if (err instanceof CliError && err.reason === 'outside_allowed_roots') return true
    throw err
  }
}

/** Give one legacy tool call access to verified file URLs without changing its shared session. */
export async function withLegacyHttpInputs<T>(
  ctx: McpContext,
  invoke: (call: McpContext) => Promise<T>,
): Promise<T> {
  if (ctx.mode !== 'http' || ctx.fileInput || !ctx.files) return invoke(ctx)
  const files = ctx.files
  const env = { ...ctx.env }
  const granted = new Set<string>()
  const releases: (() => void)[] = []
  setMcpPathAccess(env, undefined, granted)
  const call = { ...ctx, env }
  legacyInputs.set(call, async (path, deriveSibling) => {
    releases.push(files.pin(path))
    const copySource = deriveSibling && needsScopedRead(path, ctx)
    const real = realizedPath(path)
    granted.add(real)
    if (!copySource) return path

    // A URL grants its file, not the protected directory used to derive a default output.
    try {
      assertAllowed(path, env, 'read')
      const staged = await mkdtemp(join(ctx.scratchDir, 'derived-'))
      const copy = join(staged, basename(path))
      try {
        await copyFile(path, copy)
      } catch (err) {
        await rm(staged, { recursive: true, force: true })
        throw err
      }
      return copy
    } finally {
      granted.delete(real)
    }
  })
  try {
    return await invoke(call)
  } finally {
    legacyInputs.delete(call)
    granted.clear()
    for (const release of releases) release()
  }
}

/** A remote client has no useful path to give; outputs go to the scratch dir and come back in the result. */
export function defaultOut(
  tool: ResolvedTool,
  args: Record<string, unknown>,
  ctx: McpContext,
): void {
  if (!tool.params.some((p) => p.key === 'out')) return
  if (args.out !== undefined && args.out !== null && args.out !== '') return
  const id = randomBytes(4).toString('hex')
  if (tool.command === 'render' || tool.verb === 'render') {
    args.out = join(ctx.scratchDir, `render-${id}`)
    return
  }
  if (tool.command === 'merge' && typeof args.file === 'string') {
    args.out = join(ctx.scratchDir, `out-${id}`, `merged${extname(args.file)}`)
    return
  }
  if (tool.command !== 'create') return
  const type = tool.fixed?.[tool.fixed.indexOf('--type') + 1] ?? 'docx'
  const from = typeof args.from === 'string' ? basename(args.from, extname(args.from)) : ''
  args.out = join(ctx.scratchDir, `out-${id}`, `${from || 'document'}.${type}`)
}

export function urlErrorOutcome(tool: ResolvedTool, err: unknown): Outcome {
  if (err instanceof CliError) return { error: toJsonError(tool.command, err) }
  return {
    error: {
      status: 'error',
      command: tool.command,
      code: 2,
      error: 'file_not_found',
      message: err instanceof Error ? err.message : String(err),
      suggestion: 'upload the file with POST /files and pass the URL it returns',
    },
  }
}

/**
 * Adds `output_url` (and a `url` per `detail.files` / `detail.previews` entry)
 * to the envelope and returns the content blocks that carry the output file:
 * the bytes as an embedded resource when small, a resource_link otherwise.
 */
export function attachOutputs(ok: JsonOk, ctx: McpContext): CallToolResult['content'] {
  const files = ctx.files
  const base = ctx.baseUrl
  if (!files || !base) return []
  const content: CallToolResult['content'] = []
  const listed = [
    ...((ok.detail?.files as unknown[] | undefined) ?? []),
    ...((ok.detail?.previews as unknown[] | undefined) ?? []),
  ].filter((f): f is { path?: string; url?: string } => !!f && typeof f === 'object')
  for (const f of listed) {
    if (f.path && isFile(f.path)) f.url = files.urlFor(files.expose(f.path), base)
  }
  const out = ok.output_path
  if (!out || !isFile(out)) return content
  const stored = files.expose(out)
  const url = files.urlFor(stored, base)
  ;(ok as JsonOk & { output_url: string }).output_url = url
  const size = statSync(out).size
  const mimeType = mimeOf(out)
  if (size <= INLINE_MAX_BYTES) {
    content.push({
      type: 'resource',
      resource: { uri: url, mimeType, blob: readFileSync(out).toString('base64') },
    })
  } else {
    content.push({ type: 'resource_link', uri: url, name: stored.name, mimeType })
  }
  return content
}

function isFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile()
}
