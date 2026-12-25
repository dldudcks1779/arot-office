/**
 * Verifies that all four proxy installation entrypoints (shell, sheets, slides,
 * and CLI cloud) wire the shared proxy-routing dispatcher and AI route resolver
 * rather than installing a raw undici ProxyAgent directly.
 */
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { chatForProvider, setAiProxyRouteResolver } from '@genoffice/ai-provider'
import {
  installProxyRoutingDispatcher,
  PROXY_ROUTING_DISPATCHER_ROUTE_SYMBOL,
  redactProxyUrl,
} from '@genoffice/electron-utils/proxy-dispatcher'

const REPO_ROOT = resolve(__dirname, '..', '..', '..')

const readRepoFile = (relPath: string): string => readFileSync(join(REPO_ROOT, relPath), 'utf8')

describe('proxy bypass wiring across all four entrypoints', () => {
  const entrypoints = [
    { name: 'shell', path: 'apps/shell/src/main/index.ts', logsProxy: true },
    { name: 'sheets', path: 'apps/sheets/src/main/sheets-main.ts', logsProxy: true },
    { name: 'slides', path: 'apps/slides/src/main/slides-main.ts', logsProxy: true },
    { name: 'cli', path: 'packages/cli/src/cloud.ts', logsProxy: false },
  ] as const

  it.each(entrypoints)(
    '$name installs installProxyRoutingDispatcher and registers setAiProxyRouteResolver',
    ({ path, logsProxy }) => {
      const src = readRepoFile(path)
      expect(src).not.toContain('new ProxyAgent(')
      expect(src).not.toContain('setGlobalDispatcher(')
      expect(src).toContain("from '@genoffice/electron-utils/proxy-dispatcher'")
      expect(src).toContain('installProxyRoutingDispatcher(')
      expect(src).toContain('setAiProxyRouteResolver((url) => dispatcher.routeFor(url))')
      expect(src).toContain('resolveProxyUrlFromEnv')
      if (logsProxy) {
        expect(src).toContain('redactProxyUrl(proxyUrl)')
      }
    },
  )

  it('bundles @genoffice/electron-utils in shell, sheets, and slides main builds', () => {
    const shellCfg = readRepoFile('apps/shell/electron.vite.config.ts')
    expect(shellCfg).not.toContain('externalizeDepsPlugin')

    const sheetsCfg = readRepoFile('apps/sheets/electron.vite.config.ts')
    expect(sheetsCfg).toContain("'@genoffice/electron-utils'")
    expect(sheetsCfg).toContain("'@genoffice/ai-provider'")

    const slidesCfg = readRepoFile('apps/slides/electron.vite.config.ts')
    expect(slidesCfg).toContain("'@genoffice/electron-utils'")
  })
})

describe('wired proxy routing dispatcher and AI route resolver behavior', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    setAiProxyRouteResolver(null)
  })

  it('reaches loopback directly when installed with a dead proxy and tags AI failure routes', async () => {
    const undici = await import('undici')
    const prior = undici.getGlobalDispatcher()

    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
    })
    await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
    const { port } = server.address() as AddressInfo

    const dispatcher = await installProxyRoutingDispatcher({
      proxyUrl: 'http://alice:secret@127.0.0.1:1',
      noProxy: '.corp.internal, 192.168.0.0/16',
    })
    setAiProxyRouteResolver((url) => dispatcher.routeFor(url))

    try {
      const globalDispatcher = undici.getGlobalDispatcher() as unknown as Record<symbol, unknown>
      expect(typeof globalDispatcher[PROXY_ROUTING_DISPATCHER_ROUTE_SYMBOL]).toBe('function')

      // Loopback request bypasses the dead proxy via the installed global dispatcher.
      const res = await undici.fetch(`http://127.0.0.1:${port}/health`)
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: true })

      // Credential redaction for logs masks user:pass.
      expect(redactProxyUrl('http://alice:secret@127.0.0.1:1')).toBe('http://***@127.0.0.1:1')

      // AI fetch failure logs carry the dispatcher's route classification.
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const netErr = new TypeError('fetch failed')
      ;(netErr as { cause?: unknown }).cause = Object.assign(new Error('connect ECONNREFUSED'), {
        code: 'ECONNREFUSED',
      })
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(netErr))

      await expect(
        chatForProvider(
          'custom',
          { apiKey: '', model: 'llama3', baseUrl: 'http://127.0.0.1:11434/v1' },
          '',
          'ping',
        ),
      ).rejects.toThrow('fetch failed')
      expect(String(warn.mock.calls[0]?.[0] ?? '')).toContain('route=direct')

      warn.mockClear()
      await expect(
        chatForProvider('openai', { apiKey: 'sk-test', model: 'gpt-4o' }, '', 'ping'),
      ).rejects.toThrow('fetch failed')
      expect(String(warn.mock.calls[0]?.[0] ?? '')).toContain('route=proxy')
    } finally {
      undici.setGlobalDispatcher(prior)
      await dispatcher.close()
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
    }
  })
})
