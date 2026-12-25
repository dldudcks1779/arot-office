import { EventEmitter } from 'node:events'
import { tmpdir } from 'node:os'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AgentLoop,
  type AgentStreamCallbacks,
  type AgentStreamHandle,
  type AgentStreamRequest,
  type AgentTransport,
} from '@genoffice/agent-core'
import { createSearchSkill } from '../src/renderer/ai/search-skill'
import { IPC_CHANNELS } from '../src/shared/ipc-channels'

// ── Main-process IPC harness (for sheets-main ai:tool-cancel isolation tests) ──

type IpcHandler = (event: { sender: FakeContents }, ...args: unknown[]) => unknown
const ipcHandlers = new Map<string, IpcHandler>()
let lastContents: FakeContents
let nextContentsId = 1500

class FakeContents extends EventEmitter {
  id = ++nextContentsId
  destroyed = false
  isDestroyed = () => this.destroyed
  setWindowOpenHandler = vi.fn()
  loadURL = vi.fn()
  send = vi.fn()
  destroy(): void {
    this.destroyed = true
    this.emit('destroyed')
  }
}

vi.mock('electron', () => ({
  app: {
    getPath: () => tmpdir(),
    getName: () => 'sheets-test',
    getVersion: () => '0',
    getAppPath: () => tmpdir(),
    isPackaged: false,
    on: () => {},
    once: () => {},
    whenReady: () => new Promise(() => {}),
  },
  ipcMain: {
    handle: (channel: string, fn: IpcHandler) => ipcHandlers.set(channel, fn),
    on: () => {},
    removeHandler: () => {},
  },
  BrowserWindow: class {},
  Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
  WebContentsView: class {
    webContents = (lastContents = new FakeContents())
  },
  desktopCapturer: {},
  dialog: {},
  net: {},
  screen: {},
  session: {},
  shell: {},
  systemPreferences: {},
  webContents: { getAllWebContents: () => [], fromId: () => null },
}))

vi.mock('../src/main/xlsx-sidecar-client', () => ({
  XlsxSidecarClient: class {
    start(): void {}
    onProcessExit(): void {}
  },
}))

const readUrlToolMock = vi.fn()
const webSearchToolMock = vi.fn()
vi.mock('@genoffice/ai-search', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@genoffice/ai-search')>()),
  readUrlTool: (...args: unknown[]) => readUrlToolMock(...args),
  webSearchTool: (...args: unknown[]) => webSearchToolMock(...args),
}))

vi.mock('@genoffice/ai-provider/subscription', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@genoffice/ai-provider/subscription')>()),
  ensureSubscriptionIpc: () => ({}),
  sharedSubscriptionStatuses: () => ({}),
}))

import { createSheetsView } from '../src/main/sheets-main'

beforeAll(() => {
  createSheetsView({ includeAiHandlers: true })
})

