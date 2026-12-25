/**
 * The free AI's client in the main process: the install token, the proof of
 * work, the chat requests' answers and today's quota. One per process
 * (`setFreePartnerClient`); the Word main process makes it on the data folder.
 *
 * Rules it keeps (the service's API rules):
 * - Nothing is sent while the person has not turned it on (`setEnabled`).
 * - One token per installation, asked for when the person turns it on. It is
 *   asked for again only on `token_invalid`/`token_revoked`, once in a row: a
 *   new token that fails the same way is not followed by another request.
 * - `daily_limit`, `budget_exhausted` and `install_limit` hold the free AI (or
 *   new tokens) until their reset; no request goes out before then.
 *   `partner_disabled` holds it until the app starts again.
 * - `token_shared` and `address_daily_limit` are about the network, not the day:
 *   the same token works on another network. They hold it for a short pause
 *   (`NETWORK_PAUSE_MS`), or until the host says the network changed
 *   (`networkChanged`); after that the person's next request tries once more
 *   with the same token. No new token is asked for.
 * - Per-minute limits and a busy service are waited out by `aiFetch` on the
 *   chat schedule (Retry-After first); a failing model service is tried twice
 *   more after a growing pause.
 * - The token is never logged, never put in an error message and never
 *   handed to a renderer: `status()` has no token.
 * - A request that carries the token carries `X-Data-Collection: allow` only
 *   while the person has ticked both consent boxes (`setDataConsent`), read
 *   at the moment it is sent; otherwise no such header at all.
 */
import { aiFetch, type AiFetchWatch } from '../fetch'
import {
  FREE_PARTNER_ACTIVE_BASE_URL,
  FREE_PARTNER_DATA_HEADER,
  FREE_PARTNER_DATA_HEADER_VALUE,
  FREE_PARTNER_NETWORK_CODES,
  FREE_PARTNER_NO_DATA_CONSENT,
  freePartnerActionOf,
  freePartnerDataAllowed,
  freePartnerErrorCodeOf,
  freePartnerQuotaFromBody,
  freePartnerQuotaFromHeaders,
  type FreePartnerDataConsent,
  type FreePartnerEnableResult,
  type FreePartnerQuota,
  type FreePartnerStatus,
  type FreePartnerStopCode,
} from '../free-partner'
import { AiRunError } from '../run-error'
import { solvePowOffThread } from './pow'
import { PowExpiredError, powChallengeOf, type PowChallenge } from './pow-challenge'
import { isFreePartnerToken, type FreePartnerTokenStore } from './token'

type FetchLike = (url: string, init: RequestInit, watch?: AiFetchWatch) => Promise<Response>

export interface FreePartnerClientDeps {
  store: FreePartnerTokenStore
  /** the service's base URL (`…/<partner id>`); `FREE_PARTNER_ACTIVE_BASE_URL` when absent */
  baseUrl?: string | undefined
  /** every request goes through it; `aiFetch` when absent */
  fetch?: FetchLike | undefined
  /** the proof of work; a worker thread when absent */
  solvePow?: ((c: PowChallenge, signal?: AbortSignal) => Promise<string>) | undefined
  now?: (() => number) | undefined
  /** the pause before trying a failed model service again; false when cancelled */
  sleep?: ((ms: number, signal?: AbortSignal) => Promise<boolean>) | undefined
  /** told after every change of `status()` */
  onChange?: ((status: FreePartnerStatus) => void) | undefined
  /**
   * A pending withdrawal is settled: the service took it (204), it can never
   * take it (400), or there is no token to send it with. The caller forgets it.
   */
  onWithdrawalSettled?: (() => void) | undefined
}

/** proof-of-work rounds after the first request (the API allows 3) */
const MAX_POW_ROUNDS = 3
/** pauses before sending again after `upstream_unavailable` (the API: at most 2 more) */
const UPSTREAM_BACKOFF_MS: readonly number[] = [1000, 2000]
const REQUEST_TIMEOUT_MS = 30_000
/**
 * After a refusal that is about the network, requests that follow right behind
 * it (a queued message, the next page of a deck) would only hear the same.
 */
export const NETWORK_PAUSE_MS = 60_000
/** the longest token request: three proofs of work on a slow PC */
const INSTALL_TIMEOUT_MS = 5 * 60_000
const DAY_MS = 24 * 60 * 60 * 1000

