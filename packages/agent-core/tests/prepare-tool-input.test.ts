import { describe, expect, it, vi } from 'vitest'
import {
  AgentLoop,
  composeSkills,
  createDriveSkill,
  guardDriveContent,
  guardOutbound,
  guardReceivedContent,
  type AgentMessage,
  type AgentSkill,
  type AgentStreamCallbacks,
  type AgentToolCall,
  type AgentTransport,
  type OutboundBridgeLike,
  type ToolExecution,
} from '../src'

function scriptedTransport(script: Array<(cb: AgentStreamCallbacks) => void>): AgentTransport & {
  requests: Array<{ messages: AgentMessage[] }>
} {
  let turn = 0
  const transport = {
    requests: [] as Array<{ messages: AgentMessage[] }>,
    stream(
      request: { system: string; messages: AgentMessage[]; tools: unknown[] },
      cb: AgentStreamCallbacks,
    ) {
      transport.requests.push({ messages: structuredClone(request.messages) })
      const step = script[turn++]
      if (step) queueMicrotask(() => step(cb))
      return { cancel: () => queueMicrotask(() => cb.onDone()) }
    },
  }
  return transport
}

const flush = () => new Promise((r) => setTimeout(r, 0))

describe('AgentSkill.prepareToolInput and hiddenFromSteps', () => {
  it('invokes prepareToolInput before schema validation and passes the normalized input to executeTool', async () => {
    const executedInputs: Array<Record<string, unknown>> = []
    const skill: AgentSkill = {
      id: 'card',
      systemPrompt: 'sys',
      tools: [
        {
          name: 'ask_card',
          description: 'ask',
          inputSchema: {
            type: 'object',
            properties: {
              version: { type: 'string', enum: ['1.0'] },
              count: { type: 'integer' },
              payload: { type: 'object' },
            },
            required: ['version', 'payload'],
          },
        },
      ],
      prepareToolInput(call) {
        if (call.name !== 'ask_card') return undefined
        // Wrap a bare payload missing the top-level version/payload envelope
        if (!('payload' in call.input) && typeof call.input.title === 'string') {
          return {
            version: '1.0',
            count: '3', // coerced to integer 3 by coerceArgumentFields after prepareToolInput
            payload: { title: call.input.title },
          }
        }
        return undefined
      },
      executeTool(call) {
        executedInputs.push(call.input)
        return { output: 'ok', summary: 'card' }
      },
    }

    const transport = scriptedTransport([
      (cb) => {
        cb.onToolCall({ id: 'c1', name: 'ask_card', input: { title: 'Pick one' } })
        cb.onDone()
      },
      (cb) => {
        cb.onDelta('Answered.')
        cb.onDone()
      },
    ])
    const onDone = vi.fn()
    const loop = new AgentLoop({ transport, skill, events: { onDone } })

    loop.run('ask me')
    for (let i = 0; i < 6; i++) await flush()

    expect(executedInputs).toEqual([{ version: '1.0', count: 3, payload: { title: 'Pick one' } }])
    expect(onDone).toHaveBeenCalledWith({
      text: 'Answered.',
      cancelled: false,
      turnLimit: false,
    })
  })

  it('leaves call.input untouched when prepareToolInput returns undefined and skips truncated/unparseable calls', async () => {
    const prepareSpy = vi.fn<NonNullable<AgentSkill['prepareToolInput']>>(() => undefined)
    const executeSpy = vi.fn<AgentSkill['executeTool']>(() => ({ output: 'ok', summary: 'ok' }))
    const skill: AgentSkill = {
      id: 's',
      systemPrompt: 'sys',
      tools: [
        {
          name: 'strict_tool',
          description: 'strict',
          inputSchema: {
            type: 'object',
            properties: { name: { type: 'string' } },
            required: ['name'],
          },
        },
      ],
      prepareToolInput: prepareSpy,
      executeTool: executeSpy,
    }

    const transport = scriptedTransport([
      (cb) => {
        cb.onToolCall({ id: 't1', name: 'strict_tool', input: {}, inputError: 'bad json' })
        cb.onToolCall({ id: 't2', name: 'strict_tool', input: {}, truncated: true })
        cb.onToolCall({ id: 't3', name: 'strict_tool', input: {} })
        cb.onDone()
      },
      (cb) => {
        cb.onToolCall({ id: 't4', name: 'strict_tool', input: { name: 'valid' } })
        cb.onDone()
      },
      (cb) => {
        cb.onDelta('Done')
        cb.onDone()
      },
    ])
    const loop = new AgentLoop({ transport, skill })
    loop.run('go')
    for (let i = 0; i < 10; i++) await flush()

    // Called only for t3 and t4 (not t1 inputError or t2 truncated)
    expect(prepareSpy).toHaveBeenCalledTimes(2)
    expect(prepareSpy.mock.calls.map(([c]) => c.id)).toEqual(['t3', 't4'])
    expect(executeSpy).toHaveBeenCalledTimes(1)
    expect(executeSpy.mock.calls[0]![0].input).toEqual({ name: 'valid' })
  })

  it('delegates prepareToolInput and hideValidationFailureTools through composeSkills and all wrappers', async () => {
    const normalizer = vi.fn((call: AgentToolCall) => {
      if (call.input.raw) return { version: '1.0', body: String(call.input.raw) }
      return undefined
    })
    const cardSkill: AgentSkill = {
      id: 'card',
      systemPrompt: 'card',
      tools: [
        {
          name: 'ask_card',
          description: 'card',
          inputSchema: {
            type: 'object',
            properties: {
              version: { type: 'string' },
              body: { type: 'string' },
            },
            required: ['version', 'body'],
          },
        },
      ],
      prepareToolInput: normalizer,
      hideValidationFailureTools: new Set(['ask_card']),
      executeTool: (call) => ({ output: `ran:${String(call.input.body)}`, summary: 'card' }),
    }
    const otherSkill: AgentSkill = {
      id: 'other',
      systemPrompt: 'other',
      tools: [
        {
          name: 'other_tool',
          description: 'other',
          inputSchema: {
            type: 'object',
            properties: { q: { type: 'string' } },
            required: ['q'],
          },
        },
      ],
      executeTool: () => ({ output: 'other', summary: 'other' }),
    }

    const composed = composeSkills('root', 'intro', [cardSkill, otherSkill])
    const messages = (): readonly AgentMessage[] => []
    const kept = guardReceivedContent(composed, { keepsInside: () => false, messages })
    const drive = createDriveSkill({
      enabled: () => false,
      search: async () => ({ ok: true, hits: [] }),
      read: async () => ({ ok: false, error: 'none' }),
      messages,
    })
    const driveGuarded = guardDriveContent(kept, drive)
    const bridge: OutboundBridgeLike = {
      internetToolsEnabled: async () => true,
      confirmAddresses: async () => true,
    }
    const fullStack = guardOutbound(driveGuarded, bridge, messages)

    // Direct wrapper delegation checks
    expect(
      fullStack.prepareToolInput?.({ id: '1', name: 'ask_card', input: { raw: 'hello' } }),
    ).toEqual({ version: '1.0', body: 'hello' })
    expect(
      fullStack.prepareToolInput?.({ id: '2', name: 'other_tool', input: { raw: 'x' } }),
    ).toBeUndefined()
    expect(fullStack.hideValidationFailureTools?.has('ask_card')).toBe(true)
    expect(fullStack.hideValidationFailureTools?.has('other_tool')).toBe(false)

    // End-to-end inside AgentLoop:
    // Turn 1: ask_card missing required fields (cannot be normalized) -> hiddenFromSteps: true
    //         other_tool missing required fields -> hiddenFromSteps NOT set
    // Turn 2: ask_card with { raw: 'ok' } -> normalized via full wrapper stack -> succeeds
    const transport = scriptedTransport([
      (cb) => {
        cb.onToolCall({ id: 'bad1', name: 'ask_card', input: {} })
        cb.onToolCall({ id: 'bad2', name: 'other_tool', input: {} })
        cb.onDone()
      },
      (cb) => {
        cb.onToolCall({ id: 'ok1', name: 'ask_card', input: { raw: 'ok' } })
        cb.onDone()
      },
      (cb) => {
        cb.onDelta('Complete')
        cb.onDone()
      },
    ])
    const executedEvents: Array<{
      id: string
      hiddenFromSteps?: boolean
      execHidden?: boolean
      isError?: boolean
      output: string
    }> = []
    const loop = new AgentLoop({
      transport,
      skill: fullStack,
      events: {
        onToolExecuted: (ev) => {
          executedEvents.push({
            id: ev.call.id,
            hiddenFromSteps: ev.hiddenFromSteps,
            execHidden: ev.execution.hiddenFromSteps,
            isError: ev.execution.isError,
            output: ev.execution.output,
          })
        },
      },
    })

    loop.run('start')
    for (let i = 0; i < 10; i++) await flush()

    expect(executedEvents).toHaveLength(3)
    expect(executedEvents[0]).toMatchObject({
      id: 'bad1',
      hiddenFromSteps: true,
      execHidden: true,
      isError: true,
    })
    expect(executedEvents[1]!.id).toBe('bad2')
    expect(executedEvents[1]!.hiddenFromSteps).toBeUndefined()
    expect(executedEvents[1]!.execHidden).toBeUndefined()
    expect(executedEvents[2]).toMatchObject({
      id: 'ok1',
      hiddenFromSteps: undefined,
      output: 'ran:ok',
    })
  })

  it('forwards execution.hiddenFromSteps to onToolExecuted event for skill-level validation retries', async () => {
    let attempts = 0
    const skill: AgentSkill = {
      id: 'card',
      systemPrompt: 'sys',
      tools: [{ name: 'ask_card', description: 'card', inputSchema: { type: 'object' } }],
      executeTool(): ToolExecution {
        attempts++
        if (attempts === 1) {
          return {
            output: 'components[0]: missing label',
            isError: true,
            summary: 'Invalid question card',
            hiddenFromSteps: true,
          }
        }
        return { output: '{"action":"submit"}', summary: 'Questions' }
      },
    }
    const transport = scriptedTransport([
      (cb) => {
        cb.onToolCall({ id: 'a1', name: 'ask_card', input: {} })
        cb.onDone()
      },
      (cb) => {
        cb.onToolCall({ id: 'a2', name: 'ask_card', input: { fixed: true } })
        cb.onDone()
      },
      (cb) => {
        cb.onDelta('Done')
        cb.onDone()
      },
    ])
    const onToolExecuted = vi.fn()
    const loop = new AgentLoop({ transport, skill, events: { onToolExecuted } })

    loop.run('ask')
    for (let i = 0; i < 10; i++) await flush()

    expect(onToolExecuted).toHaveBeenCalledTimes(2)
    expect(onToolExecuted.mock.calls[0]![0]).toMatchObject({
      hiddenFromSteps: true,
      execution: { hiddenFromSteps: true, summary: 'Invalid question card', isError: true },
    })
    expect(onToolExecuted.mock.calls[1]![0].hiddenFromSteps).toBeUndefined()
  })

  it('applies prepareToolInput and hideValidationFailureTools on ACP-native onLiveToolCall turns', async () => {
    const skill: AgentSkill = {
      id: 'card',
      systemPrompt: 'sys',
      tools: [
        {
          name: 'ask_card',
          description: 'card',
          inputSchema: {
            type: 'object',
            properties: { version: { type: 'string' } },
            required: ['version'],
          },
        },
      ],
      prepareToolInput(call) {
        if (call.input.shorthand) return { version: '1.0' }
        return undefined
      },
      hideValidationFailureTools: new Set(['ask_card']),
      executeTool(call) {
        return { output: `v=${String(call.input.version)}`, summary: 'card' }
      },
    }

    const liveResults: Array<{ isError?: boolean; output: string }> = []
    const transport: AgentTransport = {
      stream(_req, cb) {
        queueMicrotask(async () => {
          const r1 = await cb.onLiveToolCall!({ id: 'l1', name: 'ask_card', input: {} })
          const r2 = await cb.onLiveToolCall!({
            id: 'l2',
            name: 'ask_card',
            input: { shorthand: true },
          })
          liveResults.push(r1, r2)
          cb.onDelta('Finished via ACP')
          cb.onDone({ acpNative: true })
        })
        return { cancel: () => {} }
      },
    }
    const onToolExecuted = vi.fn()
    const loop = new AgentLoop({ transport, skill, events: { onToolExecuted } })

    loop.run('ask via acp')
    for (let i = 0; i < 6; i++) await flush()

    expect(liveResults[0]!.isError).toBe(true)
    expect(liveResults[1]).toMatchObject({ output: 'v=1.0' })
    expect(onToolExecuted.mock.calls[0]![0]).toMatchObject({
      hiddenFromSteps: true,
      execution: { hiddenFromSteps: true, isError: true },
    })
    expect(onToolExecuted.mock.calls[1]![0].hiddenFromSteps).toBeUndefined()
  })
})
