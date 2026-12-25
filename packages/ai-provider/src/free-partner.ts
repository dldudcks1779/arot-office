/**
 * Solar Free: the free Solar AI Upstage provides, with no sign-in and no key,
 * that the person turns on in Settings with one press. Browser-safe: the constants, the error table,
 * what the settings say and what crosses IPC. The install token, the requests
 * and the proof of work live in the main process (`./free-partner/`).
 *
 * - The service speaks OpenAI Chat Completions and authenticates with an
 *   install token (Bearer) the app asks for once per installation.
 * - It is used only while the person has turned it on (`freePartnerOn`), and
 *   only when it is the selected AI. `auto` never lands on it, and no other
 *   provider moves to it on its own.
 * - The token never reaches a renderer: the screens see whether the free AI is
 *   on, how many conversations are left today and why it stopped.
 *
 * The addresses and the model name are one constant each here.
 */
import type { AiSettings } from './types'

/** The name every screen shows, in every language: a proper name, never translated */
export const FREE_SOLAR_NAME = 'Solar Free'

/** The provider id; one constant so the name can change in one place */
export const FREE_PARTNER_ID = 'upstage-free' as const
export type FreePartnerProviderId = typeof FREE_PARTNER_ID

/** The desktop app's partner id: the last path segment of the base URLs */
export const FREE_PARTNER_PARTNER_ID = 'ieum-office'
/** The production base URL */
export const FREE_PARTNER_BASE_URL = `https://partner.api.upstage.ai/${FREE_PARTNER_PARTNER_ID}`
/** The test environment's base URL; its tokens do not work on production */
export const FREE_PARTNER_BETA_BASE_URL = `https://partner-api.ap-northeast-2.beta.devstage.ai/${FREE_PARTNER_PARTNER_ID}`
/**
 * Which service the app talks to: production. The one switch to flip back to
 * the test environment; a token is kept per base URL, so switching asks for a
 * new token on the next turn-on.
 */
export const FREE_PARTNER_USE_BETA = false
export const FREE_PARTNER_ACTIVE_BASE_URL = FREE_PARTNER_USE_BETA
  ? FREE_PARTNER_BETA_BASE_URL
  : FREE_PARTNER_BASE_URL
/**
 * The phone app has a partner id of its own, with its own limits: a phone moves
 * between networks all day. A token of one address does not work on the other.
 */
export const FREE_PARTNER_MOBILE_PARTNER_ID = 'ieum-office-mobile'
export const FREE_PARTNER_MOBILE_BASE_URL = `https://partner.api.upstage.ai/${FREE_PARTNER_MOBILE_PARTNER_ID}`
/** The model name the app sends; the service maps it to its real model */
export const FREE_PARTNER_MODEL_ID = 'solar-free'

/** Whether the person turned the free AI on (only the main process writes it) */
export function freePartnerOn(settings: Pick<AiSettings, 'freePartnerOn'> | null | undefined) {
  return settings?.freePartnerOn === true
}

// ── letting Upstage keep the requests (off unless the person ticks both boxes) ──

/**
 * The header a request carries when the person agreed to both: Upstage may
 * keep it to improve the service. Without both there is no header at all
 * (never a "deny" value).
 */
export const FREE_PARTNER_DATA_HEADER = 'X-Data-Collection'
export const FREE_PARTNER_DATA_HEADER_VALUE = 'allow'

/** Upstage's terms: pressing a start button accepts them; the use consent points at article 22 */
export const UPSTAGE_TERMS_URL = 'https://www.upstage.ai/terms-of-service'

/** Upstage's privacy policy, linked from the collection notice and the personal-information consent */
export const UPSTAGE_PRIVACY_URL = 'https://www.upstage.ai/privacy-policy'

/** The pages a screen may ask the main process to open in the system browser */
export type UpstagePage = 'terms' | 'privacy'

/**
 * The version of the notice and consent wording on screen (the server
 * integration document's version), saved with a tick so the settings file
 * says which wording was agreed to. The one place it is set: change it
 * whenever the `freeSolarNotice*` or `freeSolarData*` wording changes in
 * meaning, and every stored tick under another version reads as off until
 * the person ticks again (`freePartnerDataConsentInForce`).
 */
export const FREE_PARTNER_CONSENT_VERSION = '2026-12-11'

