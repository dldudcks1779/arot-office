/**
 * Fits an editor's tools into what Antigravity hands its model directly.
 *
 * The program (agy 1.6.0) keeps a budget of 20,000 tokens for what is added to a
 * session, MCP tool definitions included: about 58 KB of names, descriptions and
 * schemas, over all servers. Past that it drops the largest tools without a word, and
 * its own switches for loading tools eagerly do not lift the limit. So the app takes
 * the largest out itself and offers two tools of its own in their place: one returns
 * a definition, the other calls the tool by name.
 */
import type { AgentToolDef } from '@genoffice/agent-core'

/** Measured: 58,056 bytes were all offered, 59,809 were not. The rest is room for a change in the program */
export const PANEL_TOOL_BUDGET_BYTES = 54_000
export const PANEL_TOOL_DEFINITION = 'panel_tool_definition'
export const PANEL_TOOL_CALL = 'panel_tool_call'

/** Taken out last: a model that must look a tool up before asking the person does not ask */
const KEPT_TOOLS: ReadonlySet<string> = new Set(['ask_questions'])
const SUMMARY_CHARS = 140
/** Past this the list of tools taken out carries names only */
const INDEX_BYTES = 8_000

export interface PanelToolOffer {
  /** what the program is told about */
  offered: readonly AgentToolDef[]
  /** tools reached through the two panel tools, by name; empty when everything fits */
  byName: ReadonlyMap<string, AgentToolDef>
}

export function panelToolBytes(tool: AgentToolDef): number {
  return Buffer.byteLength(tool.name + tool.description + JSON.stringify(tool.inputSchema))
}

function summaryOf(tool: AgentToolDef): string {
  const first = /^.*?[.:](?=\s|$)/su.exec(tool.description)?.[0] ?? tool.description
  const line = first.replace(/\s+/gu, ' ').trim()
  return line.length > SUMMARY_CHARS ? `${line.slice(0, SUMMARY_CHARS)}…` : line
}

function panelTools(taken: readonly AgentToolDef[]): AgentToolDef[] {
  const names = taken.map((tool) => tool.name)
  const lines = taken.map((tool) => `- ${tool.name}: ${summaryOf(tool)}`).join('\n')
  const index = Buffer.byteLength(lines) > INDEX_BYTES ? names.join(', ') : lines
  return [
    {
      name: PANEL_TOOL_DEFINITION,
      description: `Read the full description and input schema of editor tools that are not in your tool list. Read a tool here once before its first ${PANEL_TOOL_CALL}. The tools:\n${index}`,
      inputSchema: {
        type: 'object',
        properties: {
          names: {
            type: 'array',
            items: { type: 'string' },
            description: 'tool names, all you expect to need at once',
          },
        },
        required: ['names'],
      },
    },
    {
      name: PANEL_TOOL_CALL,
      description: `Run an editor tool that ${PANEL_TOOL_DEFINITION} lists. It does the same as calling the tool directly and returns its result.`,
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'the tool name' },
          arguments: {
            type: 'object',
            description: "the tool's own input, as its input schema says",
          },
        },
        required: ['name', 'arguments'],
      },
    },
  ]
}

/** Split the tools of a turn into those offered directly and those reached by name, largest out first */
export function offerPanelTools(
  tools: readonly AgentToolDef[],
  budget = PANEL_TOOL_BUDGET_BYTES,
): PanelToolOffer {
  let direct = tools.reduce((sum, tool) => sum + panelToolBytes(tool), 0)
  if (direct <= budget) return { offered: tools, byName: new Map() }
  const taken = new Set<AgentToolDef>()
  let panel: AgentToolDef[] = []
  const order = [...tools].sort(
    (a, b) =>
      Number(KEPT_TOOLS.has(a.name)) - Number(KEPT_TOOLS.has(b.name)) ||
      panelToolBytes(b) - panelToolBytes(a),
  )
  for (const tool of order) {
    taken.add(tool)
    direct -= panelToolBytes(tool)
    panel = panelTools(tools.filter((t) => taken.has(t)))
    if (direct + panel.reduce((sum, t) => sum + panelToolBytes(t), 0) <= budget) break
  }
  return {
    offered: [...tools.filter((tool) => !taken.has(tool)), ...panel],
    byName: new Map([...taken].map((tool) => [tool.name, tool])),
  }
}

/** The text `panel_tool_definition` answers with */
export function panelToolDefinitions(
  input: Record<string, unknown>,
  byName: ReadonlyMap<string, AgentToolDef>,
): { text: string; isError: boolean; read: string[] } {
  const asked = Array.isArray(input.names) ? input.names : [input.names ?? input.name]
  const names = [...new Set(asked.filter((n): n is string => typeof n === 'string' && n !== ''))]
  const read = names.filter((name) => byName.has(name))
  const unknown = names.filter((name) => !byName.has(name))
  const parts = read.map((name) => {
    const tool = byName.get(name)!
    return JSON.stringify({
      name,
      description: tool.description,
      inputSchema: tool.inputSchema,
    })
  })
  if (unknown.length > 0 || names.length === 0) {
    parts.push(
      `${unknown.length > 0 ? `Not listed here: ${unknown.join(', ')}. A tool in your own tool list is called directly. ` : ''}Tools to read here: ${[...byName.keys()].join(', ')}`,
    )
  }
  return { text: parts.join('\n\n'), isError: read.length === 0, read }
}

/** The tool call inside a `panel_tool_call` input, or why it cannot run */
export function panelToolCallOf(
  input: Record<string, unknown>,
): { name: string; input: Record<string, unknown> } | { error: string } {
  const name = typeof input.name === 'string' ? input.name : ''
  let args = input.arguments ?? {}
  if (typeof args === 'string') {
    try {
      args = JSON.parse(args) as unknown as object
    } catch {
      return { error: '"arguments" is not valid JSON. Nothing was run.' }
    }
  }
  if (!name) return { error: '"name" is missing. Nothing was run.' }
  if (args === null || typeof args !== 'object' || Array.isArray(args))
    return { error: '"arguments" must be an object with the tool\'s input. Nothing was run.' }
  return { name, input: args as Record<string, unknown> }
}
