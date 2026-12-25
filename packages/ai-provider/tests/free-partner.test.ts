import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { aiFetch, setAiTransientRetryDelays } from '../src/fetch'
import {
  FREE_PARTNER_ACTIVE_BASE_URL,
  FREE_PARTNER_BASE_URL,
  FREE_PARTNER_BETA_BASE_URL,
  FREE_PARTNER_ID,
  FREE_PARTNER_IPC_CHANNELS,
  FREE_PARTNER_MOBILE_BASE_URL,
  FREE_PARTNER_MODEL_ID,
  FREE_SOLAR_BRIDGE_KEY,
  FREE_PARTNER_USE_BETA,
  freePartnerActionOf,
  freePartnerQuotaFromBody,
  freePartnerQuotaFromHeaders,
  freePartnerStatusOf,
  freeSolarBridge,
  type FreePartnerStatus,
  isFreePartnerOffTopicAnswer,
  createFreePartnerOffTopicFilter,
  withoutFreePartnerOffTopic,
  withUpstageKey,
  withoutUpstageKey,
} from '../src/free-partner'
import {
  FreePartnerClient,
  UPSTAGE_MODELS_URL,
  checkUpstageKey,
  createFreePartnerTokenMemoryStore,
  leadingZeroBits,
  nextKstMidnight,
  powChallengeOf,
  setFreePartnerClient,
  solvePow,
  solvePowOffThread,
} from '../src/free-partner/index'
import { NETWORK_PAUSE_MS } from '../src/free-partner/client'
import { createStreamWatchdog } from '../src/watchdog'
import { chatFreePartner, streamFreePartner, withoutImages } from '../src/free-partner/stream'
import { isKeyProviderConfigured, selectAiProvider } from '../src/provider-selection'
import { sanitizeAiSettings } from '../src/ai-settings-guard'
import { withStoredMainFields } from '../src/key-model-refresh'
import { aiStreamErrorFields, AiRunError } from '../src/run-error'
import { normalizeAiSettings } from '../src/legacy-settings'
import type { AiSettings } from '../src/types'
import type { AgentMessage } from '@genoffice/agent-core'

const BASE = 'https://free.test/ieum-office'
const TOKEN = 'ppt1.ieum-office.1.abcdef.1796480000.macmacmac'

interface Call {
  url: string
  init: RequestInit
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

function err(status: number, code: string, headers: Record<string, string> = {}): Response {
  return json(status, { error: { message: 'x', type: 'x', code } }, headers)
}

function sse(text: string, headers: Record<string, string> = {}): Response {
  const events = [
    `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`,
    `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`,
    'data: [DONE]\n\n',
  ].join('')
  return new Response(events, {
    status: 200,
    headers: { 'content-type': 'text/event-stream', ...headers },
  })
}

const SENTENCE =
  '이 서비스는 이음오피스 문서 작업에만 쓸 수 있습니다. This service works only for IeumOffice documents.'

/** a stream that sends its text in the given pieces, one event each */
function sseChunks(pieces: string[]): Response {
  const events = [
    ...pieces.map((p) => `data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`),
    `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`,
    'data: [DONE]\n\n',
  ].join('')
  return new Response(events, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

/** a fake service: answers are taken in order per path */
function fakeService(answers: Record<string, Array<() => Response>>) {
  const calls: Call[] = []
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    const path = url.slice(BASE.length)
    const next = answers[path]?.shift()
    if (!next) throw new Error(`no answer for ${path}`)
    return next()
  })
  return { calls, fetch }
}

function headerOf(init: RequestInit, name: string): string | undefined {
  const headers = init.headers as Record<string, string>
  const key = Object.keys(headers ?? {}).find((k) => k.toLowerCase() === name)
  return key ? headers[key] : undefined
}

function client(
  service: ReturnType<typeof fakeService>,
  store = createFreePartnerTokenMemoryStore({ baseUrl: BASE, token: TOKEN }),
  extra: Partial<ConstructorParameters<typeof FreePartnerClient>[0]> = {},
) {
  return new FreePartnerClient({
    store,
    baseUrl: BASE,
    fetch: service.fetch,
    sleep: async () => true,
    solvePow: async (c) => solvePow(c),
    ...extra,
  })
}

const chatInit = (): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    model: FREE_PARTNER_MODEL_ID,
    messages: [{ role: 'user', content: 'hi' }],
  }),
})

afterEach(() => {
  setFreePartnerClient(null)
  setAiTransientRetryDelays(null)
  vi.unstubAllGlobals()
})