/** The two separate agreements, both optional; both must be ticked for the header */
export interface FreePartnerDataConsent {
  /** 2. collecting and using the personal information in conversations */
  personal: boolean
  /** 1. using the conversations (diagnosis, model evaluation, model training) */
  use: boolean
}

/**
 * As the settings file keeps it: the two boxes, when they last changed (`at`),
 * the wording version a box was last ticked under, when a box was last ticked
 * (`agreedAt`) and when one was last unticked (`withdrawnAt`), all ISO times,
 * and whether the service still has to be told of a withdrawal
 * (`withdrawalPending`). Written by the main process only; never sent anywhere.
 */
export interface StoredFreePartnerDataConsent extends FreePartnerDataConsent {
  at?: string | undefined
  version?: string | undefined
  agreedAt?: string | undefined
  withdrawnAt?: string | undefined
  withdrawalPending?: true | undefined
}

/**
 * The boxes as they count now: what was ticked under another wording version
 * (or none) is off, so no header is sent and the boxes show unticked until the
 * person ticks them again under the current wording.
 */
export function freePartnerDataConsentInForce(
  stored: StoredFreePartnerDataConsent | null | undefined,
): FreePartnerDataConsent {
  return stored?.version === FREE_PARTNER_CONSENT_VERSION
    ? freePartnerDataConsentOf(stored)
    : FREE_PARTNER_NO_DATA_CONSENT
}

/**
 * The record after the person set the boxes to `next` at `at`: a box going on
 * stamps the wording version and `agreedAt`, a box going off stamps
 * `withdrawnAt`; the other stamps are kept. Going from both ticked (requests
 * carried the header) to not both marks a withdrawal for the service
 * (`withdrawalPending`), kept until the main process clears it once told.
 */
export function nextFreePartnerDataConsent(
  previous: StoredFreePartnerDataConsent | null | undefined,
  next: FreePartnerDataConsent,
  at: string,
): StoredFreePartnerDataConsent {
  const before = freePartnerDataConsentInForce(previous)
  const after = freePartnerDataConsentOf(next)
  const ticked = (!before.personal && after.personal) || (!before.use && after.use)
  const unticked = (before.personal && !after.personal) || (before.use && !after.use)
  const withdrew = freePartnerDataAllowed(before) && !freePartnerDataAllowed(after)
  const version = ticked ? FREE_PARTNER_CONSENT_VERSION : previous?.version
  const agreedAt = ticked ? at : previous?.agreedAt
  const withdrawnAt = unticked ? at : previous?.withdrawnAt
  const pending = withdrew || previous?.withdrawalPending === true
  return {
    ...after,
    at,
    ...(version ? { version } : {}),
    ...(agreedAt ? { agreedAt } : {}),
    ...(withdrawnAt ? { withdrawnAt } : {}),
    ...(pending ? { withdrawalPending: true as const } : {}),
  }
}

export const FREE_PARTNER_NO_DATA_CONSENT: FreePartnerDataConsent = { personal: false, use: false }

/** The two boxes as stored; anything malformed or absent is both off */
export function freePartnerDataConsentOf(raw: unknown): FreePartnerDataConsent {
  const value = (raw ?? {}) as { personal?: unknown; use?: unknown }
  return { personal: value.personal === true, use: value.use === true }
}

/** Whether requests carry the header: both boxes ticked */
export function freePartnerDataAllowed(consent: FreePartnerDataConsent | null | undefined) {
  return consent?.personal === true && consent.use === true
}

// ── error codes ───────────────────────────────────────────

/**
 * Every `error.code` of the service's table. An upstream 4xx can carry a code
 * outside it; those read as `upstream_rejected`.
 */
export const FREE_PARTNER_ERROR_CODES = [
  'invalid_request',
  'model_not_found',
  'token_invalid',
  'token_revoked',
  'region_not_allowed',
  'network_not_eligible',
  'token_too_new',
  'token_shared',
  'partner_not_found',
  'not_found',
  'method_not_allowed',
  'request_too_large',
  'pow_required',
  'pow_invalid',
  'install_limit',
  'rate_limited',
  'daily_limit',
  'address_daily_limit',
  'capacity_exhausted',
  'budget_exhausted',
  'upstream_unavailable',
  'partner_disabled',
  'installs_paused',
  'store_unavailable',
] as const
export type FreePartnerErrorCode = (typeof FREE_PARTNER_ERROR_CODES)[number]

