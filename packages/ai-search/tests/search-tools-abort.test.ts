import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultAiSettings } from '@genoffice/ai-provider'
import {
  abortMediaCalls,
  abortToolCall,
  webSearchTool,
  withToolCallSignal,
  type MediaCallSender,
} from '../src/index'
import { parallelMcpSearch } from '../src/parallel-mcp'

let dir = ''
const endpoint = 'https://search.parallel.ai/mcp'

function writeSettings(patch?: (s: ReturnType<typeof defaultAiSettings>) => void): string {
  const settings = defaultAiSettings()
  patch?.(settings)
  const file = join(dir, 'ai-settings.json')
  writeFileSync(file, JSON.stringify(settings))
  return file
}

let nextSenderId = 12_000
class FakeSender extends EventEmitter implements MediaCallSender {
  readonly id = ++nextSenderId
  destroyed = false
  isDestroyed(): boolean {
    return this.destroyed
  }
  destroy(): void {
    this.destroyed = true
    this.emit('destroyed')
  }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ai-search-abort-'))
  for (const key of [
    'SERPER_API_KEY',
    'SERPLY_API_KEY',
    'TAVILY_API_KEY',
    'PARALLEL_API_KEY',
    'EXA_API_KEY',
    'FIRECRAWL_API_KEY',
  ]) {
    vi.stubEnv(key, '')
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  if (dir) rmSync(dir, { recursive: true, force: true })
})

describe('webSearchTool AbortSignal cancellation', () => {
  it('aborts an in-flight Serper request immediately without falling back to other providers', async () => {
    const settingsPath = writeSettings((s) => {
      s.search!.provider = 'serper'
      s.search!.providers.serper.apiKey = 'test-serper-key'
    })
    const seenUrls: string[] = []
    let capturedSignal: AbortSignal | null | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof globalThis.fetch>((input, init) => {
        seenUrls.push(String(input))
        capturedSignal = init?.signal
        return new Promise<Response>((_resolve, reject) => {
          capturedSignal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          )
        })
      }),
    )

    const controller = new AbortController()
    const pending = webSearchTool(settingsPath, 'latest gdp', 6, { signal: controller.signal })
    await Promise.resolve()
    expect(seenUrls).toEqual(['https://google.serper.dev/search'])
    expect(capturedSignal?.aborted).toBe(false)

    controller.abort()
    const result = await pending
    expect(capturedSignal?.aborted).toBe(true)
    expect(result.method).toBe('error')
    expect(result.results).toEqual([])
    expect(result.error).toMatch(/cancel/i)
    // Must not fall through to Parallel or DuckDuckGo after cancellation.
    expect(seenUrls).toEqual(['https://google.serper.dev/search'])
  })

  it('aborts an in-flight keyless Parallel MCP request immediately and skips fallback', async () => {
    const settingsPath = writeSettings()
    const seenUrls: string[] = []
    let capturedSignal: AbortSignal | null | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof globalThis.fetch>((input, init) => {
        seenUrls.push(String(input))
        capturedSignal = init?.signal
        return new Promise<Response>((_resolve, reject) => {
          capturedSignal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          )
        })
      }),
    )

    const controller = new AbortController()
    const pending = webSearchTool(settingsPath, 'mcp abort test', 4, { signal: controller.signal })
    await vi.waitFor(() => {
      expect(seenUrls.length).toBeGreaterThan(0)
    })
    expect(seenUrls[0]).toBe(endpoint)

    controller.abort()
    const result = await pending
    expect(capturedSignal?.aborted).toBe(true)
    expect(result.method).toBe('error')
    expect(result.results).toEqual([])
    expect(result.error).toMatch(/cancel/i)
    expect(seenUrls.some((url) => url.includes('duckduckgo.com'))).toBe(false)
  })

  it('aborts an in-flight DuckDuckGo fallback request immediately', async () => {
    const settingsPath = writeSettings()
    const seenUrls: string[] = []
    let ddgSignal: AbortSignal | null | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof globalThis.fetch>((input, init) => {
        const url = String(input)
        seenUrls.push(url)
        if (url === endpoint) {
          return Promise.resolve(new Response('', { status: 503 }))
        }
        ddgSignal = init?.signal
        return new Promise<Response>((_resolve, reject) => {
          ddgSignal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          )
        })
      }),
    )

    const controller = new AbortController()
    const pending = webSearchTool(settingsPath, 'ddg abort test', 4, { signal: controller.signal })
    await vi.waitFor(() => {
      expect(ddgSignal).toBeDefined()
    })

    controller.abort()
    const result = await pending
    expect(ddgSignal?.aborted).toBe(true)
    expect(result.method).toBe('error')
    expect(result.results).toEqual([])
    expect(result.error).toMatch(/cancel/i)
  })

  it('returns a cancelled error without issuing any network call when signal is pre-aborted', async () => {
    const settingsPath = writeSettings()
    const fetchMock = vi.fn<typeof globalThis.fetch>()
    vi.stubGlobal('fetch', fetchMock)

    const controller = new AbortController()
    controller.abort()
    const result = await webSearchTool(settingsPath, 'pre-aborted', 4, {
      signal: controller.signal,
    })
    expect(result.method).toBe('error')
    expect(result.results).toEqual([])
    expect(result.error).toMatch(/cancel/i)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('parallelMcpSearch aborts its transport fetch when its AbortSignal fires', async () => {
    let mcpSignal: AbortSignal | null | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof globalThis.fetch>((_input, init) => {
        mcpSignal = init?.signal
        return new Promise<Response>((_resolve, reject) => {
          mcpSignal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          )
        })
      }),
    )

    const controller = new AbortController()
    const pending = parallelMcpSearch('direct abort', controller.signal).catch(() => null)
    await vi.waitFor(() => {
      expect(mcpSignal).toBeDefined()
    })
    controller.abort()
    await pending
    expect(mcpSignal?.aborted).toBe(true)
  })
})