/** midnight in Korea after `now` (UTC 15:00), when the daily counts reset */
export function nextKstMidnight(now: number): number {
  const offset = 9 * 60 * 60 * 1000
  return Math.floor((now + offset) / DAY_MS) * DAY_MS + DAY_MS - offset
}

/** the first day of next month, UTC, when the monthly budget resets */
export function nextUtcMonth(now: number): number {
  const d = new Date(now)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)
}

function retryAfterAt(response: Response, now: number): number | undefined {
  const raw = response.headers.get('retry-after')
  if (!raw) return undefined
  const seconds = Number(raw)
  return Number.isFinite(seconds) && seconds >= 0 ? now + seconds * 1000 : undefined
}

const defaultSleep = (ms: number, signal?: AbortSignal): Promise<boolean> =>
  new Promise((resolve) => {
    if (signal?.aborted) return resolve(false)
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve(true)
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      resolve(false)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })

/** English fallback text of a stop; the screens word it from `freeCode` */
const STOP_MESSAGES: Record<FreePartnerStopCode, string> = {
  daily_limit: "Today's free conversations are used up.",
  address_daily_limit: "This network's free use for today is used up.",
  budget_exhausted: "This month's free AI allowance is used up.",
  token_shared: 'The free AI was used from too many networks today to work on this one.',
  token_too_new: 'The free AI is limited for a while. Try again later.',
  token_revoked: 'Free use was withdrawn and could not be started again.',
  region_not_allowed: 'The free AI cannot be started from this country right now.',
  network_not_eligible: 'The free AI cannot be used on this network.',
  install_limit: 'Too many installations started the free AI on this network today.',
  partner_disabled: 'The free AI is paused.',
  installs_paused: 'The free AI cannot be started right now.',
  request_too_large: 'The conversation is too long for the free AI.',
  upstream_rejected: 'The free AI could not take this request.',
  app_error: 'The free AI request could not be processed.',
  unavailable: 'The free AI is temporarily unavailable.',
  network: 'The free AI could not be reached.',
  off_topic: 'The free AI works only for document work in this app.',
}

/**
 * One log line for a chat request the service refused for good: the status,
 * its code and the service's own short English reason (`error.message`, cut
 * short). The screens show only the code's sentence, so without this line a
 * report of "the request could not be processed" cannot be traced. Never the
 * token, the request or anything else of the answer.
 */
function logRefusal(status: number, code: string | undefined, body: string): void {
  let reason = ''
  try {
    const message = (JSON.parse(body) as { error?: { message?: unknown } })?.error?.message
    if (typeof message === 'string') reason = message.replace(/\s+/g, ' ').trim().slice(0, 160)
  } catch {
    // not JSON: the status says enough
  }
  console.warn(
    `[free-ai] chat refused status=${status} code=${code ?? 'none'}${reason ? ` reason="${reason}"` : ''}`,
  )
}

export function freePartnerStop(code: FreePartnerStopCode, until?: number): AiRunError {
  return new AiRunError('free-ai', STOP_MESSAGES[code], {
    freeCode: code,
    ...(until !== undefined ? { resetsAt: until } : {}),
  })
}

/**
 * A busy answer that outlasted the waits, or a model service that kept
 * failing: the apps word it as "busy, try again shortly" (`overloaded`).
 */
function busyError(status: number): Error {
  return new Error(`HTTP ${status === 429 ? 429 : 503}: the free AI is busy`)
}

export class FreePartnerClient {
  readonly baseUrl: string
  private readonly deps: FreePartnerClientDeps
  private enabled = false
  private busy = false
  private hasToken = false
  private quota: FreePartnerQuota | undefined
  /** holds every chat until `until` (or the app's next start when absent) */
  private chatHold: { code: FreePartnerStopCode; until?: number } | undefined
  /** holds token requests until `until` */
  private installHold: { code: FreePartnerStopCode; until?: number } | undefined
  /** a new token was had and no request has worked with it yet */
  private reissuedSinceSuccess = false
  private installing: Promise<string> | null = null
  /** the two consent boxes as the settings file has them; both off until told */
  private dataConsent: FreePartnerDataConsent = FREE_PARTNER_NO_DATA_CONSENT
  /** when both were last ticked, for the screens */
  private dataConsentAgreedAt: string | undefined
  /** the person withdrew consent and the service has not taken the notice yet */
  private withdrawalPending = false
  private withdrawing: Promise<void> | null = null

