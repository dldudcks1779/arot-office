import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  localhostHostValidation,
  localhostOriginValidation,
  toNodeHandler,
} from '@modelcontextprotocol/node'
import { SUPPORTED_PROTOCOL_VERSIONS } from '@modelcontextprotocol/sdk/types.js'
import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  PROTOCOL_VERSION_META_KEY,
  UnsupportedProtocolVersionError,
  classifyInboundRequest,
  createMcpHandler,
  isJSONRPCRequest,
  isJsonContentType,
} from '@modelcontextprotocol/server'
import type { FileStore } from './files'
import { createHttpWorkspaces } from './http-workspaces'
import { createProtocolServer } from './protocol'
import type { McpContext, McpToolScope } from './run'
import type { ServerOptions } from './server'

const MODERN_VERSION = '2026-07-28'
const validateHost = localhostHostValidation()
const validateOrigin = localhostOriginValidation()

function requestMeta(message: unknown): Record<string, unknown> | undefined {
  if (!message || typeof message !== 'object' || !('params' in message)) return
  const params = message.params
  if (!params || typeof params !== 'object' || !('_meta' in params)) return
  const meta = params._meta
  return meta && typeof meta === 'object' ? (meta as Record<string, unknown>) : undefined
}

function versionHeader(req: IncomingMessage): string | undefined {
  const header = req.headers['mcp-protocol-version']
  return typeof header === 'string' ? header.trim() : undefined
}

export function claimsModernHttp(req: IncomingMessage, body?: unknown): boolean {
  const version = versionHeader(req)
  if (
    req.headers['mcp-method'] !== undefined ||
    (version && /^\d{4}-\d{2}-\d{2}$/.test(version) && version >= MODERN_VERSION)
  ) {
    return true
  }
  const messages = Array.isArray(body) ? body : [body]
  return messages.some((message) => {
    if (!message || typeof message !== 'object') return false
    if ('method' in message && message.method === 'server/discover') return true
    const meta = requestMeta(message)
    return (
      !!meta &&
      [PROTOCOL_VERSION_META_KEY, CLIENT_INFO_META_KEY, CLIENT_CAPABILITIES_META_KEY].some((key) =>
        Object.hasOwn(meta, key),
      )
    )
  })
}

function rpcError(
  res: ServerResponse,
  status: number,
  body: unknown,
  error: { code: number; message: string; data?: unknown },
): void {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ jsonrpc: '2.0', error, id: isJSONRPCRequest(body) ? body.id : null }))
}

/** A LAN listener still advertises its legacy versions when a client probes it. */
export function rejectModernHttp(req: IncomingMessage, res: ServerResponse, body: unknown): void {
  const claim = requestMeta(body)?.[PROTOCOL_VERSION_META_KEY]
  const error = new UnsupportedProtocolVersionError({
    supported: SUPPORTED_PROTOCOL_VERSIONS,
    requested: typeof claim === 'string' ? claim : (versionHeader(req) ?? MODERN_VERSION),
  })
  rpcError(res, 400, body, { code: error.code, message: error.message, data: error.data })
}

export function createModernHttp(
  files: FileStore,
  opts: ServerOptions,
  contextOf: (request?: Request) => McpContext,
  maxRequestBodySize: number,
) {
  const workspaces = createHttpWorkspaces(files)
  const active = new Set<Promise<unknown>>()
  let stopping = false
  const scope: McpToolScope = (...args) => {
    if (stopping) throw new Error('MCP HTTP server is closing')
    const running = workspaces.scope(...args)
    active.add(running)
    const done = () => active.delete(running)
    void running.then(done, done)
    return running
  }
  const handler = createMcpHandler(
    ({ requestInfo }) => createProtocolServer(contextOf(requestInfo), { ...opts, scope }),
    { legacy: 'reject', maxRequestBodySize },
  )
  const handle = toNodeHandler(handler, { maxRequestBodySize })

  return {
    async request(req: IncomingMessage, res: ServerResponse, body: unknown): Promise<void> {
      if (!validateHost(req, res) || !validateOrigin(req, res)) return
      if (req.method !== 'POST') {
        res.writeHead(405, { allow: 'POST' })
        res.end()
        return
      }
      if (body === undefined && !isJsonContentType(req.headers['content-type'] ?? null)) {
        rpcError(res, 415, body, {
          code: -32000,
          message: 'Unsupported Media Type: Content-Type must be application/json',
        })
        return
      }
      if (body === undefined) {
        rpcError(res, 400, body, {
          code: -32602,
          message: 'Invalid params: the request body is missing or invalid JSON',
        })
        return
      }
      // The SDK normally treats a claim-less probe as legacy. A discover method
      // or a modern-only header already claimed this route, even without _meta.
      const classification = classifyInboundRequest({
        httpMethod: req.method,
        protocolVersionHeader: versionHeader(req),
        body,
      })
      if (classification.kind === 'legacy') {
        rpcError(res, 400, body, {
          code: -32602,
          message: 'Invalid params: missing protocol _meta envelope',
        })
        return
      }
      await handle(req, res, body)
    },
    async stop(): Promise<void> {
      stopping = true
      await handler.close()
      await Promise.allSettled(active)
    },
    dispose: workspaces.close,
  }
}
