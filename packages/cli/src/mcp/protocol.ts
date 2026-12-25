import { getParseErrorMessage } from '@modelcontextprotocol/sdk/server/zod-compat.js'
import {
  isJSONRPCErrorResponse,
  McpServer,
  ProtocolError,
  ProtocolErrorCode,
  type CallToolResult,
  type Tool,
  type Transport,
} from '@modelcontextprotocol/server'
import { SkillsExtension, skillEntry } from '@modelcontextprotocol/server/ext/skills'
import {
  serveStdio as serveSdkStdio,
  StdioServerTransport,
} from '@modelcontextprotocol/server/stdio'
import { z } from 'zod'
import type { McpContext, McpToolScope } from './run'
import {
  catalogGuides,
  catalogTools,
  INSTRUCTIONS,
  remoteInstructions,
  serverInfo,
  type ServeOptions,
  type ServerOptions,
} from './server'
import { MCP_SKILL_FILES } from './skill-content'

const MODERN_VERSION = '2026-07-28'

class ProtocolMcpServer extends McpServer {
  override connect(transport: Transport): Promise<void> {
    const send = transport.send.bind(transport)
    transport.send = (message, options) => {
      if (
        this.server.getNegotiatedProtocolVersion() !== MODERN_VERSION &&
        isJSONRPCErrorResponse(message) &&
        message.error.code === ProtocolErrorCode.InvalidParams
      ) {
        const { data, message: reason } = message.error
        const uri = data && typeof data === 'object' && 'uri' in data ? data.uri : undefined
        const guide =
          typeof uri === 'string' && reason === `Resource not found: ${uri}` ? URL.parse(uri) : null
        if (
          guide?.protocol === 'ieumoffice:' &&
          guide.host === 'guide' &&
          !guide.username &&
          !guide.password &&
          guide.pathname.startsWith('/')
        ) {
          // The legacy v1 SDK sent this error without structured URI data.
          return send(
            {
              ...message,
              error: {
                code: message.error.code,
                message: `MCP error -32602: Resource ${guide.href} not found`,
              },
            },
            options,
          )
        }
      }
      return send(message, options)
    }
    return super.connect(transport)
  }
}

export interface ProtocolServerOptions extends ServerOptions {
  /** The per-tool workspace and response rules for stateless HTTP. */
  scope?: McpToolScope
}

async function createSkills(): Promise<SkillsExtension> {
  const skills = await Promise.all(
    Object.entries(MCP_SKILL_FILES).map(([path, text]) =>
      skillEntry(path.split('/')[0]!, { 'SKILL.md': text }),
    ),
  )
  const bodies = new Map(
    Object.entries(MCP_SKILL_FILES).map(([path, text]) => [
      `skill://${path}`,
      { text, mimeType: 'text/markdown' },
    ]),
  )
  return new SkillsExtension({
    cacheHint: { ttlMs: 300_000, cacheScope: 'public' },
    source: {
      list: async () => ({ skills }),
      get: async (uri) => skills.find((skill) => skill.uri === uri),
      read: async (uri) => bodies.get(uri),
    },
  })
}

let skills: Promise<SkillsExtension> | undefined

/** Builds the SDK server for either protocol era. Catalogs with typed schemas are lazy. */
export async function createProtocolServer(
  ctx: McpContext,
  opts: ProtocolServerOptions = {},
): Promise<McpServer> {
  const mcp = new ProtocolMcpServer(serverInfo(), {
    instructions:
      ctx.mode === 'http' ? remoteInstructions(ctx.baseUrl ?? '', !!opts.scope) : INSTRUCTIONS,
    capabilities: { tools: { listChanged: true }, resources: { listChanged: true } },
  })
  const { server } = mcp
  let catalog: ReturnType<typeof loadTools> | undefined
  async function loadTools() {
    const tools = await catalogTools(ctx, opts, opts.scope)
    return new Map(
      tools.map(({ name, inputSchema, ...tool }) => [
        name,
        { ...tool, schema: z.object(inputSchema) },
      ]),
    )
  }
  function tools() {
    return (catalog ??= loadTools())
  }

  // The SDK can negotiate and advertise skills before the CLI's typed operation catalog is needed.
  server.setRequestHandler('tools/list', async () => ({
    tools: Array.from(await tools(), ([name, { schema, description, annotations }]) => ({
      name,
      description,
      annotations,
      inputSchema: z.toJSONSchema(schema, {
        target: 'draft-7',
        io: 'input',
      }) as Tool['inputSchema'],
    })),
  }))
  server.setRequestHandler('tools/call', async ({ params }) => {
    const tool = (await tools()).get(params.name)
    const legacy = server.getNegotiatedProtocolVersion() !== MODERN_VERSION
    let result: CallToolResult
    try {
      if (!tool)
        throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Tool ${params.name} not found`)
      const parsed = await tool.schema.safeParseAsync(params.arguments ?? {})
      if (!parsed.success) {
        const issues = legacy
          ? getParseErrorMessage(parsed.error)
          : parsed.error.issues
              .map((issue) =>
                issue.path.length
                  ? `${issue.message} at ${issue.path.map(String).join('.')}`
                  : issue.message,
              )
              .join('\n')
        throw new ProtocolError(
          ProtocolErrorCode.InvalidParams,
          `Input validation error: Invalid arguments for tool ${params.name}: ${issues}`,
        )
      }
      result = await tool.call(parsed.data)
    } catch (error) {
      // A legacy client sees unknown tools and invalid arguments as tool results.
      if (!tool && !legacy) throw error
      const message = error instanceof Error ? error.message : String(error)
      const text =
        legacy && error instanceof ProtocolError ? `MCP error ${error.code}: ${message}` : message
      result = { isError: true, content: [{ type: 'text', text }] }
    }
    return server.projectCallToolResult(result, undefined)
  })

  for (const { name, uri, metadata, read } of await catalogGuides(ctx)) {
    mcp.registerResource(name, uri, metadata, read)
  }
  ;(await (skills ??= createSkills())).attach(mcp)
  return mcp
}

/** Wait for the SDK to close the transport before the caller stops jobs and removes scratch data. */
export async function serveProtocolStdio(ctx: McpContext, opts: ServeOptions): Promise<void> {
  const transport = opts.transport ?? new StdioServerTransport()
  const handle = serveSdkStdio(() => createProtocolServer(ctx, opts), { transport })
  try {
    await new Promise<void>((resolve) => {
      const onclose = transport.onclose
      transport.onclose = () => {
        try {
          onclose?.()
        } finally {
          resolve()
        }
      }
    })
  } finally {
    await handle.close()
  }
}