beforeEach(() => {
  readUrlToolMock.mockReset()
  webSearchToolMock.mockReset()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('sheets search-skill per-call cancellation', () => {
  it('forwards callId and invokes cancelToolCall on abort for read_url, then removes listener', async () => {
    let resolveRead!: (value: unknown) => void
    const readUrl = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveRead = resolve
        }),
    )
    const cancelToolCall = vi.fn(async (_callId: string) => {})
    vi.stubGlobal('window', { desktopApi: { readUrl, cancelToolCall } })

    const skill = createSearchSkill()
    const controller = new AbortController()
    const pending = skill.executeTool(
      {
        id: 'read-call-1',
        name: 'read_url',
        input: { url: 'https://example.com/slow', offset: 0 },
      },
      controller.signal,
    )

    expect(readUrl).toHaveBeenCalledWith('https://example.com/slow', 0, 'read-call-1')
    expect(cancelToolCall).not.toHaveBeenCalled()

    controller.abort()
    expect(cancelToolCall).toHaveBeenCalledTimes(1)
    expect(cancelToolCall).toHaveBeenCalledWith('read-call-1')

    resolveRead({ ok: false, error: 'The read was cancelled.', errorCode: 'network' })
    const result = await pending
    expect(result.isError).toBe(true)

    // Listener is cleaned up after settlement: a second fresh call that settles normally does not fire cancelToolCall on later abort.
    cancelToolCall.mockClear()
    const controller2 = new AbortController()
    readUrl.mockResolvedValueOnce({
      ok: true,
      url: 'https://example.com/fast',
      text: 'ok',
      offset: 0,
      totalChars: 2,
      truncated: false,
    })
    const fast = await skill.executeTool(
      { id: 'read-call-2', name: 'read_url', input: { url: 'https://example.com/fast' } },
      controller2.signal,
    )
    expect(fast.isError).toBeUndefined()
    controller2.abort()
    expect(cancelToolCall).not.toHaveBeenCalled()
  })

  it('forwards callId and invokes cancelToolCall on abort for web_search, then removes listener', async () => {
    let resolveSearch!: (value: unknown) => void
    const webSearch = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveSearch = resolve
        }),
    )
    const cancelToolCall = vi.fn(async (_callId: string) => {})
    vi.stubGlobal('window', { desktopApi: { webSearch, cancelToolCall } })

    const skill = createSearchSkill()
    const controller = new AbortController()
    const pending = skill.executeTool(
      { id: 'search-call-1', name: 'web_search', input: { query: 'exchange rate', maxResults: 5 } },
      controller.signal,
    )

    expect(webSearch).toHaveBeenCalledWith('exchange rate', 5, 'search-call-1')
    controller.abort()
    expect(cancelToolCall).toHaveBeenCalledTimes(1)
    expect(cancelToolCall).toHaveBeenCalledWith('search-call-1')

    resolveSearch({ results: [], method: 'error', error: 'The search was cancelled.' })
    const result = await pending
    expect(result.isError).toBe(true)

    cancelToolCall.mockClear()
    const controller2 = new AbortController()
    webSearch.mockResolvedValueOnce({
      results: [{ title: 'FX', url: 'https://example.com', snippet: '1300' }],
      method: 'serper',
    })
    await skill.executeTool(
      { id: 'search-call-2', name: 'web_search', input: { query: 'fx' } },
      controller2.signal,
    )
    controller2.abort()
    expect(cancelToolCall).not.toHaveBeenCalled()
  })

  it('on AgentLoop read_url/web_search timeout, cancels only that tool call without cancelling the AI stream', async () => {
    const readUrl = vi.fn(() => new Promise(() => {}))
    const webSearch = vi.fn(() => new Promise(() => {}))
    const cancelToolCall = vi.fn(async (_callId: string) => {})
    const aiStreamCancel = vi.fn(async (_requestId: string) => {})
    vi.stubGlobal('window', {
      desktopApi: { readUrl, webSearch, cancelToolCall, aiStreamCancel },
    })

    let turn = 0
    const receivedToolResults: string[] = []
    const transport: AgentTransport = {
      stream(request: AgentStreamRequest, callbacks: AgentStreamCallbacks): AgentStreamHandle {
        turn += 1
        const currentTurn = turn
        queueMicrotask(() => {
          if (currentTurn === 1) {
            callbacks.onToolCall({
              id: 'tc-read-slow',
              name: 'read_url',
              input: { url: 'https://slow.example' },
            })
            callbacks.onDone()
            return
          }
          const lastToolMsg = [...request.messages].reverse().find((m) => m.role === 'tool')
          if (lastToolMsg && lastToolMsg.role === 'tool') {
            for (const r of lastToolMsg.results) receivedToolResults.push(r.output)
          }
          if (currentTurn === 2) {
            callbacks.onToolCall({
              id: 'tc-search-slow',
              name: 'web_search',
              input: { query: 'slow query' },
            })
            callbacks.onDone()
            return
          }
          callbacks.onDelta('Recovered without timed-out tools.')
          callbacks.onDone()
        })
        return {
          cancel: () => {
            void aiStreamCancel('stream-1')
          },
        }
      },
    }

    let finalReply = ''
    let resolveDone!: () => void
    let rejectDone!: (err: Error) => void
    const donePromise = new Promise<void>((resolve, reject) => {
      resolveDone = resolve
      rejectDone = reject
    })
    const loop = new AgentLoop({
      transport,
      skill: createSearchSkill(),
      toolTimeoutsMs: { read_url: 30, web_search: 30 },
      events: {
        onDone: (result) => {
          finalReply = result.text
          resolveDone()
        },
        onError: (err) => rejectDone(new Error(err)),
      },
    })

    loop.run('Check slow web sources')
    await donePromise

    expect(cancelToolCall).toHaveBeenCalledTimes(2)
    expect(cancelToolCall).toHaveBeenNthCalledWith(1, 'tc-read-slow')
    expect(cancelToolCall).toHaveBeenNthCalledWith(2, 'tc-search-slow')
    expect(aiStreamCancel).not.toHaveBeenCalled()
    expect(receivedToolResults).toHaveLength(2)
    expect(receivedToolResults[0]).toMatch(/timed out/i)
    expect(receivedToolResults[1]).toMatch(/timed out/i)
    expect(finalReply).toBe('Recovered without timed-out tools.')
  })
})

