/**
 * Checking a pasted Upstage key: the person's own key, the way on once
 * today's Solar Free requests are used up. Listing the models costs nothing
 * and calls no model; a refusal (401/403) is a key Upstage does not take.
 */
import { aiFetch } from '../fetch'
import type { UpstageKeyResult } from '../free-partner'

export const UPSTAGE_MODELS_URL = 'https://api.upstage.ai/v1/models'
const CHECK_TIMEOUT_MS = 20_000

type FetchLike = (url: string, init: RequestInit) => Promise<Response>

export async function checkUpstageKey(
  apiKey: unknown,
  fetchImpl: FetchLike = aiFetch,
): Promise<UpstageKeyResult> {
  const key = typeof apiKey === 'string' ? apiKey.trim() : ''
  // a key is one printable token; anything else never goes out
  if (!/^[\x21-\x7e]{8,512}$/.test(key)) return { ok: false, reason: 'invalid' }
  try {
    const response = await fetchImpl(UPSTAGE_MODELS_URL, {
      method: 'GET',
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    })
    void response.body?.cancel().catch(() => undefined)
    if (response.ok) return { ok: true }
    if (response.status === 401 || response.status === 403) return { ok: false, reason: 'invalid' }
    return { ok: false, reason: 'network' }
  } catch {
    return { ok: false, reason: 'network' }
  }
}
