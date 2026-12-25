/**
 * The basic AI panel on Google Antigravity (decision 0170, Phase 2): what the
 * shared ACP runner (`acp-panel.ts`) needs to know about `agy acp`.
 *
 * - Isolated per-session `--gemini-dir` + `--sandbox` +
 *   `--include-default-customizations=false` + `--disable-telemetry`;
 *   `--dangerously-skip-permissions` is never passed.
 * - Its own agent definition (`--agent`) with an empty tool list, so the model is
 *   not given the program's file, shell, web and planning tools at all.
 * - `antigravity-cli/settings.json` locks `toolPermission: 'request-review'`,
 *   `allowNonWorkspaceAccess: false`, `enableTerminalSandbox: true`.
 * - `session/new` tier check enforces `metered-not-accepted` for unknown/non-g1
 *   tiers unless explicitly accepted.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AgentMessage, AgentToolDef } from '@genoffice/agent-core'
import {
  closeAcpPanelSessions,
  PANEL_MCP_SERVER_NAME,
  PANEL_REQUEST_TIMEOUT_MS,
  PANEL_TURN_TIMEOUT_MS,
  streamAcpPanel,
  type AcpPanelDeps,
  type AcpPanelDriver,
} from './acp-panel'
import {
  ANTIGRAVITY_TEMP_PREFIX,
  antigravityAcpLaunchArgs,
  parseAntigravityModels,
  parseAntigravityTier,
  writeAntigravityMcpConfig,
  writeAntigravityPanelAgent,
} from './antigravity-acp'
import { antigravitySessionSettings } from './agent-session/antigravity'
import { aiEffortOf } from './effort'
import type { StreamCallbacks } from './protocols/shared'
import { AiRunError } from './run-error'
import { sharedSubscriptionStatuses } from './subscription/ipc'
import type { AiProviderConfig } from './types'

export { PANEL_MCP_SERVER_NAME, selectOptionId } from './acp-panel'
export type AntigravityPanelDeps = AcpPanelDeps

const PROVIDER = 'antigravity' as const

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

/**
 * Match an ACP MCP tool name belonging to `ieumoffice_panel` and return the
 * bare editor tool name ONLY when it is in `allowedToolNames`.
 */
export function matchPanelMcpTool(
  rawName: string,
  allowedToolNames: ReadonlySet<string>,
): string | undefined {
  const prefixes = [`mcp_${PANEL_MCP_SERVER_NAME}_`, `mcp__${PANEL_MCP_SERVER_NAME}__`]
  for (const prefix of prefixes) {
    if (rawName.startsWith(prefix)) {
      const bare = rawName.slice(prefix.length)
      if (allowedToolNames.has(bare)) return bare
    }
  }
  return undefined
}

const antigravityPanelDriver: AcpPanelDriver = {
  provider: PROVIDER,
  label: 'Antigravity',
  tempPrefix: ANTIGRAVITY_TEMP_PREFIX,
  matchTool: matchPanelMcpTool,
  async prepare({ rootTemp, system, mcp }) {
    const geminiDir = join(rootTemp, 'gemini')
    const cliDir = join(geminiDir, 'antigravity-cli')
    await mkdir(cliDir, { recursive: true })
    await writeFile(
      join(cliDir, 'settings.json'),
      JSON.stringify(antigravitySessionSettings(), null, 2),
      'utf8',
    )
    if (mcp) {
      await writeAntigravityMcpConfig(
        geminiDir,
        [{ name: PANEL_MCP_SERVER_NAME, ...mcp }],
        PANEL_TURN_TIMEOUT_MS,
      )
    }
    return {
      args: antigravityAcpLaunchArgs({
        geminiDir,
        agent: await writeAntigravityPanelAgent(geminiDir),
        processPerSession: true,
        sandbox: true,
      }),
      meta: { antigravity: { systemPrompt: { append: system } } },
    }
  },
  async onSession({ client, sessionId, result, config, meteredAccepted }) {
    const login = parseAntigravityTier(asRecord(result)?._meta)
    const accepted = meteredAccepted
      ? meteredAccepted()
      : sharedSubscriptionStatuses().antigravity?.meteredAccepted === true
    if (login.signedIn && login.loginMethod !== 'subscription' && !accepted) {
      throw new AiRunError(
        'metered-not-accepted',
        'Antigravity login is not a verified subscription plan and metered usage was not accepted',
        { provider: PROVIDER },
      )
    }

    // Apply requested model and effort when configured
    const listedModels = parseAntigravityModels(result)
    const selectedModel = (config.model ?? '').trim()
    const requestedEffort = aiEffortOf(config.effort)
    if (selectedModel) {
      const groupedEntry = listedModels?.find((m) => m.id === selectedModel)
      if (groupedEntry) {
        await client
          .request(
            'session/set_config_option',
            { sessionId, configId: 'model', value: selectedModel },
            PANEL_REQUEST_TIMEOUT_MS,
          )
          .catch(() =>
            client.request(
              'session/set_model',
              { sessionId, modelId: selectedModel },
              PANEL_REQUEST_TIMEOUT_MS,
            ),
          )
        if (requestedEffort && groupedEntry.efforts?.includes(requestedEffort)) {
          await client
            .request(
              'session/set_config_option',
              { sessionId, configId: 'thought_level', value: requestedEffort },
              PANEL_REQUEST_TIMEOUT_MS,
            )
            .catch(() => undefined)
        }
      } else {
        await client
          .request(
            'session/set_model',
            { sessionId, modelId: selectedModel },
            PANEL_REQUEST_TIMEOUT_MS,
          )
          .catch(() => undefined)
      }
    } else if (requestedEffort) {
      await client
        .request(
          'session/set_config_option',
          { sessionId, configId: 'thought_level', value: requestedEffort },
          PANEL_REQUEST_TIMEOUT_MS,
        )
        .catch(() => undefined)
    }
  },
}

/** End all pooled Antigravity Basic AI Panel sessions (shutdown, tests) */
export function closeAllAntigravityPanelSessions(): Promise<void> {
  return closeAcpPanelSessions(PROVIDER)
}

/** Run one interactive Basic AI Panel turn on Google Antigravity via ACP. */
export function streamAntigravityPanel(
  config: AiProviderConfig,
  system: string,
  messages: AgentMessage[],
  tools: AgentToolDef[],
  cb: StreamCallbacks,
  deps: AntigravityPanelDeps = {},
): Promise<void> {
  return streamAcpPanel(antigravityPanelDriver, config, system, messages, tools, cb, deps)
}
