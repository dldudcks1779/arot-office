import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Dispatcher } from 'undici'
import {
  createProxyRouteResolver,
  createProxyRoutingDispatcher,
  isLoopbackHost,
  parseNoProxy,
  redactProxyUrl,
  resolveProxyUrlFromEnv,
  shouldBypassProxy,
} from '../src/proxy-dispatcher'
import { fetchWithSsrfGuard } from '../src/safe-remote-url'

describe('isLoopbackHost', () => {
  it.each([
    'localhost',
    'LOCALHOST',
    'localhost.',
    'ollama.localhost',
    'a.b.localhost.',
    '127.0.0.1',
    '127.0.0.2',
    '127.255.255.254',
    '::1',
    '[::1]',
    '0:0:0:0:0:0:0:1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '[::ffff:127.0.0.1]',
    '0.0.0.0',
  ])('treats %s as loopback', (host) => {
    expect(isLoopbackHost(host)).toBe(true)
  })

  it.each([
    '',
    'api.openai.com',
    'notlocalhost',
    'localhost.example.com',
    '192.168.1.1',
    '10.0.0.1',
    '128.0.0.1',
    '8.8.8.8',
    '2001:db8::1',
  ])('does not treat %s as loopback', (host) => {
    expect(isLoopbackHost(host)).toBe(false)
  })
})

describe('shouldBypassProxy and parseNoProxy', () => {
  it('always bypasses loopback hosts even when NO_PROXY is empty', () => {
    for (const url of [
      'http://localhost:11434/api/tags',
      'http://LOCALHOST./v1/models',
      'http://llm.localhost:8080/v1/chat/completions',
      'http://127.0.0.1:11434/v1/models',
      'http://127.42.0.1:8080/health',
      'http://[::1]:11434/api/tags',
      'http://0.0.0.0:11434/api/tags',
    ]) {
      expect(shouldBypassProxy(url, '')).toBe(true)
    }
    expect(shouldBypassProxy('https://api.openai.com/v1/models', '')).toBe(false)
  })

  it('bypasses all hosts when NO_PROXY contains *', () => {
    expect(shouldBypassProxy('https://api.openai.com/v1/models', '*')).toBe(true)
    expect(shouldBypassProxy('https://api.anthropic.com/v1/messages', 'foo.local, *, bar')).toBe(
      true,
    )
  })

  it('matches exact hostnames and leading-dot / suffix domains case-insensitively', () => {
    const noProxy = 'api.internal, .Example.COM, Corp.Local'
    expect(shouldBypassProxy('https://api.internal/v1', noProxy)).toBe(true)
    expect(shouldBypassProxy('https://API.INTERNAL/v1', noProxy)).toBe(true)
    expect(shouldBypassProxy('https://sub.api.internal/v1', noProxy)).toBe(true)
    expect(shouldBypassProxy('https://evilapi.internal/v1', noProxy)).toBe(false)

    expect(shouldBypassProxy('https://sub.example.com/v1', noProxy)).toBe(true)
    expect(shouldBypassProxy('https://a.b.example.com/v1', noProxy)).toBe(true)
    expect(shouldBypassProxy('https://example.com/v1', noProxy)).toBe(true)
    expect(shouldBypassProxy('https://notexample.com/v1', noProxy)).toBe(false)
    expect(shouldBypassProxy('https://example.com.evil.org/v1', noProxy)).toBe(false)

    expect(shouldBypassProxy('http://llm.corp.local:11434/v1', noProxy)).toBe(true)
    expect(shouldBypassProxy('http://corp.local/v1', noProxy)).toBe(true)
  })

  it('matches optional port entries including default scheme ports and IPv6 literals', () => {
    const noProxy =
      'gw.example.com:8443, secure.example.com:443, plain.example.com:80, .dev.local:9000, [2001:db8::1]:8443, 2001:db8::2'
    expect(shouldBypassProxy('https://gw.example.com:8443/v1', noProxy)).toBe(true)
    expect(shouldBypassProxy('https://gw.example.com/v1', noProxy)).toBe(false)
    expect(shouldBypassProxy('http://gw.example.com:8080/v1', noProxy)).toBe(false)

    expect(shouldBypassProxy('https://secure.example.com/v1', noProxy)).toBe(true)
    expect(shouldBypassProxy('http://secure.example.com/v1', noProxy)).toBe(false)

    expect(shouldBypassProxy('http://plain.example.com/v1', noProxy)).toBe(true)
    expect(shouldBypassProxy('https://plain.example.com/v1', noProxy)).toBe(false)

    expect(shouldBypassProxy('http://ai.dev.local:9000/v1', noProxy)).toBe(true)
    expect(shouldBypassProxy('http://ai.dev.local:9001/v1', noProxy)).toBe(false)

    expect(shouldBypassProxy('https://[2001:db8::1]:8443/v1', noProxy)).toBe(true)
    expect(shouldBypassProxy('https://[2001:db8::1]/v1', noProxy)).toBe(false)

    // Bare IPv6 address must not misinterpret the last segment as a port.
    expect(shouldBypassProxy('http://[2001:db8::2]:9000/v1', noProxy)).toBe(true)
    expect(shouldBypassProxy('https://[2001:db8::2]/v1', noProxy)).toBe(true)
  })

  it('matches IPv4 and IPv6 CIDR ranges', () => {
    const noProxy = '192.168.0.0/16, 10.0.0.0/8, 172.16.0.0/12, fc00::/7'
    expect(shouldBypassProxy('http://192.168.1.50:11434/v1', noProxy)).toBe(true)
    expect(shouldBypassProxy('http://192.169.0.1:11434/v1', noProxy)).toBe(false)

    expect(shouldBypassProxy('http://10.20.30.40:8080/', noProxy)).toBe(true)
    expect(shouldBypassProxy('http://11.0.0.1:8080/', noProxy)).toBe(false)

    expect(shouldBypassProxy('http://172.16.0.1/', noProxy)).toBe(true)
    expect(shouldBypassProxy('http://172.31.255.254/', noProxy)).toBe(true)
    expect(shouldBypassProxy('http://172.32.0.1/', noProxy)).toBe(false)

    expect(shouldBypassProxy('http://[fd12:3456::1]:8080/', noProxy)).toBe(true)
    expect(shouldBypassProxy('http://[2001:db8::1]:8080/', noProxy)).toBe(false)
  })

  it('ignores malformed entries without breaking valid sibling entries', () => {
    const noProxy =
      '192.168.0.0/99, not-an-ip/16, [::1, host:notaport, host:99999, :8080, ., .., bad..host, http://bad.example, , valid.internal, 10.0.0.0/8, .corp.example'
    const matcher = parseNoProxy(noProxy)
    expect(matcher.matches('valid.internal', 443)).toBe(true)
    expect(matcher.matches('10.1.2.3', 8080)).toBe(true)
    expect(matcher.matches('sub.corp.example', 443)).toBe(true)
    expect(matcher.matches('api.openai.com', 443)).toBe(false)
  })

  it('reads NO_PROXY and lowercase no_proxy from env via createProxyRouteResolver', () => {
    const upper = createProxyRouteResolver({ env: { NO_PROXY: 'internal.local' } })
    expect(upper('http://internal.local:8080/')).toBe('direct')
    expect(upper('https://api.openai.com/v1/models')).toBe('proxy')

    const lower = createProxyRouteResolver({ env: { no_proxy: '192.168.0.0/16' } })
    expect(lower('http://192.168.1.5:11434/')).toBe('direct')
    expect(lower('https://api.openai.com/v1/models')).toBe('proxy')
  })
})