/**
 * What stops the free AI and is shown to the person. `upstream_rejected`: the
 * model service turned the request down (too long a conversation, an image);
 * `app_error`: a request this app built wrong (a bug, never the person's fault);
 * `token_revoked` also stands for a token that stopped working when no new
 * one could be had; `network`: the service could not be reached; `off_topic`:
 * the service answered with its fixed "documents only" sentence.
 */
export type FreePartnerStopCode =
  | 'daily_limit'
  | 'address_daily_limit'
  | 'budget_exhausted'
  | 'token_shared'
  | 'token_too_new'
  | 'token_revoked'
  | 'region_not_allowed'
  | 'network_not_eligible'
  | 'install_limit'
  | 'partner_disabled'
  | 'installs_paused'
  | 'request_too_large'
  | 'upstream_rejected'
  | 'app_error'
  | 'unavailable'
  | 'network'
  | 'off_topic'

export const FREE_PARTNER_STOP_CODES: readonly FreePartnerStopCode[] = [
  'daily_limit',
  'address_daily_limit',
  'budget_exhausted',
  'token_shared',
  'token_too_new',
  'token_revoked',
  'region_not_allowed',
  'network_not_eligible',
  'install_limit',
  'partner_disabled',
  'installs_paused',
  'request_too_large',
  'upstream_rejected',
  'app_error',
  'unavailable',
  'network',
  'off_topic',
]

export function isFreePartnerStopCode(value: unknown): value is FreePartnerStopCode {
  return (FREE_PARTNER_STOP_CODES as readonly unknown[]).includes(value)
}

/**
 * What the app does with one answer code (the service's table):
 * - `wait`: send again after Retry-After (per-minute limits, a busy service);
 * - `backoff`: send again after a growing pause (the model service failed);
 * - `reissue`: drop the token, get one new token, send once more;
 * - `pow`: solve the proof of work and ask for a token again;
 * - `stop`: never send again for this; `until` says how long nothing is sent.
 */
export type FreePartnerAction =
  | { kind: 'wait' }
  | { kind: 'backoff' }
  | { kind: 'reissue' }
  | { kind: 'pow' }
  | { kind: 'stop'; stop: FreePartnerStopCode; until: 'retry-after' | 'none' }

export function freePartnerActionOf(status: number, code: string | undefined): FreePartnerAction {
  switch (code) {
    case 'rate_limited':
    case 'capacity_exhausted':
    case 'store_unavailable':
      return { kind: 'wait' }
    case 'upstream_unavailable':
      return { kind: 'backoff' }
    case 'token_invalid':
    case 'token_revoked':
      return { kind: 'reissue' }
    case 'pow_required':
    case 'pow_invalid':
      return { kind: 'pow' }
    // until midnight KST (or the first of next month): nothing is sent before then
    case 'daily_limit':
    case 'address_daily_limit':
    case 'budget_exhausted':
    case 'install_limit':
      return { kind: 'stop', stop: code, until: 'retry-after' }
    case 'token_shared':
    case 'token_too_new':
    case 'region_not_allowed':
    case 'network_not_eligible':
    case 'partner_disabled':
    case 'installs_paused':
    case 'request_too_large':
      return { kind: 'stop', stop: code, until: 'none' }
    case 'invalid_request':
    case 'model_not_found':
    case 'partner_not_found':
    case 'not_found':
    case 'method_not_allowed':
      return { kind: 'stop', stop: 'app_error', until: 'none' }
  }
  // an answer with no code of the table: the model service's own 4xx, or a broken answer
  if (status >= 400 && status < 500)
    return { kind: 'stop', stop: 'upstream_rejected', until: 'none' }
  return { kind: 'stop', stop: 'unavailable', until: 'none' }
}

/**
 * Codes `aiFetch` never resends on its own, even when Retry-After is a few
 * seconds before midnight: the answer stays the same today (or this month), or
 * on this network (`FREE_PARTNER_NETWORK_CODES`).
 */
export const FREE_PARTNER_NO_RESEND_CODES: ReadonlySet<string> = new Set([
  'daily_limit',
  'address_daily_limit',
  'budget_exhausted',
  'install_limit',
  'token_shared',
  'token_too_new',
  'partner_disabled',
  'installs_paused',
])

