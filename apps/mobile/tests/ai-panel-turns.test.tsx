import { readFileSync } from 'node:fs'
import { act } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { preloadMobileKeyProviderProtocols } from '@genoffice/mobile-bridge/ai-bridge'
import type { EditorAiContext, EditorAiSelection } from '../src/renderer/editors/editorKind'
import { inAppScript } from '../src/renderer/ai/liveText'
import { stepName } from '../src/renderer/ai/stepNames'
import { readableAiText } from '../src/renderer/ai/aiLinks'
import {
  byTestId,
  click,
  deferred,
  editSkill,
  makeFakeAiRust,
  messageTexts,
  mountAi,
  relayJson,
  reply,
  settle,
  textTurn,
  toolCallTurn,
  typeAndSend,
  unmountAll,
  waitFor,
  type RelayReply,
} from './ai-panel-fake'
import { sse } from './ai-tools-fake'

// What the panel shows of a run: the step under way and the steps done while the
// model works, the reply as Markdown with links into the document, and what can be
// done with it. On a phone an answer took 15 to 20 seconds with nothing on screen.

beforeAll(async () => {
  await preloadMobileKeyProviderProtocols()
}, 60_000)

afterEach(() => {
  unmountAll()
  delete document.documentElement.dataset.window
})

const steps = () => byTestId('ai-live-steps')?.textContent ?? ''
const work = () => document.querySelector('.ai-work-group')?.textContent ?? ''

describe('a run under way', () => {
  it('shows what the AI is doing, then one line for it', async () => {
    const tool = deferred<{ output: string; summary: string }>()
    const answer = deferred<RelayReply>()
    const rust = makeFakeAiRust({
      relay: (_start, index) =>
        index === 0 ? reply(toolCallTurn('edit_doc', {})) : answer.promise,
    })
    await mountAi(rust, {
      doc: { createAiRun: async () => ({ skill: editSkill(() => tool.promise) }) },
    })
    await typeAndSend('go')
    await waitFor(() => steps().includes('내용을 편집하고 있어요'))
    await act(async () => tool.resolve({ output: 'ok', summary: '표에 한 줄 넣음' }))
    await waitFor(() => steps().includes('표에 한 줄 넣음'))
    expect(steps()).toContain('작업 중')

    await act(async () => answer.resolve(reply(textTurn('넣었습니다.'))))
    await waitFor(() => messageTexts().includes('넣었습니다.'))
    expect(byTestId('ai-live-steps')).toBeNull()
    expect(work()).toContain('작업 과정 1단계')
  })

  it('keeps what was already written when the person stops it', async () => {
    const rust = makeFakeAiRust({
      relay: (_start, index) =>
        index === 0 ? reply(textTurn('다 쓴 답')) : deferred<RelayReply>().promise,
    })
    const mounted = await mountAi(rust)
    await typeAndSend('first')
    await waitFor(() => messageTexts().includes('다 쓴 답'))
    await typeAndSend('second')
    await waitFor(() => rust.relayStarts.length === 2)
    await act(async () => mounted.ai().cancel())
    await settle()
    expect(byTestId('ai-live-steps')).toBeNull()
    expect(messageTexts()).toEqual(['first', '다 쓴 답', 'second'])
  })
})

describe('a run that ends without a word', () => {
  const nothing = sse([{ choices: [{ delta: {}, finish_reason: 'stop' }] }], true)

  it('is asked once, without tools, for the answer', async () => {
    const rust = makeFakeAiRust({
      relay: (_start, index) =>
        reply(
          index === 0
            ? toolCallTurn('edit_doc', {})
            : index === 1
              ? nothing
              : textTurn('97점인 세 사람입니다.'),
        ),
    })
    await mountAi(rust)
    await typeAndSend('점수가 가장 높은 사람을 알려 주고 칠해 주세요')
    await waitFor(() => messageTexts().includes('97점인 세 사람입니다.'))
    expect(rust.relayStarts).toHaveLength(3)
    expect(JSON.parse(rust.relayStarts[2]!.body).tools ?? []).toEqual([])
    // what the app told the model is not part of the conversation
    await typeAndSend('고마워')
    await waitFor(() => rust.relayStarts.length >= 4)
    expect(rust.relayStarts[3]!.body).not.toContain('No more tools may be called')
  })

  it('does not ask a second time', async () => {
    const rust = makeFakeAiRust({
      relay: (_start, index) => reply(index === 0 ? toolCallTurn('edit_doc', {}) : nothing),
    })
    await mountAi(rust)
    await typeAndSend('go')
    await waitFor(() => rust.relayStarts.length === 3)
    await waitFor(() => byTestId('ai-live-steps') === null)
    expect(rust.relayStarts).toHaveLength(3)
  })
})

