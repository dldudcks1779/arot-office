import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Dispatcher } from 'undici'
import { PROXY_ROUTING_DISPATCHER_ROUTE_SYMBOL } from '@genoffice/electron-utils/proxy-dispatcher'

describe('CLI cloud proxy bypass wiring', () => {
  let priorDispatcher: Dispatcher | null = null
  let installedDispatcher: Dispatcher | null = null

  afterEach(async () => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    const { setAiProxyRouteResolver } = await import('@genoffice/ai-provider')
    setAiProxyRouteResolver(null)
    if (priorDispatcher) {
      const undici = await import('undici')
      undici.setGlobalDispatcher(priorDispatcher)
      priorDispatcher = null
    }
    if (installedDispatcher) {
      await installedDispatcher.close()
      installedDispatcher = null
    }
    vi.resetModules()
  })

  it('routes loopback requests directly even when HTTPS_PROXY points to a dead proxy', async () => {
    const undici = await import('undici')
    priorDispatcher = undici.getGlobalDispatcher()

    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
    })
    await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
    const { port } = server.address() as AddressInfo

    try {
      const { prepareCloud } = await import('../src/cloud')
      await prepareCloud({
        HTTPS_PROXY: 'http://127.0.0.1:1',
        NO_PROXY: '192.168.0.0/16, .corp.local',
      })

      const current = undici.getGlobalDispatcher()
      installedDispatcher = current
      const routeFor = (current as unknown as Record<symbol, unknown>)[
        PROXY_ROUTING_DISPATCHER_ROUTE_SYMBOL
      ] as ((url: string | URL) => 'direct' | 'proxy') | undefined
      expect(typeof routeFor).toBe('function')
      expect(routeFor?.('http://localhost:11434/api/tags')).toBe('direct')
      expect(routeFor?.('http://192.168.1.50:11434/v1/models')).toBe('direct')
      expect(routeFor?.('https://ai.corp.local/v1/chat/completions')).toBe('direct')
      expect(routeFor?.('https://api.openai.com/v1/responses')).toBe('proxy')

      const res = await undici.fetch(`http://127.0.0.1:${port}/api/tags`)
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: true })
    } finally {
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
    }
  })

  it('registers the AI proxy route resolver so fetch failure logs distinguish direct vs proxy', async () => {
    const undici = await import('undici')
    priorDispatcher = undici.getGlobalDispatcher()

    const { prepareCloud } = await import('../src/cloud')
    const { chatForProvider } = await import('@genoffice/ai-provider')

    await prepareCloud({
      HTTPS_PROXY: 'http://127.0.0.1:7890',
      NO_PROXY: 'llm.internal',
    })
    installedDispatcher = undici.getGlobalDispatcher()

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const err = new TypeError('fetch failed')
    ;(err as { cause?: unknown }).cause = Object.assign(new Error('connect ECONNREFUSED'), {
      code: 'ECONNREFUSED',
    })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(err))

    await expect(
      chatForProvider(
        'custom',
        { apiKey: '', model: 'llama3', baseUrl: 'http://llm.internal:11434/v1' },
        '',
        'hello',
      ),
    ).rejects.toThrow('fetch failed')
    expect(String(warn.mock.calls[0]?.[0] ?? '')).toContain('route=direct')

    warn.mockClear()
    await expect(
      chatForProvider('openai', { apiKey: 'sk-test', model: 'gpt-4o' }, '', 'hello'),
    ).rejects.toThrow('fetch failed')
    expect(String(warn.mock.calls[0]?.[0] ?? '')).toContain('route=proxy')
  })

  it('leaves the global dispatcher untouched when no http(s) proxy is configured', async () => {
    const undici = await import('undici')
    const before = undici.getGlobalDispatcher()

    const { prepareCloud } = await import('../src/cloud')
    await prepareCloud({ ALL_PROXY: 'socks5://127.0.0.1:1080' })

    expect(undici.getGlobalDispatcher()).toBe(before)
  })
})