/**
 * Stops that are about the network the request came from, not about the day: the
 * same token works at once on another network, or back on one it was used on
 * today. They hold the free AI only for a short pause (`client.ts`).
 */
export const FREE_PARTNER_NETWORK_CODES: ReadonlySet<FreePartnerStopCode> = new Set([
  'token_shared',
  'address_daily_limit',
] as const)

/** `error.code` of a service error body (`{"error": {"code": …}}`), if it has one */
export function freePartnerErrorCodeOf(body: string): string | undefined {
  try {
    const parsed = JSON.parse(body) as { error?: { code?: unknown } }
    const code = parsed?.error?.code
    return typeof code === 'string' && /^[a-z_]{1,64}$/.test(code) ? code : undefined
  } catch {
    return undefined
  }
}

// ── quota ─────────────────────────────────────────────────

/** Today's free conversations, from the `x-quota-*` headers or `GET /v1/quota` */
export interface FreePartnerQuota {
  limit: number
  remaining: number
  /** epoch milliseconds: the next reset (midnight KST) */
  resetsAt: number
}

const count = (value: unknown): number | undefined => {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined
}

/** The quota the `x-quota-*` headers of a chat answer carry; null when any is missing */
export function freePartnerQuotaFromHeaders(headers: Headers): FreePartnerQuota | null {
  const limit = count(headers.get('x-quota-limit'))
  const remaining = count(headers.get('x-quota-remaining'))
  const reset = count(headers.get('x-quota-reset'))
  if (limit === undefined || remaining === undefined || reset === undefined) return null
  return { limit, remaining, resetsAt: reset * 1000 }
}

/** The quota of a `GET /v1/quota` body (`resets_at` in Unix seconds) */
export function freePartnerQuotaFromBody(body: unknown): FreePartnerQuota | null {
  const value = (body ?? {}) as { limit?: unknown; remaining?: unknown; resets_at?: unknown }
  const limit = count(value.limit)
  const remaining = count(value.remaining)
  const reset = count(value.resets_at)
  if (limit === undefined || remaining === undefined || reset === undefined) return null
  return { limit, remaining, resetsAt: reset * 1000 }
}

// ── the fixed answer to requests that are not document work ──

/**
 * The service has the model answer a request that is not this app's document
 * work with one fixed sentence in Korean and English (HTTP 200, counted). The
 * model may also write a paragraph of its own first and add the sentence after
 * it. The app never shows the sentence: it takes it out and shows its own
 * notice in the screen's language. Either half counts.
 */
const OFF_TOPIC_HALVES: readonly string[] = [
  '이 서비스는 이음오피스 문서 작업에만 쓸 수 있습니다',
  'This service works only for IeumOffice documents',
]
const LONGEST_HALF = Math.max(...OFF_TOPIC_HALVES.map((half) => half.length))
/** a JSON answer longer than this is not the `{"error": …}` form */
const OFF_TOPIC_JSON_MAX = 400

/** the end of a half: its period and the spaces after it */
const AFTER_HALF = /^[.。]?[ \t]*/

/** `{"error": "<a half>"}`: the form a request that asked for JSON gets */
function isOffTopicJson(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed.startsWith('{') || trimmed.length > OFF_TOPIC_JSON_MAX) return false
  try {
    const parsed = JSON.parse(trimmed) as { error?: unknown }
    return (
      typeof parsed.error === 'string' &&
      OFF_TOPIC_HALVES.some((half) => (parsed.error as string).includes(half))
    )
  } catch {
    return false
  }
}

/** The first half in `text` at or after nothing: its place and length, or null */
function firstHalf(text: string): { at: number; length: number } | null {
  let first: { at: number; length: number } | null = null
  for (const half of OFF_TOPIC_HALVES) {
    const at = text.indexOf(half)
    if (at >= 0 && (!first || at < first.at)) first = { at, length: half.length }
  }
  return first
}

/** `text` with the fixed sentence taken out, and whether it was there */
export function withoutFreePartnerOffTopic(text: string): { text: string; found: boolean } {
  if (isOffTopicJson(text)) return { text: '', found: true }
  let rest = text
  let out = ''
  let found = false
  for (let hit = firstHalf(rest); hit; hit = firstHalf(rest)) {
    found = true
    out += rest.slice(0, hit.at)
    rest = rest.slice(hit.at + hit.length).replace(AFTER_HALF, '')
  }
  out += rest
  return found ? { text: out.trimEnd(), found } : { text, found }
}