describe('text written before a tool', () => {
  const live = () => document.querySelector('.mobile-ai-assistant')?.textContent ?? ''
  const thenTool = (text: string) =>
    sse([{ choices: [{ delta: { content: text } }] }], false) + toolCallTurn('edit_doc', {})

  it('goes when the tool starts, and is not kept as the answer when stopped', async () => {
    const tool = deferred<{ output: string; summary: string }>()
    const rust = makeFakeAiRust({ relay: () => reply(thenTool('먼저 서식을 읽겠습니다.')) })
    const mounted = await mountAi(rust, {
      doc: { createAiRun: async () => ({ skill: editSkill(() => tool.promise) }) },
    })
    await typeAndSend('go')
    await waitFor(() => steps() !== '')
    await settle(100)
    expect(live()).toBe('')
    await act(async () => mounted.ai().cancel())
    await settle()
    expect(messageTexts()).toEqual(['go'])
  })

  it('waits while it has no letter of the language of the app', () => {
    expect(inAppScript("I'll start by reading the document.", 'ko')).toBe(false)
    expect(inAppScript('B2 칸', 'ko')).toBe(true)
    expect(inAppScript("I'll start", 'de')).toBe(true)
  })
})

describe('the names of the steps', () => {
  it('are in the app language for the tools that name them in English', () => {
    expect(stepName('ko', 'read_document', 'Read Markdown document')).toBe('문서를 읽음')
    expect(stepName('ko', 'read_url', 'Read example.com')).toBe('웹 페이지를 읽음 (example.com)')
    expect(stepName('ko', 'replace_text', 'replace_text')).not.toContain('replace_text')
    // the desktop's tools name theirs already
    expect(stepName('ko', 'find_text', "'예산' 찾음")).toBe("'예산' 찾음")
  })

  it('cover every step of the Markdown and read-only tools', () => {
    const sources = [
      '../../packages/mobile-bridge/src/markdown/index.ts',
      'src/renderer/ai/readOnlyDocSkill.ts',
    ]
    const names = sources.flatMap((file) =>
      [
        ...readFileSync(file, 'utf8').matchAll(
          /'((?:Read|Replace|Append|Update|Listed|Searched) [A-Za-z ]+)'/g,
        ),
      ].map((m) => m[1]!),
    )
    expect(names.length).toBeGreaterThanOrEqual(7)
    for (const name of names) expect(stepName('ko', 'tool', name)).not.toBe(name)
  })
})