describe('createProxyRoutingDispatcher', () => {
  function fakeDispatcher() {
    return {
      dispatch: vi.fn(() => true),
      close: vi.fn(async () => {}),
      destroy: vi.fn(async () => {}),
    } as unknown as Dispatcher & {
      dispatch: ReturnType<typeof vi.fn>
      close: ReturnType<typeof vi.fn>
      destroy: ReturnType<typeof vi.fn>
    }
  }

  it('dispatches loopback and NO_PROXY targets to directDispatcher and remote hosts to proxyDispatcher', async () => {
    const direct = fakeDispatcher()
    const proxy = fakeDispatcher()
    const dispatcher = await createProxyRoutingDispatcher({
      proxyUrl: 'http://127.0.0.1:7890',
      noProxy: '192.168.0.0/16, .corp.internal',
      directDispatcher: direct,
      proxyDispatcher: proxy,
    })

    const handler = {} as Dispatcher.DispatchHandlers

    for (const origin of [
      'http://localhost:11434',
      'http://app.localhost:3000',
      'http://127.0.0.1:11434',
      'http://127.10.20.30:8000',
      'http://[::1]:11434',
      'http://0.0.0.0:11434',
      'http://192.168.1.42:11434',
      'https://llm.corp.internal',
    ]) {
      expect(dispatcher.routeFor(origin)).toBe('direct')
      dispatcher.dispatch({ origin, path: '/v1/models', method: 'GET' }, handler)
    }
    expect(direct.dispatch).toHaveBeenCalledTimes(8)
    expect(proxy.dispatch).not.toHaveBeenCalled()

    expect(dispatcher.routeFor('https://api.openai.com/v1/models')).toBe('proxy')
    dispatcher.dispatch(
      { origin: new URL('https://api.openai.com'), path: '/v1/models', method: 'GET' },
      handler,
    )
    expect(proxy.dispatch).toHaveBeenCalledTimes(1)

    await dispatcher.close()
    expect(direct.close).toHaveBeenCalledTimes(1)
    expect(proxy.close).toHaveBeenCalledTimes(1)
    expect(dispatcher.closed).toBe(true)

    await dispatcher.destroy(new Error('shutdown'))
    expect(direct.destroy).toHaveBeenCalledTimes(1)
    expect(proxy.destroy).toHaveBeenCalledTimes(1)
    expect(dispatcher.destroyed).toBe(true)
  })

  it('re-reads NO_PROXY dynamically when no explicit noProxy string is passed', async () => {
    const direct = fakeDispatcher()
    const proxy = fakeDispatcher()
    const env: NodeJS.ProcessEnv = {}
    const dispatcher = await createProxyRoutingDispatcher({
      proxyUrl: 'http://127.0.0.1:7890',
      env,
      directDispatcher: direct,
      proxyDispatcher: proxy,
    })

    expect(dispatcher.routeFor('https://llm.internal/v1')).toBe('proxy')
    env.NO_PROXY = 'llm.internal'
    expect(dispatcher.routeFor('https://llm.internal/v1')).toBe('direct')
    env.NO_PROXY = ''
    expect(dispatcher.routeFor('https://llm.internal/v1')).toBe('proxy')

    await dispatcher.close()
  })

  it('connects directly to a real loopback HTTP server even when proxyUrl is dead', async () => {
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo

    const undici = await import('undici')
    const dispatcher = await createProxyRoutingDispatcher({
      proxyUrl: 'http://127.0.0.1:1',
    })
    try {
      const resp = await undici.fetch(`http://127.0.0.1:${port}/api/tags`, { dispatcher })
      expect(resp.status).toBe(200)
      expect(await resp.json()).toEqual({ ok: true })
    } finally {
      await dispatcher.close()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })

  it('preserves SSRF guard behavior: proxied remote hops skip pinning, direct NO_PROXY hops pin, loopback stays blocked', async () => {
    const undici = await import('undici')
    const prior = undici.getGlobalDispatcher()
    const dispatcher = await createProxyRoutingDispatcher({
      proxyUrl: 'http://127.0.0.1:9',
      noProxy: '8.8.4.4, direct.example.com',
    })
    undici.setGlobalDispatcher(dispatcher)
    try {
      // Loopback and private IPs are still blocked by SSRF guard regardless of direct routing.
      const blockedFetch = vi.fn()
      await expect(
        fetchWithSsrfGuard('http://127.0.0.1:11434/api/tags', { fetchImpl: blockedFetch }),
      ).resolves.toBeNull()
      await expect(
        fetchWithSsrfGuard('http://localhost:8080/health', { fetchImpl: blockedFetch }),
      ).resolves.toBeNull()
      await expect(
        fetchWithSsrfGuard('http://192.168.1.10/secret', { fetchImpl: blockedFetch }),
      ).resolves.toBeNull()
      expect(blockedFetch).not.toHaveBeenCalled()

      // Route classification distinguishes proxied remote hosts from NO_PROXY direct hosts.
      expect(dispatcher.routeFor('https://www.alamy.com/x.png')).toBe('proxy')
      expect(dispatcher.routeFor('https://direct.example.com/x.png')).toBe('direct')
    } finally {
      undici.setGlobalDispatcher(prior)
      await dispatcher.close()
    }
  })
})

describe('resolveProxyUrlFromEnv and redactProxyUrl', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('picks the first valid http(s) proxy env variable in priority order', () => {
    expect(
      resolveProxyUrlFromEnv({
        HTTP_PROXY: 'http://http-proxy:8080',
        HTTPS_PROXY: 'http://https-proxy:8080',
      }),
    ).toBe('http://https-proxy:8080')
    expect(
      resolveProxyUrlFromEnv({
        https_proxy: 'socks5://ignored:1080',
        HTTP_PROXY: 'http://fallback:8080',
      }),
    ).toBe('http://fallback:8080')
    expect(resolveProxyUrlFromEnv({})).toBeNull()
  })

  it('strips user:pass credentials from proxy URLs', () => {
    expect(redactProxyUrl('http://alice:secret@proxy.corp:8080')).toBe('http://***@proxy.corp:8080')
    expect(redactProxyUrl('http://127.0.0.1:7890')).toBe('http://127.0.0.1:7890')
  })
})
