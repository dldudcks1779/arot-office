import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { preloadMobileKeyProviderProtocols } from '@genoffice/mobile-bridge/ai-bridge'
import {
  byTestId,
  deferred,
  editSkill,
  makeFakeAiRust,
  messageTexts,
  mountAi,
  reply,
  settle,
  textTurn,
  toolCallTurn,
  typeAndSend,
  unmountAll,
  waitFor,
  type RelayReply,
} from './ai-panel-fake'

// The AI sheet's message list follows what arrives while the person is at its
// end (found in the T7 preview walk: a reply below the fold stayed hidden), until
// the question reaches the top: a long answer is read from its beginning. It stays
// put once the person has scrolled up to read. jsdom has no layout, so the list's
// sizes and the places of the questions are stubbed.

beforeAll(async () => {
  await preloadMobileKeyProviderProtocols()
}, 60_000)

afterEach(() => {
  unmountAll()
  vi.restoreAllMocks()
})

/** Gives the message list a fixed size and a scrollTop that keeps what is set. */
function stubListGeometry(list: HTMLElement, height = 1000, visible = 200, questionAt = 900) {
  let top = 0
  const real = HTMLElement.prototype.getBoundingClientRect
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains('mobile-ai-user')
      ? new DOMRect(0, questionAt - top, 100, 40)
      : real.call(this)
  })
  Object.defineProperty(list, 'scrollHeight', { configurable: true, get: () => height })
  Object.defineProperty(list, 'clientHeight', { configurable: true, get: () => visible })
  Object.defineProperty(list, 'scrollTop', {
    configurable: true,
    get: () => top,
    set: (value: number) => {
      top = value
    },
  })
}

describe('the AI message list', () => {
  it('scrolls to the newest reply while the person is at the end', async () => {
    const rust = makeFakeAiRust({ relay: () => reply(textTurn('the answer')) })
    await mountAi(rust)
    const list = byTestId('ai-message-list')!
    stubListGeometry(list)
    await typeAndSend('question')
    await waitFor(() => messageTexts().includes('the answer'))
    expect(list.scrollTop).toBe(800)
  })

  it('stops where the question is at the top of a long answer', async () => {
    const rust = makeFakeAiRust({ relay: () => reply(textTurn('the answer')) })
    await mountAi(rust)
    const list = byTestId('ai-message-list')!
    stubListGeometry(list, 3000, 200, 300)
    await typeAndSend('question')
    await waitFor(() => messageTexts().includes('the answer'))
    expect(list.scrollTop).toBe(300)
  })

  it('goes to the way on from a run that broke off after its changes', async () => {
    const gone = { status: 400, headers: [], body: '{"error":{"message":"gone"}}' } as const
    const rust = makeFakeAiRust({
      relay: (_start, index) =>
        index === 0 ? reply(toolCallTurn('edit_doc', {})) : { ...gone, headers: [] },
    })
    await mountAi(rust, {
      doc: {
        createAiRun: async (ctx) => ({
          // the card comes with the change, long before the run breaks off
          skill: editSkill(() => {
            ctx.setUndo({ summary: 'changed', undo: () => {} })
            return { output: 'ok', summary: 'edit', mutated: true }
          }),
          // the notice is there before the editor has finished with the run
          finish: () => new Promise<void>((done) => setTimeout(done, 100)),
        }),
      },
    })
    const list = byTestId('ai-message-list')!
    // the question is far above the end: only what waits for the person brings the list there
    stubListGeometry(list, 3000, 200, 300)
    await typeAndSend('question')
    await waitFor(() => byTestId<HTMLButtonElement>('ai-notice-continue')?.disabled === false)
    expect(list.scrollTop).toBe(2800)
  })

  it('stays where the person scrolled to, and follows again after they send', async () => {
    const second = deferred<RelayReply>()
    const rust = makeFakeAiRust({
      relay: (_start, index) => (index === 1 ? second.promise : reply(textTurn(`reply ${index}`))),
    })
    await mountAi(rust)
    const list = byTestId('ai-message-list')!
    stubListGeometry(list)
    await typeAndSend('first')
    await waitFor(() => messageTexts().includes('reply 0'))

    await typeAndSend('second')
    await waitFor(() => rust.relayStarts.length === 2)
    expect(list.scrollTop).toBe(800)
    // the person scrolls up to read while the answer is on its way
    list.scrollTop = 100
    list.dispatchEvent(new Event('scroll'))
    second.resolve(reply(textTurn('late reply')))
    await waitFor(() => messageTexts().includes('late reply'))
    await settle()
    expect(list.scrollTop).toBe(100)

    await typeAndSend('third')
    await waitFor(() => messageTexts().includes('reply 2'))
    expect(list.scrollTop).toBe(800)
  })
})
