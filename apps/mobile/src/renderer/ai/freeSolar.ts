/**
 * Solar Free (`upstage-free`, decision 0239) on the phone: the app's one free
 * client and the bridge its screens use.
 *
 * The client is PC's `FreePartnerClient`, unchanged. What differs is what it is
 * given:
 * - its requests leave through Rust's sealed relay (the mobile `aiFetch`), and
 *   Rust keeps the install token: the client only ever holds the placeholder
 *   `__sealed__:upstage-free` (`createMobileFreeSolarTokenStore`);
 * - the proof of work is searched by Rust (`mobile_free_solar_pow`);
 * - the switch and the consent record are kept by Rust in the AI settings
 *   (`freePartnerOn`, `freePartnerDataConsent`), as PC keeps them in its
 *   settings file. This module reads them from each settings snapshot.
 *
 * The phone app has a service address of its own (`FREE_PARTNER_MOBILE_BASE_URL`):
 * its tokens and limits are apart from PC's. A stop that is about the network
 * ends when the webview says the connection changed (`networkChanged`).
 *
 * Rules kept from PC: nothing is sent before the person presses to turn it on;
 * nothing at all while AI is off on the phone; turning it on saves the switch
 * (and selects it) only once a token was had; turning it off moves the
 * selection back to `auto` (Rust does that) and keeps the token; a consent box
 * unticked from both ticked tells the service once, and a notice that could not
 * be sent is kept and sent again later.
 */
import {
  FreePartnerClient,
  setFreePartnerClient,
} from '../../../../../packages/ai-provider/src/free-partner/client'
import { PowExpiredError } from '../../../../../packages/ai-provider/src/free-partner/pow-challenge'
import {
  FREE_PARTNER_MOBILE_BASE_URL,
  FREE_PARTNER_OFF_STATUS,
  UPSTAGE_PRIVACY_URL,
  UPSTAGE_TERMS_URL,
  freePartnerDataConsentInForce,
  freePartnerDataConsentOf,
  nextFreePartnerDataConsent,
  type FreePartnerDataConsent,
  type FreePartnerEnableResult,
  type FreePartnerStatus,
  type FreeSolarBridge,
  type StoredFreePartnerDataConsent,
} from '@genoffice/ai-provider/browser'
import { bindMobileAiRelay } from '@genoffice/mobile-bridge/ai-bridge'
import {
  createMobileFreeSolarTokenStore,
  solveMobileFreeSolarPow,
} from '@genoffice/mobile-bridge/free-solar'
import { openExternalUrl } from '@genoffice/mobile-bridge/home'
import {
  parseMobileCommandError,
  type MobileAiSettingsSnapshot,
  type MobileClient,
  type MobileFreePartnerDataConsent,
} from '@genoffice/mobile-bridge/transport'

export interface MobileFreeSolarHost {
  readonly client: MobileClient
  /** hands Rust's settings snapshot after a save to the AI state */
  readonly applyAiSettings: (snapshot: MobileAiSettingsSnapshot) => void
  /** AI on the phone: off means nothing is sent at all */
  readonly aiEnabled: () => boolean
  /** the latest settings snapshot the app holds */
  readonly settings: () => MobileAiSettingsSnapshot
  /** opens Settings → AI (the AI sheet's "other AI" button) */
  readonly openSettings?: (() => void) | undefined
}

interface Runtime {
  readonly host: MobileFreeSolarHost
  readonly free: FreePartnerClient
  readonly listeners: Set<(status: FreePartnerStatus) => void>
  /** the switch and the consent record last handed to the client */
  synced: { on: boolean; consent: string } | null
  /** the person's press to turn it on, while it runs */
  enabling: AbortController | null
}

let runtime: Runtime | null = null

const POW_EXPIRED = 'mobile.ai.freePowExpired'

function storedOf(
  raw: MobileFreePartnerDataConsent | undefined,
): StoredFreePartnerDataConsent | undefined {
  if (!raw) return undefined
  return {
    ...freePartnerDataConsentOf(raw),
    ...(raw.at ? { at: raw.at } : {}),
    ...(raw.version ? { version: raw.version } : {}),
    ...(raw.agreedAt ? { agreedAt: raw.agreedAt } : {}),
    ...(raw.withdrawnAt ? { withdrawnAt: raw.withdrawnAt } : {}),
    ...(raw.withdrawalPending === true ? { withdrawalPending: true as const } : {}),
  }
}

