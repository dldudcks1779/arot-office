/** A button's task done by the agent through tools (decision 0192). */
import { describe, expect, it, vi } from 'vitest'
import {
  runToolTask,
  type AgentStreamCallbacks,
  type AgentStreamRequest,
  type AgentTransport,
} from '../src'

const TOOL = {
  name: 'save',
  description: 'save',
  inputSchema: { type: 'object', properties: {} },
}

function transportOf(answer: (cb: AgentStreamCallbacks) => void | Promise<void>) {
  const requests: AgentStreamRequest[] = []
  const transport: AgentTransport = {
    stream(request, cb) {
      requests.push(request)
      queueMicrotask(() => void answer(cb))
      return { cancel: () => cb.onDone() }
    },
  }
  return { transport, requests }
}

describe('runToolTask', () => {
  it('runs the tools an ACP agent calls in one marked turn', async () => {
    const { transport, requests } = transportOf(async (cb) => {
      await cb.onLiveToolCall!({ id: '1', name: 'save', input: {} })
      cb.onDelta('saved')
      cb.onDone({ acpNative: true })
    })
    const execute = vi.fn(() => ({ output: 'ok', summary: 'save' }))
    const outcome = await runToolTask({
      transport,
      system: 's',
      instruction: 'go',
      tools: [TOOL],
      execute,
    })
    expect(outcome).toEqual({ status: 'done' })
    expect(execute).toHaveBeenCalledOnce()
    expect(requests).toHaveLength(1)
    expect(requests[0]!.interactive).toBe(true)
    expect(requests[0]!.tools.map((tool) => tool.name)).toEqual(['save'])
  })

  it('reports an error and a stop, and starts nothing once stopped', async () => {
    const failing = transportOf((cb) => cb.onError('limit reached'))
    const base = { system: 's', instruction: 'go', tools: [TOOL], execute: vi.fn() }
    expect(await runToolTask({ ...base, transport: failing.transport })).toEqual({
      status: 'failed',
      error: 'limit reached',
    })
    const hanging = transportOf(() => undefined)
    const controller = new AbortController()
    const running = runToolTask({
      ...base,
      transport: hanging.transport,
      signal: controller.signal,
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    controller.abort()
    expect(await running).toEqual({ status: 'stopped' })
    const again = transportOf(() => undefined)
    expect(
      await runToolTask({ ...base, transport: again.transport, signal: controller.signal }),
    ).toEqual({ status: 'stopped' })
    expect(again.requests).toHaveLength(0)
  })
})
