/**
 * In-renderer registry of currently open scan draft views.
 *
 * Ensures spec section 11 ("opening the same bundle from two places focuses the already open
 * view instead of opening a second copy") works cleanly alongside the Rust draft lock.
 */

const openDraftFocusHandlers = new Map<string, () => void>()
let activeScanFlowCount = 0
let rendererSessionNonce: string | null = null
let adoptedSessionPromise: Promise<void> | null = null

function generateRendererSessionNonce(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `scan-sess-${crypto.randomUUID()}`
  }
  const rand = Math.random().toString(36).slice(2, 12)
  return `scan-sess-${Date.now().toString(36)}-${rand}`
}

/** Returns the stable per-renderer session nonce used to scope Rust draft open locks. */
export function getScanRendererSessionNonce(): string {
  if (!rendererSessionNonce) {
    rendererSessionNonce = generateRendererSessionNonce()
  }
  return rendererSessionNonce
}

/**
 * Adopts the current renderer session nonce once on the native draft store so any locks left
 * over from a previous renderer reload are evicted before opening drafts.
 * If adoption fails transiently, the cached promise is cleared so the next scan open retries.
 */
export function ensureScanDraftSessionAdopted(
  adoptFn: (sessionNonce: string) => Promise<unknown>,
): Promise<void> {
  const nonce = getScanRendererSessionNonce()
  if (!adoptedSessionPromise) {
    const attempt = Promise.resolve()
      .then(() => adoptFn(nonce))
      .then(() => undefined)
      .catch(() => {
        if (adoptedSessionPromise === attempt) {
          adoptedSessionPromise = null
        }
      })
    adoptedSessionPromise = attempt
  }
  return adoptedSessionPromise
}

/** Registers a mounted ScanFlow instance so incoming shortcuts avoid opening a second copy. */
export function registerActiveScanFlow(): () => void {
  activeScanFlowCount += 1
  let released = false
  return () => {
    if (released) return
    released = true
    activeScanFlowCount = Math.max(0, activeScanFlowCount - 1)
  }
}

/** Returns true while any ScanFlow screen is currently mounted. */
export function isAnyScanFlowOpen(): boolean {
  return activeScanFlowCount > 0
}

/** Registers a focus callback for an open draft and returns its cleanup function. */
export function registerOpenScanDraft(draftId: string, onFocus: () => void): () => void {
  openDraftFocusHandlers.set(draftId, onFocus)
  return () => {
    if (openDraftFocusHandlers.get(draftId) === onFocus) {
      openDraftFocusHandlers.delete(draftId)
    }
  }
}

/** Focuses an already-open draft view if one is registered. Returns true if handled. */
export function focusOpenScanDraft(draftId: string): boolean {
  const handler = openDraftFocusHandlers.get(draftId)
  if (!handler) return false
  handler()
  return true
}

/** Returns true when a view for `draftId` is currently mounted in the renderer. */
export function isScanDraftRegistered(draftId: string): boolean {
  return openDraftFocusHandlers.has(draftId)
}

/** Clears the registry between unit tests. */
export function resetOpenScanDraftRegistryForTest(): void {
  openDraftFocusHandlers.clear()
  activeScanFlowCount = 0
  rendererSessionNonce = null
  adoptedSessionPromise = null
}