/** Whether an answer carries the fixed sentence (or either half of it) anywhere */
export function isFreePartnerOffTopicAnswer(text: string): boolean {
  return withoutFreePartnerOffTopic(text).found
}

export interface FreePartnerOffTopicFilter {
  /** a piece of streamed text: what cannot be part of the sentence goes on at once */
  push(text: string): void
  /** the stream ended: what was held back goes on, unless it was the sentence */
  end(): void
  /** the sentence (or a half of it) was in the answer */
  readonly found: boolean
}

/**
 * Streams text on while keeping the fixed sentence off the screen, even for a
 * moment: text that could still be the start of a half is held until the next
 * piece tells, a half is dropped with its period, and an answer that opens
 * with `{` is held whole (up to 400 characters) in case it is the JSON form.
 */
export function createFreePartnerOffTopicFilter(
  emit: (text: string) => void,
): FreePartnerOffTopicFilter {
  let pending = ''
  let started = false
  let found = false
  let afterHalf = false
  /** the answer opened with `{`: held whole while it may be the JSON form */
  let json: boolean | undefined

  const send = (text: string) => {
    if (!text) return
    if (text.trim()) started = true
    emit(text)
  }

  const flow = (final: boolean) => {
    for (;;) {
      if (afterHalf) {
        const tail = AFTER_HALF.exec(pending)?.[0] ?? ''
        pending = pending.slice(tail.length)
        // the period may still be on its way
        if (!pending && !final) return
        afterHalf = false
      }
      const hit = firstHalf(pending)
      if (!hit) break
      found = true
      // the line breaks before the sentence would only leave a gap
      send(pending.slice(0, hit.at).replace(/\s+$/, ''))
      pending = pending.slice(hit.at + hit.length)
      afterHalf = true
    }
    if (final) {
      send(found && !pending.trim() ? '' : pending)
      pending = ''
      return
    }
    // hold back the longest end that could still grow into a half
    let hold = 0
    for (let k = Math.min(pending.length, LONGEST_HALF - 1); k > 0; k--) {
      const end = pending.slice(-k)
      if (OFF_TOPIC_HALVES.some((half) => half.startsWith(end))) {
        hold = k
        break
      }
    }
    // spaces at the end wait for what follows them, so a dropped half leaves no gap
    let cut = pending.length - hold
    while (cut > 0 && /\s/.test(pending[cut - 1]!)) cut--
    send(pending.slice(0, cut))
    pending = pending.slice(cut)
  }

  return {
    push(text) {
      pending += text
      if (json === undefined && !started) {
        const start = pending.trimStart()
        if (start) json = start.startsWith('{')
      }
      if (json) {
        if (pending.trim().length <= OFF_TOPIC_JSON_MAX) return
        json = false
      }
      flow(false)
    },
    end() {
      if (json) {
        json = false
        if (isOffTopicJson(pending)) {
          found = true
          pending = ''
          return
        }
      }
      flow(true)
    },
    get found() {
      return found
    },
  }
}

// ── IPC ───────────────────────────────────────────────────

/** IPC channels of the free AI; the Word main process registers them */
export const FREE_PARTNER_IPC_CHANNELS = {
  /** turn it on: get the install token if there is none, then save the switch */
  enable: 'ai:free-partner-enable',
  /** turn it off: the switch is saved off, the token stays for the next time */
  disable: 'ai:free-partner-disable',
  /** where it stands now; `{ refresh: true }` asks the service for the quota (Settings opened) */
  status: 'ai:free-partner-status',
  /** pushed whenever the state changes (a chat answer's quota, a stop) */
  changed: 'ai:free-partner-changed',
  /**
   * `{ apiKey }`: the person's own Upstage key, checked (no model is called)
   * and saved as the Upstage key provider's, which becomes the AI in use
   */
  keyConnect: 'ai:upstage-key-connect',
  /** forget the Upstage key; a selection of it goes back to Solar Free */
  keyDisconnect: 'ai:upstage-key-disconnect',
  /** open Upstage's page where a key is made, in the system browser */
  keyPage: 'ai:upstage-key-page',
  /** open Settings on the AI section */
  openSettings: 'ai:open-model-settings',
  /** `{ personal, use }`: the two consent boxes, saved and used from the next request on */
  dataConsent: 'ai:free-partner-data-consent',
  /** `{ page }`: open Upstage's terms or privacy policy (`UpstagePage`), in the system browser */
  termsPage: 'ai:upstage-terms-page',
} as const