describe('a finished answer', () => {
  it('draws a table as a table and follows a link into the document', async () => {
    const follow = vi.fn(() => true)
    const rust = makeFakeAiRust({
      relay: () =>
        reply(
          textTurn(
            '| 부서 | 인원 |\n|---|---|\n| 교육팀 | 7 |\n\n자리: [명단!C2:C21](sheetnav://명단!C2:C21)',
          ),
        ),
    })
    const mounted = await mountAi(rust, {
      doc: {
        aiLinks: { scheme: 'sheetnav://', follow },
        createAiRun: async () => ({ skill: editSkill(() => ({ output: '', summary: '' })) }),
      },
    })
    document.documentElement.dataset.window = 'compact'
    await act(async () => mounted.ai().setPanelOpen(true))
    await typeAndSend('세어 줘')
    await waitFor(() => document.querySelector('.mobile-ai-assistant table') !== null)
    expect(document.querySelectorAll('.mobile-ai-assistant td')).toHaveLength(2)
    await click(document.querySelector('.ai-md-nav'))
    expect(follow).toHaveBeenCalledWith('sheetnav://명단!C2:C21')
    // the phone's panel covers the document, so it makes way
    expect(mounted.ai().panelOpen).toBe(false)
  })

  it('shows only the words of a link the document cannot follow', () => {
    const text = '[명단 (2)!B2](sheetnav://명단%20(2)!B2)와 [3쪽](pdfnav://3), [밖](https://a.b)'
    expect(readableAiText(text)).toBe('명단 (2)!B2와 3쪽, [밖](https://a.b)')
    // a scheme the model made up
    expect(readableAiText('[F5](sheet-1://F5)를 칠했습니다.', { scheme: 'sheetnav://' })).toBe(
      'F5를 칠했습니다.',
    )
    expect(readableAiText(text, { scheme: 'pdfnav://' })).toContain('[3쪽](pdfnav://3)')
  })

  it('answers once more in place of the last answer', async () => {
    const rust = makeFakeAiRust({ relay: (_s, index) => reply(textTurn(`답 ${index}`)) })
    await mountAi(rust)
    await typeAndSend('질문')
    await waitFor(() => messageTexts().includes('답 0'))
    await click(byTestId('ai-reply-retry'))
    await waitFor(() => messageTexts().includes('답 1'))
    expect(messageTexts()).toEqual(['질문', '답 1'])
    // the model does not see the answer it replaces
    expect(JSON.stringify(relayJson(rust.relayStarts[1]!).messages)).not.toContain('답 0')
    await click(byTestId('ai-reply-retry'))
    await waitFor(() => messageTexts().includes('답 2'))
    expect(messageTexts()).toEqual(['질문', '답 2'])
  })

  it('does not offer to repeat a run that changed the document', async () => {
    const rust = makeFakeAiRust({ relay: () => reply(textTurn('고쳤습니다')) })
    await mountAi(rust, {
      doc: {
        createAiRun: async (ctx) => ({
          skill: editSkill(() => ({ output: 'ok', summary: 'edit' })),
          finish: () => ctx.setUndo({ summary: 'changed', undo: () => {} }),
        }),
      },
    })
    await typeAndSend('고쳐 줘')
    await waitFor(() => byTestId('ai-changes-card') !== null)
    expect(byTestId('ai-reply-copy')).not.toBeNull()
    expect(byTestId('ai-reply-retry')).toBeNull()
  })
})

describe('the panel closed while the AI works', () => {
  it('says when the answer is there, and opens on it', async () => {
    const rust = makeFakeAiRust({ relay: () => reply(textTurn('답')) })
    const mounted = await mountAi(rust)
    await typeAndSend('질문')
    await waitFor(() => mounted.notices.length === 1)
    expect(mounted.notices[0]!.message).toBe('AI가 답을 마쳤습니다.')
    await act(async () => mounted.notices[0]!.action!.onPress())
    expect(mounted.ai().panelOpen).toBe(true)
  })

  it('says nothing to a person who is looking at the panel', async () => {
    const rust = makeFakeAiRust({ relay: () => reply(textTurn('답')) })
    const mounted = await mountAi(rust)
    await act(async () => mounted.ai().setPanelOpen(true))
    await typeAndSend('질문')
    await waitFor(() => messageTexts().includes('답'))
    await settle()
    expect(mounted.notices).toEqual([])
  })
})

describe('a new chat', () => {
  it('asks first, then starts empty and forgets the old one', async () => {
    const rust = makeFakeAiRust({ relay: () => reply(textTurn('답')) })
    await mountAi(rust)
    expect(byTestId('ai-new-chat')).toBeNull()
    await typeAndSend('비밀 질문')
    await waitFor(() => messageTexts().includes('답'))
    await click(byTestId('ai-new-chat'))
    expect(messageTexts()).toHaveLength(2)
    await click(byTestId('ai-new-chat-confirm'))
    expect(messageTexts()).toEqual([])
    await typeAndSend('새 질문')
    await waitFor(() => rust.relayStarts.length === 2)
    expect(rust.relayStarts[1]!.body).not.toContain('비밀 질문')
  })
})

