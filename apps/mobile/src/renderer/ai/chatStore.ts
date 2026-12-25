// The conversation of a document as it is kept on the device (Rust `ai/chats.rs` stores the text
// as it is). Only what the panel shows: who said what, the name of a quick request, the text a
// message was about, and the steps of a run. No photos, no tool results, no undo.
import type { AgentMessage } from '@genoffice/agent-core'
import type { AiTurn } from './turns'

/** One message of a kept conversation. */
export interface KeptMessage {
  readonly role: 'user' | 'assistant'
  readonly text: string
  readonly label?: string
  readonly scope?: string
  readonly steps?: readonly string[]
}

const VERSION = 1
/** Under Rust's MAX_CHAT_BYTES; a Korean letter takes three bytes of it. */
const MAX_BYTES = 900_000

const bytesOf = (text: string): number => new TextEncoder().encode(text).length

/** The conversation as text to keep, its start left out when it is too long; null when empty. */
export function chatToText(
  messages: readonly AgentMessage[],
  turnOf: (index: number) => Pick<AiTurn, 'label' | 'scope' | 'steps'> | undefined,
): string | null {
  const kept: KeptMessage[] = []
  messages.forEach((message, index) => {
    if (message.role === 'tool' || !message.text.trim()) return
    const turn = message.role === 'user' ? turnOf(index) : undefined
    const steps = turn?.steps.flatMap((step) =>
      step.hiddenFromSteps || step.running || step.isError ? [] : [step.summary],
    )
    kept.push({
      role: message.role,
      text: message.text,
      ...(turn?.label !== undefined ? { label: turn.label } : {}),
      ...(turn?.scope !== undefined ? { scope: turn.scope } : {}),
      ...(steps && steps.length > 0 ? { steps } : {}),
    })
  })
  while (kept.length > 0) {
    const text = JSON.stringify({ version: VERSION, messages: kept })
    if (bytesOf(text) <= MAX_BYTES) return text
    // from the next question on, so that no answer is left without its question
    const next = kept.findIndex((message, index) => index > 0 && message.role === 'user')
    if (next < 0) return null
    kept.splice(0, next)
  }
  return null
}

const optionalText = (value: unknown): value is string | undefined =>
  value === undefined || typeof value === 'string'

function isKeptMessage(value: unknown): value is KeptMessage {
  if (typeof value !== 'object' || value === null) return false
  const message = value as Record<string, unknown>
  return (
    (message.role === 'user' || message.role === 'assistant') &&
    typeof message.text === 'string' &&
    optionalText(message.label) &&
    optionalText(message.scope) &&
    (message.steps === undefined ||
      (Array.isArray(message.steps) && message.steps.every((step) => typeof step === 'string')))
  )
}

/** A kept conversation read back; empty when there is none or it is of another shape. */
export function chatFromText(text: string | null): readonly KeptMessage[] {
  if (text === null) return []
  try {
    const chat = JSON.parse(text) as { version?: unknown; messages?: unknown }
    if (chat.version !== VERSION || !Array.isArray(chat.messages)) return []
    return chat.messages.every(isKeptMessage) ? chat.messages : []
  } catch {
    return []
  }
}
