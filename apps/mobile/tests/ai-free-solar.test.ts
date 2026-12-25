import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  FREE_PARTNER_CONSENT_VERSION,
  type FreePartnerStatus,
} from '@genoffice/ai-provider/browser'
import {
  createMobileAgentTransport,
  preloadMobileKeyProviderProtocols,
  type MobileStreamErrorDetail,
} from '@genoffice/mobile-bridge/ai-bridge'
import { FREE_SOLAR_TOKEN_PLACEHOLDER } from '@genoffice/mobile-bridge/free-solar'
import {
  createMobileClient,
  type MobileAiSettingsPatch,
  type MobileAiSettingsSnapshot,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import { mobileFreePartnerPowPlugin } from '../config/tracks/ai'
import {
  bindMobileFreeSolar,
  disableMobileFreeSolar,
  mobileFreeSolarBridge,
  syncMobileFreeSolar,
} from '../src/renderer/ai/freeSolar'
import { mobileCurrentModel, mobileModelGroups } from '../src/renderer/ai/modelChoice'
import { setAiTransientRetryDelays } from '../src/renderer/ai/net/providerFetch'
import { noticeForStreamError } from '../src/renderer/ai/notices'

// Solar Free on the phone: PC's free client runs in the webview, its requests
// go through a fake of Rust's sealed relay, and the install token is only ever
// the `__sealed__:upstage-free` placeholder (Rust's install handling put it in
// the answer). Nothing here reaches a network.

const BASE = 'https://partner.api.upstage.ai/ieum-office-mobile'
const JSON_HEADERS: Array<[string, string]> = [['content-type', 'application/json']]
const SSE: Array<[string, string]> = [['content-type', 'text/event-stream']]

interface RelayStart {
  readonly requestId: string
  readonly url: string
  readonly method: string
  readonly headers: Array<[string, string]>
  readonly body?: string
}

interface Reply {
  readonly status: number
  readonly headers?: Array<[string, string]>
  readonly body: string
}

function json(status: number, body: unknown, headers: Array<[string, string]> = []): Reply {
  return { status, headers: [...JSON_HEADERS, ...headers], body: JSON.stringify(body) }
}

function sse(events: readonly unknown[]): Reply {
  const body = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n'
  return { status: 200, headers: SSE, body }
}

const QUOTA_HEADERS: Array<[string, string]> = [
  ['x-quota-limit', '100'],
  ['x-quota-remaining', '99'],
  ['x-quota-reset', '4102444800'],
]

function snapshotOf(over: Partial<MobileAiSettingsSnapshot> = {}): MobileAiSettingsSnapshot {
  return {
    selectedProvider: 'auto',
    modelByProvider: {},
    configuredProviders: {},
    chatgptVisible: false,
    subscriptionNoticeVersion: 0,
    ...over,
  }
}

function makeFakeRust(options: { snapshot?: MobileAiSettingsSnapshot; token?: boolean } = {}) {
  let snapshot = options.snapshot ?? snapshotOf()
  let token = options.token ?? false
  const commands: Array<{ command: string; args?: Record<string, unknown> }> = []
  const relayStarts: RelayStart[] = []
  const replies: Reply[] = []
  const listeners = new Map<string, Set<(payload: unknown) => void>>()
  const emit = (event: string, payload: unknown) => {
    for (const handler of listeners.get(event) ?? []) handler(payload)
  }
  const transport: MobileTransport = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      commands.push({ command, ...(args ? { args } : {}) })
      switch (command) {
        case 'mobile_get_ai_settings':
          return snapshot as T
        case 'mobile_set_ai_settings': {
          const patch = args as MobileAiSettingsPatch
          snapshot = {
            ...snapshot,
            ...(patch.selectedProvider ? { selectedProvider: patch.selectedProvider } : {}),
            ...(patch.freePartnerOn !== undefined ? { freePartnerOn: patch.freePartnerOn } : {}),
            ...(patch.freePartnerDataConsent
              ? { freePartnerDataConsent: patch.freePartnerDataConsent }
              : {}),
          }
          // Rust: off moves a Solar Free selection back to auto
          if (patch.freePartnerOn === false && snapshot.selectedProvider === 'upstage-free') {
            snapshot = { ...snapshot, selectedProvider: 'auto' }
          }
          return snapshot as T
        }
        case 'mobile_chatgpt_status':
          return { state: 'hidden' } as T
        case 'mobile_free_solar_token_present':
          return token as T
        case 'mobile_free_solar_token_clear':
          token = false
          return undefined as T
        case 'mobile_free_solar_pow':
          return '114' as T
        case 'mobile_ai_relay_start': {
          const start = args as unknown as RelayStart
          relayStarts.push(start)
          const reply = replies.shift()
          if (!reply) throw { code: 'INTERNAL_ERROR', messageKey: 'test.noReply' }
          // Rust's install handling: the token is sealed and the answer carries the placeholder
          if (start.url.endsWith('/v1/installs') && reply.status === 200) token = true
          let seq = 0
          const send = (body: Record<string, unknown>) =>
            emit('mobile:ai-relay-event', { requestId: start.requestId, seq: seq++, ...body })
          return new Promise<T>((resolve) => {
            setTimeout(() => {
              send({ type: 'head', status: reply.status, headers: reply.headers ?? JSON_HEADERS })
              send({
                type: 'chunk',
                dataBase64: Buffer.from(reply.body, 'utf8').toString('base64'),
              })
              send({ type: 'end' })
              resolve({ ok: true } as T)
            }, 0)
          })
        }
        default:
          return { ok: true } as T
      }
    },
    async listen<T>(event: string, handler: (payload: T) => void) {
      const set = listeners.get(event) ?? new Set()
      set.add(handler as (payload: unknown) => void)
      listeners.set(event, set)
      return () => set.delete(handler as (payload: unknown) => void)
    },
  }
  return {
    client: createMobileClient(transport),
    commands,
    relayStarts,
    replies,
    snapshot: () => snapshot,
    hasToken: () => token,
  }
}

