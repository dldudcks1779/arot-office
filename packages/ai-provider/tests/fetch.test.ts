import { afterEach, describe, expect, it, vi } from 'vitest'
import { PRODUCT_NAME, UPSTREAM_PRODUCT_NAME } from '@genoffice/i18n'
import {
  AI_DEFAULT_USER_AGENT,
  aiChatFetch,
  aiFetch,
  setAiChatBusyRetryDelays,
  setAiTransientRetryDelays,
  setAiUserAgent,
  setRescueFetch,
} from '../src/fetch'

afterEach(() => {
  vi.unstubAllGlobals()
  setRescueFetch(null)
  setAiUserAgent(AI_DEFAULT_USER_AGENT)
})

function sentHeaders(fetchMock: ReturnType<typeof vi.fn>): Headers {
  const init = fetchMock.mock.calls[0]![1] as RequestInit
  return new Headers(init.headers)
}

describe('aiFetch', () => {
  it('identifies the client to gateways that flag anonymous traffic', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('ok'))
    vi.stubGlobal('fetch', fetchMock)
    await aiFetch('https://x/', { headers: { Authorization: 'Bearer k' } })
    const headers = sentHeaders(fetchMock)
    // as this product, not as the project it is based on
    expect(headers.get('user-agent')).toBe(PRODUCT_NAME)
    expect(AI_DEFAULT_USER_AGENT).not.toContain(UPSTREAM_PRODUCT_NAME)
    expect(headers.get('authorization')).toBe('Bearer k')
  })

  it('lets the host refine the user agent and never overrides an explicit one', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('ok'))
    vi.stubGlobal('fetch', fetchMock)
    setAiUserAgent(`${PRODUCT_NAME}/1.2.3`)
    await aiFetch('https://x/', {})
    expect(sentHeaders(fetchMock).get('user-agent')).toBe(`${PRODUCT_NAME}/1.2.3`)

    fetchMock.mockClear()
    await aiFetch('https://x/', { headers: { 'User-Agent': 'custom/9' } })
    expect(sentHeaders(fetchMock).get('user-agent')).toBe('custom/9')
  })

  it('passes the same identified request to the rescue fetch', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('fetch failed')))
    const rescue = vi.fn().mockResolvedValue(new Response('rescued'))
    setRescueFetch(rescue)
    await aiFetch('https://x/', {})
    expect(sentHeaders(rescue).get('user-agent')).toBe(PRODUCT_NAME)
  })

  it('returns the primary response without touching the rescue path', async () => {
    const ok = new Response('ok')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok))
    const rescue = vi.fn()
    setRescueFetch(rescue)
    expect(await aiFetch('https://x/', {})).toBe(ok)
    expect(rescue).not.toHaveBeenCalled()
  })

  it('retries over the rescue fetch when the primary fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('fetch failed')))
    const ok = new Response('rescued')
    const rescue = vi.fn().mockResolvedValue(ok)
    setRescueFetch(rescue)
    expect(await aiFetch('https://x/', {})).toBe(ok)
    expect(rescue).toHaveBeenCalledOnce()
  })

  it('throws the primary error when no rescue fetch is set', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNRESET')))
    await expect(aiFetch('https://x/', {})).rejects.toThrow('ECONNRESET')
  })

  it('throws the primary error when the rescue fetch also fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('primary down')))
    setRescueFetch(vi.fn().mockRejectedValue(new Error('rescue down')))
    await expect(aiFetch('https://x/', {})).rejects.toThrow('primary down')
  })

  it('retries a 403 HTML block page over the rescue fetch', async () => {
    const blocked = () =>
      new Response('<!doctype html><title>Just a moment...</title>', {
        status: 403,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(blocked()))
    const ok = new Response('{}', { headers: { 'content-type': 'application/json' } })
    const rescue = vi.fn().mockResolvedValue(ok)
    setRescueFetch(rescue)
    expect(await aiFetch('https://gateway.example.com/api/x', { method: 'POST', body: '{}' })).toBe(
      ok,
    )
    expect(rescue).toHaveBeenCalledOnce()

    // still blocked on the rescue path: the primary answer stands
    const primary = blocked()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(primary))
    setRescueFetch(vi.fn().mockResolvedValue(blocked()))
    expect(await aiFetch('https://gateway.example.com/api/x', { body: '{}' })).toBe(primary)
  })

  it('tells a caller before it sends a request again, and why', async () => {
    const why: string[] = []
    const watch = { onResend: (reason: string) => void why.push(reason) }
    // the first try threw: whether it arrived is unknown
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('fetch failed')))
    setRescueFetch(vi.fn().mockResolvedValue(new Response('rescued')))
    await aiFetch('https://x/', { method: 'POST', body: 'a=1' }, watch)
    expect(why).toEqual(['failed'])
    // an edge block page: the service never saw the first try
    why.length = 0
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('<!doctype html>', {
          status: 403,
          headers: { 'content-type': 'text/html' },
        }),
      ),
    )
    setRescueFetch(vi.fn().mockResolvedValue(new Response('{}')))
    await aiFetch('https://x/', { method: 'POST', body: 'a=1' }, watch)
    expect(why).toEqual(['blocked'])
    // a request that goes out once tells nothing
    why.length = 0
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('ok')))
    await aiFetch('https://x/', {}, watch)
    expect(why).toEqual([])
  })

  it('does not treat an API 403 or a stream body as a block page', async () => {
    const denied = new Response('{"error":"forbidden"}', {
      status: 403,
      headers: { 'content-type': 'application/json' },
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(denied))
    const rescue = vi.fn()
    setRescueFetch(rescue)
    expect(await aiFetch('https://x/', { body: '{}' })).toBe(denied)
    expect(rescue).not.toHaveBeenCalled()

    const html = new Response('<html>', { status: 403, headers: { 'content-type': 'text/html' } })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(html))
    expect(await aiFetch('https://x/', { body: new ReadableStream() })).toBe(html)
    expect(rescue).not.toHaveBeenCalled()
  })

  it('does not retry an aborted request', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('aborted')))
    const rescue = vi.fn()
    setRescueFetch(rescue)
    const controller = new AbortController()
    controller.abort()
    await expect(aiFetch('https://x/', { signal: controller.signal })).rejects.toThrow('aborted')
    expect(rescue).not.toHaveBeenCalled()
  })
})