  constructor(deps: FreePartnerClientDeps) {
    this.deps = deps
    this.baseUrl = (deps.baseUrl ?? FREE_PARTNER_ACTIVE_BASE_URL).replace(/\/+$/, '')
  }

  private now(): number {
    return (this.deps.now ?? Date.now)()
  }

  private fetch(url: string, init: RequestInit, watch?: AiFetchWatch): Promise<Response> {
    return (this.deps.fetch ?? aiFetch)(url, init, watch)
  }

  private changed(): void {
    this.deps.onChange?.(this.status())
  }

  /** a hold whose time has passed is gone */
  private activeHold(
    hold: { code: FreePartnerStopCode; until?: number } | undefined,
  ): { code: FreePartnerStopCode; until?: number } | undefined {
    if (!hold) return undefined
    if (hold.until !== undefined && hold.until <= this.now()) return undefined
    return hold
  }

  /** where the free AI stands, for the screens: never the token */
  status(): FreePartnerStatus {
    const hold = this.activeHold(this.chatHold) ?? this.activeHold(this.installHold)
    const quota = this.quota && this.quota.resetsAt > this.now() ? this.quota : undefined
    const consent = this.dataConsent
    return {
      on: this.enabled,
      ready: this.hasToken,
      busy: this.busy,
      ...(consent.personal || consent.use ? { dataConsent: { ...consent } } : {}),
      ...(freePartnerDataAllowed(consent) && this.dataConsentAgreedAt
        ? { dataConsentAgreedAt: this.dataConsentAgreedAt }
        : {}),
      ...(quota ? { quota } : {}),
      ...(hold
        ? {
            stopped: {
              code: hold.code,
              ...(this.toldUntil(hold) !== undefined ? { until: this.toldUntil(hold) } : {}),
            },
          }
        : {}),
    }
  }

  isEnabled(): boolean {
    return this.enabled
  }

  /**
   * The two consent boxes as saved. Takes effect from the next request sent:
   * a box unticked mid-conversation drops the header from the very next one.
   */
  setDataConsent(consent: FreePartnerDataConsent, agreedAt?: string): void {
    this.dataConsent = { personal: consent.personal === true, use: consent.use === true }
    this.dataConsentAgreedAt = agreedAt
    this.changed()
  }

  // ── the withdrawal notice ──

  /**
   * Whether the service still has to hear that consent was withdrawn (the
   * settings file's `withdrawalPending`). When set, it is sent now; a failed
   * send is tried again before the next request to the service.
   */
  setWithdrawalPending(pending: boolean): Promise<void> {
    this.withdrawalPending = pending
    return pending ? this.flushWithdrawal() : Promise.resolve()
  }

  /** Send a pending withdrawal notice; one at a time, and nothing when none is pending */
  flushWithdrawal(): Promise<void> {
    if (!this.withdrawalPending) return Promise.resolve()
    this.withdrawing ??= this.sendWithdrawal().finally(() => {
      this.withdrawing = null
    })
    return this.withdrawing
  }

  private settleWithdrawal(): void {
    this.withdrawalPending = false
    this.deps.onWithdrawalSettled?.()
  }