describe('going through the changes', () => {
  /** A run that changes three places, one of which is gone. */
  function changing(show: (index: number) => void, clearMarks = vi.fn(), undo = vi.fn()) {
    return {
      createAiRun: async (ctx: EditorAiContext) => ({
        skill: editSkill(() => ({ output: 'ok', summary: 'edit' })),
        finish: () =>
          ctx.setUndo({
            summary: 'AI가 3곳을 고쳤습니다.',
            undo: () => {
              undo()
              ctx.setUndo(null)
            },
            changes: {
              lines: [
                { kind: 'replace', from: '소강당', to: '대강당', showable: true },
                { kind: 'delete', from: '없앤 줄', showable: false },
                { kind: 'insert', to: '쉬는 시간', showable: true },
              ],
              show,
              clearMarks,
            },
          }),
      }),
    }
  }
  const bar = () => byTestId('ai-change-review')

  async function changed(show = vi.fn(), clearMarks = vi.fn(), undo = vi.fn()) {
    document.documentElement.dataset.window = 'compact'
    const rust = makeFakeAiRust({ relay: () => reply(textTurn('고쳤습니다')) })
    const mounted = await mountAi(rust, { doc: changing(show, clearMarks, undo) })
    await act(async () => mounted.ai().setPanelOpen(true))
    await typeAndSend('고쳐 줘')
    await waitFor(() => bar() !== null)
    return { mounted, show, clearMarks, undo }
  }

  it('stays with the notice when the run broke off after its changes', async () => {
    document.documentElement.dataset.window = 'compact'
    const gone = { status: 400, headers: [], body: '{"error":{"message":"gone"}}' }
    const rust = makeFakeAiRust({ relay: () => gone })
    const show = vi.fn()
    const mounted = await mountAi(rust, { doc: changing(show) })
    await act(async () => mounted.ai().setPanelOpen(true))
    await typeAndSend('고쳐 줘')
    await waitFor(() => byTestId('ai-changes-card') !== null)
    await settle(80)
    expect(bar()).toBeNull()
    expect(show).not.toHaveBeenCalled()
    expect(mounted.ai().panelOpen).toBe(true)
  })

  it('makes way for the document and shows each place in turn', async () => {
    const { mounted, show, clearMarks } = await changed()
    expect(mounted.ai().panelOpen).toBe(false)
    expect(mounted.ai().panelReturnsFocus).toBe(false)
    expect(bar()!.textContent).toContain('AI가 3곳을 고쳤습니다.')
    expect(bar()!.textContent).toContain('1/2 · 소강당 → 대강당')
    expect(show).toHaveBeenLastCalledWith(0)
    await click(byTestId('ai-review-next'))
    // the place that is gone is not a stop
    expect(show).toHaveBeenLastCalledWith(2)
    expect(bar()!.textContent).toContain('2/2 · + 쉬는 시간')
    await click(byTestId('ai-review-done'))
    expect(bar()).toBeNull()
    expect(clearMarks).toHaveBeenCalledOnce()
  })

  it('takes the run back from the bar', async () => {
    const { undo } = await changed()
    await click(byTestId('ai-review-undo'))
    expect(undo).toHaveBeenCalledOnce()
    expect(bar()).toBeNull()
    expect(byTestId('ai-changes-card')!.dataset.state).toBe('reverted')
  })

  it('tells the model of the next message that the person took the run back', async () => {
    const { mounted } = await changed()
    const asked = () =>
      relayJson(mounted.rust.relayStarts.at(-1)!).messages.filter((m) => m.role === 'user')
    expect(JSON.stringify(asked())).not.toContain('undid the document changes')
    await click(byTestId('ai-review-undo'))
    await act(async () => mounted.ai().setPanelOpen(true))
    await typeAndSend('표만 정리해 줘')
    await waitFor(() => mounted.rust.relayStarts.length === 2)
    await settle()
    expect(asked()).toHaveLength(2)
    expect(JSON.stringify(asked()[0])).not.toContain('undid the document changes')
    expect(JSON.stringify(asked()[1])).toContain('undid the document changes')
    // it belongs to that message: what is asked later keeps it there and gets none of its own
    await act(async () => mounted.ai().setPanelOpen(true))
    await typeAndSend('고마워')
    await waitFor(() => mounted.rust.relayStarts.length === 3)
    expect(asked().map((m) => JSON.stringify(m).includes('undid the document changes'))).toEqual([
      false,
      true,
      false,
    ])
    expect(messageTexts().join()).not.toContain('undid')
  })

  it('is there again when the chat it opened is closed', async () => {
    const { mounted, undo, clearMarks } = await changed()
    await click(byTestId('ai-review-next'))
    await click(byTestId('ai-review-chat'))
    expect(bar()).toBeNull()
    await act(async () => mounted.ai().setPanelOpen(false))
    expect(bar()!.textContent).toContain('2/2')
    expect(clearMarks).not.toHaveBeenCalled()
    await click(byTestId('ai-review-undo'))
    expect(undo).toHaveBeenCalledOnce()
    expect(bar()).toBeNull()
  })

  it('stays away when the run was taken back in the chat', async () => {
    const { mounted } = await changed()
    await click(byTestId('ai-review-chat'))
    await click(byTestId('ai-changes-card')!.querySelector('button')!)
    expect(byTestId('ai-changes-card')!.dataset.state).toBe('reverted')
    await act(async () => mounted.ai().setPanelOpen(false))
    expect(bar()).toBeNull()
  })

  it('goes back to the chat, and from a line of its card to that place', async () => {
    const { mounted, show } = await changed()
    await click(byTestId('ai-review-chat'))
    expect(mounted.ai().panelOpen).toBe(true)
    expect(bar()).toBeNull()
    const lines = document.querySelectorAll('.ai-run-change-go')
    expect(lines).toHaveLength(2)
    await click(lines[1]!)
    expect(show).toHaveBeenLastCalledWith(2)
    expect(bar()!.textContent).toContain('2/2')
  })

  it('leaves a docked panel open: it does not cover the document', async () => {
    document.documentElement.dataset.window = 'expanded'
    const rust = makeFakeAiRust({ relay: () => reply(textTurn('고쳤습니다')) })
    const mounted = await mountAi(rust, { doc: changing(vi.fn()) })
    await act(async () => mounted.ai().setPanelOpen(true))
    await typeAndSend('고쳐 줘')
    await waitFor(() => byTestId('ai-changes-card') !== null)
    await settle()
    expect(bar()).toBeNull()
    expect(mounted.ai().panelOpen).toBe(true)
  })
})

