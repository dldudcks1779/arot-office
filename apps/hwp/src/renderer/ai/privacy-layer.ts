/**
 * Opt-in local PII pseudonymization wrapper for the Hangul AI panel.
 *
 * When enabled (`standard` or `strict`), every text leaving toward the model (document reads,
 * table reads, selection context, user prompt) passes through `PseudonymVault.maskText`,
 * replacing detected personal data with consistent markers (`{{성명1}}`,
 * `{{주민번호1|1980년대·남}}`, `{{전화번호1}}`). Before any editing tool writes to the
 * document, markers in its arguments are restored locally with Korean particle agreement;
 * unknown pseudonym markers fail closed. Outbound web/MCP tools are blocked while active.
 *
 * Scope & limit: this is a rule-based safety layer against accidental exposure in everyday
 * work. It does not defend against intentional bypass and carries no legal guarantee.
 */

import {
  evaluatePrivateField,
  isOutboundToolName,
  PseudonymVault,
  UnknownPseudonymTagError,
  type AgentSkill,
  type AgentToolCall,
  type AgentToolDef,
  type PiiKind,
  type PrivacyLevel,
  type ToolExecution,
} from '@genoffice/agent-core'

export type HwpPrivacyMode = 'off' | PrivacyLevel

const EVALUATE_PRIVATE_FIELD_TOOL: AgentToolDef = {
  name: 'evaluate_private_field',
  description:
    'Evaluate a fact about pseudonymized personal data locally on this PC without revealing the raw value: age(tag, as_of?), sex(tag), same(tag_a, tag_b), or count(kind?).',
  inputSchema: {
    type: 'object',
    properties: {
      op: {
        type: 'string',
        enum: ['age', 'sex', 'same', 'count'],
        description: 'operation to run locally over vaulted values',
      },
      tag: {
        type: 'string',
        description: 'pseudonym marker or id (for age or sex), e.g. "{{주민번호1|1980년대·남}}"',
      },
      as_of: {
        type: 'string',
        description: 'optional reference date YYYY-MM-DD for age calculation',
      },
      tag_a: { type: 'string', description: 'first marker for same' },
      tag_b: { type: 'string', description: 'second marker for same' },
      kind: {
        type: 'string',
        enum: [
          'rrn',
          'phone',
          'email',
          'card',
          'account',
          'bizno',
          'name',
          'address',
          'other_id',
          'custom',
        ],
        description: 'optional PII category for count',
      },
    },
    required: ['op'],
  },
}

const PRIVACY_PROMPT_NOTE = [
  '## Local privacy pseudonymization (active)',
  'Personal data in this document has been replaced locally with markers such as {{성명1}}, {{전화번호1}}, or {{주민번호1|1980년대·남}}.',
  '- Keep every marker character-for-character when referencing or writing it back into the document.',
  '- Never invent a marker that was not shown to you; unknown markers are rejected before writing.',
  '- Do not try to guess raw personal data. To check age, sex, equality, or counts, call evaluate_private_field.',
  '- Korean postpositions right after a marker are adjusted automatically when the real value is restored locally.',
].join('\n')

/** Tools whose string arguments are text written to or searched inside the document. */
const SKIP_UNMASK_KEYS = new Set(['style', 'font', 'color', 'align', 'profile', 'op', 'kind'])

function unmaskValue(value: unknown, vault: PseudonymVault, adjustParticles: boolean): unknown {
  if (typeof value === 'string') {
    return vault.unmaskText(value, { adjustParticles })
  }
  if (Array.isArray(value)) {
    return value.map((item) => unmaskValue(item, vault, adjustParticles))
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SKIP_UNMASK_KEYS.has(k)) {
        out[k] = v
      } else {
        // Search anchors (find/anchor/after) must keep exact literal text without particle shifting
        const isSearchKey = k === 'find' || k === 'anchor' || k === 'after'
        out[k] = unmaskValue(v, vault, adjustParticles && !isSearchKey)
      }
    }
    return out
  }
  return value
}

