/**
 * The app's additions to an agent session's environment (`AgentCommandEnv`),
 * in the form the program is started with. The additions never undo the
 * sanitising: a stripped variable or PATH itself among `vars` is dropped,
 * and PATH only grows at its front.
 */
import { SUBSCRIPTION_STRIPPED_ENV_VARS } from '../subscription/env'
import type { AgentCommandEnv } from './types'

/** what `spawnSubscriptionProgram` takes for the additions */
export interface AgentCommandSpawnEnv {
  env?: Record<string, string> | undefined
  pathPrepend?: string[] | undefined
}

export function agentCommandSpawnEnv(
  commandEnv: AgentCommandEnv | undefined,
): AgentCommandSpawnEnv {
  if (!commandEnv) return {}
  const stripped = new Set(SUBSCRIPTION_STRIPPED_ENV_VARS.map((name) => name.toUpperCase()))
  const env: Record<string, string> = {}
  for (const [name, value] of Object.entries(commandEnv.vars)) {
    const upper = name.toUpperCase()
    if (!name || upper === 'PATH' || stripped.has(upper)) continue
    env[name] = value
  }
  const pathPrepend = commandEnv.pathPrepend.filter((dir) => dir.length > 0)
  return {
    ...(Object.keys(env).length > 0 ? { env } : {}),
    ...(pathPrepend.length > 0 ? { pathPrepend } : {}),
  }
}

/**
 * The PATH-like list the readable folders of Codex's sandbox are taken from:
 * the added folders first, then the folders commands must read, then the
 * program's own PATH. `codexAgentReadableDirs` filters it.
 */
export function agentCommandReadablePathValue(
  commandEnv: AgentCommandEnv | undefined,
  basePath: string | undefined,
  platform: NodeJS.Platform,
): string | undefined {
  if (!commandEnv) return basePath
  const separator = platform === 'win32' ? ';' : ':'
  const parts = [...commandEnv.pathPrepend, ...commandEnv.readableDirs].filter(
    (dir) => dir.length > 0,
  )
  if (basePath) parts.push(basePath)
  return parts.length > 0 ? parts.join(separator) : basePath
}
