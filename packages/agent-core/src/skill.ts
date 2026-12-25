import type { AgentToolCall, AgentToolDef, ToolExecution } from './types'

/** One tool call actually executed during a run, as seen by verifyResponse. */
export interface ExecutedToolCall {
  name: string
  /** false when the execution returned an error result */
  ok: boolean
}

/**
 * A skill packages one capability domain for the agent loop: its system
 * prompt section, its tools, per-turn context, and the tool executor.
 * AI Docs ships a docx skill; Excel / PPT skills plug in the same way.
 */
export interface AgentSkill {
  id: string
  /** system prompt section describing this skill's rules and tools */
  systemPrompt: string
  /**
   * The prompt section used instead of `systemPrompt` when the run's model
   * cannot call tools (`toolsAllowed()` false), for a skill whose section only
   * makes sense with its tools (e.g. ask_questions -> an in-text question
   * block). Absent: `systemPrompt` is used either way.
   */
  toolsOffSystemPrompt?: string | undefined
  tools: AgentToolDef[]
  /**
   * Fresh context sections attached to every user turn (e.g. document
   * skeleton + selection). Return '' when there is nothing to attach.
   */
  buildContext?(): string
  /**
   * Pre-validation input normalizer invoked right before `missingRequiredFields`
   * and `invalidArgumentFields`. Return a replacement input object to normalize
   * model quirks before schema validation, or undefined to leave `call.input` as is.
   */
  prepareToolInput?(call: AgentToolCall): Record<string, unknown> | undefined
  /**
   * Tool names whose loop-level schema/argument validation failures should be
   * marked `hiddenFromSteps: true` when firing `onToolExecuted`, keeping silent
   * self-correcting retries out of the user-facing step list.
   */
  readonly hideValidationFailureTools?: ReadonlySet<string> | undefined
  /**
   * signal: aborted when the user hits stop. Long-running tools (e.g.
   * generate_deck with internal LLM calls) should check signal.aborted in
   * their loops and stop promptly.
   */
  executeTool(call: AgentToolCall, signal?: AbortSignal): ToolExecution | Promise<ToolExecution>
  /**
   * Claimed-action guard: inspect the run's final assistant text against the
   * tools that actually executed during the run. Return a corrective
   * instruction to force one more model turn (e.g. the text claims "I
   * selected/located ..." but no matching tool call succeeded), or null to
   * accept the reply. The loop applies the correction at most once per run,
   * so a detector false-positive costs one extra turn and cannot loop.
   */
  verifyResponse?(
    finalText: string,
    executed: readonly ExecutedToolCall[],
  ): string | null | Promise<string | null>
}

/**
 * Merge several skills into one (tool names must be globally unique).
 * `intro` becomes the shared preamble of the combined system prompt.
 */
export function composeSkills(id: string, intro: string, skills: AgentSkill[]): AgentSkill {
  // Recomputed per access: a sub-skill may expose `tools` through a getter
  // keyed on runtime capability (e.g. a connected provider), and the loop reads
  // the composed skill's tools before every model request.
  const ownerOf = (name: string): AgentSkill | undefined =>
    skills.find((skill) => skill.tools.some((tool) => tool.name === name))
  return {
    id,
    // live like tools: a sub-skill's prompt may vary with the same capability its tools key on
    get systemPrompt() {
      return [intro, ...skills.map((s) => s.systemPrompt)].filter(Boolean).join('\n\n')
    },
    // undefined unless a sub-skill has its own tools-off section, so a composition
    // without one sends exactly the systemPrompt above in a tools-off run
    get toolsOffSystemPrompt() {
      if (!skills.some((s) => s.toolsOffSystemPrompt !== undefined)) return undefined
      return [intro, ...skills.map((s) => s.toolsOffSystemPrompt ?? s.systemPrompt)]
        .filter(Boolean)
        .join('\n\n')
    },
    get tools() {
      const all = skills.flatMap((s) => s.tools)
      const seen = new Set<string>()
      for (const tool of all) {
        if (seen.has(tool.name)) throw new Error(`duplicate tool name: ${tool.name}`)
        seen.add(tool.name)
      }
      return all
    },
    get hideValidationFailureTools() {
      const hidden = new Set<string>()
      for (const skill of skills) {
        if (!skill.hideValidationFailureTools) continue
        for (const name of skill.hideValidationFailureTools) hidden.add(name)
      }
      return hidden.size > 0 ? hidden : undefined
    },
    buildContext: () =>
      skills
        .map((s) => s.buildContext?.() ?? '')
        .filter(Boolean)
        .join('\n\n'),
    prepareToolInput: (call) => ownerOf(call.name)?.prepareToolInput?.(call),
    executeTool: (call, signal) => {
      const skill = ownerOf(call.name)
      if (!skill) {
        return { output: `Unknown tool: ${call.name}`, isError: true, summary: call.name }
      }
      return skill.executeTool(call, signal)
    },
    verifyResponse: async (finalText, executed) => {
      for (const skill of skills) {
        const correction = await skill.verifyResponse?.(finalText, executed)
        if (correction) return correction
      }
      return null
    },
  }
}