type FakeRust = ReturnType<typeof makeFakeRust>

function headerOf(start: RelayStart, name: string): string | undefined {
  return start.headers.find(([n]) => n.toLowerCase() === name)?.[1]
}

let unbind: (() => void) | null = null

function bind(rust: FakeRust, aiEnabled = true) {
  let current = rust.snapshot()
  unbind = bindMobileFreeSolar({
    client: rust.client,
    applyAiSettings: (s) => {
      current = s
    },
    aiEnabled: () => aiEnabled,
    settings: () => current,
  })
  syncMobileFreeSolar(current, aiEnabled)
  return {
    bridge: mobileFreeSolarBridge()!,
    settings: () => current,
  }
}

/** lets the client's async work (sync, quota) settle */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

async function runTurn(rust: FakeRust) {
  const streamErrors: MobileStreamErrorDetail[] = []
  const deltas: string[] = []
  const transport = createMobileAgentTransport(rust.client, {
    maxTokens: 8192,
    onStreamError: (detail) => streamErrors.push(detail),
  })
  const outcome = await new Promise<'done' | 'error'>((resolve) => {
    transport.stream(
      {
        system: 'You edit documents.',
        messages: [{ role: 'user', text: 'Tidy this paragraph' }],
        tools: [],
      },
      {
        onDelta: (text) => deltas.push(text),
        onToolCall: () => undefined,
        onDone: () => resolve('done'),
        onError: () => resolve('error'),
      },
    )
  })
  return { outcome, deltas, streamErrors }
}

let fetchSpy: ReturnType<typeof vi.spyOn>

beforeAll(async () => {
  await preloadMobileKeyProviderProtocols()
}, 60_000)

beforeEach(() => {
  setAiTransientRetryDelays([0])
  fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no real network in tests'))
})

afterEach(() => {
  unbind?.()
  unbind = null
  expect(fetchSpy).not.toHaveBeenCalled()
  fetchSpy.mockRestore()
  setAiTransientRetryDelays(null)
})