function wireOf(stored: StoredFreePartnerDataConsent): MobileFreePartnerDataConsent {
  return {
    personal: stored.personal,
    use: stored.use,
    ...(stored.at ? { at: stored.at } : {}),
    ...(stored.version ? { version: stored.version } : {}),
    ...(stored.agreedAt ? { agreedAt: stored.agreedAt } : {}),
    ...(stored.withdrawnAt ? { withdrawnAt: stored.withdrawnAt } : {}),
    ...(stored.withdrawalPending ? { withdrawalPending: true } : {}),
  }
}

/**
 * Tells `changed` when the device's connection changes: back online, or
 * another kind of network where the webview reports it (Android; iOS has only
 * `online`). Answers the unsubscribe.
 */
function watchNetwork(changed: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined
  const connection = (navigator as Navigator & { connection?: EventTarget }).connection
  window.addEventListener('online', changed)
  connection?.addEventListener?.('change', changed)
  return () => {
    window.removeEventListener('online', changed)
    connection?.removeEventListener?.('change', changed)
  }
}

/**
 * Makes the app's free client for this host (once per client) and registers it
 * as the process's client, which the transport's Solar Free turns use. Answers
 * the unbind; a later bind with another client replaces it.
 */
export function bindMobileFreeSolar(host: MobileFreeSolarHost): () => void {
  if (runtime?.host.client === host.client) {
    runtime = { ...runtime, host }
    return () => undefined
  }
  const listeners = new Set<(status: FreePartnerStatus) => void>()
  const store = createMobileFreeSolarTokenStore(host.client)
  const free = new FreePartnerClient({
    store,
    baseUrl: FREE_PARTNER_MOBILE_BASE_URL,
    solvePow: async (challenge) => {
      try {
        return await solveMobileFreeSolarPow(host.client, challenge)
      } catch (err) {
        if (parseMobileCommandError(err).messageKey === POW_EXPIRED) throw new PowExpiredError()
        throw err
      }
    },
    onChange: (status) => {
      for (const listener of listeners) listener(status)
    },
    // the service took the withdrawal notice (or never can): forget that it is pending
    onWithdrawalSettled: () => {
      const current = storedOf(runtime?.host.settings().freePartnerDataConsent)
      if (!current?.withdrawalPending) return
      const { withdrawalPending: _done, ...rest } = current
      void host.client
        .setAiSettings({ freePartnerDataConsent: wireOf(rest) })
        .then((snapshot) => runtime?.host.applyAiSettings(snapshot))
        .catch(() => undefined)
    },
  })
  setFreePartnerClient(free)
  bindMobileAiRelay(host.client)
  const mine: Runtime = { host, free, listeners, synced: null, enabling: null }
  runtime = mine
  const unwatch = watchNetwork(() => free.networkChanged())
  return () => {
    unwatch()
    if (runtime?.free !== free) return
    runtime.enabling?.abort()
    runtime = null
    setFreePartnerClient(null)
  }
}

/**
 * Hands the client the switch and the consent record of a settings snapshot.
 * Called with every snapshot; only a change reaches the client. While AI is off
 * the client is off and no withdrawal is sent.
 */
export function syncMobileFreeSolar(snapshot: MobileAiSettingsSnapshot, aiEnabled: boolean): void {
  const rt = runtime
  if (!rt) return
  const on = aiEnabled && snapshot.freePartnerOn === true
  const stored = storedOf(snapshot.freePartnerDataConsent)
  const consent = JSON.stringify([stored ?? null, aiEnabled])
  const before = rt.synced
  if (before && before.on === on && before.consent === consent) return
  rt.synced = { on, consent }
  rt.free.setDataConsent(freePartnerDataConsentInForce(stored), stored?.agreedAt)
  if (stored?.withdrawalPending && aiEnabled) void rt.free.setWithdrawalPending(true)
  const wasOn = before?.on === true
  void rt.free.setEnabled(on).then(() => {
    // the first look at today's quota: when it comes on (app start, AI turned on)
    if (on && !wasOn) void rt.free.refreshQuota().catch(() => undefined)
  })
}

function statusNow(): FreePartnerStatus {
  return runtime?.free.status() ?? FREE_PARTNER_OFF_STATUS
}

async function save(
  rt: Runtime,
  patch: Parameters<MobileClient['setAiSettings']>[0],
): Promise<MobileAiSettingsSnapshot> {
  const snapshot = await rt.host.client.setAiSettings(patch)
  rt.host.applyAiSettings(snapshot)
  return snapshot
}

/**
 * The person pressed to turn it on: a token is asked for (with any proof of
 * work), and only when one was had are the switch and the selection saved.
 */