describe('constants', () => {
  it('talks to the production service, with the fixed model name', () => {
    expect(FREE_PARTNER_ID).toBe('upstage-free')
    expect(FREE_PARTNER_MODEL_ID).toBe('solar-free')
    expect(FREE_PARTNER_USE_BETA).toBe(false)
    expect(FREE_PARTNER_ACTIVE_BASE_URL).toBe(FREE_PARTNER_BASE_URL)
    expect(FREE_PARTNER_BASE_URL).toBe('https://partner.api.upstage.ai/ieum-office')
    expect(FREE_PARTNER_BETA_BASE_URL).not.toBe(FREE_PARTNER_BASE_URL)
    expect(FREE_PARTNER_ACTIVE_BASE_URL.endsWith('/ieum-office')).toBe(true)
    expect(FREE_PARTNER_MOBILE_BASE_URL).toBe('https://partner.api.upstage.ai/ieum-office-mobile')
  })
})

describe('proof of work', () => {
  // answers computed independently with Python hashlib
  it.each([
    ['ieum-office.8.1796480000.abc.def', 8, '114'],
    ['ieum-office.8.1796480000.abc.def', 12, '144'],
    ['test-challenge', 8, '44'],
    ['test-challenge', 12, '1202'],
  ])('%s at %i bits is %s', (challenge, bits, answer) => {
    expect(solvePow({ challenge, difficulty_bits: bits, expires_at: 4e9 })).toBe(answer)
  })

  it('counts leading zero bits from the first byte', () => {
    expect(leadingZeroBits(new Uint8Array([0, 0x80]))).toBe(8)
    expect(leadingZeroBits(new Uint8Array([0, 0x01]))).toBe(15)
    expect(leadingZeroBits(new Uint8Array([0x10]))).toBe(3)
    expect(leadingZeroBits(new Uint8Array([0, 0]))).toBe(16)
  })

  it('finds the same answer on a worker thread', async () => {
    await expect(
      solvePowOffThread({ challenge: 'test-challenge', difficulty_bits: 12, expires_at: 4e9 }),
    ).resolves.toBe('1202')
  })

  it('reads the challenge from the top level and refuses absurd ones', () => {
    const c = { challenge: 'a', difficulty_bits: 20, expires_at: 1 }
    expect(powChallengeOf({ challenge: c })).toEqual(c)
    expect(powChallengeOf({ error: { challenge: c } })).toBeNull()
    expect(powChallengeOf({ challenge: { ...c, difficulty_bits: 64 } })).toBeNull()
  })
})

describe('the token', () => {
  it('asks for a token on turn-on, solving the proof of work when asked', async () => {
    const challenge = { challenge: 'test-challenge', difficulty_bits: 8, expires_at: 4e9 }
    const service = fakeService({
      '/v1/installs': [
        () => json(428, { error: { code: 'pow_required' }, challenge }),
        () => json(200, { token: TOKEN, daily_limit: 100, resets_at: 1, models: ['solar-free'] }),
      ],
      '/v1/quota': [() => json(200, { limit: 100, remaining: 87, resets_at: 4000000000 })],
    })
    const store = createFreePartnerTokenMemoryStore()
    const c = client(service, store)
    const result = await c.enable()
    expect(result.ok).toBe(true)
    expect(store.current()).toEqual({ baseUrl: BASE, token: TOKEN })
    expect(JSON.parse(service.calls[1]!.init.body as string)).toEqual({
      pow: { challenge: 'test-challenge', solution: '44' },
    })
    expect(result.status.quota).toEqual({ limit: 100, remaining: 87, resetsAt: 4000000000000 })
    // the status the screens get has no token in it
    expect(JSON.stringify(result.status)).not.toContain(TOKEN)
  })

  it.each([
    ['a token', () => json(200, { token: TOKEN })],
    ['a refusal', () => err(403, 'region_not_allowed')],
  ])('is no longer busy once the press is over (%s)', async (_name, answer) => {
    const service = fakeService({
      '/v1/installs': [answer],
      '/v1/quota': [() => json(200, { limit: 100, remaining: 100, resets_at: 4e9 })],
    })
    const told: FreePartnerStatus[] = []
    const c = client(service, createFreePartnerTokenMemoryStore(), {
      onChange: (status) => told.push(status),
    })
    const result = await c.enable()
    expect(result.status.busy).toBe(false)
    expect(told[0]?.busy).toBe(true)
    expect(told.at(-1)?.busy).toBe(false)
    expect(c.status().busy).toBe(false)
  })

  it('gives up after three rounds of proof of work', async () => {
    const challenge = { challenge: 'c', difficulty_bits: 1, expires_at: 4e9 }
    const answers = Array.from(
      { length: 4 },
      () => () => json(428, { error: { code: 'pow_invalid' }, challenge }),
    )
    const service = fakeService({ '/v1/installs': answers })
    const result = await client(service, createFreePartnerTokenMemoryStore()).enable()
    expect(result).toMatchObject({ ok: false, code: 'unavailable' })
    expect(service.fetch).toHaveBeenCalledTimes(4)
  })

  it('reuses a stored token instead of asking for another', async () => {
    const service = fakeService({
      '/v1/quota': [() => json(200, { limit: 100, remaining: 5, resets_at: 9 })],
    })
    await client(service).enable()
    expect(service.calls.map((c) => c.url)).toEqual([`${BASE}/v1/quota`])
  })

  it('holds new tokens until the reset after install_limit', async () => {
    const service = fakeService({
      '/v1/installs': [() => err(429, 'install_limit', { 'retry-after': '3600' })],
    })
    const c = client(service, createFreePartnerTokenMemoryStore(), { now: () => 1_000_000 })
    expect(await c.enable()).toMatchObject({ ok: false, code: 'install_limit' })
    expect(await c.enable()).toMatchObject({ ok: false, code: 'install_limit' })
    expect(service.fetch).toHaveBeenCalledTimes(1)
    expect(c.status().stopped).toEqual({ code: 'install_limit', until: 1_000_000 + 3_600_000 })
  })

  it.each(['region_not_allowed', 'network_not_eligible', 'installs_paused'])(
    'reports %s from the token request',
    async (code) => {
      const service = fakeService({ '/v1/installs': [() => err(403, code)] })
      expect(await client(service, createFreePartnerTokenMemoryStore()).enable()).toMatchObject({
        ok: false,
        code,
      })
    },
  )
})

