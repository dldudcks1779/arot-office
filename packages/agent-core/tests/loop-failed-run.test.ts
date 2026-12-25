import { describe, expect, it, vi } from 'vitest'
import {
  AgentLoop,
  SENT_WITH_DOCUMENT_NOTE,
  STOPPED_BY_PERSON_REASON,
  failedRunNote,
  type AgentMessage,
  type AgentSkill,
  type AgentStreamCallbacks,
  type AgentToolCall,
  type AgentTransport,
  type ToolExecution,
} from '../src'

/** transport scripted turn by turn; keeps every request's messages */
function scriptedTransport(script: Array<(cb: AgentStreamCallbacks) => void>): AgentTransport & {
  sent: AgentMessage[][]
} {
  let turn = 0
  const transport = {
    sent: [] as AgentMessage[][],
    stream(request: { messages: AgentMessage[] }, cb: AgentStreamCallbacks) {
      transport.sent.push(request.messages.map((m) => ({ ...m })))
      const step = script[turn++]
      if (step) queueMicrotask(() => step(cb))
      return { cancel: () => queueMicrotask(() => cb.onDone()) }
    },
  }
  return transport
}

function makeSkill(execute?: (call: AgentToolCall) => ToolExecution): AgentSkill {
  return {
    id: 'test',
    systemPrompt: 'system',
    tools: ['do_thing', 'read_thing'].map((name) => ({
      name,
      description: 'd',
      inputSchema: { type: 'object' },
    })),
    buildContext: () => 'CTX',
    executeTool:
      execute ??
      ((call) =>
        call.name === 'read_thing'
          ? { output: 'read', summary: 'read' }
          : { output: 'Replaced paragraph 3', summary: 'done', mutated: true }),
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0))
const answer = (text: string) => (cb: AgentStreamCallbacks) => {
  cb.onDelta(text)
  cb.onDone()
}
const lastUserText = (messages: AgentMessage[]): string => {
  const m = messages.filter((x) => x.role === 'user').at(-1)
  return m?.role === 'user' ? m.text : ''
}

describe('a failed run goes with the next request', () => {
  it('tells the next request what failed, why, and that nothing changed', async () => {
    const transport = scriptedTransport([
      (cb) => cb.onError('Solar Free works only for document work in this app.'),
      answer('continuing'),
    ])
    const loop = new AgentLoop({ transport, skill: makeSkill() })
    loop.run('reformat the report as an official letter')
    await flush()
    expect(loop.messages).toHaveLength(0)

    loop.run('계속해줘')
    await flush()
    const sent = transport.sent[1]!
    // still one user message: the failed one is not back in the conversation
    expect(sent.filter((m) => m.role === 'user')).toHaveLength(1)
    const text = lastUserText(sent)
    expect(text.startsWith('계속해줘\n\n[Note from the app')).toBe(true)
    expect(text).toContain('only if the person now asks to continue')
    expect(text).toContain('Previous request: «reformat the report as an official letter»')
    expect(text).toContain('Why it stopped: Solar Free works only for document work in this app.')
    expect(text).toContain('It changed nothing in the document.')
    // the document context still comes last
    expect(text.endsWith('\n\nCTX')).toBe(true)
  })

  it('lists the changes the failed run already made', async () => {
    const transport = scriptedTransport([
      (cb) => {
        cb.onToolCall({ id: 'r1', name: 'read_thing', input: {} })
        cb.onToolCall({ id: 't1', name: 'do_thing', input: {} })
        cb.onDone()
      },
      (cb) => cb.onError('network dropped'),
      answer('done the rest'),
    ])
    const loop = new AgentLoop({ transport, skill: makeSkill() })
    loop.run('tidy every heading')
    await flush()
    await flush()
    loop.run('continue')
    await flush()
    const text = lastUserText(transport.sent[2]!)
    expect(text).toContain('Why it stopped: network dropped')
    expect(text).toContain('Already applied to the document before it stopped')
    expect(text).toContain('- do_thing: Replaced paragraph 3')
    // a read changed nothing, so it is not listed
    expect(text).not.toContain('read_thing')
  })

  it('carries the note once: a later request no longer sees it', async () => {
    const transport = scriptedTransport([
      (cb) => cb.onError('refused'),
      answer('ok, continued'),
      answer('here is a summary'),
    ])
    const loop = new AgentLoop({ transport, skill: makeSkill() })
    loop.run('first request')
    await flush()
    loop.run('try again')
    await flush()
    loop.run('summarize it')
    await flush()
    const third = transport.sent[2]!
    expect(third.some((m) => m.role === 'user' && m.text.includes('[Note from the app'))).toBe(
      false,
    )
    // the request that carried it is still there, in the person's words
    expect(third[0]).toMatchObject({ role: 'user', text: 'try again\n\nCTX' })
  })

  it('keeps the first request in view when "continue" fails in turn', async () => {
    const transport = scriptedTransport([
      (cb) => {
        cb.onToolCall({ id: 't1', name: 'do_thing', input: {} })
        cb.onDone()
      },
      (cb) => cb.onError('first failure'),
      (cb) => cb.onError('second failure'),
      answer('finished'),
    ])
    const loop = new AgentLoop({ transport, skill: makeSkill() })
    loop.run('rewrite the whole report')
    await flush()
    await flush()
    loop.run('continue')
    await flush()
    loop.run('continue please')
    await flush()
    const text = lastUserText(transport.sent[3]!)
    expect(text).toContain('Previous request: «rewrite the whole report» (then: «continue»)')
    expect(text).toContain('Why it stopped: second failure')
    // the change of the first run is still listed
    expect(text).toContain('- do_thing: Replaced paragraph 3')
    // one note, not a note inside a note
    expect(text.split('[Note from the app').length).toBe(2)
  })

  it('says the person stopped a run that had done nothing yet', async () => {
    vi.useFakeTimers()
    try {
      const transport = scriptedTransport([
        (cb) => cb.onError('Claude returned no content (empty stream)'),
        answer('ok'),
      ])
      const loop = new AgentLoop({ transport, skill: makeSkill() })
      loop.run('translate the document')
      await vi.advanceTimersByTimeAsync(0)
      // stopped while waiting to send again: nothing was done, so the run is taken back
      loop.cancel()
      expect(loop.messages).toHaveLength(0)
      loop.run('go on')
      await vi.advanceTimersByTimeAsync(0)
      const text = lastUserText(transport.sent[1]!)
      expect(text).toContain('Previous request: «translate the document»')
      expect(text).toContain(`Why it stopped: ${STOPPED_BY_PERSON_REASON}`)
    } finally {
      vi.useRealTimers()
    }
  })

  it('forgets the failure when the conversation is reset', async () => {
    const transport = scriptedTransport([(cb) => cb.onError('refused'), answer('hi')])
    const loop = new AgentLoop({ transport, skill: makeSkill() })
    loop.run('first request')
    await flush()
    loop.reset()
    loop.run('hello')
    await flush()
    expect(lastUserText(transport.sent[1]!)).toBe('hello\n\nCTX')
  })

  it('forgets the failure when another conversation is restored', async () => {
    const transport = scriptedTransport([(cb) => cb.onError('refused'), answer('hi')])
    const loop = new AgentLoop({ transport, skill: makeSkill() })
    loop.run('first request')
    await flush()
    loop.restore([
      { role: 'user', text: 'old question' },
      { role: 'assistant', text: 'old answer' },
    ])
    loop.run('hello')
    await flush()
    expect(lastUserText(transport.sent[1]!)).toBe('hello\n\nCTX')
  })

  it('shortens a long list of changes to the last ones', () => {
    const applied = Array.from({ length: 30 }, (_, i) => `do_thing: change ${i}`)
    const note = failedRunNote({ requests: ['x'], reason: 'r', applied })
    expect(note).toContain('- (18 earlier changes)')
    expect(note).toContain('- do_thing: change 29')
    expect(note).not.toContain('- do_thing: change 17\n')
  })
})

