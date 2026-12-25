/**
 * Fits one free AI request inside the service's limits before it is sent.
 *
 * The service refuses a request whose `messages` has more than 200 entries
 * (`400 invalid_request`, shown as "the request could not be processed") and
 * a body over 1 MiB (`413 request_too_large`), and asks the app to shorten
 * the conversation itself. A long editing run grows past 200 entries on its
 * own: every tool result is an entry of its own, and the loop trims its
 * history only between runs.
 *
 * What is left out: whole tool steps (an assistant message that called tools
 * with the results of those calls), so every remaining call keeps its result.
 * Steps that only read go first, oldest first: what they read can be read
 * again. Steps that changed something go last, so the model still sees what
 * it already did and does not do it again. Person messages and plain answers
 * stay as they are: the person's words are the request the service judges.
 * The first answer kept after a person message says, in the model's own
 * voice, how many steps went, which tools they called and what the edits
 * among them were about, so the model neither starts over nor repeats them.
 * Steps are left out in chunks: the shortened beginning then stays the same
 * for the next calls of the run, which keeps the service's prompt cache
 * useful. The newest steps are always kept; a request that still does not fit
 * is sent as it is and the service's answer is shown.
 */
import { isReadingTool, type AgentMessage, type AgentToolDef } from '@genoffice/agent-core'

/** the service's cap on `messages`, the system message included */
export const FREE_PARTNER_MAX_MESSAGES = 200
/** the service's cap on the request body */
export const FREE_PARTNER_MAX_BODY_BYTES = 1_048_576

/** room for the service's own two system messages and a margin */
const MESSAGE_BUDGET = FREE_PARTNER_MAX_MESSAGES - 10
/** the body is estimated, not measured: keep well under the cap */
const BODY_BUDGET = Math.floor(FREE_PARTNER_MAX_BODY_BYTES * 0.85)
/** steps left out at a time */
const FOLD_CHUNK = 20
/** the newest steps, always sent */
const KEEP_RECENT_STEPS = 6

export interface FreePartnerFit {
  messages: AgentMessage[]
  /** tool steps left out; 0 when the request was sent whole */
  foldedSteps: number
}

/** entries of `messages` on the wire: the system message, one per message, one per tool result */
export function freePartnerWireCount(messages: readonly AgentMessage[]): number {
  let count = 1
  for (const m of messages) count += m.role === 'tool' ? m.results.length : 1
  return count
}

const encoder = new TextEncoder()
const bytesOf = (value: unknown): number => encoder.encode(JSON.stringify(value)).length

/** an estimate of the body: system, tools and messages as JSON */
export function freePartnerBodyEstimate(
  system: string,
  messages: readonly AgentMessage[],
  tools: readonly AgentToolDef[],
): number {
  let bytes = bytesOf(system) + 512
  for (const t of tools)
    bytes += bytesOf(t.name) + bytesOf(t.description) + bytesOf(t.inputSchema) + 64
  for (const m of messages) bytes += bytesOf(m) + 64
  return bytes
}

/** start indexes of the tool steps: an assistant message with calls, with the tool message that follows */
function stepStarts(messages: readonly AgentMessage[]): number[] {
  const starts: number[] = []
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]!
    if (m.role === 'assistant' && m.toolCalls?.length && messages[i + 1]?.role === 'tool') {
      starts.push(i)
      i++
    }
  }
  return starts
}

const onlyReads = (m: AgentMessage): boolean =>
  m.role === 'assistant' && (m.toolCalls ?? []).every((call) => isReadingTool(call.name))

/** the order steps are left out in: the reading ones oldest first, then the others oldest first */
function foldOrder(messages: readonly AgentMessage[], starts: readonly number[]): number[] {
  const reading = starts.filter((i) => onlyReads(messages[i]!))
  const changing = starts.filter((i) => !onlyReads(messages[i]!))
  return [...reading, ...changing]
}