/** Where Upstage's API keys are made; opened in the system browser */
export const UPSTAGE_KEY_PAGE = 'https://console.upstage.ai/api-keys'

/** How checking a pasted Upstage key went: `invalid` is a key Upstage refused */
export type UpstageKeyResult = { ok: true } | { ok: false; reason: 'invalid' | 'network' }

export function upstageKeyResultOf(raw: unknown): UpstageKeyResult {
  const value = (raw ?? {}) as { ok?: unknown; reason?: unknown }
  if (value.ok === true) return { ok: true }
  return { ok: false, reason: value.reason === 'invalid' ? 'invalid' : 'network' }
}

/**
 * Settings with the person's own Upstage key saved as the Upstage key
 * provider's and that provider in use. It bills the person's Upstage account,
 * so only their own press (pasting the key and pressing connect) gets here.
 */
export function withUpstageKey(settings: AiSettings, apiKey: string, defaultModel: string) {
  const current = settings.providers.upstage
  return {
    ...settings,
    provider: 'upstage' as const,
    providers: {
      ...settings.providers,
      upstage: { ...current, apiKey, model: current?.model?.trim() || defaultModel },
    },
  }
}

/** Settings without the Upstage key; a selection of it goes back to Solar Free (or auto when that is off) */
export function withoutUpstageKey(settings: AiSettings): AiSettings {
  return {
    ...settings,
    provider:
      settings.provider === 'upstage'
        ? settings.freePartnerOn === true
          ? FREE_PARTNER_ID
          : 'auto'
        : settings.provider,
    providers: { ...settings.providers, upstage: { ...settings.providers.upstage, apiKey: '' } },
  }
}

/**
 * What every window's preload exposes as `window.ieumFreeSolar`: where Solar
 * Free stands (no token ever) and the person's own Upstage key as the way on
 * once today's free requests are used up. Absent in a host without it.
 */
export interface FreeSolarBridge {
  status(refresh?: boolean): Promise<FreePartnerStatus>
  /** turn it on: the person's press, never before (the token is asked for then) */
  enable(): Promise<FreePartnerEnableResult>
  onChanged(listener: (status: FreePartnerStatus) => void): () => void
  connectKey(apiKey: string): Promise<UpstageKeyResult>
  disconnectKey(): Promise<void>
  openKeyPage(): Promise<void>
  openSettings(): Promise<void>
  /**
   * The two optional consent boxes, saved by the main process at once (from a
   * start screen as from Settings); answers the status with them
   */
  setDataConsent(consent: FreePartnerDataConsent): Promise<FreePartnerStatus>
  /** Upstage's terms or privacy policy, in the system browser */
  openPage(page: UpstagePage): Promise<void>
}

export const FREE_SOLAR_BRIDGE_KEY = 'ieumFreeSolar'

type RawBridge = {
  [K in keyof FreeSolarBridge]: (...args: never[]) => unknown
}

/**
 * The window's Solar Free bridge, when its preload installed one. The preload
 * passes answers on as they came; every one is read again here.
 */