describe('a chat request', () => {
  it('sends nothing while the free AI is off', async () => {
    const service = fakeService({})
    const c = client(service)
    await expect(c.chat(chatInit())).rejects.toMatchObject({ kind: 'not-connected' })
    setFreePartnerClient(c)
    await expect(
      streamFreePartner({ apiKey: '', model: '' }, 's', [{ role: 'user', text: 'hi' }], [], 100, {
        onDelta: () => {},
        onToolCall: () => {},
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ kind: 'not-connected' })
    expect(service.fetch).not.toHaveBeenCalled()
  })

  it('puts the token in and reads the quota headers', async () => {
    const service = fakeService({
      '/v1/chat/completions': [
        () =>
          sse('ok', {
            'x-quota-limit': '100',
            'x-quota-remaining': '86',
            'x-quota-reset': '4000000000',
          }),
      ],
    })
    const c = client(service)
    await c.setEnabled(true)
    const init = chatInit()
    ;(init.headers as Record<string, string>).Authorization = 'Bearer not-this'
    const response = await c.chat(init)
    expect(response.ok).toBe(true)
    expect(headerOf(service.calls[0]!.init, 'authorization')).toBe(`Bearer ${TOKEN}`)
    expect(c.status().quota).toEqual({ limit: 100, remaining: 86, resetsAt: 4000000000000 })
  })

  it('on token_invalid gets one new token and sends once more', async () => {
    const service = fakeService({
      '/v1/chat/completions': [() => err(401, 'token_invalid'), () => sse('ok')],
      '/v1/installs': [() => json(200, { token: `${TOKEN}2` })],
    })
    const store = createFreePartnerTokenMemoryStore({ baseUrl: BASE, token: TOKEN })
    const c = client(service, store)
    await c.setEnabled(true)
    await c.chat(chatInit())
    expect(headerOf(service.calls[2]!.init, 'authorization')).toBe(`Bearer ${TOKEN}2`)
    expect(store.current()?.token).toBe(`${TOKEN}2`)
  })

  it('does not ask for a second token in a row', async () => {
    const service = fakeService({
      '/v1/chat/completions': [() => err(401, 'token_invalid'), () => err(401, 'token_invalid')],
      '/v1/installs': [() => json(200, { token: `${TOKEN}2` })],
    })
    const c = client(service)
    await c.setEnabled(true)
    await expect(c.chat(chatInit())).rejects.toMatchObject({
      kind: 'free-ai',
      freeCode: 'token_revoked',
    })
    // the next message does not start another token request on its own
    await expect(c.chat(chatInit())).rejects.toMatchObject({ freeCode: 'token_revoked' })
    expect(service.calls.filter((call) => call.url.endsWith('/v1/installs'))).toHaveLength(1)
  })

  it('on token_revoked stops when no new token can be had', async () => {
    const service = fakeService({
      '/v1/chat/completions': [() => err(401, 'token_revoked')],
      '/v1/installs': [() => err(503, 'installs_paused')],
    })
    const c = client(service)
    await c.setEnabled(true)
    await expect(c.chat(chatInit())).rejects.toMatchObject({ freeCode: 'token_revoked' })
    expect(c.status()).toMatchObject({ ready: false, stopped: { code: 'token_revoked' } })
  })

  it.each([
    ['token_shared', 403],
    ['token_too_new', 403],
  ])('does not ask for a new token on %s', async (code, status) => {
    const service = fakeService({ '/v1/chat/completions': [() => err(status, code)] })
    const c = client(service)
    await c.setEnabled(true)
    await expect(c.chat(chatInit())).rejects.toMatchObject({ kind: 'free-ai', freeCode: code })
    expect(service.fetch).toHaveBeenCalledTimes(1)
  })

  it.each([
    [
      'daily_limit',
      429,
      {
        'retry-after': '600',
        'x-quota-limit': '100',
        'x-quota-remaining': '0',
        'x-quota-reset': '2000',
      },
    ],
    ['budget_exhausted', 429, { 'retry-after': '600' }],
    ['partner_disabled', 503, {}],
  ] as const)('holds every request after %s', async (code, status, headers) => {
    const service = fakeService({ '/v1/chat/completions': [() => err(status, code, headers)] })
    const c = client(service, undefined, { now: () => 1_000_000 })
    await c.setEnabled(true)
    await expect(c.chat(chatInit())).rejects.toMatchObject({ kind: 'free-ai', freeCode: code })
    await expect(c.chat(chatInit())).rejects.toMatchObject({ kind: 'free-ai', freeCode: code })
    expect(service.fetch).toHaveBeenCalledTimes(1)
    if ('retry-after' in headers) expect(c.status().stopped?.until).toBe(1_000_000 + 600_000)
  })

  it('knows the next midnight in Korea', () => {
    const now = Date.UTC(2026, 11, 10, 3, 0, 0) // 12:00 KST
    expect(nextKstMidnight(now)).toBe(Date.UTC(2026, 11, 10, 15, 0, 0))
    expect(nextKstMidnight(Date.UTC(2026, 11, 10, 16, 0, 0))).toBe(Date.UTC(2026, 11, 11, 15, 0, 0))
  })

  describe.each([
    ['token_shared', 403, {}],
    ['address_daily_limit', 429, { 'retry-after': '36000' }],
  ] as const)('%s is about the network, not the day', (code, status, headers) => {
    const refusedOnce = () =>
      fakeService({
        '/v1/chat/completions': [() => err(status, code, headers), () => json(200, {})],
      })

    it('sends nothing right behind the refusal and tells no reset time', async () => {
      const service = refusedOnce()
      const c = client(service, undefined, { now: () => 1_000_000 })
      await c.setEnabled(true)
      const failure = await c.chat(chatInit()).catch((e: unknown) => e)
      expect(aiStreamErrorFields(failure)).toEqual({ errorCode: 'free-ai', errorFreeCode: code })
      const held = await c.chat(chatInit()).catch((e: unknown) => e)
      expect(aiStreamErrorFields(held)).toEqual({ errorCode: 'free-ai', errorFreeCode: code })
      expect(c.status().stopped).toEqual({ code })
      expect(service.fetch).toHaveBeenCalledTimes(1)
    })

    it('tries again with the same token at once when the network changed', async () => {
      const service = refusedOnce()
      const c = client(service, undefined, { now: () => 1_000_000 })
      await c.setEnabled(true)
      await expect(c.chat(chatInit())).rejects.toMatchObject({ freeCode: code })
      c.networkChanged()
      expect(c.status().stopped).toBeUndefined()
      expect((await c.chat(chatInit())).status).toBe(200)
      expect(service.calls.filter((call) => call.url.endsWith('/v1/installs'))).toHaveLength(0)
    })

    it('lets the next request after the pause try, long before midnight', async () => {
      let now = 1_000_000
      const service = refusedOnce()
      const c = client(service, undefined, { now: () => now })
      await c.setEnabled(true)
      await expect(c.chat(chatInit())).rejects.toMatchObject({ freeCode: code })
      now += NETWORK_PAUSE_MS
      expect((await c.chat(chatInit())).status).toBe(200)
    })
  })

  it('a changed network does not lift the daily limit', async () => {
    const service = fakeService({
      '/v1/chat/completions': [() => err(429, 'daily_limit', { 'retry-after': '600' })],
    })
    const c = client(service, undefined, { now: () => 1_000_000 })
    await c.setEnabled(true)
    await expect(c.chat(chatInit())).rejects.toMatchObject({ freeCode: 'daily_limit' })
    c.networkChanged()
    await expect(c.chat(chatInit())).rejects.toMatchObject({ freeCode: 'daily_limit' })
    expect(service.fetch).toHaveBeenCalledTimes(1)
  })

  it('tries a failing model service twice more, then reports it as busy', async () => {
    const service = fakeService({
      '/v1/chat/completions': [
        () => err(502, 'upstream_unavailable'),
        () => err(502, 'upstream_unavailable'),
        () => err(502, 'upstream_unavailable'),
      ],
    })
    const c = client(service)
    await c.setEnabled(true)
    const failure = await c.chat(chatInit()).catch((e: unknown) => e)
    expect(service.fetch).toHaveBeenCalledTimes(3)
    expect(aiStreamErrorFields(failure)).toEqual({ errorCode: 'overloaded' })
  })

  it.each([
    ['invalid_request', 400, 'app_error'],
    ['model_not_found', 400, 'app_error'],
    ['request_too_large', 413, 'request_too_large'],
    ['context_length_exceeded', 400, 'upstream_rejected'],
  ])('reports %s without sending again', async (code, status, stop) => {
    const service = fakeService({ '/v1/chat/completions': [() => err(status, code)] })
    const c = client(service)
    await c.setEnabled(true)
    const failure = await c.chat(chatInit()).catch((e: unknown) => e)
    expect(aiStreamErrorFields(failure)).toEqual({ errorCode: 'free-ai', errorFreeCode: stop })
    expect(service.fetch).toHaveBeenCalledTimes(1)
  })

  it('error messages never carry the token', async () => {
    const service = fakeService({ '/v1/chat/completions': [() => err(403, 'token_shared')] })
    const c = client(service)
    await c.setEnabled(true)
    const failure = (await c.chat(chatInit()).catch((e: unknown) => e)) as Error
    expect(failure.message).not.toContain(TOKEN)
  })
})

describe('aiFetch and the lasting refusals', () => {
  it.each(['daily_limit', 'address_daily_limit', 'budget_exhausted', 'partner_disabled'])(
    'never resends %s, however short the Retry-After',
    async (code) => {
      setAiTransientRetryDelays([0, 0])
      const fetchMock = vi.fn(async () =>
        err(code === 'partner_disabled' ? 503 : 429, code, { 'retry-after': '1' }),
      )
      vi.stubGlobal('fetch', fetchMock)
      await aiFetch('https://free.test/x', { method: 'POST', body: '{}' })
      expect(fetchMock).toHaveBeenCalledTimes(1)
    },
  )

  it('still resends a per-minute limit', async () => {
    setAiTransientRetryDelays([0, 0])
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(err(429, 'rate_limited', { 'retry-after': '0' }))
      .mockResolvedValueOnce(json(200, {}))
    vi.stubGlobal('fetch', fetchMock)
    const response = await aiFetch('https://free.test/x', { method: 'POST', body: '{}' })
    expect(response.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('the stream', () => {
  const cb = () => {
    const out = { text: '', truncated: false }
    return {
      out,
      callbacks: {
        onDelta: (t: string) => (out.text += t),
        onToolCall: () => {},
        onInputTruncated: () => (out.truncated = true),
        signal: new AbortController().signal,
      },
    }
  }

  it('sends no image and says one was left out', async () => {
    const service = fakeService({ '/v1/chat/completions': [() => sse('hello')] })
    const c = client(service)
    await c.setEnabled(true)
    setFreePartnerClient(c)
    const { out, callbacks } = cb()
    await streamFreePartner(
      { apiKey: '', model: '' },
      'sys',
      [{ role: 'user', text: 'look', images: [{ mime: 'image/png', base64: 'AAAA' }] }],
      [],
      100_000,
      callbacks,
    )
    const body = JSON.parse(service.calls[0]!.init.body as string)
    expect(JSON.stringify(body)).not.toContain('image_url')
    expect(body.model).toBe('solar-free')
    expect(body.max_tokens).toBe(16384)
    expect(body.reasoning_effort).toBe('low')
    expect(out).toEqual({ text: 'hello', truncated: true })
  })

  it('asks for low reasoning on a one-shot answer too', async () => {
    const service = fakeService({
      '/v1/chat/completions': [
        () => json(200, { choices: [{ message: { role: 'assistant', content: 'ok' } }] }),
      ],
    })
    const c = client(service)
    await c.setEnabled(true)
    setFreePartnerClient(c)
    const wd = createStreamWatchdog(new AbortController().signal)
    await chatFreePartner(wd, { apiKey: '', model: '' }, 'sys', 'title this')
    const body = JSON.parse(service.calls[0]!.init.body as string)
    expect(body.reasoning_effort).toBe('low')
    expect(body.max_tokens).toBe(16384)
  })

  it('fits a long editing run under the 200-message cap before sending it', async () => {
    const service = fakeService({ '/v1/chat/completions': [() => sse('done')] })
    const c = client(service)
    await c.setEnabled(true)
    setFreePartnerClient(c)
    const messages: AgentMessage[] = [{ role: 'user', text: 'tidy every paragraph' }]
    for (let i = 0; i < 130; i++) {
      messages.push({
        role: 'assistant',
        text: '',
        toolCalls: [{ id: `c${i}`, name: 'format_paragraph', input: { paragraph: i } }],
      })
      messages.push({
        role: 'tool',
        results: [{ id: `c${i}`, name: 'format_paragraph', output: 'ok' }],
      })
    }
    const { callbacks } = cb()
    await streamFreePartner({ apiKey: '', model: '' }, 'sys', messages, [], 1000, callbacks)
    const body = JSON.parse(service.calls[0]!.init.body as string) as {
      messages: Array<{ role: string; content: string | null }>
    }
    expect(body.messages.length).toBeLessThanOrEqual(190)
    expect(body.messages[1]).toEqual({ role: 'user', content: 'tidy every paragraph' })
    expect(body.messages[2]!.content).toContain('format_paragraph ×')
    // the newest step is still there
    expect(JSON.stringify(body.messages.at(-1))).toContain('c129')
  })

  it('logs why the service refused a request, without the token', async () => {
    const service = fakeService({
      '/v1/chat/completions': [
        () =>
          json(400, {
            error: {
              message: 'messages has more than 200 entries.',
              type: 'x',
              code: 'invalid_request',
            },
          }),
      ],
    })
    const c = client(service)
    await c.setEnabled(true)
    setFreePartnerClient(c)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { callbacks } = cb()
    const failure = await streamFreePartner(
      { apiKey: '', model: '' },
      's',
      [{ role: 'user', text: 'hi' }],
      [],
      100,
      callbacks,
    ).catch((e: unknown) => e)
    expect((failure as AiRunError).freeCode).toBe('app_error')
    const line = warn.mock.calls.map((args) => args.join(' ')).find((l) => l.includes('[free-ai]'))
    warn.mockRestore()
    expect(line).toBe(
      '[free-ai] chat refused status=400 code=invalid_request reason="messages has more than 200 entries."',
    )
    expect(line).not.toContain(TOKEN)
  })

  it('turns the fixed "documents only" answer into its own notice', async () => {
    const sentence =
      '이 서비스는 이음오피스 문서 작업에만 쓸 수 있습니다. This service works only for IeumOffice documents.'
    const service = fakeService({ '/v1/chat/completions': [() => sse(sentence)] })
    const c = client(service)
    await c.setEnabled(true)
    setFreePartnerClient(c)
    const { out, callbacks } = cb()
    const failure = await streamFreePartner(
      { apiKey: '', model: '' },
      's',
      [{ role: 'user', text: 'write code' }],
      [],
      100,
      callbacks,
    ).catch((e: unknown) => e)
    expect(failure).toBeInstanceOf(AiRunError)
    expect((failure as AiRunError).freeCode).toBe('off_topic')
    expect(out.text).toBe('')
  })

  it('takes the sentence out of a longer answer, even when it comes in pieces', async () => {
    const paragraph = 'Python은 이 앱의 문서 작업이 아니어서 코드를 써 드리기 어렵습니다.'
    const sentence =
      '이 서비스는 이음오피스 문서 작업에만 쓸 수 있습니다. This service works only for IeumOffice documents.'
    const whole = `${paragraph}\n\n${sentence}`
    // a few characters at a time, as a slow stream sends them
    const pieces = whole.match(/[\s\S]{1,3}/g)!
    const service = fakeService({ '/v1/chat/completions': [() => sseChunks(pieces)] })
    const c = client(service)
    await c.setEnabled(true)
    setFreePartnerClient(c)
    const seen: string[] = []
    const { out, callbacks } = cb()
    const failure = await streamFreePartner(
      { apiKey: '', model: '' },
      's',
      [{ role: 'user', text: 'write python' }],
      [],
      100,
      {
        ...callbacks,
        onDelta: (t: string) => {
          callbacks.onDelta(t)
          seen.push(out.text)
        },
      },
    ).catch((e: unknown) => e)
    expect((failure as AiRunError).freeCode).toBe('off_topic')
    expect(out.text).toBe(paragraph)
    // not for a moment: no state of the screen held a part of either half
    for (const shown of seen) {
      expect(shown).not.toContain('이 서비스')
      expect(shown).not.toContain('This serv')
    }
  })

  it.each([
    ['the whole sentence', SENTENCE, '', true],
    ['the Korean half alone', '이 서비스는 이음오피스 문서 작업에만 쓸 수 있습니다.', '', true],
    ['the English half alone', 'This service works only for IeumOffice documents.', '', true],
    ['a paragraph, then the sentence', `앞 문단.\n\n${SENTENCE}`, '앞 문단.', true],
    ['the sentence, then a paragraph', `${SENTENCE}\n뒤 문단`, '\n뒤 문단', true],
    ['the JSON form', JSON.stringify({ error: SENTENCE }), '', true],
    ['an ordinary answer', '이 문단을 다듬었습니다. 이 서비스 안내는 없습니다.', null, false],
    ['ordinary JSON', '{"text": "이 문단"}', null, false],
  ])('the filter on %s', (_name, text, shown, found) => {
    for (const size of [1, 2, 5, 1000]) {
      let out = ''
      const filter = createFreePartnerOffTopicFilter((t) => (out += t))
      for (const piece of text.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g')) ?? [])
        filter.push(piece)
      filter.end()
      expect(filter.found).toBe(found)
      expect(out).toBe(shown ?? text)
    }
    expect(isFreePartnerOffTopicAnswer(text)).toBe(found)
  })

  it('a one-shot answer with the sentence in it reads as off_topic', () => {
    expect(withoutFreePartnerOffTopic(`설명.\n${SENTENCE}`)).toEqual({ text: '설명.', found: true })
    expect(withoutFreePartnerOffTopic('보통 답')).toEqual({ text: '보통 답', found: false })
  })

  it('withoutImages keeps a conversation with no image as it was', () => {
    const messages = [{ role: 'user' as const, text: 'a' }]
    expect(withoutImages(messages)).toEqual({ messages, dropped: false })
  })
})

describe('settings', () => {
  const base = (): AiSettings => normalizeAiSettings({})

  it('is usable only when turned on, and auto never lands on it', () => {
    const off = { ...base(), provider: FREE_PARTNER_ID } as AiSettings
    expect(isKeyProviderConfigured(off, FREE_PARTNER_ID)).toBe(false)
    expect(selectAiProvider(off, {})).toMatchObject({ connected: false, reason: 'not-configured' })
    const on = { ...off, freePartnerOn: true as const }
    expect(selectAiProvider(on, {})).toMatchObject({ connected: true, provider: FREE_PARTNER_ID })
    expect(selectAiProvider({ ...on, provider: 'auto' }, {})).toMatchObject({ connected: false })
  })

  it('a window cannot turn it on or off by saving', () => {
    const stored = { ...base(), freePartnerOn: true as const }
    const sent = sanitizeAiSettings({ ...base() })!
    expect(withStoredMainFields(sent, stored).freePartnerOn).toBe(true)
    const sentOn = sanitizeAiSettings({ ...base(), freePartnerOn: true })!
    expect(withStoredMainFields(sentOn, base()).freePartnerOn).toBeUndefined()
  })

  it('reads the switch from the file and keeps the token out of it', () => {
    expect(normalizeAiSettings({ providers: {}, freePartnerOn: true }).freePartnerOn).toBe(true)
    expect(
      normalizeAiSettings({ providers: {}, freePartnerOn: 'yes' }).freePartnerOn,
    ).toBeUndefined()
    expect(base().providers[FREE_PARTNER_ID]).toEqual({ apiKey: '', model: 'solar-free' })
  })
})

describe('what crosses IPC', () => {
  it('reads a status and drops anything else', () => {
    const status = freePartnerStatusOf({
      on: true,
      ready: true,
      busy: false,
      token: TOKEN,
      quota: { limit: 100, remaining: 3, resetsAt: 5 },
      stopped: { code: 'daily_limit', until: 5 },
    })
    expect(status).toEqual({
      on: true,
      ready: true,
      busy: false,
      quota: { limit: 100, remaining: 3, resetsAt: 5 },
      stopped: { code: 'daily_limit', until: 5 },
    })
    expect(freePartnerStatusOf(null)).toEqual({ on: false, ready: false, busy: false })
    // a policy that keeps it from starting crosses as one flag, nothing else
    expect(freePartnerStatusOf({ on: false, policyOff: true })).toEqual({
      on: false,
      ready: false,
      busy: false,
      policyOff: true,
    })
    expect(freePartnerStatusOf({ policyOff: 'yes' })).not.toHaveProperty('policyOff')
  })

  it('the window bridge turns on through the preload and reads the answer again', async () => {
    const enable = vi.fn(async () => ({
      ok: true,
      status: { on: true, ready: true, token: TOKEN },
    }))
    ;(globalThis as Record<string, unknown>)[FREE_SOLAR_BRIDGE_KEY] = {
      status: async () => null,
      enable,
    }
    try {
      const result = await freeSolarBridge()!.enable()
      expect(enable).toHaveBeenCalledOnce()
      expect(result).toEqual({ ok: true, status: { on: true, ready: true, busy: false } })
    } finally {
      delete (globalThis as Record<string, unknown>)[FREE_SOLAR_BRIDGE_KEY]
    }
  })

  it('reads quota headers and bodies', () => {
    const h = new Headers({
      'x-quota-limit': '100',
      'x-quota-remaining': '87',
      'x-quota-reset': '10',
    })
    expect(freePartnerQuotaFromHeaders(h)).toEqual({ limit: 100, remaining: 87, resetsAt: 10_000 })
    expect(freePartnerQuotaFromHeaders(new Headers())).toBeNull()
    expect(freePartnerQuotaFromBody({ limit: 100, remaining: 87, resets_at: 10 })).toEqual({
      limit: 100,
      remaining: 87,
      resetsAt: 10_000,
    })
  })

  it('maps every code to what the contract says', () => {
    expect(freePartnerActionOf(429, 'rate_limited')).toEqual({ kind: 'wait' })
    expect(freePartnerActionOf(429, 'capacity_exhausted')).toEqual({ kind: 'wait' })
    expect(freePartnerActionOf(503, 'store_unavailable')).toEqual({ kind: 'wait' })
    expect(freePartnerActionOf(502, 'upstream_unavailable')).toEqual({ kind: 'backoff' })
    expect(freePartnerActionOf(401, 'token_invalid')).toEqual({ kind: 'reissue' })
    expect(freePartnerActionOf(428, 'pow_required')).toEqual({ kind: 'pow' })
    expect(freePartnerActionOf(429, 'daily_limit')).toMatchObject({
      kind: 'stop',
      until: 'retry-after',
    })
    expect(freePartnerActionOf(503, undefined)).toMatchObject({ stop: 'unavailable' })
  })
})

describe("the person's own Upstage key", () => {
  it('is checked by listing models: refused is invalid, anything else is network', async () => {
    const answer = (status: number) =>
      vi.fn(async (_url: string, _init: RequestInit) => new Response('{}', { status }))
    const ok = answer(200)
    expect(await checkUpstageKey(' up_valid_key ', ok)).toEqual({ ok: true })
    expect(ok).toHaveBeenCalledWith(UPSTAGE_MODELS_URL, expect.objectContaining({ method: 'GET' }))
    expect(headerOf(ok.mock.calls[0]![1], 'authorization')).toBe('Bearer up_valid_key')
    expect(await checkUpstageKey('up_wrong_key', answer(401))).toEqual({
      ok: false,
      reason: 'invalid',
    })
    expect(await checkUpstageKey('up_wrong_key', answer(500))).toEqual({
      ok: false,
      reason: 'network',
    })
    const down = vi.fn(async () => {
      throw new Error('ECONNRESET')
    })
    expect(await checkUpstageKey('up_valid_key', down)).toEqual({ ok: false, reason: 'network' })
  })

  it('never sends something that is no key', async () => {
    const fetchSpy = vi.fn()
    expect(await checkUpstageKey('', fetchSpy)).toEqual({ ok: false, reason: 'invalid' })
    expect(await checkUpstageKey('has spaces inside', fetchSpy)).toEqual({
      ok: false,
      reason: 'invalid',
    })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('is saved as the Upstage key provider and put in use; removing it goes back to Solar Free', () => {
    const base = {
      ...normalizeAiSettings({ providers: {} }),
      provider: FREE_PARTNER_ID,
      freePartnerOn: true as const,
    }
    const keyed = withUpstageKey(base, 'up_mine', 'solar-pro4')
    expect(keyed.provider).toBe('upstage')
    expect(keyed.providers.upstage).toMatchObject({ apiKey: 'up_mine', model: 'solar-pro4' })
    const back = withoutUpstageKey(keyed)
    expect(back.provider).toBe(FREE_PARTNER_ID)
    expect(back.providers.upstage.apiKey).toBe('')
    // with Solar Free off, the selection goes back to auto instead
    expect(withoutUpstageKey({ ...keyed, freePartnerOn: undefined }).provider).toBe('auto')
    // another selection is left alone
    expect(withoutUpstageKey({ ...keyed, provider: 'openai' }).provider).toBe('openai')
  })

  it("the preload bridge uses the contract's window key and channels", () => {
    const source = readFileSync(
      join(__dirname, '../../electron-utils/src/free-solar-bridge.ts'),
      'utf8',
    )
    expect(source).toContain(`FREE_SOLAR_BRIDGE_KEY = '${FREE_SOLAR_BRIDGE_KEY}'`)
    for (const [name, channel] of Object.entries(FREE_PARTNER_IPC_CHANNELS)) {
      // turning off stays in Settings; turning on and the consent boxes are also on the start screens
      if (name === 'disable') continue
      expect(source, name).toContain(`${name}: '${channel}'`)
    }
  })
})