async function enable(): Promise<FreePartnerEnableResult> {
  const rt = runtime
  if (!rt || !rt.host.aiEnabled()) {
    return { ok: false, code: 'unavailable', status: statusNow() }
  }
  rt.enabling?.abort()
  const attempt = new AbortController()
  rt.enabling = attempt
  try {
    bindMobileAiRelay(rt.host.client)
    const result = await rt.free.enable(attempt.signal)
    if (!result.ok) return result
    // closed while the token was on its way: the person did not go through with it
    if (attempt.signal.aborted) {
      rt.free.disable()
      return { ok: false, code: 'network', status: rt.free.status() }
    }
    try {
      const snapshot = await save(rt, { freePartnerOn: true, selectedProvider: 'upstage-free' })
      rt.synced = {
        on: true,
        consent: JSON.stringify([storedOf(snapshot.freePartnerDataConsent) ?? null, true]),
      }
    } catch {
      // the switch could not be saved: it is not on, whatever the client thinks
      rt.free.disable()
      return { ok: false, code: 'unavailable', status: rt.free.status() }
    }
    return { ok: true, status: rt.free.status() }
  } finally {
    if (rt.enabling === attempt) rt.enabling = null
  }
}

/** The person turned it off: nothing more is sent; Rust moves the selection back to `auto` */
export async function disableMobileFreeSolar(): Promise<FreePartnerStatus> {
  const rt = runtime
  if (!rt) return FREE_PARTNER_OFF_STATUS
  rt.enabling?.abort()
  rt.enabling = null
  rt.free.disable()
  await save(rt, { freePartnerOn: false }).catch(() => undefined)
  return rt.free.status()
}

/** The person's own ticks: saved by Rust, followed by the client from the next request on */
async function setDataConsent(next: FreePartnerDataConsent): Promise<FreePartnerStatus> {
  const rt = runtime
  if (!rt) return FREE_PARTNER_OFF_STATUS
  const previous = storedOf(rt.host.settings().freePartnerDataConsent)
  const record = nextFreePartnerDataConsent(
    previous,
    freePartnerDataConsentOf(next),
    new Date().toISOString(),
  )
  const snapshot = await save(rt, { freePartnerDataConsent: wireOf(record) }).catch(() => null)
  if (!snapshot) return rt.free.status()
  const saved = storedOf(snapshot.freePartnerDataConsent)
  rt.synced = rt.synced
    ? { ...rt.synced, consent: JSON.stringify([saved ?? null, rt.host.aiEnabled()]) }
    : rt.synced
  rt.free.setDataConsent(freePartnerDataConsentInForce(saved), saved?.agreedAt)
  // from both ticked to not: tell the service once (kept and sent later if this fails)
  if (saved?.withdrawalPending && rt.host.aiEnabled()) {
    bindMobileAiRelay(rt.host.client)
    void rt.free.setWithdrawalPending(true)
  }
  return rt.free.status()
}

/**
 * What the shared Solar Free screens (`@genoffice/ui`'s `FreeSolarStartTerms`,
 * `FreeSolarConsent`, …) talk to on the phone, in place of PC's
 * `window.ieumFreeSolar`. Undefined before the AI state bound a client.
 * The person's own Upstage key is not offered here: on the phone it is a key
 * provider like the others (Settings → AI → keys).
 */
export function mobileFreeSolarBridge(): FreeSolarBridge | undefined {
  const rt = runtime
  if (!rt) return undefined
  return {
    async status(refresh) {
      const live = runtime
      if (!live) return FREE_PARTNER_OFF_STATUS
      if (refresh && live.free.isEnabled() && live.host.aiEnabled()) {
        bindMobileAiRelay(live.host.client)
        await live.free.refreshQuota().catch(() => undefined)
      }
      return live.free.status()
    },
    enable,
    onChanged(listener) {
      const live = runtime
      if (!live) return () => undefined
      live.listeners.add(listener)
      return () => {
        live.listeners.delete(listener)
      }
    },
    connectKey: async () => ({ ok: false, reason: 'network' }),
    disconnectKey: async () => undefined,
    openKeyPage: async () => undefined,
    openSettings: async () => {
      runtime?.host.openSettings?.()
    },
    setDataConsent,
    async openPage(page) {
      const live = runtime
      if (!live) return
      const url = page === 'privacy' ? UPSTAGE_PRIVACY_URL : UPSTAGE_TERMS_URL
      await openExternalUrl(live.host.client, url).catch(() => undefined)
    },
  }
}