export function freeSolarBridge(): FreeSolarBridge | undefined {
  const holder = globalThis as unknown as Record<string, Partial<RawBridge> | undefined>
  const raw = holder[FREE_SOLAR_BRIDGE_KEY]
  if (!raw || typeof raw.status !== 'function') return undefined
  const call = async (name: keyof FreeSolarBridge, ...args: unknown[]): Promise<unknown> => {
    const fn = raw[name] as ((...a: unknown[]) => unknown) | undefined
    return typeof fn === 'function' ? fn(...args) : null
  }
  return {
    status: async (refresh) => freePartnerStatusOf(await call('status', refresh).catch(() => null)),
    onChanged(listener) {
      const fn = raw.onChanged as ((l: (s: unknown) => void) => unknown) | undefined
      const off = typeof fn === 'function' ? fn((s) => listener(freePartnerStatusOf(s))) : null
      return typeof off === 'function' ? (off as () => void) : () => undefined
    },
    enable: async () => freePartnerEnableResultOf(await call('enable').catch(() => null)),
    connectKey: async (apiKey) =>
      upstageKeyResultOf(await call('connectKey', apiKey).catch(() => null)),
    disconnectKey: async () => {
      await call('disconnectKey').catch(() => undefined)
    },
    openKeyPage: async () => {
      await call('openKeyPage').catch(() => undefined)
    },
    openSettings: async () => {
      await call('openSettings').catch(() => undefined)
    },
    setDataConsent: async (consent) =>
      freePartnerStatusOf(
        await call('setDataConsent', freePartnerDataConsentOf(consent)).catch(() => null),
      ),
    openPage: async (page) => {
      await call('openPage', page === 'privacy' ? 'privacy' : 'terms').catch(() => undefined)
    },
  }
}

/** What the screens know about the free AI; no token ever */
export interface FreePartnerStatus {
  on: boolean
  /** a token is stored; false before the first turn-on or after the service dropped it */
  ready: boolean
  /** turning on is under way (the token request, the proof of work) */
  busy: boolean
  quota?: FreePartnerQuota | undefined
  /** why it cannot be used now, and until when (epoch ms) when that is known */
  stopped?: { code: FreePartnerStopCode; until?: number | undefined } | undefined
  /** a policy of this PC keeps it from starting (AI features off); nothing may offer it */
  policyOff?: true | undefined
  /** the two consent boxes, when either is ticked; absent = both off */
  dataConsent?: FreePartnerDataConsent | undefined
  /** when the boxes were last ticked (ISO time), while both are; for "agreed on <date>" */
  dataConsentAgreedAt?: string | undefined
}

export const FREE_PARTNER_OFF_STATUS: FreePartnerStatus = { on: false, ready: false, busy: false }

export type FreePartnerEnableResult =
  | { ok: true; status: FreePartnerStatus }
  | { ok: false; code: FreePartnerStopCode; status: FreePartnerStatus }

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function quotaOf(raw: unknown): FreePartnerQuota | undefined {
  if (!isRecord(raw)) return undefined
  const limit = count(raw.limit)
  const remaining = count(raw.remaining)
  const resetsAt = count(raw.resetsAt)
  return limit !== undefined && remaining !== undefined && resetsAt !== undefined
    ? { limit, remaining, resetsAt }
    : undefined
}

/** A status as a renderer reads it: anything malformed is "off" */
export function freePartnerStatusOf(raw: unknown): FreePartnerStatus {
  if (!isRecord(raw)) return FREE_PARTNER_OFF_STATUS
  const quota = quotaOf(raw.quota)
  const stoppedRaw = isRecord(raw.stopped) ? raw.stopped : undefined
  const until = stoppedRaw ? count(stoppedRaw.until) : undefined
  const stopped =
    stoppedRaw && isFreePartnerStopCode(stoppedRaw.code)
      ? { code: stoppedRaw.code, ...(until !== undefined ? { until } : {}) }
      : undefined
  const consent = freePartnerDataConsentOf(raw.dataConsent)
  const agreedAt =
    freePartnerDataAllowed(consent) &&
    typeof raw.dataConsentAgreedAt === 'string' &&
    raw.dataConsentAgreedAt.length <= 40
      ? raw.dataConsentAgreedAt
      : undefined
  return {
    on: raw.on === true,
    ready: raw.ready === true,
    busy: raw.busy === true,
    ...(raw.policyOff === true ? { policyOff: true as const } : {}),
    ...(consent.personal || consent.use ? { dataConsent: consent } : {}),
    ...(agreedAt ? { dataConsentAgreedAt: agreedAt } : {}),
    ...(quota ? { quota } : {}),
    ...(stopped ? { stopped } : {}),
  }
}

/** An enable answer as a renderer reads it */
export function freePartnerEnableResultOf(raw: unknown): FreePartnerEnableResult {
  const value = isRecord(raw) ? raw : {}
  const status = freePartnerStatusOf(value.status)
  if (value.ok === true) return { ok: true, status }
  return { ok: false, code: isFreePartnerStopCode(value.code) ? value.code : 'network', status }
}
