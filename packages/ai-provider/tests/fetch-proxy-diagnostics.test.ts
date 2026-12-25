import { afterEach, describe, expect, it, vi } from 'vitest'
import * as mainExports from '../src/index'
import * as browserExports from '../src/browser'
import {
  AI_DEFAULT_USER_AGENT,
  aiFetch,
  setAiProxyRouteResolver,
  setAiTransientRetryDelays,
  setAiUserAgent,
  setRescueFetch,
} from '../src/fetch'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  setRescueFetch(null)
  setAiProxyRouteResolver(null)
  setAiUserAgent(AI_DEFAULT_USER_AGENT)
  setAiTransientRetryDelays(null)
})

describe('setAiProxyRouteResolver boundary and fetch diagnostics', () => {
  it('exports setAiProxyRouteResolver from the main entrypoint and keeps ./browser clean', () => {
    expect(typeof mainExports.setAiProxyRouteResolver).toBe('function')
    expect('setAiProxyRouteResolver' in browserExports).toBe(false)
  })

  it('logs hostname, direct/proxy route, network kind, and cause code on network failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const err = new TypeError('fetch failed')
    ;(err as { cause?: unknown }).cause = Object.assign(new Error('connect ECONNREFUSED'), {
      code: 'ECONNREFUSED',
    })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(err))

    setAiProxyRouteResolver((url) => (url.includes('127.0.0.1') ? 'direct' : 'proxy'))

    await expect(aiFetch('http://127.0.0.1:11434/v1/chat/completions', {})).rejects.toThrow()
    expect(warn).toHaveBeenCalledTimes(1)
    const directLine = String(warn.mock.calls[0]?.[0] ?? '')
    expect(directLine).not.toContain('\n')
    expect(directLine).toContain('127.0.0.1')
    expect(directLine).toContain('direct')
    expect(directLine).toContain('network')
    expect(directLine).toContain('ECONNREFUSED')

    warn.mockClear()
    const proxyErr = new TypeError('fetch failed')
    ;(proxyErr as { cause?: unknown }).cause = Object.assign(new Error('proxy connect failed'), {
      code: 'ERR_PROXY_CONNECTION_FAILED',
    })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(proxyErr))

    await expect(aiFetch('https://api.openai.com/v1/responses', {})).rejects.toThrow()
    expect(warn).toHaveBeenCalledTimes(1)
    const proxyLine = String(warn.mock.calls[0]?.[0] ?? '')
    expect(proxyLine).not.toContain('\n')
    expect(proxyLine).toContain('api.openai.com')
    expect(proxyLine).toContain('proxy')
    expect(proxyLine).toContain('network')
    expect(proxyLine).toContain('ERR_PROXY_CONNECTION_FAILED')
  })

  it('logs timeout failure kind when signal.aborted is true or cause is a connect timeout', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const controller = new AbortController()
    controller.abort(new DOMException('The operation timed out', 'TimeoutError'))
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new DOMException('The operation was aborted', 'AbortError')),
    )
    setAiProxyRouteResolver(() => 'proxy')

    await expect(
      aiFetch('https://api.anthropic.com/v1/messages', { signal: controller.signal }),
    ).rejects.toThrow()
    expect(warn).toHaveBeenCalledTimes(1)
    const abortLine = String(warn.mock.calls[0]?.[0] ?? '')
    expect(abortLine).not.toContain('\n')
    expect(abortLine).toContain('api.anthropic.com')
    expect(abortLine).toContain('proxy')
    expect(abortLine).toContain('timeout')
    expect(abortLine).toMatch(/code=(AbortError|TimeoutError|ABORT_ERR)/)

    warn.mockClear()
    const connectTimeout = new TypeError('fetch failed')
    ;(connectTimeout as { cause?: unknown }).cause = Object.assign(new Error('Connect Timeout'), {
      code: 'UND_ERR_CONNECT_TIMEOUT',
    })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(connectTimeout))
    setAiProxyRouteResolver(() => 'direct')

    await expect(aiFetch('https://generativelanguage.googleapis.com/v1beta', {})).rejects.toThrow()
    expect(warn).toHaveBeenCalledTimes(1)
    const timeoutLine = String(warn.mock.calls[0]?.[0] ?? '')
    expect(timeoutLine).toContain('generativelanguage.googleapis.com')
    expect(timeoutLine).toContain('direct')
    expect(timeoutLine).toContain('timeout')
    expect(timeoutLine).toContain('UND_ERR_CONNECT_TIMEOUT')
  })

  it('logs structured diagnostics before retrying via rescueFetch', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const err = new TypeError('fetch failed')
    ;(err as { cause?: unknown }).cause = Object.assign(new Error('reset'), { code: 'ECONNRESET' })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(err))
    const rescue = vi.fn().mockResolvedValue(new Response('ok'))
    setRescueFetch(rescue)
    setAiProxyRouteResolver(() => 'proxy')

    const res = await aiFetch('https://api.openai.com/v1/models', {})
    expect(await res.text()).toBe('ok')
    expect(rescue).toHaveBeenCalledOnce()
    expect(warn).toHaveBeenCalledTimes(1)
    const line = String(warn.mock.calls[0]?.[0] ?? '')
    expect(line).toContain('api.openai.com')
    expect(line).toContain('proxy')
    expect(line).toContain('network')
    expect(line).toContain('ECONNRESET')
  })

  it('never leaks credentials, API keys, headers, or request bodies into warning logs', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const leakyErr = new Error(
      'Request to https://alice:super-secret-pass@api.example.com:8443/v1?api_key=sk-query-9999 failed with Bearer sk-header-8888 body={"prompt":"TOP SECRET USER PROMPT"} ECONNRESET',
    )
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(leakyErr))
    setAiProxyRouteResolver(() => 'proxy')

    await expect(
      aiFetch('https://alice:super-secret-pass@api.example.com:8443/v1?api_key=sk-query-9999', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer sk-header-8888',
          'x-api-key': 'sk-ant-7777',
        },
        body: JSON.stringify({ prompt: 'TOP SECRET USER PROMPT' }),
      }),
    ).rejects.toThrow()

    expect(warn).toHaveBeenCalledTimes(1)
    const logged = warn.mock.calls[0]!.map(String).join(' ')
    expect(logged).toContain('api.example.com')
    expect(logged).toContain('proxy')
    expect(logged).toContain('network')
    expect(logged).toContain('ECONNRESET')

    for (const secret of [
      'alice',
      'super-secret-pass',
      'sk-query-9999',
      'sk-header-8888',
      'sk-ant-7777',
      'TOP SECRET USER PROMPT',
      'Bearer',
    ]) {
      expect(logged).not.toContain(secret)
    }
  })

  it('defaults to direct and survives malformed URLs or a throwing route resolver', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')))
    setAiProxyRouteResolver(() => {
      throw new Error('resolver exploded')
    })

    await expect(aiFetch('not-a-valid-url://user:secret@host', {})).rejects.toThrow('network down')
    expect(warn).toHaveBeenCalledTimes(1)
    const logged = warn.mock.calls[0]!.map(String).join(' ')
    expect(logged).toContain('host=unknown')
    expect(logged).toContain('route=direct')
    expect(logged).toContain('kind=network')
    expect(logged).not.toContain('secret')
  })
})