/** what an edit was about: the first words it was given, short */
function editTarget(input: Record<string, unknown>): string | null {
  for (const value of Object.values(input)) {
    if (typeof value !== 'string') continue
    const flat = value.replace(/\s+/g, ' ').trim()
    if (flat) return flat.length > 30 ? `${flat.slice(0, 30)}…` : flat
  }
  return null
}

/** the most edits a note names one by one */
const NOTE_EDITS = 12

interface Folded {
  steps: number
  tools: Map<string, number>
  edits: string[]
}

function foldNote({ steps, tools, edits }: Folded): string {
  const called = [...tools.entries()]
    .map(([name, n]) => (n > 1 ? `${name} ×${n}` : name))
    .join(', ')
  const named = edits.slice(0, NOTE_EDITS).join('; ')
  const more = edits.length > NOTE_EDITS ? `; and ${edits.length - NOTE_EDITS} more` : ''
  return (
    `(${steps} earlier tool step${steps === 1 ? '' : 's'} of mine for this request ` +
    `are left out here to keep the request small. I called: ${called}.` +
    (edits.length > 0
      ? ` Their edits are already in the document, and I will not make them again: ${named}${more}.`
      : '') +
    ')'
  )
}

/** the conversation without the steps that start at `fold`, each run's note on its first kept answer */
function withoutSteps(messages: readonly AgentMessage[], fold: readonly number[]) {
  const dropped = new Set<number>()
  for (const start of fold) {
    dropped.add(start)
    dropped.add(start + 1)
  }
  const out: AgentMessage[] = []
  // per person message: what was left out of its run, and where its note goes
  const runs: { user: number; answer: number; folded: Folded }[] = []
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]!
    const run = runs.at(-1)
    if (m.role === 'user') {
      runs.push({ user: out.length, answer: -1, folded: { steps: 0, tools: new Map(), edits: [] } })
      out.push(m)
      continue
    }
    if (!dropped.has(i)) {
      if (run && run.answer < 0 && m.role === 'assistant') run.answer = out.length
      out.push(m)
      continue
    }
    if (m.role !== 'assistant' || !run) continue
    run.folded.steps++
    for (const call of m.toolCalls ?? []) {
      run.folded.tools.set(call.name, (run.folded.tools.get(call.name) ?? 0) + 1)
      if (isReadingTool(call.name)) continue
      const target = editTarget(call.input)
      run.folded.edits.push(target ? `${call.name} on "${target}"` : call.name)
    }
  }
  for (const run of runs) {
    if (run.folded.steps === 0) continue
    const note = foldNote(run.folded)
    const at = run.answer >= 0 ? run.answer : run.user
    const m = out[at]!
    if (m.role === 'assistant') out[at] = { ...m, text: m.text ? `${note}\n\n${m.text}` : note }
    else if (m.role === 'user') out[at] = { ...m, text: `${m.text}\n\n${note}` }
  }
  return out
}

export function fitFreePartnerRequest(
  system: string,
  messages: AgentMessage[],
  tools: readonly AgentToolDef[],
): FreePartnerFit {
  const fits = (list: readonly AgentMessage[]) =>
    freePartnerWireCount(list) <= MESSAGE_BUDGET &&
    freePartnerBodyEstimate(system, list, tools) <= BODY_BUDGET
  if (fits(messages)) return { messages, foldedSteps: 0 }
  const starts = stepStarts(messages)
  const foldable = Math.max(0, starts.length - KEEP_RECENT_STEPS)
  if (foldable === 0) return { messages, foldedSteps: 0 }
  const order = foldOrder(messages, starts.slice(0, foldable))
  let count = Math.min(FOLD_CHUNK, foldable)
  let fitted = withoutSteps(messages, order.slice(0, count))
  while (!fits(fitted) && count < foldable) {
    count = Math.min(count + FOLD_CHUNK, foldable)
    fitted = withoutSteps(messages, order.slice(0, count))
  }
  return { messages: fitted, foldedSteps: count }
}
