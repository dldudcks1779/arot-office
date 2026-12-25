import {
  FREE_PARTNER_ID,
  freePartnerDataAllowed,
  freePartnerDataConsentInForce,
  isOpenRouterFreeModel,
  type AiSettings,
} from '@genoffice/ai-provider'
import type { AiRunGuard } from '@genoffice/electron-utils/ai-run-guard'
import type { HandoffWebContents } from '@genoffice/electron-utils/generate-handoff'

/**
 * Whether a provider and model are a free connection (decision 0085). Free
 * tiers may use what they receive to improve their models and offer no way
 * to turn that off, and Google's Workspace policy forbids handing Drive data
 * to a service that trains on it, so Drive files are not given to them.
 * OpenRouter counts only on a `:free` model; a Gemini key carries no free
 * marker, so Gemini always counts. So does Copilot (decision 0267): its
 * individual plans train on what they receive until the person turns that off
 * at GitHub, which the Drive consent did not ask about.
 */
export function isFreeAi(provider: string, model: string | undefined): boolean {
  if (provider === 'gemini' || provider === 'copilot') return true
  return provider === 'openrouter' && isOpenRouterFreeModel(model)
}

/**
 * Whether Solar Free's requests may be kept to train models now: its two
 * data consents are both on under the current wording, the same test that
 * puts `X-Data-Collection: allow` on its requests (decision 0239 item 14).
 * Without that, Upstage stores nothing, and Drive files may go to it.
 */
export function solarFreeTrains(settings: Pick<AiSettings, 'freePartnerDataConsent'>): boolean {
  return freePartnerDataAllowed(freePartnerDataConsentInForce(settings.freePartnerDataConsent))
}

/**
 * Whether the AI the person chose is a free connection that may train on
 * what it receives; `auto` never lands on one. Solar Free counts only while
 * its data consents are on.
 */
export function freeAiInUse(
  settings: Pick<AiSettings, 'provider' | 'providers' | 'freePartnerDataConsent'>,
): boolean {
  const provider = settings.provider
  if (provider === FREE_PARTNER_ID) return solarFreeTrains(settings)
  if (provider === 'copilot') return true
  if (provider !== 'gemini' && provider !== 'openrouter') return false
  return isFreeAi(provider, settings.providers[provider]?.model)
}

export function createDriveRunGuard(deps: {
  documentOf(senderId: number): string | null
  isDrivePath(path: string): boolean
  /** why the run is refused: a free connection, or Solar Free with its data consents on */
  refusal(kind: 'free-ai' | 'solar-free'): string
  /** Solar Free's consents as they are at this send (`solarFreeTrains` on the stored settings) */
  solarFreeTrains?: (() => boolean) | undefined
}): {
  check: AiRunGuard
  trackMaterials(contents: HandoffWebContents, paths: readonly string[]): void
} {
  // The handoff is consumed before the first send, and its contents can remain
  // in the draft, conversation, or document when the provider changes later.
  const tabsWithDriveMaterial = new Set<number>()
  return {
    check({ senderId, provider, model }) {
      // read at every send: turning the consents off lets the next one through
      const kind = isFreeAi(provider, model)
        ? 'free-ai'
        : provider === FREE_PARTNER_ID && deps.solarFreeTrains?.() === true
          ? 'solar-free'
          : null
      if (!kind) return null
      const path = deps.documentOf(senderId)
      return tabsWithDriveMaterial.has(senderId) || (path && deps.isDrivePath(path))
        ? deps.refusal(kind)
        : null
    },
    trackMaterials(contents, paths) {
      const id = contents.id
      if (
        contents.isDestroyed() ||
        tabsWithDriveMaterial.has(id) ||
        !paths.some(deps.isDrivePath)
      ) {
        return
      }
      tabsWithDriveMaterial.add(id)
      contents.once('destroyed', () => tabsWithDriveMaterial.delete(id))
    },
  }
}