  /**
   * `POST /v1/data-collection/withdrawals` with the token and no body. 204
   * settles it, and so does 400 (the service takes no withdrawals) and having
   * no token at all (nothing was ever sent under this install). A network
   * error, a 5xx or any other answer keeps it for the next try. A token the
   * service no longer knows (`token_invalid`) is replaced once in a row, as
   * for chat, and the notice sent again with the new one.
   */
  private async sendWithdrawal(): Promise<void> {
    let token = await this.deps.store.read(this.baseUrl)
    if (!token) {
      this.settleWithdrawal()
      return
    }
    for (let reissued = false; ;) {
      let response: Response
      try {
        response = await this.fetch(
          `${this.baseUrl}/v1/data-collection/withdrawals`,
          withBearer(
            { method: 'POST', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
            token,
            false,
          ),
        )
      } catch {
        return
      }
      if (response.ok) {
        this.reissuedSinceSuccess = false
        this.settleWithdrawal()
        return
      }
      const text = await response.text().catch(() => '')
      if (response.status === 400) {
        this.settleWithdrawal()
        return
      }
      const code = freePartnerErrorCodeOf(text)
      if (response.status !== 401 || code !== 'token_invalid') return
      if (reissued || this.reissuedSinceSuccess) {
        await this.dropToken()
        return
      }
      reissued = true
      this.reissuedSinceSuccess = true
      await this.dropToken()
      try {
        token = await this.install()
      } catch {
        return
      }
    }
  }

  /**
   * A chat request's headers with the token, and the consent header only when
   * both boxes are ticked. Only chat requests carry it: the quota check never does.
   */
  private authorized(init: RequestInit, token: string): RequestInit {
    return withBearer(init, token, freePartnerDataAllowed(this.dataConsent))
  }

  /**
   * The switch as the settings file has it. Turning it on here asks for
   * nothing: the token request happens in `enable`, on the person's press.
   */
  async setEnabled(on: boolean): Promise<void> {
    this.enabled = on
    if (on) this.hasToken = (await this.deps.store.read(this.baseUrl)) !== null
    this.changed()
  }

  /**
   * The person pressed "turn on": get a token if there is none (the token
   * request and its proof of work), then the quota. The switch is saved by the
   * caller only when this succeeds.
   */
  async enable(signal?: AbortSignal): Promise<FreePartnerEnableResult> {
    this.busy = true
    // a press is the person's own retry after the token was withdrawn
    if (this.chatHold?.code === 'token_revoked') this.chatHold = undefined
    this.reissuedSinceSuccess = false
    this.changed()
    let failure: FreePartnerStopCode | undefined
    try {
      const stored = await this.deps.store.read(this.baseUrl)
      if (!stored) await this.install(signal)
      this.hasToken = true
      this.enabled = true
      await this.refreshQuota(signal).catch(() => undefined)
    } catch (error) {
      failure = error instanceof AiRunError && error.freeCode ? error.freeCode : 'network'
    }
    // the press is over before anyone hears about it: the answer and the broadcast say not busy
    this.busy = false
    this.changed()
    const status = this.status()
    return failure ? { ok: false, code: failure, status } : { ok: true, status }
  }

  /** The person turned it off: nothing more is sent. The token stays for the next time. */
  disable(): void {
    this.enabled = false
    this.changed()
  }

  // ── the token ──

  /** a token request (with proofs of work when asked), stored on success; one at a time */
  private install(signal?: AbortSignal): Promise<string> {
    this.installing ??= this.requestToken(signal).finally(() => {
      this.installing = null
    })
    return this.installing
  }

  private async requestToken(outer?: AbortSignal): Promise<string> {
    const hold = this.activeHold(this.installHold)
    if (hold) throw freePartnerStop(hold.code, hold.until)
    const timeout = AbortSignal.timeout(INSTALL_TIMEOUT_MS)
    const signal = outer ? AbortSignal.any([outer, timeout]) : timeout
    let body: Record<string, unknown> = {}
    for (let round = 0; round <= MAX_POW_ROUNDS; round++) {
      let response: Response
      try {
        response = await this.fetch(`${this.baseUrl}/v1/installs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
        })
      } catch (error) {
        if (outer?.aborted) throw error
        throw freePartnerStop('network')
      }
      const text = await response.text().catch(() => '')
      if (response.ok) {
        let token: unknown
        try {
          token = (JSON.parse(text) as { token?: unknown }).token
        } catch {
          token = undefined
        }
        if (!isFreePartnerToken(token)) throw freePartnerStop('unavailable')
        await this.deps.store.write(this.baseUrl, token)
        this.hasToken = true
        this.installHold = undefined
        return token
      }
      const code = freePartnerErrorCodeOf(text)
      const action = freePartnerActionOf(response.status, code)
      if (action.kind === 'pow') {
        if (round === MAX_POW_ROUNDS) break
        let parsed: unknown
        try {
          parsed = JSON.parse(text)
        } catch {
          parsed = null
        }
        const challenge = powChallengeOf(parsed)
        if (!challenge) throw freePartnerStop('unavailable')
        let solution: string
        try {
          solution = await (this.deps.solvePow ?? solvePowOffThread)(challenge, signal)
        } catch (error) {
          if (outer?.aborted) throw error
          // an expired challenge: the next request brings a new one
          if (error instanceof PowExpiredError) {
            body = {}
            continue
          }
          throw freePartnerStop('unavailable')
        }
        body = { pow: { challenge: challenge.challenge, solution } }
        continue
      }
      if (code === 'store_unavailable' || code === 'upstream_unavailable') {
        throw freePartnerStop('unavailable')
      }
      if (action.kind !== 'stop') throw freePartnerStop('unavailable')
      if (action.stop === 'install_limit') {
        const now = this.now()
        this.installHold = {
          code: 'install_limit',
          until: retryAfterAt(response, now) ?? nextKstMidnight(now),
        }
        this.changed()
        throw freePartnerStop('install_limit', this.installHold.until)
      }
      if (action.stop === 'partner_disabled') this.holdChat('partner_disabled')
      throw freePartnerStop(action.stop)
    }
    throw freePartnerStop('unavailable')
  }

  // ── holds and the quota ──

  /**
   * The host noticed the device moved to another network: a stop that was about
   * the network is over, and the next request tries with the same token.
   */
  networkChanged(): void {
    if (!this.chatHold || !FREE_PARTNER_NETWORK_CODES.has(this.chatHold.code)) return
    this.chatHold = undefined
    this.changed()
  }

  /** the time a stop tells the person: a network pause has none to wait for */
  private toldUntil(hold: { code: FreePartnerStopCode; until?: number }): number | undefined {
    return FREE_PARTNER_NETWORK_CODES.has(hold.code) ? undefined : hold.until
  }

  private holdChat(code: FreePartnerStopCode, until?: number): void {
    this.chatHold = { code, ...(until !== undefined ? { until } : {}) }
    this.changed()
  }

  private noteQuota(quota: FreePartnerQuota | null): void {
    if (!quota) return
    this.quota = quota
    this.changed()
  }

  /**
   * Today's quota from the service (`GET /v1/quota`), when the app starts or
   * Settings opens. Nothing is sent while the free AI is off or has no token.
   */
  async refreshQuota(signal?: AbortSignal): Promise<FreePartnerQuota | null> {
    if (!this.enabled && !this.busy) return null
    await this.flushWithdrawal()
    const token = await this.deps.store.read(this.baseUrl)
    if (!token) return null
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    const response = await this.fetch(
      `${this.baseUrl}/v1/quota`,
      withBearer(
        { method: 'GET', signal: signal ? AbortSignal.any([signal, timeout]) : timeout },
        token,
        false,
      ),
    )
    const text = await response.text().catch(() => '')
    if (!response.ok) {
      // a broken token is dealt with by the next chat (one new token); the quota does not ask for one
      if (freePartnerErrorCodeOf(text) === 'partner_disabled') this.holdChat('partner_disabled')
      return null
    }
    let body: unknown
    try {
      body = JSON.parse(text)
    } catch {
      return null
    }
    const quota = freePartnerQuotaFromBody(body)
    this.noteQuota(quota)
    return quota
  }

  // ── chat ──

  /**
   * One chat request to `<base>/v1/chat/completions`, with the token put in
   * and every answer code handled as the API says. Resolves with a
   * successful response for the protocol to read; throws `AiRunError`
   * ('free-ai') for a stop, and a busy error once the waits are spent.
   */
  async chat(init: RequestInit, onWait?: (ms: number) => void): Promise<Response> {
    const signal = (init.signal ?? undefined) as AbortSignal | undefined
    if (!this.enabled) throw new AiRunError('not-connected', 'The free AI is turned off.')
    const hold = this.activeHold(this.chatHold)
    if (hold) throw freePartnerStop(hold.code, this.toldUntil(hold))
    // a withdrawal that could not be sent before goes first
    await this.flushWithdrawal()
    let token = await this.deps.store.read(this.baseUrl)
    if (!token) {
      // the token went away (the file was removed): one new one, as after token_invalid
      if (this.reissuedSinceSuccess) throw this.revoked()
      this.reissuedSinceSuccess = true
      token = await this.install(signal)
    }
    const url = `${this.baseUrl}/v1/chat/completions`
    const watch: AiFetchWatch = { onWait: onWait ?? (() => undefined) }
    let reissued = false
    let backoff = 0
    for (;;) {
      const response = await this.fetch(url, this.authorized(init, token), watch)
      if (response.ok) {
        this.reissuedSinceSuccess = false
        this.noteQuota(freePartnerQuotaFromHeaders(response.headers))
        return response
      }
      const text = await response.text().catch(() => '')
      const code = freePartnerErrorCodeOf(text)
      const action = freePartnerActionOf(response.status, code)
      if (action.kind === 'reissue') {
        // once in a row: a new token that is refused again is not followed by another request
        if (reissued || this.reissuedSinceSuccess) {
          await this.dropToken()
          throw this.revoked()
        }
        reissued = true
        this.reissuedSinceSuccess = true
        await this.dropToken()
        try {
          token = await this.install(signal)
        } catch (error) {
          if (signal?.aborted) throw error
          // the token was withdrawn and a new one could not be had: say so and stop
          if (code === 'token_revoked' || !(error instanceof AiRunError)) throw this.revoked()
          throw error
        }
        continue
      }
      if (action.kind === 'backoff') {
        const pause = UPSTREAM_BACKOFF_MS[backoff++]
        if (pause === undefined) throw busyError(response.status)
        if (!(await (this.deps.sleep ?? defaultSleep)(pause, signal))) {
          throw signal?.reason ?? new Error('aborted')
        }
        continue
      }
      // aiFetch already waited these out as long as the service asked for
      if (action.kind === 'wait' || action.kind === 'pow') throw busyError(response.status)
      logRefusal(response.status, code, text)
      const now = this.now()
      switch (action.stop) {
        case 'daily_limit': {
          const quota = freePartnerQuotaFromHeaders(response.headers)
          if (quota) this.noteQuota({ ...quota, remaining: 0 })
          this.holdChat(
            'daily_limit',
            retryAfterAt(response, now) ?? quota?.resetsAt ?? nextKstMidnight(now),
          )
          break
        }
        case 'address_daily_limit':
        case 'token_shared':
          // this network's answer, not the day's: the same token works on another one
          this.holdChat(action.stop, now + NETWORK_PAUSE_MS)
          break
        case 'budget_exhausted':
          this.holdChat(action.stop, retryAfterAt(response, now) ?? nextUtcMonth(now))
          break
        case 'partner_disabled':
          // asked again when the app starts next
          this.holdChat(action.stop)
          break
      }
      const held = this.activeHold(this.chatHold)
      throw freePartnerStop(
        action.stop,
        held && held.code === action.stop ? this.toldUntil(held) : undefined,
      )
    }
  }

  /**
   * The token stopped working and no new one could be had: nothing more is
   * asked for on its own. Turning the free AI on again is the way back.
   */
  private revoked(): AiRunError {
    this.holdChat('token_revoked')
    return freePartnerStop('token_revoked')
  }

  private async dropToken(): Promise<void> {
    this.hasToken = false
    await this.deps.store.clear().catch(() => undefined)
    this.changed()
  }
}

/**
 * `init` with the token as its Authorization header, whatever the protocol put
 * there, and the consent header only when `dataAllowed` (never another value)
 */
function withBearer(init: RequestInit, token: string, dataAllowed: boolean): RequestInit {
  const headers: Record<string, string> = {}
  const given = init.headers
  if (given instanceof Headers) given.forEach((value, name) => (headers[name] = value))
  else if (Array.isArray(given)) for (const [name, value] of given) headers[name] = value
  else Object.assign(headers, given)
  const dataHeader = FREE_PARTNER_DATA_HEADER.toLowerCase()
  for (const name of Object.keys(headers)) {
    const lower = name.toLowerCase()
    if (lower === 'authorization' || lower === dataHeader) delete headers[name]
  }
  headers.Authorization = `Bearer ${token}`
  if (dataAllowed) headers[FREE_PARTNER_DATA_HEADER] = FREE_PARTNER_DATA_HEADER_VALUE
  return { ...init, headers }
}

// ── the process's client ──

let client: FreePartnerClient | null = null

/** The main process registers its client; tests register one on a fake fetch */
export function setFreePartnerClient(next: FreePartnerClient | null): void {
  client = next
}

export function freePartnerClient(): FreePartnerClient | null {
  return client
}
