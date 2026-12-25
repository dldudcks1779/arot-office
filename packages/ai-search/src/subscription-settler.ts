/**
 * The slot the app's main process fills with a way to wait for the check of the
 * subscription programs. The checks run while the first documents open and end
 * one after the other, so the AI a chat runs on is often ready seconds before the
 * program that makes pictures. generate_image waits here instead of answering
 * "unavailable" (or paying a key provider) for a plan that is about to answer.
 * The command line and MCP leave the slot empty: they check before they ask.
 */

import type { AiSubscriptionStatuses } from '@genoffice/ai-provider'

/** The programs that make pictures */
export type AiImageSubscription = 'codex' | 'antigravity'

/** Resolves with the statuses once the named programs have answered (or their check gave up) */
export type SubscriptionStatusSettler = (
  providers: readonly AiImageSubscription[],
) => Promise<AiSubscriptionStatuses>

/** The longest a picture request waits; past it the route is chosen from what is known */
export const SUBSCRIPTION_SETTLE_LIMIT_MS = 60_000

let settler: SubscriptionStatusSettler | null = null

/** Called once by the process that runs the checks; `null` takes it out again. */
export function registerSubscriptionStatusSettler(next: SubscriptionStatusSettler | null): void {
  settler = next
}

export function subscriptionStatusSettler(): SubscriptionStatusSettler | null {
  return settler
}

/**
 * The statuses after the check, or null when it failed or took too long.
 * Throws the signal's reason when the caller stops meanwhile.
 */
export async function settledSubscriptionStatuses(
  providers: readonly AiImageSubscription[],
  signal: AbortSignal | undefined,
  limitMs: number = SUBSCRIPTION_SETTLE_LIMIT_MS,
): Promise<AiSubscriptionStatuses | null> {
  signal?.throwIfAborted()
  if (!settler) return null
  let timer: ReturnType<typeof setTimeout> | undefined
  let onAbort: (() => void) | undefined
  try {
    return await Promise.race([
      settler(providers).catch(() => null),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), limitMs)
      }),
      new Promise<never>((_resolve, reject) => {
        onAbort = () => reject(signal?.reason)
        signal?.addEventListener('abort', onAbort, { once: true })
      }),
    ])
  } finally {
    clearTimeout(timer)
    if (onAbort) signal?.removeEventListener('abort', onAbort)
  }
}