export function maskUserMessageForPrivacy(
  text: string,
  mode: HwpPrivacyMode,
  vault: PseudonymVault,
): string {
  if (mode === 'off' || !text) return text
  vault.setLevel(mode)
  return vault.maskText(text)
}

/**
 * Wrap an `AgentSkill` with the local pseudonymization boundary.
 * When `getMode()` returns `'off'`, behaves identically to `inner`.
 */
export function wrapSkillWithPseudonym(
  inner: AgentSkill,
  getMode: () => HwpPrivacyMode,
  vault: PseudonymVault,
  onVaultUpdated?: () => void,
): AgentSkill {
  return {
    get id() {
      return inner.id
    },
    get systemPrompt() {
      const mode = getMode()
      if (mode === 'off') return inner.systemPrompt
      return `${inner.systemPrompt}\n\n${PRIVACY_PROMPT_NOTE}`
    },
    get tools() {
      const mode = getMode()
      if (mode === 'off') return inner.tools
      // Block outbound tools while privacy pseudonymization is active
      const filtered = inner.tools.filter((t) => !isOutboundToolName(t.name))
      return [...filtered, EVALUATE_PRIVATE_FIELD_TOOL]
    },
    buildContext() {
      const base = inner.buildContext?.() ?? ''
      const mode = getMode()
      if (mode === 'off' || !base) return base
      vault.setLevel(mode)
      const before = vault.size()
      const masked = vault.maskText(base)
      if (vault.size() !== before) onVaultUpdated?.()
      return masked
    },
    async executeTool(call: AgentToolCall, signal?: AbortSignal): Promise<ToolExecution> {
      const mode = getMode()
      if (mode === 'off') return inner.executeTool(call, signal)
      vault.setLevel(mode)

      if (call.name === EVALUATE_PRIVATE_FIELD_TOOL.name) {
        const op = String(call.input.op ?? '')
        let res
        if (op === 'age') {
          res = evaluatePrivateField(vault, {
            op: 'age',
            tag: String(call.input.tag ?? ''),
            ...(typeof call.input.as_of === 'string' ? { asOf: call.input.as_of } : {}),
          })
        } else if (op === 'sex') {
          res = evaluatePrivateField(vault, { op: 'sex', tag: String(call.input.tag ?? '') })
        } else if (op === 'same') {
          res = evaluatePrivateField(vault, {
            op: 'same',
            tagA: String(call.input.tag_a ?? ''),
            tagB: String(call.input.tag_b ?? ''),
          })
        } else if (op === 'count') {
          res = evaluatePrivateField(vault, {
            op: 'count',
            ...(typeof call.input.kind === 'string' ? { kind: call.input.kind as PiiKind } : {}),
          })
        } else {
          res = { ok: false, error: `unsupported op: ${op}` }
        }
        return {
          output: JSON.stringify(res),
          isError: !res.ok,
          summary: `privacy:${op}`,
        }
      }

      if (isOutboundToolName(call.name)) {
        return {
          output:
            'Blocked: external web, image, or MCP tools are disabled while local privacy pseudonymization is on.',
          isError: true,
          summary: call.name,
        }
      }

      // Unmask pseudonym markers in tool inputs before calling the local document engine
      let restoredCall: AgentToolCall
      try {
        restoredCall = {
          ...call,
          input: unmaskValue(call.input, vault, true) as Record<string, unknown>,
        }
      } catch (err) {
        if (err instanceof UnknownPseudonymTagError) {
          return {
            output: `Rejected: ${err.message}. Use only markers that appeared in this session.`,
            isError: true,
            summary: call.name,
          }
        }
        throw err
      }

      const result = await inner.executeTool(restoredCall, signal)
      const before = vault.size()
      const maskedOutput = vault.maskText(result.output)
      if (vault.size() !== before) onVaultUpdated?.()
      return {
        ...result,
        output: maskedOutput,
      }
    },
    ...(inner.verifyResponse
      ? {
          verifyResponse: async (reply, executed) => {
            const verify = inner.verifyResponse
            if (!verify) return null
            const out = await verify(reply, executed)
            if (!out) return null
            const mode = getMode()
            return mode === 'off' ? out : vault.maskText(out)
          },
        }
      : {}),
  }
}