describe('turning Solar Free on', () => {
  it('asks for a token on the press only, then saves the switch and the selection', async () => {
    const rust = makeFakeRust()
    const { bridge, settings } = bind(rust)
    await settle()
    expect(rust.relayStarts).toHaveLength(0)

    rust.replies.push(
      json(200, { token: FREE_SOLAR_TOKEN_PLACEHOLDER, daily_limit: 100 }),
      json(200, { limit: 100, remaining: 100, resets_at: 4102444800 }),
    )
    const result = await bridge.enable()
    expect(result.ok).toBe(true)

    const [install, quota] = rust.relayStarts
    expect(install?.url).toBe(`${BASE}/v1/installs`)
    expect(install?.method).toBe('POST')
    expect(headerOf(install!, 'authorization')).toBeUndefined()
    expect(quota?.url).toBe(`${BASE}/v1/quota`)
    // the webview only ever holds the placeholder; Rust puts the token in
    expect(headerOf(quota!, 'authorization')).toBe(`Bearer ${FREE_SOLAR_TOKEN_PLACEHOLDER}`)
    expect(headerOf(quota!, 'x-data-collection')).toBeUndefined()

    expect(settings().freePartnerOn).toBe(true)
    expect(settings().selectedProvider).toBe('upstage-free')
    const status: FreePartnerStatus = await bridge.status()
    expect(status).toMatchObject({ on: true, ready: true, quota: { remaining: 100 } })
  })

  it('solves a proof of work in Rust when the service asks for one', async () => {
    const rust = makeFakeRust()
    const { bridge } = bind(rust)
    rust.replies.push(
      json(428, {
        error: { message: 'Solve the challenge and retry.', code: 'pow_required' },
        challenge: {
          challenge: 'ieum-office.8.1796480000.abc.def',
          difficulty_bits: 8,
          expires_at: 4102444800,
        },
      }),
      json(200, { token: FREE_SOLAR_TOKEN_PLACEHOLDER, daily_limit: 100 }),
      json(200, { limit: 100, remaining: 100, resets_at: 4102444800 }),
    )
    expect((await bridge.enable()).ok).toBe(true)
    const pow = rust.commands.find((c) => c.command === 'mobile_free_solar_pow')
    expect(pow?.args).toEqual({
      challenge: 'ieum-office.8.1796480000.abc.def',
      difficultyBits: 8,
      expiresAt: 4102444800,
    })
    expect(JSON.parse(rust.relayStarts[1]!.body!)).toEqual({
      pow: { challenge: 'ieum-office.8.1796480000.abc.def', solution: '114' },
    })
  })

  it('sends nothing while AI is off on the phone', async () => {
    const rust = makeFakeRust()
    const { bridge } = bind(rust, false)
    const result = await bridge.enable()
    expect(result.ok).toBe(false)
    expect(rust.relayStarts).toHaveLength(0)
  })

  it('turning it off keeps the token and moves the selection back to auto', async () => {
    const rust = makeFakeRust({
      snapshot: snapshotOf({ selectedProvider: 'upstage-free', freePartnerOn: true }),
      token: true,
    })
    rust.replies.push(json(200, { limit: 100, remaining: 80, resets_at: 4102444800 }))
    const { settings } = bind(rust)
    await settle()
    await disableMobileFreeSolar()
    expect(settings().freePartnerOn).toBe(false)
    expect(settings().selectedProvider).toBe('auto')
    expect(rust.hasToken()).toBe(true)
  })
})

describe('a Solar Free turn', () => {
  const on = (over: Partial<MobileAiSettingsSnapshot> = {}) =>
    snapshotOf({ selectedProvider: 'upstage-free', freePartnerOn: true, ...over })

  it('goes to the service with the placeholder token and the solar-free model', async () => {
    const rust = makeFakeRust({ snapshot: on(), token: true })
    rust.replies.push(json(200, { limit: 100, remaining: 100, resets_at: 4102444800 }))
    bind(rust)
    await settle()
    rust.replies.push({
      ...sse([
        { choices: [{ delta: { content: 'Tidied.' } }] },
        { choices: [{ delta: {}, finish_reason: 'stop' }] },
      ]),
      headers: [...SSE, ...QUOTA_HEADERS],
    })
    const turn = await runTurn(rust)
    expect(turn.outcome).toBe('done')
    expect(turn.deltas.join('')).toBe('Tidied.')
    const chat = rust.relayStarts.at(-1)!
    expect(chat.url).toBe(`${BASE}/v1/chat/completions`)
    expect(headerOf(chat, 'authorization')).toBe(`Bearer ${FREE_SOLAR_TOKEN_PLACEHOLDER}`)
    expect(headerOf(chat, 'x-data-collection')).toBeUndefined()
    const body = JSON.parse(chat.body!) as { model: string; max_tokens?: number }
    expect(body.model).toBe('solar-free')
    expect(mobileFreeSolarBridge()).toBeDefined()
    expect((await mobileFreeSolarBridge()!.status()).quota?.remaining).toBe(99)
  })

  it('carries the consent header only with both boxes ticked under the current wording', async () => {
    const rust = makeFakeRust({
      snapshot: on({
        freePartnerDataConsent: {
          personal: true,
          use: true,
          version: FREE_PARTNER_CONSENT_VERSION,
          agreedAt: '2026-12-17T00:00:00.000Z',
        },
      }),
      token: true,
    })
    rust.replies.push(json(200, { limit: 100, remaining: 100, resets_at: 4102444800 }))
    bind(rust)
    await settle()
    rust.replies.push(sse([{ choices: [{ delta: { content: 'ok' } }] }]))
    await runTurn(rust)
    expect(headerOf(rust.relayStarts.at(-1)!, 'x-data-collection')).toBe('allow')
  })

  it("stops at today's limit with Solar Free's own code and reset time", async () => {
    const rust = makeFakeRust({ snapshot: on(), token: true })
    rust.replies.push(json(200, { limit: 100, remaining: 1, resets_at: 4102444800 }))
    bind(rust)
    await settle()
    rust.replies.push(
      json(429, { error: { message: 'Daily limit reached.', code: 'daily_limit' } }, [
        ['retry-after', '3600'],
        ...QUOTA_HEADERS,
      ]),
    )
    const turn = await runTurn(rust)
    expect(turn.outcome).toBe('error')
    const detail = turn.streamErrors[0]!
    expect(detail.errorCode).toBe('free-ai')
    expect(detail.errorFreeCode).toBe('daily_limit')
    expect(typeof detail.errorResetsAt).toBe('number')
    const notice = noticeForStreamError(detail)
    expect(notice).toMatchObject({ kind: 'free-ai', freeCode: 'daily_limit' })
    // held until the reset: the next turn sends nothing
    const sent = rust.relayStarts.length
    const again = await runTurn(rust)
    expect(again.streamErrors[0]?.errorFreeCode).toBe('daily_limit')
    expect(rust.relayStarts).toHaveLength(sent)
  })

  it('asks for one new token when the service no longer knows the old one', async () => {
    const rust = makeFakeRust({ snapshot: on(), token: true })
    rust.replies.push(json(200, { limit: 100, remaining: 100, resets_at: 4102444800 }))
    bind(rust)
    await settle()
    rust.replies.push(
      json(401, { error: { message: 'Unknown token.', code: 'token_invalid' } }),
      json(200, { token: FREE_SOLAR_TOKEN_PLACEHOLDER, daily_limit: 100 }),
      sse([{ choices: [{ delta: { content: 'ok' } }] }]),
    )
    const turn = await runTurn(rust)
    expect(turn.outcome).toBe('done')
    expect(rust.commands.some((c) => c.command === 'mobile_free_solar_token_clear')).toBe(true)
    expect(rust.relayStarts.map((s) => s.url.slice(BASE.length))).toEqual([
      '/v1/quota',
      '/v1/chat/completions',
      '/v1/installs',
      '/v1/chat/completions',
    ])
  })
})

