/**
 * Cancellation of the generate_image / analyze_media calls a window started.
 * Such a call can run a subscription program, so it must end when its window
 * goes away or when the user stops the AI run that asked for it. The calls in
 * flight are kept per window for the whole process: the stop message
 * (`ai:stream-cancel`) is answered by one main for every editor, whichever
 * main answers the media call itself.
 */

/** Structural subset of Electron's WebContents, so this stays Electron-free and unit-testable. */
export interface MediaCallSender {
  readonly id: number
  isDestroyed(): boolean
  once(event: 'destroyed', listener: () => void): unknown
  removeListener(event: 'destroyed', listener: () => void): unknown
}

const inFlightMediaCalls = new Map<number, Set<AbortController>>()
const inFlightToolCalls = new Map<number, Map<string, AbortController>>()

function abortAllToolCallsForSender(senderId: number): void {
  const byCall = inFlightToolCalls.get(senderId)
  if (!byCall) return
  inFlightToolCalls.delete(senderId)
  for (const controller of byCall.values()) controller.abort()
}

/**
 * Runs one media tool call for `sender`. The signal handed to `run` aborts
 * when the window is destroyed or abortMediaCalls() names it; the call is
 * forgotten as soon as it settles.
 */
export async function withMediaCallSignal<T>(
  sender: MediaCallSender,
  run: (signal: AbortSignal) => T | Promise<T>,
): Promise<T> {
  const controller = new AbortController()
  const calls = inFlightMediaCalls.get(sender.id) ?? new Set<AbortController>()
  inFlightMediaCalls.set(sender.id, calls)
  calls.add(controller)
  const onDestroyed = () => controller.abort()
  if (sender.isDestroyed()) controller.abort()
  else sender.once('destroyed', onDestroyed)
  try {
    return await run(controller.signal)
  } finally {
    sender.removeListener('destroyed', onDestroyed)
    calls.delete(controller)
    if (!calls.size && inFlightMediaCalls.get(sender.id) === calls) {
      inFlightMediaCalls.delete(sender.id)
    }
  }
}

/**
 * Runs one cancellable tool call (`ai:read-url`, `ai:web-search`) for `sender`.
 * Combines the window-scoped media-call signal (aborts on tab destroyed or
 * `ai:stream-cancel`) with a per-call controller keyed by `(sender.id, callId)`
 * when `callId` is provided, so `abortToolCall(sender.id, callId)` cancels only
 * that call without interrupting the active AI stream or sibling tool calls.
 */
export async function withToolCallSignal<T>(
  sender: MediaCallSender,
  callId: string | undefined,
  run: (signal: AbortSignal) => T | Promise<T>,
): Promise<T> {
  const normalizedId =
    typeof callId === 'string' && callId.trim() !== '' ? callId.trim() : undefined
  if (!normalizedId) {
    return withMediaCallSignal(sender, run)
  }
  return withMediaCallSignal(sender, async (windowSignal) => {
    const callController = new AbortController()
    let byCall = inFlightToolCalls.get(sender.id)
    if (!byCall) {
      byCall = new Map<string, AbortController>()
      inFlightToolCalls.set(sender.id, byCall)
    }
    // If an older call somehow reused the same id on this sender, abort it first.
    byCall.get(normalizedId)?.abort()
    byCall.set(normalizedId, callController)

    const onDestroyed = () => abortAllToolCallsForSender(sender.id)
    if (sender.isDestroyed()) {
      abortAllToolCallsForSender(sender.id)
      callController.abort()
    } else {
      sender.once('destroyed', onDestroyed)
    }

    const combined = AbortSignal.any([windowSignal, callController.signal])
    try {
      return await run(combined)
    } finally {
      sender.removeListener('destroyed', onDestroyed)
      if (byCall.get(normalizedId) === callController) {
        byCall.delete(normalizedId)
      }
      if (!byCall.size && inFlightToolCalls.get(sender.id) === byCall) {
        inFlightToolCalls.delete(sender.id)
      }
    }
  })
}

/**
 * Cancels one in-flight tool call started by `senderId` with `callId`
 * (`ai:tool-cancel`). Leaves the tab's AI stream and other calls running.
 */
export function abortToolCall(senderId: number, callId: string): boolean {
  const normalizedId = typeof callId === 'string' ? callId.trim() : ''
  if (!normalizedId) return false
  const controller = inFlightToolCalls.get(senderId)?.get(normalizedId)
  if (!controller) return false
  controller.abort()
  return true
}

/**
 * The user stopped the AI run of the window `senderId`: ends its media calls.
 * A run executes its tools after its model turn ended, so the stop message
 * that reaches the main process names a turn that is already over; the calls
 * are found by their window instead.
 */
export function abortMediaCalls(senderId: number): void {
  for (const controller of inFlightMediaCalls.get(senderId) ?? []) controller.abort()
}
