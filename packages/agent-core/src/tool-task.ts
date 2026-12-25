import { AgentLoop } from './loop'
import type { AgentSkill } from './skill'
import type { AgentToolCall, AgentToolDef, AgentTransport, ToolExecution } from './types'

/**
 * One task a person started with a button, done by the agent through tools: it
 * reads its material from a tool and hands its result to a tool, and the app
 * takes nothing from the reply text. For a connection that refuses one-off text
 * requests (decision 0192). `streamText` stays the way for every other one.
 */
export interface ToolTaskOptions {
  transport: AgentTransport
  system: string
  instruction: string
  tools: AgentToolDef[]
  execute(call: AgentToolCall): ToolExecution | Promise<ToolExecution>
  signal?: AbortSignal | undefined
}

export type ToolTaskOutcome =
  { status: 'done' } | { status: 'stopped' } | { status: 'failed'; error: string }

/** Model round-trips of one task at most */
const MAX_TURNS = 8

/** Resolves when the run ends, never throws. Whether the result arrived is the tools' knowledge. */
export function runToolTask(options: ToolTaskOptions): Promise<ToolTaskOutcome> {
  if (options.signal?.aborted) return Promise.resolve({ status: 'stopped' })
  return new Promise((resolve) => {
    const skill: AgentSkill = {
      id: 'tool-task',
      systemPrompt: options.system,
      tools: options.tools,
      executeTool: (call) =>
        options.signal?.aborted
          ? { output: 'stopped by the user', isError: true, summary: call.name }
          : options.execute(call),
    }
    let onAbort: () => void = () => undefined
    const finish = (outcome: ToolTaskOutcome) => {
      options.signal?.removeEventListener('abort', onAbort)
      resolve(options.signal?.aborted ? { status: 'stopped' } : outcome)
    }
    const loop = new AgentLoop({
      transport: options.transport,
      skill,
      maxTurns: MAX_TURNS,
      compaction: false,
      events: {
        onDone: () => finish({ status: 'done' }),
        onError: (error) => finish({ status: 'failed', error }),
      },
    })
    onAbort = () => {
      loop.cancel()
      finish({ status: 'stopped' })
    }
    options.signal?.addEventListener('abort', onAbort, { once: true })
    loop.run(options.instruction)
  })
}
