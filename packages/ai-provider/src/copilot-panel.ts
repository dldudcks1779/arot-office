/**
 * The basic AI panel on GitHub Copilot (decision 0267): what the shared ACP
 * runner (`acp-panel.ts`) needs to know about `copilot --acp`.
 *
 * - A private `COPILOT_HOME` per session, so none of the person's MCP servers,
 *   skills settings, saved approvals or instructions reach the run.
 * - `--available-tools` names the panel's tools and nothing else: the program's
 *   file, shell and web tools do not exist for the model.
 * - Every call still asks, and is allowed only when it was announced as a tool
 *   of the panel's server (`<server>-<tool>`).
 */
import { join } from 'node:path'
import type { AgentMessage, AgentToolDef } from '@genoffice/agent-core'
import {
  PANEL_MCP_SERVER_NAME,
  PANEL_TURN_TIMEOUT_MS,
  streamAcpPanel,
  type AcpPanelDeps,
  type AcpPanelDriver,
} from './acp-panel'
import {
  COPILOT_TEMP_PREFIX,
  copilotAcpLaunchArgs,
  copilotBaseEnv,
  copilotMcpToolName,
  writeCopilotHome,
} from './copilot-cli'
import { aiEffortOf } from './effort'
import type { StreamCallbacks } from './protocols/shared'
import type { AiProviderConfig } from './types'

const TOOL_PREFIX = copilotMcpToolName(PANEL_MCP_SERVER_NAME, '')

/** The editor tool behind `ieumoffice_panel-<tool>`, only when `allowed` has it */
export function matchCopilotPanelTool(
  rawName: string,
  allowed: ReadonlySet<string>,
): string | undefined {
  if (!rawName.startsWith(TOOL_PREFIX)) return undefined
  const bare = rawName.slice(TOOL_PREFIX.length)
  return allowed.has(bare) ? bare : undefined
}

const copilotPanelDriver: AcpPanelDriver = {
  provider: 'copilot',
  label: 'GitHub Copilot',
  tempPrefix: COPILOT_TEMP_PREFIX,
  permissionNamesAnnounced: true,
  matchTool: matchCopilotPanelTool,
  async prepare({ rootTemp, config, system, mcp, baseEnv }) {
    const home = join(rootTemp, 'home')
    await writeCopilotHome(home, {
      instructions: system,
      mcp: mcp && { name: PANEL_MCP_SERVER_NAME, ...mcp },
      toolTimeoutMs: PANEL_TURN_TIMEOUT_MS,
    })
    return {
      args: copilotAcpLaunchArgs({
        model: config.model,
        effort: aiEffortOf(config.effort),
        tools: mcp?.tools.map((tool) => copilotMcpToolName(PANEL_MCP_SERVER_NAME, tool)),
      }),
      baseEnv: copilotBaseEnv(home, baseEnv),
    }
  },
}

/** Run one interactive basic AI panel turn on GitHub Copilot via ACP. */
export function streamCopilotPanel(
  config: AiProviderConfig,
  system: string,
  messages: AgentMessage[],
  tools: AgentToolDef[],
  cb: StreamCallbacks,
  deps: AcpPanelDeps = {},
): Promise<void> {
  return streamAcpPanel(copilotPanelDriver, config, system, messages, tools, cb, deps)
}