describe('withToolCallSignal / abortToolCall', () => {
  function startCall(sender: MediaCallSender, callId?: string) {
    let signal!: AbortSignal
    let resolve!: (value: string) => void
    const promise = withToolCallSignal(sender, callId, (s) => {
      signal = s
      return new Promise<string>((r) => {
        resolve = r
      })
    })
    return { signal, resolve, promise }
  }

  it('aborts only the targeted (senderId, callId) without affecting sibling calls or other tabs', async () => {
    const tabA = new FakeSender()
    const tabB = new FakeSender()

    const callA1 = startCall(tabA, 'call-1')
    const callA2 = startCall(tabA, 'call-2')
    const callB1 = startCall(tabB, 'call-1')

    expect(abortToolCall(tabA.id, 'call-1')).toBe(true)
    expect(callA1.signal.aborted).toBe(true)
    expect(callA2.signal.aborted).toBe(false)
    expect(callB1.signal.aborted).toBe(false)

    callA1.resolve('cancelled')
    callA2.resolve('ok-a2')
    callB1.resolve('ok-b1')
    await expect(Promise.all([callA1.promise, callA2.promise, callB1.promise])).resolves.toEqual([
      'cancelled',
      'ok-a2',
      'ok-b1',
    ])
    expect(tabA.listenerCount('destroyed')).toBe(0)
    expect(tabB.listenerCount('destroyed')).toBe(0)
    expect(abortToolCall(tabA.id, 'call-1')).toBe(false)
    expect(abortToolCall(tabA.id, 'call-2')).toBe(false)
  })

  it('still aborts per-call signals when window-level abortMediaCalls or tab destruction fires', async () => {
    const tabStop = new FakeSender()
    const stopCall = startCall(tabStop, 'c-stop')
    abortMediaCalls(tabStop.id)
    expect(stopCall.signal.aborted).toBe(true)
    stopCall.resolve('stopped')
    await stopCall.promise

    const tabClose = new FakeSender()
    const closeCall = startCall(tabClose, 'c-close')
    tabClose.destroy()
    expect(closeCall.signal.aborted).toBe(true)
    // Tracking map entry is already purged on tab destroy even before promise settles.
    expect(abortToolCall(tabClose.id, 'c-close')).toBe(false)
    closeCall.resolve('closed')
    await closeCall.promise
    expect(tabClose.listenerCount('destroyed')).toBe(0)
  })
})