describe('a message about the selected text', () => {
  const doc = (selection: EditorAiSelection, seen: Array<EditorAiSelection | null> = []) => ({
    readAiSelection: () => selection,
    createAiRun: async (ctx: EditorAiContext) => {
      seen.push(ctx.getSelection?.() ?? null)
      return { skill: editSkill(() => ({ output: '', summary: '' })) }
    },
  })

  it('shows the text, sends it once with the message and keeps the bubble short', async () => {
    const rust = makeFakeAiRust({ relay: () => reply(textTurn('답')) })
    const mounted = await mountAi(rust, { doc: doc({ text: '남은 예산은 장비에 쓴다.' }) })
    await act(async () => mounted.ai().takeSelection())
    expect(byTestId('ai-scope')?.textContent).toContain('남은 예산은 장비에 쓴다.')
    await typeAndSend('담당자를 정리해 줘')
    await waitFor(() => messageTexts().includes('답'))
    expect(byTestId('ai-scope')).toBeNull()
    expect(rust.relayStarts[0]!.body).toContain('<selected_text>')
    expect(rust.relayStarts[0]!.body).toContain('남은 예산은 장비에 쓴다.')
    expect(messageTexts()[0]).not.toContain('selected_text')
    expect(messageTexts()[0]).toContain('담당자를 정리해 줘')
    await typeAndSend('고마워')
    await waitFor(() => rust.relayStarts.length === 2)
    const last = relayJson(rust.relayStarts[1]!).messages.filter((m) => m.role === 'user')
    expect(JSON.stringify(last.at(-1))).not.toContain('selected_text')
  })

  it('hands an editor its own form of the selection instead of the words', async () => {
    const seen: Array<EditorAiSelection | null> = []
    const picked = { text: '고른 문단', token: { segments: [1] } }
    const rust = makeFakeAiRust({ relay: () => reply(textTurn('답')) })
    const mounted = await mountAi(rust, { doc: doc(picked, seen) })
    await act(async () => mounted.ai().takeSelection())
    await typeAndSend('다듬어 줘')
    await waitFor(() => messageTexts().includes('답'))
    expect(seen).toEqual([picked])
    expect(rust.relayStarts[0]!.body).not.toContain('selected_text')
  })

  it('leaves the text out when the person takes it off', async () => {
    const rust = makeFakeAiRust({ relay: () => reply(textTurn('답')) })
    const mounted = await mountAi(rust, { doc: doc({ text: '고른 글' }) })
    await act(async () => mounted.ai().takeSelection())
    await click(byTestId('ai-scope-remove'))
    await typeAndSend('요약')
    await waitFor(() => rust.relayStarts.length === 1)
    expect(rust.relayStarts[0]!.body).not.toContain('고른 글')
  })
})