describe('aiFetch transient refusals', () => {
  afterEach(() => setAiTransientRetryDelays(null))

  it('tries a busy or per-minute-limited request again before giving up', async () => {
    setAiTransientRetryDelays([0, 0])
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('high demand', { status: 503 }))
      .mockResolvedValueOnce(new Response('{"error":"rate limited"}', { status: 429 }))
      .mockResolvedValueOnce(new Response('ok'))
    vi.stubGlobal('fetch', fetchMock)
    const response = await aiFetch('https://x/', { method: 'POST', body: '{}' })
    expect(await response.text()).toBe('ok')
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('tells a caller that a busy answer is sent again', async () => {
    setAiTransientRetryDelays([0, 0])
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response('high demand', { status: 503 }))
        .mockResolvedValueOnce(new Response('ok')),
    )
    const why: string[] = []
    await aiFetch(
      'https://x/',
      { method: 'POST', body: '{}' },
      { onResend: (reason) => void why.push(reason) },
    )
    expect(why).toEqual(['busy'])
  })

  it('hands back the last refusal once the retries are spent', async () => {
    setAiTransientRetryDelays([0])
    const fetchMock = vi.fn(async () => new Response('busy', { status: 503 }))
    vi.stubGlobal('fetch', fetchMock)
    const response = await aiFetch('https://x/', { method: 'POST', body: '{}' })
    expect(response.status).toBe(503)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("does not wait out today's used-up free allowance", async () => {
    setAiTransientRetryDelays([0, 0])
    const body = '{"error":{"message":"Rate limit exceeded: free-models-per-day"}}'
    const fetchMock = vi.fn(async () => new Response(body, { status: 429 }))
    vi.stubGlobal('fetch', fetchMock)
    const response = await aiFetch('https://x/', { method: 'POST', body: '{}' })
    expect(response.status).toBe(429)
    // the caller can still read the body that names the limit
    expect(await response.text()).toBe(body)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('stops retrying when the run is cancelled, and never resends a body it cannot replay', async () => {
    setAiTransientRetryDelays([60_000])
    const controller = new AbortController()
    const fetchMock = vi.fn(async () => new Response('busy', { status: 503 }))
    vi.stubGlobal('fetch', fetchMock)
    const pending = aiFetch('https://x/', { method: 'POST', body: '{}', signal: controller.signal })
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    controller.abort()
    expect((await pending).status).toBe(503)

    fetchMock.mockClear()
    setAiTransientRetryDelays([0])
    const stream = new ReadableStream({ start: (c) => c.close() })
    await aiFetch('https://x/', { method: 'POST', body: stream, duplex: 'half' } as RequestInit)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('does not wait for a Retry-After longer than a short pause', async () => {
    setAiTransientRetryDelays([0])
    const fetchMock = vi.fn(
      async () => new Response('slow down', { status: 429, headers: { 'Retry-After': '120' } }),
    )
    vi.stubGlobal('fetch', fetchMock)
    expect((await aiFetch('https://x/', {})).status).toBe(429)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('aiChatFetch waits out per-minute limits', () => {
  afterEach(() => {
    setAiChatBusyRetryDelays(null)
    vi.useRealTimers()
  })

  const limited = (
    headers: Record<string, string>,
    body = '{"error":{"message":"request limit"}}',
  ) => new Response(body, { status: 429, headers })

  it("waits for the vendor's retry-after time beside a used-up token limit", async () => {
    vi.useFakeTimers()
    const now = Date.now()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        limited({
          'x-upstage-ratelimit-remaining-requests': '98',
          'x-upstage-ratelimit-reset-requests': String(Math.floor(now / 1000) + 1),
          'x-upstage-ratelimit-remaining-tokens': '0',
          'x-upstage-ratelimit-reset-tokens': String(Math.floor(now / 1000) + 62),
          'x-upstage-ratelimit-retry-after-tokens': String(Math.floor(now / 1000) + 30),
        }),
      )
      .mockResolvedValueOnce(new Response('ok'))
    vi.stubGlobal('fetch', fetchMock)
    const touch = vi.fn()
    const pending = aiChatFetch({ touch }, 'https://x/', { method: 'POST', body: '{}' })
    await vi.advanceTimersByTimeAsync(20_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    // the turn's watchdog was held open for the wait
    expect(touch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(12_000)
    expect(await (await pending).text()).toBe('ok')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('waits out a Retry-After of a whole minute, the most a per-minute limit asks', async () => {
    vi.useFakeTimers()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(limited({ 'retry-after': '60' }))
      .mockResolvedValueOnce(new Response('ok'))
    vi.stubGlobal('fetch', fetchMock)
    const pending = aiChatFetch({ touch: () => {} }, 'https://x/', { method: 'POST', body: '{}' })
    await vi.advanceTimersByTimeAsync(59_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect((await pending).status).toBe(200)
  })

  it('waits at least the schedule step when the vendor says to retry now', async () => {
    vi.useFakeTimers()
    setAiChatBusyRetryDelays([2000, 5000])
    const now = Date.now()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        limited({
          'x-upstage-ratelimit-remaining-tokens': '0',
          'x-upstage-ratelimit-retry-after-tokens': String(Math.floor(now / 1000) - 1),
        }),
      )
      .mockResolvedValueOnce(new Response('ok'))
    vi.stubGlobal('fetch', fetchMock)
    const pending = aiChatFetch({ touch: () => {} }, 'https://x/', { method: 'POST', body: '{}' })
    await vi.advanceTimersByTimeAsync(1_500)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect((await pending).status).toBe(200)
  })

  it('treats a window reset as an upper bound and retries on the schedule before it', async () => {
    vi.useFakeTimers()
    setAiChatBusyRetryDelays([2000, 5000])
    const now = Date.now()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        limited({
          'x-upstage-ratelimit-remaining-tokens': '0',
          // the minute window ends after the 60-second single-wait limit
          'x-upstage-ratelimit-reset-tokens': String(Math.floor(now / 1000) + 62),
        }),
      )
      .mockResolvedValueOnce(new Response('ok'))
    vi.stubGlobal('fetch', fetchMock)
    const pending = aiChatFetch({ touch: () => {} }, 'https://x/', { method: 'POST', body: '{}' })
    await vi.advanceTimersByTimeAsync(2_100)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect((await pending).status).toBe(200)
  })

  it('reads reset durations like 1s and gives up on one past the whole wait budget', async () => {
    vi.useFakeTimers()
    const short = vi
      .fn()
      .mockResolvedValueOnce(
        limited({ 'x-ratelimit-remaining-tokens': '0', 'x-ratelimit-reset-tokens': '1s' }),
      )
      .mockResolvedValueOnce(new Response('ok'))
    vi.stubGlobal('fetch', short)
    const pending = aiChatFetch({ touch: () => {} }, 'https://x/', { method: 'POST', body: '{}' })
    await vi.advanceTimersByTimeAsync(2_000)
    expect((await pending).status).toBe(200)

    const long = vi.fn(async () =>
      limited({ 'x-ratelimit-remaining-requests': '0', 'x-ratelimit-reset-requests': '6m0s' }),
    )
    vi.stubGlobal('fetch', long)
    const refused = await aiChatFetch({ touch: () => {} }, 'https://x/', {
      method: 'POST',
      body: '{}',
    })
    expect(refused.status).toBe(429)
    expect(long).toHaveBeenCalledTimes(1)
  })

  it('keeps trying past the short default when no time is named', async () => {
    setAiChatBusyRetryDelays([0, 0, 0, 0, 0])
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(limited({}))
      .mockResolvedValueOnce(limited({}))
      .mockResolvedValueOnce(limited({}))
      .mockResolvedValueOnce(new Response('ok'))
    vi.stubGlobal('fetch', fetchMock)
    const response = await aiChatFetch({ touch: () => {} }, 'https://x/', {
      method: 'POST',
      body: '{}',
    })
    expect(await response.text()).toBe('ok')
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it("still does not wait out today's used-up free allowance", async () => {
    setAiChatBusyRetryDelays([0, 0])
    const body = '{"error":{"message":"Rate limit exceeded: free-models-per-day"}}'
    const fetchMock = vi.fn(async () => limited({}, body))
    vi.stubGlobal('fetch', fetchMock)
    const response = await aiChatFetch({ touch: () => {} }, 'https://x/', {
      method: 'POST',
      body: '{}',
    })
    expect(response.status).toBe(429)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
