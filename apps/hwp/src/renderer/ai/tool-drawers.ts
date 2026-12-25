/**
 * The drawers of tools around the Hangul assistant's whole skill (decision 0237).
 *
 * The Hangul skill decides, when a run is prepared, what it needs; this wrapper
 * sits around everything the panel composed (the Hangul tools, the files, the
 * question card, the person's skills, the project) and lays the request out from
 * it: the core tools in their order, then what this conversation added in the
 * order it was added, and the Hangul skill's sections at the very end of the
 * system text. A tool of a closed drawer that the model calls anyway opens its
 * drawer here and runs when its input fits.
 */
import {
  invalidArgumentFields,
  missingRequiredFields,
  type AgentSkill,
  type AgentToolCall,
  type AgentToolDef,
  type ToolExecution,
} from '@genoffice/agent-core'
import { isSubscriptionProvider, providerSelectionOf } from '@genoffice/ai-provider/browser'
import type { AiSettings } from '@genoffice/ai-provider'
import type { HwpSkill } from './hwp-skill'
import { DRAWERS, LATE_TOOLS, SELECTION_TOOLS, drawerOf } from './run-plan'

/**
 * Whether the drawers are on for the provider these settings choose: the one
 * place that decides it. On for key and local providers. A subscription (the
 * first ready one that `auto` picks, or one chosen by name) is off for now: the
 * Antigravity path runs tools outside this wrapper, and whether the Claude,
 * Codex and ChatGPT paths take a tool list that grows within a run is still to
 * be checked (decision 0237).
 */
export function toolDrawerMode(settings: Pick<AiSettings, 'provider'> | null): 'on' | 'off' {
  if (!settings) return 'off'
  const selection = providerSelectionOf(settings)
  if (selection === 'auto' || isSubscriptionProvider(selection)) return 'off'
  return 'on'
}

const LATE = new Set(LATE_TOOLS)
const SELECTION = new Set(SELECTION_TOOLS)

/** The tools of the request in the order the plan lays them out. */
export function plannedTools(all: readonly AgentToolDef[], hwp: HwpSkill): AgentToolDef[] {
  const plan = hwp.toolPlan()
  if (!plan) return [...all]
  const byName = new Map(all.map((tool) => [tool.name, tool]))
  const pick = (names: readonly string[]) =>
    names.flatMap((name) => {
      const tool = byName.get(name)
      return tool ? [tool] : []
    })
  const added = plan.added.flatMap((item) =>
    'tool' in item ? pick([item.tool]) : plan.light ? pick(DRAWERS[item.drawer]) : [],
  )
  if (!plan.light) {
    return [...all.filter((tool) => !LATE.has(tool.name)), ...added]
  }
  const core = all.filter(
    (tool) => !drawerOf(tool.name) && !LATE.has(tool.name) && !SELECTION.has(tool.name),
  )
  return [...core, ...added, ...(plan.selection ? pick(SELECTION_TOOLS) : [])]
}

/** The Hangul skill's sections joined to the end of the whole system text. */
function withTail(text: string, hwp: HwpSkill): string {
  const tail = hwp.tailPrompt()
  return tail ? `${text}\n\n${tail}` : text
}

/** Lay the composed skill out by the Hangul skill's plan; unprepared, it is the skill as it was. */
export function withToolDrawers(inner: AgentSkill, hwp: HwpSkill): AgentSkill {
  return {
    get id() {
      return inner.id
    },
    get systemPrompt() {
      return withTail(inner.systemPrompt, hwp)
    },
    get toolsOffSystemPrompt() {
      return inner.toolsOffSystemPrompt
    },
    get tools() {
      return plannedTools(inner.tools, hwp)
    },
    get hideValidationFailureTools() {
      return inner.hideValidationFailureTools
    },
    buildContext: () => inner.buildContext?.() ?? '',
    prepareToolInput: (call) => inner.prepareToolInput?.(call),
    verifyResponse: (text, executed) => inner.verifyResponse?.(text, executed) ?? null,
    executeTool: async (call: AgentToolCall, signal?: AbortSignal): Promise<ToolExecution> => {
      const plan = hwp.toolPlan()
      const drawer = drawerOf(call.name)
      const offered = plannedTools(inner.tools, hwp).some((tool) => tool.name === call.name)
      if (!plan?.light || !drawer || offered) return inner.executeTool(call, signal)
      const def = inner.tools.find((tool) => tool.name === call.name)
      if (!def) return inner.executeTool(call, signal)
      // the model knew the name from the drawer list: open it, and run the call when
      // its input fits the definition it did not see (the loop could not check it)
      hwp.openDrawers([drawer])
      const missing = missingRequiredFields(def, call.input)
      const invalid = missing.length > 0 ? [] : invalidArgumentFields(def, call.input)
      if (missing.length > 0 || invalid.length > 0) {
        const why =
          missing.length > 0
            ? `it needs ${missing.map((field) => `"${field}"`).join(', ')}`
            : invalid.join('; ')
        return {
          output: `${call.name} was in the drawer ${drawer}, which is open now; it was not run: ${why}. Its definition is offered from your next step: call it again.`,
          isError: true,
          summary: call.name,
        }
      }
      const done = await inner.executeTool(call, signal)
      return { ...done, output: `(drawer ${drawer} opened for this call) ${done.output}` }
    },
  }
}