describe('sheets main ai:tool-cancel IPC handler', () => {
  it('aborts only the specified callId on ai:read-url and ai:web-search without aborting sibling calls', async () => {
    const sender = lastContents
    const readSignals: AbortSignal[] = []
    const readResolvers: Array<(v: unknown) => void> = []
    readUrlToolMock.mockImplementation((_path, _url, _offset, opts: { signal: AbortSignal }) => {
      readSignals.push(opts.signal)
      return new Promise((resolve) => readResolvers.push(resolve))
    })

    let searchSignal!: AbortSignal
    let resolveSearch!: (v: unknown) => void
    webSearchToolMock.mockImplementation((_path, _query, _max, opts: { signal: AbortSignal }) => {
      searchSignal = opts.signal
      return new Promise((resolve) => {
        resolveSearch = resolve
      })
    })

    const p1 = ipcHandlers.get('ai:read-url')!(
      { sender },
      'https://example.com/1',
      0,
      'call-read-1',
    )
    const p2 = ipcHandlers.get('ai:read-url')!(
      { sender },
      'https://example.com/2',
      0,
      'call-read-2',
    )
    const p3 = ipcHandlers.get('ai:web-search')!({ sender }, 'pricing', 6, 'call-search-1')

    expect(readSignals).toHaveLength(2)
    expect(readSignals[0]!.aborted).toBe(false)
    expect(readSignals[1]!.aborted).toBe(false)
    expect(searchSignal.aborted).toBe(false)

    await ipcHandlers.get(IPC_CHANNELS.aiToolCancel)!({ sender }, 'call-read-1')
    expect(readSignals[0]!.aborted).toBe(true)
    expect(readSignals[1]!.aborted).toBe(false)
    expect(searchSignal.aborted).toBe(false)

    await ipcHandlers.get(IPC_CHANNELS.aiToolCancel)!({ sender }, 'call-search-1')
    expect(searchSignal.aborted).toBe(true)
    expect(readSignals[1]!.aborted).toBe(false)

    readResolvers[0]!({ ok: false, error: 'The read was cancelled.', errorCode: 'network' })
    readResolvers[1]!({
      ok: true,
      url: 'https://example.com/2',
      text: 'ok',
      offset: 0,
      totalChars: 2,
      truncated: false,
    })
    resolveSearch({ results: [], method: 'error', error: 'The search was cancelled.' })
    await Promise.all([p1, p2, p3])
  })

  it('rejects ai:tool-cancel from an untrusted sender', async () => {
    const stranger = new FakeContents()
    expect(() => ipcHandlers.get(IPC_CHANNELS.aiToolCancel)!({ sender: stranger }, 'c1')).toThrow(
      'Untrusted IPC sender.',
    )
  })
})