describe('sentWithDocument', () => {
  it('says a new message was sent with the document open, before the context', async () => {
    const transport = scriptedTransport([answer('ok')])
    const loop = new AgentLoop({ transport, skill: makeSkill(), sentWithDocument: true })
    loop.run('summarize this')
    await flush()
    expect(lastUserText(transport.sent[0]!)).toBe(
      `summarize this\n\n${SENT_WITH_DOCUMENT_NOTE}\n\nCTX`,
    )
  })

  it('says it on every restored and appended message, once', async () => {
    const transport = scriptedTransport([answer('ok')])
    const loop = new AgentLoop({ transport, skill: makeSkill(), sentWithDocument: true })
    loop.restore([
      { role: 'user', text: 'summarize this' },
      { role: 'assistant', text: 'a summary' },
      { role: 'user', text: `shorter\n\n${SENT_WITH_DOCUMENT_NOTE}` },
      { role: 'assistant', text: 'a short one' },
    ])
    loop.appendHistory([
      { role: 'user', text: 'from the other window' },
      { role: 'assistant', text: 'its answer' },
    ])
    loop.run('and now in English')
    await flush()
    const users = transport.sent[0]!.filter((m) => m.role === 'user')
    expect(users).toHaveLength(4)
    for (const m of users) {
      if (m.role !== 'user') continue
      expect(m.text.split(SENT_WITH_DOCUMENT_NOTE).length).toBe(2)
    }
    // assistant turns are left as they were
    expect(transport.sent[0]![1]).toEqual({ role: 'assistant', text: 'a summary' })
  })

  it('leaves messages alone when it is off', async () => {
    const transport = scriptedTransport([answer('ok')])
    const loop = new AgentLoop({ transport, skill: makeSkill() })
    loop.restore([
      { role: 'user', text: 'summarize this' },
      { role: 'assistant', text: 'a summary' },
    ])
    loop.run('shorter')
    await flush()
    const sent = transport.sent[0]!
    expect(sent[0]).toEqual({ role: 'user', text: 'summarize this' })
    expect(lastUserText(sent)).toBe('shorter\n\nCTX')
  })
})
