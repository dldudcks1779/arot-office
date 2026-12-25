/**
 * Only a turn of the person's conversation is marked `interactive` (decision
 * 0192): a provider that may run only as an agent in front of the person
 * refuses everything else, so the mark must never reach a one-off text request.
 */
import { describe, expect, it, vi } from 'vitest'
import {
  AgentLoop,
  createIpcTransport,
  streamText,
  type AgentSkill,
  type AgentStreamCallbacks,
  type AgentStreamRequest,
  type AgentTransport,
  type IpcStreamChunk,
  type IpcStreamStart,
} from '../src'

function recorder(answer: (cb: AgentStreamCallbacks) => void) {
  const requests: AgentStreamRequest[] = []
  const transport: AgentTransport = {
    stream(request, cb) {
      requests.push(request)
      queueMicrotask(() => answer(cb))
      return { cancel: () => cb.onDone() }
    },
  }
  return { requests, transport }
}

const skill: AgentSkill = {
  id: 'test',
  systemPrompt: 'sys',
  tools: [],
  executeTool: () => ({ output: '', summary: '' }),
}

describe('the interactive mark', () => {
  it('is on the turns of a run and not on the summary that folds its history', async () => {
    const { requests, transport } = recorder((cb) => {
      cb.onDelta('answer '.repeat(40))
      cb.onDone()
    })
    let done: () => void = () => undefined
    const loop = new AgentLoop({
      transport,
      skill,
      compaction: { maxBytes: 300, keepRecentBytes: 10 },
      events: { onDone: () => done() },
    })
    for (const text of ['first '.repeat(40), 'second '.repeat(40), 'third']) {
      await new Promise<void>((resolve) => {
        done = resolve
        loop.run(text)
      })
    }
    const summaries = requests.filter((r) => r.skipContextGate)
    const turns = requests.filter((r) => !r.skipContextGate)
    expect(turns).toHaveLength(3)
    expect(turns.every((r) => r.interactive === true)).toBe(true)
    expect(summaries.length).toBeGreaterThan(0)
    expect(summaries.every((r) => r.interactive === undefined)).toBe(true)
  })

  it('is not on a one-off text request', async () => {
    const { requests, transport } = recorder((cb) => {
      cb.onDelta('page')
      cb.onDone()
    })
    await streamText({
      transport,
      system: 's',
      user: 'u',
      maxChars: 100,
      extract: (raw) => ({ text: raw }),
    })
    expect(requests).toHaveLength(1)
    expect(requests[0]).not.toHaveProperty('interactive')
  })
})

describe('createIpcTransport', () => {
  function ipc() {
    let listener: ((chunk: IpcStreamChunk) => void) | undefined
    const started: IpcStreamStart<object>[] = []
    const onStreamError = vi.fn()
    const transport = createIpcTransport<object>({
      onStream: (l) => {
        listener = l
        return () => undefined
      },
      start: (request) => {
        started.push(request)
      },
      cancel: () => undefined,
      getSettings: () => ({}),
      unknownErrorText: () => 'unknown',
      onStreamError,
    })
    const refuse = () =>
      listener?.({
        requestId: started.at(-1)!.requestId,
        type: 'error',
        error: 'chat only',
        errorCode: 'chat-only',
        errorProvider: 'antigravity',
      })
    return { transport, started, onStreamError, refuse }
  }
  const callbacks = () => ({
    onDelta: vi.fn(),
    onToolCall: vi.fn(),
    onDone: vi.fn(),
    onError: vi.fn(),
  })
  const base = { system: 's', messages: [], tools: [] }

  it('forwards the mark, and leaves it out of every other request', () => {
    const { transport, started } = ipc()
    transport.stream({ ...base, interactive: true }, callbacks())
    transport.stream(base, callbacks())
    expect(started[0]).toMatchObject({ interactive: true })
    expect(started[1]).not.toHaveProperty('interactive')
  })

  it('reports a refused text request, but not a refused history summary', () => {
    const text = ipc()
    const textCb = callbacks()
    text.transport.stream(base, textCb)
    text.refuse()
    expect(text.onStreamError).toHaveBeenCalledOnce()
    expect(textCb.onError).toHaveBeenCalledOnce()

    const summary = ipc()
    const summaryCb = callbacks()
    summary.transport.stream({ ...base, skipContextGate: true }, summaryCb)
    summary.refuse()
    expect(summary.onStreamError).not.toHaveBeenCalled()
    expect(summaryCb.onError).toHaveBeenCalledOnce()
  })
})