describe('the consent boxes', () => {
  it('saves the record in Rust and tells the service once when both go off', async () => {
    const rust = makeFakeRust({
      snapshot: snapshotOf({ selectedProvider: 'upstage-free', freePartnerOn: true }),
      token: true,
    })
    rust.replies.push(json(200, { limit: 100, remaining: 100, resets_at: 4102444800 }))
    const { bridge, settings } = bind(rust)
    await settle()

    const ticked = await bridge.setDataConsent({ personal: true, use: true })
    expect(ticked.dataConsent).toEqual({ personal: true, use: true })
    expect(settings().freePartnerDataConsent).toMatchObject({
      personal: true,
      use: true,
      version: FREE_PARTNER_CONSENT_VERSION,
    })
    const before = rust.relayStarts.length

    rust.replies.push({ status: 204, body: '' })
    await bridge.setDataConsent({ personal: false, use: true })
    await settle()
    const withdrawal = rust.relayStarts[before]
    expect(withdrawal?.url).toBe(`${BASE}/v1/data-collection/withdrawals`)
    expect(withdrawal?.method).toBe('POST')
    expect(headerOf(withdrawal!, 'x-data-collection')).toBeUndefined()
    // the service took it: the record no longer says a withdrawal is pending
    expect(settings().freePartnerDataConsent?.withdrawalPending).toBeUndefined()
  })
})

describe('the model sheet', () => {
  it('lists Solar Free first while it is on, by its name', () => {
    const snapshot = snapshotOf({
      selectedProvider: 'upstage-free',
      freePartnerOn: true,
      configuredProviders: { openai: { hasKey: true, models: [] } },
    })
    const groups = mobileModelGroups(snapshot)
    expect(groups[0]).toMatchObject({
      provider: 'upstage-free',
      label: 'Solar Free',
      free: true,
      models: ['solar-free'],
    })
    expect(groups.filter((g) => g.provider === 'upstage-free')).toHaveLength(1)
    expect(mobileCurrentModel(snapshot, null)).toEqual({
      provider: 'upstage-free',
      model: 'solar-free',
    })
    expect(mobileModelGroups(snapshotOf())).toEqual([])
  })
})

describe('the proof-of-work swap of the track build', () => {
  it('swaps only the free client import that resolves to PC pow.ts', async () => {
    const plugin = mobileFreePartnerPowPlugin()
    const root = process
      .cwd()
      .replace(/\\/g, '/')
      .replace(/\/apps\/mobile$/, '')
    const resolveId = plugin.resolveId as unknown as (
      this: unknown,
      source: string,
      importer: string | undefined,
      options: Record<string, unknown>,
    ) => Promise<string | null>
    const ctx = {
      resolve: async () => ({ id: `${root}/packages/ai-provider/src/free-partner/pow.ts` }),
    }
    expect(
      await resolveId.call(
        ctx,
        './pow',
        `${root}/packages/ai-provider/src/free-partner/client.ts`,
        {},
      ),
    ).toMatch(/apps\/mobile\/src\/renderer\/ai\/net\/freePartnerPow\.ts$/)
    expect(
      await resolveId.call(ctx, './pow', `${root}/apps/mobile/src/renderer/ai/x.ts`, {}),
    ).toBeNull()
  })
})
