import { act } from 'react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { preloadMobileKeyProviderProtocols } from '@genoffice/mobile-bridge/ai-bridge'
import { chatFromText, chatToText } from '../src/renderer/ai/chatStore'
import {
  byTestId,
  click,
  DOC,
  editSkill,
  makeFakeAiRust,
  messageTexts,
  mountAi,
  relayJson,
  reply,
  settle,
  textTurn,
  typeAndSend,
  unmountAll,
  waitFor,
} from './ai-panel-fake'

// The conversation about a document is kept on the device with it, and only there:
// coming back to the document brings it back, a new chat deletes it, and nothing is
// written for a document opened with a password.

beforeAll(async () => {
  await preloadMobileKeyProviderProtocols()
}, 60_000)

afterEach(() => unmountAll())

const doc = (keepsAiChat?: boolean) => ({
  ...(keepsAiChat === undefined ? {} : { keepsAiChat }),
  createAiRun: async () => ({ skill: editSkill(() => ({ output: '', summary: '' })) }),
})

describe('a conversation kept with its document', () => {
  it('is there again when the document is opened again, and the model knows it', async () => {
    const rust = makeFakeAiRust({ relay: (_s, i) => reply(textTurn(`답 ${i}`)) })
    const mounted = await mountAi(rust, { doc: doc(true) })
    await click(byTestId('ai-quick-summary'))
    await waitFor(() => rust.chats.has(DOC.session.docKey))

    await act(async () => mounted.ai().resetForDocument('doc-1'))
    expect(messageTexts()).toEqual([])
    await act(async () => mounted.ai().setPanelOpen(true))
    await waitFor(() => messageTexts().length === 2)
    // the request keeps its short name
    expect(messageTexts()).toEqual(['요약', '답 0'])

    await typeAndSend('더 짧게')
    await waitFor(() => messageTexts().includes('답 1'))
    expect(JSON.stringify(relayJson(rust.relayStarts[1]!).messages)).toContain('답 0')
  })

  it('is read before the first message even when the panel was not opened', async () => {
    const rust = makeFakeAiRust({ relay: () => reply(textTurn('새 답')) })
    rust.chats.set(
      'doc-1',
      JSON.stringify({
        version: 1,
        messages: [
          { role: 'user', text: '전에 한 질문' },
          { role: 'assistant', text: '전에 받은 답' },
        ],
      }),
    )
    await mountAi(rust, { doc: doc(true) })
    await typeAndSend('이어서')
    await waitFor(() => messageTexts().includes('새 답'))
    expect(messageTexts()).toEqual(['전에 한 질문', '전에 받은 답', '이어서', '새 답'])
  })

  it('is read when the AI is turned on with the document already open', async () => {
    const rust = makeFakeAiRust({})
    const messages = [{ role: 'user', text: '전에 한 질문' }]
    rust.chats.set('doc-1', JSON.stringify({ version: 1, messages }))
    const mounted = await mountAi(rust, { doc: doc(true), aiEnabled: false })
    await act(async () => mounted.ai().setPanelOpen(true))
    await settle()
    await mounted.setAiEnabled(true)
    await waitFor(() => messageTexts().includes('전에 한 질문'))
  })

  it('is deleted by a new chat', async () => {
    const rust = makeFakeAiRust({ relay: () => reply(textTurn('답')) })
    await mountAi(rust, { doc: doc(true) })
    await typeAndSend('질문')
    await waitFor(() => rust.chats.size === 1)
    await click(byTestId('ai-new-chat'))
    await click(byTestId('ai-new-chat-confirm'))
    await waitFor(() => rust.chats.size === 0)
  })

  it('is not written for a document that does not say it may be', async () => {
    const rust = makeFakeAiRust({ relay: () => reply(textTurn('답')) })
    for (const [script, active] of [
      [doc(), DOC],
      [doc(false), DOC],
      [doc(true), { ...DOC, encrypted: true }],
      [doc(true), { ...DOC, isUntitled: true }],
    ] as const) {
      await mountAi(rust, { doc: script, activeDoc: active })
      await typeAndSend('질문')
      await waitFor(() => messageTexts().includes('답'))
      await settle()
      unmountAll()
    }
    expect(rust.chats.size).toBe(0)
  })
})

describe('the kept text', () => {
  const turn = { steps: [] }

  it('leaves out its start, whole questions at a time, when it is too long', () => {
    const long = '가'.repeat(120_000)
    const messages = [1, 2, 3, 4].flatMap((n) => [
      { role: 'user' as const, text: `질문 ${n}` },
      { role: 'assistant' as const, text: `${n}${long}` },
    ])
    const kept = chatFromText(chatToText(messages, () => turn))
    expect(kept.map((m) => m.text.slice(0, 4))).toEqual(['질문 3', '3가가가', '질문 4', '4가가가'])
  })

  it('reads nothing from a file it does not know', () => {
    for (const text of [null, '', '{', '[]', '{"version":2,"messages":[]}']) {
      expect(chatFromText(text)).toEqual([])
    }
    const wrong = { version: 1, messages: [{ role: 'system', text: 'x' }] }
    expect(chatFromText(JSON.stringify(wrong))).toEqual([])
  })
})
