import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AgentLoop,
  COMPLETED_VIA_TOOLS_TEXT,
  DEFAULT_MAX_STALL_TURNS,
  DEFAULT_MAX_TURNS,
  DEFAULT_TOOL_TIMEOUTS_MS,
  type AgentMessage,
  type AgentSkill,
  type AgentStreamCallbacks,
  type AgentToolCall,
  type AgentTransport,
  type ToolExecution,
} from '../src'

function scriptedTransport(script: Array<(cb: AgentStreamCallbacks) => void>): AgentTransport & {
  requests: Array<{ messages: AgentMessage[]; toolCount: number }>
  cancels: number
} {
  let turn = 0
  const transport = {
    requests: [] as Array<{ messages: AgentMessage[]; toolCount: number }>,
    cancels: 0,
    stream(
      request: { system: string; messages: AgentMessage[]; tools: unknown[] },
      cb: AgentStreamCallbacks,
    ) {
      transport.requests.push({
        messages: structuredClone(request.messages),
        toolCount: request.tools.length,
      })
      const step = script[turn++]
      if (step) queueMicrotask(() => step(cb))
      return {
        cancel: () => {
          transport.cancels++
          queueMicrotask(() => cb.onDone())
        },
      }
    },
  }
  return transport
}

function makeSkill(
  tools: AgentSkill['tools'],
  execute: (call: AgentToolCall, signal?: AbortSignal) => ToolExecution | Promise<ToolExecution>,
): AgentSkill {
  return {
    id: 'test',
    systemPrompt: 'system',
    tools,
    executeTool: execute,
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

afterEach(() => {
  vi.useRealTimers()
})

describe('AgentLoop stall auto-finish', () => {
  it('exports expected default stall and timeout constants', () => {
    expect(DEFAULT_MAX_TURNS).toBe(100)
    expect(DEFAULT_MAX_STALL_TURNS).toBe(6)
    expect(DEFAULT_TOOL_TIMEOUTS_MS).toEqual({
      read_url: 35_000,
      web_search: 20_000,
    })
  })

  it('auto-finishes immediately after DEFAULT_MAX_STALL_TURNS non-substantive turns following a mutation and preserves history', async () => {
    const steps: Array<(cb: AgentStreamCallbacks) => void> = [
      (cb) => {
        cb.onUsage?.({ inputTokens: 100, outputTokens: 20 })
        cb.onToolCall({ id: 'w1', name: 'write_content', input: { text: 'v1' } })
        cb.onDone()
      },
      ...Array.from({ length: 8 }, (_, i) => (cb: AgentStreamCallbacks) => {
        cb.onUsage?.({ inputTokens: 10, outputTokens: 5 })
        cb.onToolCall({ id: `r${i}`, name: 'inspect', input: { page: i } })
        cb.onDone()
      }),
    ]
    const transport = scriptedTransport(steps)
    const onDone = vi.fn()
    const onError = vi.fn()
    const onToolExecuted = vi.fn()
    const skill = makeSkill(
      [
        { name: 'write_content', description: 'write', inputSchema: { type: 'object' } },
        { name: 'inspect', description: 'read', inputSchema: { type: 'object' } },
      ],
      (call) =>
        call.name === 'write_content'
          ? { output: 'wrote v1', summary: 'write', mutated: true }
          : { output: `inspected ${String(call.input.page)}`, summary: 'inspect', mutated: false },
    )
    const loop = new AgentLoop({
      transport,
      skill,
      events: { onDone, onError, onToolExecuted },
    })

    loop.run('build report')
    for (let i = 0; i < 20; i++) await flush()

    // 1 substantive write turn + 6 read-only turns; no extra finalizing model call
    expect(transport.requests).toHaveLength(7)
    expect(onError).not.toHaveBeenCalled()
    expect(onToolExecuted).toHaveBeenCalledTimes(7)
    expect(loop.busy).toBe(false)
    expect(onDone).toHaveBeenCalledWith({
      text: '',
      cancelled: false,
      turnLimit: true,
      stalled: true,
      usage: { inputTokens: 160, outputTokens: 50 },
    })
    // History is preserved (not rolled back) and ends with a non-empty assistant turn
    expect(loop.messages.length).toBe(1 + 7 * 2 + 1)
    expect(loop.messages.at(-1)).toEqual({
      role: 'assistant',
      text: COMPLETED_VIA_TOOLS_TEXT,
    })

    // Follow-up run works cleanly on the preserved history
    const followUp = scriptedTransport([
      (cb) => {
        cb.onDelta('Follow-up ok')
        cb.onDone()
      },
    ])
    const onDone2 = vi.fn()
    const loop2 = new AgentLoop({
      transport: followUp,
      skill,
      events: { onDone: onDone2 },
    })
    loop2.restore(loop.messages)
    loop2.run('next question')
    await flush()
    expect(onDone2).toHaveBeenCalledWith({
      text: 'Follow-up ok',
      cancelled: false,
      turnLimit: false,
    })
  })

  it('preserves turnText in onDone and history when the stalling turn emitted text', async () => {
    const transport = scriptedTransport([
      (cb) => {
        cb.onToolCall({ id: 'w1', name: 'write_content', input: {} })
        cb.onDone()
      },
      (cb) => {
        cb.onToolCall({ id: 'r1', name: 'inspect', input: { n: 1 } })
        cb.onDone()
      },
      (cb) => {
        cb.onDelta('Checking layout one more time.')
        cb.onToolCall({ id: 'r2', name: 'inspect', input: { n: 2 } })
        cb.onDone()
      },
    ])
    const onDone = vi.fn()
    const skill = makeSkill(
      [
        { name: 'write_content', description: 'write', inputSchema: { type: 'object' } },
        { name: 'inspect', description: 'read', inputSchema: { type: 'object' } },
      ],
      (call) =>
        call.name === 'write_content'
          ? { output: 'ok', summary: 'write', mutated: true }
          : { output: `view ${String(call.input.n)}`, summary: 'inspect' },
    )
    const loop = new AgentLoop({
      transport,
      skill,
      maxStallTurns: 2,
      events: { onDone },
    })

    loop.run('build')
    for (let i = 0; i < 10; i++) await flush()

    expect(transport.requests).toHaveLength(3)
    expect(onDone).toHaveBeenCalledWith({
      text: 'Checking layout one more time.',
      cancelled: false,
      turnLimit: true,
      stalled: true,
    })
    expect(loop.messages.at(-1)).toEqual({
      role: 'assistant',
      text: 'Checking layout one more time.',
    })
  })

  it('counts formatting-only mutations (mutated: true, substantive: false) toward stall limit', async () => {
    const transport = scriptedTransport(
      Array.from({ length: 8 }, (_, i) => (cb: AgentStreamCallbacks) => {
        cb.onToolCall({ id: `f${i}`, name: 'format_style', input: { width: 100 + i } })
        cb.onDone()
      }),
    )
    const onDone = vi.fn()
    const onError = vi.fn()
    const skill = makeSkill(
      [{ name: 'format_style', description: 'style', inputSchema: { type: 'object' } }],
      (call) => ({
        output: `styled ${String(call.input.width)}`,
        summary: 'format',
        mutated: true,
        substantive: false,
      }),
    )
    const loop = new AgentLoop({
      transport,
      skill,
      events: { onDone, onError },
    })

    loop.run('polish widths')
    for (let i = 0; i < 20; i++) await flush()

    expect(transport.requests).toHaveLength(DEFAULT_MAX_STALL_TURNS)
    expect(onError).not.toHaveBeenCalled()
    expect(onDone).toHaveBeenCalledWith({
      text: '',
      cancelled: false,
      turnLimit: true,
      stalled: true,
    })
  })

  it('resets the stall counter on every substantive turn so long multi-turn builds never false-trigger', async () => {
    // 3 rounds of: 1 substantive write + 5 non-substantive inspect/format turns, then final answer = 19 turns total
    const script: Array<(cb: AgentStreamCallbacks) => void> = []
    for (let round = 0; round < 3; round++) {
      script.push((cb) => {
        cb.onToolCall({ id: `w${round}`, name: 'write_slide', input: { slide: round } })
        cb.onDone()
      })
      for (let k = 0; k < 5; k++) {
        script.push((cb) => {
          cb.onToolCall({
            id: `f${round}_${k}`,
            name: k % 2 === 0 ? 'inspect' : 'format_style',
            input: { round, k },
          })
          cb.onDone()
        })
      }
    }
    script.push((cb) => {
      cb.onDelta('All 3 slides complete.')
      cb.onDone()
    })

    const transport = scriptedTransport(script)
    const onDone = vi.fn()
    const onError = vi.fn()
    const skill = makeSkill(
      [
        { name: 'write_slide', description: 'write', inputSchema: { type: 'object' } },
        { name: 'inspect', description: 'read', inputSchema: { type: 'object' } },
        { name: 'format_style', description: 'style', inputSchema: { type: 'object' } },
      ],
      (call) => {
        if (call.name === 'write_slide') {
          return { output: `slide ${String(call.input.slide)}`, summary: 'write', mutated: true }
        }
        if (call.name === 'format_style') {
          return {
            output: `styled ${String(call.input.round)}-${String(call.input.k)}`,
            summary: 'style',
            mutated: true,
            substantive: false,
          }
        }
        return {
          output: `view ${String(call.input.round)}-${String(call.input.k)}`,
          summary: 'read',
        }
      },
    )
    const loop = new AgentLoop({ transport, skill, events: { onDone, onError } })

    loop.run('make 3 slides')
    for (let i = 0; i < 40; i++) await flush()

    expect(transport.requests).toHaveLength(19)
    expect(onError).not.toHaveBeenCalled()
    expect(onDone).toHaveBeenCalledWith({
      text: 'All 3 slides complete.',
      cancelled: false,
      turnLimit: false,
    })
  })

  it('resets stall counter when a non-mutating tool explicitly marks substantive: true', async () => {
    const script: Array<(cb: AgentStreamCallbacks) => void> = [
      (cb) => {
        cb.onToolCall({ id: 'w0', name: 'write_content', input: {} })
        cb.onDone()
      },
      (cb) => {
        cb.onToolCall({ id: 'r1', name: 'inspect', input: { n: 1 } })
        cb.onDone()
      },
      (cb) => {
        cb.onToolCall({ id: 'p1', name: 'substantive_step', input: {} })
        cb.onDone()
      },
      (cb) => {
        cb.onToolCall({ id: 'r2', name: 'inspect', input: { n: 2 } })
        cb.onDone()
      },
      (cb) => {
        cb.onDelta('Completed after reset')
        cb.onDone()
      },
    ]
    const transport = scriptedTransport(script)
    const onDone = vi.fn()
    const skill = makeSkill(
      [
        { name: 'write_content', description: 'write', inputSchema: { type: 'object' } },
        { name: 'inspect', description: 'read', inputSchema: { type: 'object' } },
        { name: 'substantive_step', description: 'step', inputSchema: { type: 'object' } },
      ],
      (call) => {
        if (call.name === 'write_content') return { output: 'w', summary: 'w', mutated: true }
        if (call.name === 'substantive_step') {
          return { output: 'step', summary: 'step', mutated: false, substantive: true }
        }
        return { output: `view ${String(call.input.n)}`, summary: 'read' }
      },
    )
    const loop = new AgentLoop({ transport, skill, maxStallTurns: 2, events: { onDone } })

    loop.run('work')
    for (let i = 0; i < 15; i++) await flush()

    expect(onDone).toHaveBeenCalledWith({
      text: 'Completed after reset',
      cancelled: false,
      turnLimit: false,
    })
  })

  it('respects maxStallTurns: 0 to disable stall detection', async () => {
    const script: Array<(cb: AgentStreamCallbacks) => void> = [
      (cb) => {
        cb.onToolCall({ id: 'w0', name: 'write_content', input: {} })
        cb.onDone()
      },
      ...Array.from({ length: 8 }, (_, i) => (cb: AgentStreamCallbacks) => {
        cb.onToolCall({ id: `r${i}`, name: 'inspect', input: { i } })
        cb.onDone()
      }),
      (cb) => {
        cb.onDelta('Done after 8 inspects')
        cb.onDone()
      },
    ]
    const transport = scriptedTransport(script)
    const onDone = vi.fn()
    const skill = makeSkill(
      [
        { name: 'write_content', description: 'write', inputSchema: { type: 'object' } },
        { name: 'inspect', description: 'read', inputSchema: { type: 'object' } },
      ],
      (call) =>
        call.name === 'write_content'
          ? { output: 'wrote', summary: 'write', mutated: true }
          : { output: `view ${String(call.input.i)}`, summary: 'read' },
    )
    const loop = new AgentLoop({
      transport,
      skill,
      maxStallTurns: 0,
      events: { onDone },
    })

    loop.run('go')
    for (let i = 0; i < 25; i++) await flush()

    expect(onDone).toHaveBeenCalledWith({
      text: 'Done after 8 inspects',
      cancelled: false,
      turnLimit: false,
    })
  })

  it('does not falsely stall pure read-only research runs with no mutations', async () => {
    const script: Array<(cb: AgentStreamCallbacks) => void> = [
      ...Array.from({ length: 8 }, (_, i) => (cb: AgentStreamCallbacks) => {
        cb.onToolCall({ id: `r${i}`, name: 'read_page', input: { page: i + 1 } })
        cb.onDone()
      }),
      (cb) => {
        cb.onDelta('Summary of all 8 pages.')
        cb.onDone()
      },
    ]
    const transport = scriptedTransport(script)
    const onDone = vi.fn()
    const onError = vi.fn()
    const skill = makeSkill(
      [{ name: 'read_page', description: 'read', inputSchema: { type: 'object' } }],
      (call) => ({ output: `content of page ${String(call.input.page)}`, summary: 'read' }),
    )
    const loop = new AgentLoop({ transport, skill, events: { onDone, onError } })

    loop.run('summarize all 8 pages')
    for (let i = 0; i < 25; i++) await flush()

    expect(onError).not.toHaveBeenCalled()
    expect(onDone).toHaveBeenCalledWith({
      text: 'Summary of all 8 pages.',
      cancelled: false,
      turnLimit: false,
    })
  })
})

describe('AgentLoop askForReply', () => {
  const tools = [
    { name: 'write_content', description: 'write', inputSchema: { type: 'object' } },
    { name: 'inspect', description: 'read', inputSchema: { type: 'object' } },
  ]
  const skill = () =>
    makeSkill(tools, (call) =>
      call.name === 'write_content'
        ? { output: 'wrote', summary: 'write', mutated: true }
        : { output: `inspected ${String(call.input.page)}`, summary: 'inspect', mutated: false },
    )
  const write = (cb: AgentStreamCallbacks) => {
    cb.onToolCall({ id: 'w1', name: 'write_content', input: {} })
    cb.onDone()
  }
  const answer = (cb: AgentStreamCallbacks) => {
    cb.onDelta('Kim has the top score.')
    cb.onDone()
  }

  it('gives a run ended for making no progress one turn without tools to answer', async () => {
    const transport = scriptedTransport([
      write,
      ...Array.from({ length: 6 }, (_, i) => (cb: AgentStreamCallbacks) => {
        cb.onDelta('Let me check again.')
        cb.onToolCall({ id: `r${i}`, name: 'inspect', input: { page: i } })
        cb.onDone()
      }),
      answer,
    ])
    const onDone = vi.fn()
    const loop = new AgentLoop({ transport, skill: skill(), askForReply: true, events: { onDone } })
    loop.run('who has the top score? colour it')
    for (let i = 0; i < 20; i++) await flush()
    expect(transport.requests).toHaveLength(8)
    expect(transport.requests[7]!.toolCount).toBe(0)
    // a free service counts a call that ends with a user message as one more conversation
    const asked = transport.requests[7]!.messages.at(-1)!
    expect(asked.role).toBe('tool')
    expect(JSON.stringify(asked)).toContain('has not been answered yet')
    expect(onDone).toHaveBeenCalledWith({
      text: 'Kim has the top score.',
      cancelled: false,
      turnLimit: true,
      stalled: true,
    })
    // the directive does not stay in the conversation: later runs would obey it
    expect(loop.messages.filter((m) => m.role === 'user')).toHaveLength(1)
    expect(JSON.stringify(loop.messages)).not.toContain('has not been answered yet')
    expect(loop.messages.at(-1)).toEqual({ role: 'assistant', text: 'Kim has the top score.' })
  })

  it('asks once after an empty last turn, and not for a run that used no tool', async () => {
    const empty = (cb: AgentStreamCallbacks) => cb.onDone()
    const transport = scriptedTransport([write, empty, empty])
    const onDone = vi.fn()
    const loop = new AgentLoop({ transport, skill: skill(), askForReply: true, events: { onDone } })
    loop.run('go')
    for (let i = 0; i < 10; i++) await flush()
    expect(transport.requests).toHaveLength(3)
    expect(transport.requests[2]!.messages.map((m) => m.role)).toEqual([
      'user',
      'assistant',
      'tool',
    ])
    expect(onDone).toHaveBeenCalledWith({ text: '', cancelled: false, turnLimit: false })
    expect(JSON.stringify(loop.messages)).not.toContain('has not been answered yet')

    const plain = scriptedTransport([empty])
    const alone = new AgentLoop({ transport: plain, skill: skill(), askForReply: true })
    alone.run('go')
    for (let i = 0; i < 5; i++) await flush()
    expect(plain.requests).toHaveLength(1)
  })
})

describe('AgentLoop client-side tool timeouts', () => {
  it('aborts hung read_url after default 35s timeout and lets the model continue with a fallback reply', async () => {
    vi.useFakeTimers()
    let capturedSignal: AbortSignal | undefined
    const transport = scriptedTransport([
      (cb) => {
        cb.onToolCall({ id: 'u1', name: 'read_url', input: { url: 'https://example.com' } })
        cb.onDone()
      },
      (cb) => {
        cb.onDelta('Could not fetch the page, proceeding from existing context.')
        cb.onDone()
      },
    ])
    const onDone = vi.fn()
    const onToolExecuted = vi.fn()
    const skill = makeSkill(
      [{ name: 'read_url', description: 'fetch', inputSchema: { type: 'object' } }],
      (_call, signal) => {
        capturedSignal = signal
        return new Promise<ToolExecution>(() => {
          // intentionally never settles
        })
      },
    )
    const loop = new AgentLoop({ transport, skill, events: { onDone, onToolExecuted } })

    loop.run('read the URL')
    await vi.advanceTimersByTimeAsync(0)
    expect(capturedSignal?.aborted).toBe(false)

    // Still running at 34.9s
    await vi.advanceTimersByTimeAsync(34_900)
    expect(capturedSignal?.aborted).toBe(false)
    expect(onDone).not.toHaveBeenCalled()

    // Fires at 35s
    await vi.advanceTimersByTimeAsync(100)
    expect(capturedSignal?.aborted).toBe(true)
    expect(onToolExecuted).toHaveBeenCalledWith(
      expect.objectContaining({
        execution: expect.objectContaining({
          isError: true,
          summary: 'read_url',
          output: expect.stringMatching(/^Tool timed out after 35s/),
        }),
      }),
    )

    // Model receives the timeout error tool result and finishes with fallback prose
    await vi.advanceTimersByTimeAsync(0)
    expect(transport.requests).toHaveLength(2)
    const toolMsg = transport.requests[1]!.messages.find((m) => m.role === 'tool')
    expect(toolMsg?.role === 'tool' && toolMsg.results[0]?.isError).toBe(true)
    expect(toolMsg?.role === 'tool' && toolMsg.results[0]?.output).toMatch(
      /^Tool timed out after 35s/,
    )
    expect(onDone).toHaveBeenCalledWith({
      text: 'Could not fetch the page, proceeding from existing context.',
      cancelled: false,
      turnLimit: false,
    })
  })

  it('aborts hung web_search after default 20s timeout and ignores late rejection', async () => {
    vi.useFakeTimers()
    let capturedSignal: AbortSignal | undefined
    let rejectLate!: (err: Error) => void
    const transport = scriptedTransport([
      (cb) => {
        cb.onToolCall({ id: 's1', name: 'web_search', input: { query: 'news' } })
        cb.onDone()
      },
      (cb) => {
        cb.onDelta('Fallback answer.')
        cb.onDone()
      },
    ])
    const onDone = vi.fn()
    const skill = makeSkill(
      [{ name: 'web_search', description: 'search', inputSchema: { type: 'object' } }],
      (_call, signal) => {
        capturedSignal = signal
        return new Promise<ToolExecution>((_resolve, reject) => {
          rejectLate = reject
        })
      },
    )
    const loop = new AgentLoop({ transport, skill, events: { onDone } })

    loop.run('search news')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(capturedSignal?.aborted).toBe(true)
    // Simulate late rejection after timeout abort
    rejectLate(new Error('network aborted'))
    await vi.advanceTimersByTimeAsync(0)

    expect(onDone).toHaveBeenCalledWith({
      text: 'Fallback answer.',
      cancelled: false,
      turnLimit: false,
    })
  })

  it('supports custom per-tool timeouts via toolTimeoutsMs and disables timeout when set to 0', async () => {
    vi.useFakeTimers()
    const transport = scriptedTransport([
      (cb) => {
        cb.onToolCall({ id: 'c1', name: 'slow_tool', input: {} })
        cb.onDone()
      },
      (cb) => {
        cb.onDelta('Recovered from slow_tool')
        cb.onDone()
      },
    ])
    const onDone = vi.fn()
    const onToolExecuted = vi.fn()
    const skill = makeSkill(
      [{ name: 'slow_tool', description: 'slow', inputSchema: { type: 'object' } }],
      () => new Promise<ToolExecution>(() => {}),
    )
    const loop = new AgentLoop({
      transport,
      skill,
      toolTimeoutsMs: { slow_tool: 1_500 },
      events: { onDone, onToolExecuted },
    })

    loop.run('run slow')
    await vi.advanceTimersByTimeAsync(1_500)
    await vi.advanceTimersByTimeAsync(0)
    expect(onToolExecuted).toHaveBeenCalledWith(
      expect.objectContaining({
        execution: expect.objectContaining({
          isError: true,
          summary: 'slow_tool',
          output: expect.stringMatching(/^Tool timed out after 1\.5s/),
        }),
      }),
    )
    expect(onDone).toHaveBeenCalledWith({
      text: 'Recovered from slow_tool',
      cancelled: false,
      turnLimit: false,
    })

    // Disabling default timeout with 0 allows read_url to run past 35s
    let resolveRead!: (v: ToolExecution) => void
    const transport2 = scriptedTransport([
      (cb) => {
        cb.onToolCall({ id: 'u2', name: 'read_url', input: {} })
        cb.onDone()
      },
      (cb) => {
        cb.onDelta('Completed slow read')
        cb.onDone()
      },
    ])
    const onDone2 = vi.fn()
    const skill2 = makeSkill(
      [{ name: 'read_url', description: 'fetch', inputSchema: { type: 'object' } }],
      () =>
        new Promise<ToolExecution>((resolve) => {
          resolveRead = resolve
        }),
    )
    const loop2 = new AgentLoop({
      transport: transport2,
      skill: skill2,
      toolTimeoutsMs: { read_url: 0 },
      events: { onDone: onDone2 },
    })
    loop2.run('slow read')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(onDone2).not.toHaveBeenCalled()
    resolveRead({ output: 'finally fetched', summary: 'read_url' })
    await vi.advanceTimersByTimeAsync(0)
    expect(onDone2).toHaveBeenCalledWith({
      text: 'Completed slow read',
      cancelled: false,
      turnLimit: false,
    })
  })

  it('treats run cancellation during a timed tool as user cancel, not timeout', async () => {
    vi.useFakeTimers()
    let capturedSignal: AbortSignal | undefined
    const transport = scriptedTransport([
      (cb) => {
        cb.onToolCall({ id: 's1', name: 'web_search', input: {} })
        cb.onDone()
      },
    ])
    const onDone = vi.fn()
    const onToolExecuted = vi.fn()
    const skill = makeSkill(
      [{ name: 'web_search', description: 'search', inputSchema: { type: 'object' } }],
      (_call, signal) => {
        capturedSignal = signal
        return new Promise<ToolExecution>(() => {})
      },
    )
    const loop = new AgentLoop({ transport, skill, events: { onDone, onToolExecuted } })

    loop.run('search')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(capturedSignal?.aborted).toBe(false)

    loop.cancel()
    await vi.advanceTimersByTimeAsync(0)
    expect(capturedSignal?.aborted).toBe(true)
    expect(onDone).toHaveBeenCalledWith({
      text: '',
      cancelled: true,
      turnLimit: false,
    })
    expect(onToolExecuted).toHaveBeenCalledWith(
      expect.objectContaining({
        execution: expect.objectContaining({
          isError: true,
          output: expect.stringContaining('user stopped'),
        }),
      }),
    )
  })

  it('enforces tool timeouts on ACP-native onLiveToolCall turns', async () => {
    vi.useFakeTimers()
    let capturedSignal: AbortSignal | undefined
    let liveResult: { isError?: boolean; output: string } | undefined
    const transport: AgentTransport = {
      stream(_req, cb) {
        queueMicrotask(async () => {
          liveResult = await cb.onLiveToolCall!({ id: 'l1', name: 'web_search', input: {} })
          cb.onDelta('ACP fallback')
          cb.onDone({ acpNative: true })
        })
        return { cancel: () => {} }
      },
    }
    const onDone = vi.fn()
    const skill = makeSkill(
      [{ name: 'web_search', description: 'search', inputSchema: { type: 'object' } }],
      (_call, signal) => {
        capturedSignal = signal
        return new Promise<ToolExecution>(() => {})
      },
    )
    const loop = new AgentLoop({ transport, skill, events: { onDone } })

    loop.run('search via acp')
    await vi.advanceTimersByTimeAsync(20_000)
    await vi.advanceTimersByTimeAsync(0)

    expect(capturedSignal?.aborted).toBe(true)
    expect(liveResult?.isError).toBe(true)
    expect(liveResult?.output).toMatch(/^Tool timed out after 20s/)
    expect(onDone).toHaveBeenCalledWith({
      text: 'ACP fallback',
      cancelled: false,
      turnLimit: false,
    })
  })
})
