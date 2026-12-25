import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { preloadMobileKeyProviderProtocols } from '@genoffice/mobile-bridge/ai-bridge'
import { translateMobile } from '../src/renderer/i18n'
import {
  DOC,
  byTestId,
  click,
  composer,
  makeFakeAiRust,
  messageTexts,
  mountAi,
  unmountAll,
  waitFor,
} from './ai-panel-fake'

// The quick chips follow what the AI can do with the active kind: [Polish]
// rewrites the document, so it shows only where the AI edits text
// (aiEditing 'text') and the document may be changed. A kind whose AI only
// reads shows one notice line in place of the read-only hint.

beforeAll(async () => {
  await preloadMobileKeyProviderProtocols()
}, 60_000)

afterEach(() => unmountAll())

const chipIds = (): string[] =>
  [...document.querySelectorAll('[data-testid="ai-quick-chips"] [data-testid]')].map(
    (el) => el.getAttribute('data-testid') ?? '',
  )

const readOnlyHint = translateMobile('ko', 'aiReadOnlyHint')
const panelText = (): string => byTestId('mobile-ai-panel')?.textContent ?? ''

describe('the quick chips by kind', () => {
  it('shows the four chips in order for a text kind that may be changed', async () => {
    await mountAi(makeFakeAiRust({}), { aiEditing: 'text', canMutate: true })
    expect(chipIds()).toEqual([
      'ai-quick-easy',
      'ai-quick-translate',
      'ai-quick-summary',
      'ai-quick-polish',
    ])
    expect(byTestId('ai-quick-summary')?.textContent).toBe('요약')
    expect(byTestId('ai-quick-polish')?.textContent).toBe('다듬기')
  })

  it('hides [Polish] when the kind does not say it edits text', async () => {
    await mountAi(makeFakeAiRust({}), { canMutate: true })
    expect(chipIds()).toEqual(['ai-quick-easy', 'ai-quick-translate', 'ai-quick-summary'])
  })

  it('hides [Polish] for a kind whose AI only reads', async () => {
    await mountAi(makeFakeAiRust({}), { aiEditing: 'readOnly', canMutate: true })
    expect(byTestId('ai-quick-summary')).not.toBeNull()
    expect(byTestId('ai-quick-polish')).toBeNull()
  })

  it('hides [Polish] when the document may not be changed', async () => {
    await mountAi(makeFakeAiRust({}), { aiEditing: 'text', canMutate: false })
    expect(byTestId('ai-quick-summary')).not.toBeNull()
    expect(byTestId('ai-quick-polish')).toBeNull()
  })

  it('asks about cells in a workbook, not about prose', async () => {
    const activeDoc = { ...DOC, session: { ...DOC.session, format: 'xlsx' as const } }
    await mountAi(makeFakeAiRust({}), { activeDoc })
    expect(chipIds()).toEqual([
      'ai-quick-summary',
      'ai-quick-check',
      'ai-quick-totals',
      'ai-quick-translate',
    ])
  })

  it('[Summary] sends the summary request', async () => {
    const rust = makeFakeAiRust({})
    await mountAi(rust, { aiEditing: 'readOnly' })
    await click(byTestId('ai-quick-summary'))
    await waitFor(() => rust.relayStarts.length === 1)
    // the name of the request stands in the conversation, its long instruction is only sent
    expect(messageTexts()[0]).toBe('요약')
    expect(rust.relayStarts[0]!.body).toContain('요약')
  })

  it('[Polish] sends the polish request', async () => {
    const rust = makeFakeAiRust({})
    await mountAi(rust, { aiEditing: 'text', canMutate: true })
    await click(byTestId('ai-quick-polish'))
    await waitFor(() => rust.relayStarts.length === 1)
    expect(messageTexts()[0]).toBe('다듬기')
    expect(rust.relayStarts[0]!.body).toContain('맞춤법과 문장을 다듬어')
  })
})

describe('the read-only notices', () => {
  it('shows only the kind notice for a read-only kind, even when the document is read-only', async () => {
    await mountAi(makeFakeAiRust({}), { aiEditing: 'readOnly', canMutate: false })
    const notice = byTestId('ai-readonly-kind-notice')
    expect(notice?.textContent).toBe(translateMobile('ko', 'aiReadOnlyKindNotice'))
    expect(panelText()).not.toContain(readOnlyHint)
  })

  it('shows the kind notice for a read-only kind that may be changed', async () => {
    await mountAi(makeFakeAiRust({}), { aiEditing: 'readOnly', canMutate: true })
    expect(byTestId('ai-readonly-kind-notice')).not.toBeNull()
    expect(panelText()).not.toContain(readOnlyHint)
  })

  it('keeps the read-only hint for a text document that may not be changed', async () => {
    await mountAi(makeFakeAiRust({}), { aiEditing: 'text', canMutate: false })
    expect(byTestId('ai-readonly-kind-notice')).toBeNull()
    expect(panelText()).toContain(readOnlyHint)
  })

  it('shows neither for a text document that may be changed', async () => {
    await mountAi(makeFakeAiRust({}), { aiEditing: 'text', canMutate: true })
    expect(byTestId('ai-readonly-kind-notice')).toBeNull()
    expect(panelText()).not.toContain(readOnlyHint)
  })
})

describe('the composer', () => {
  const placeholder = () => composer().placeholder

  it('offers edits only where the AI can make them', async () => {
    await mountAi(makeFakeAiRust({}), { aiEditing: 'text', canMutate: true })
    expect(placeholder()).toBe(translateMobile('ko', 'aiPlaceholder'))
    unmountAll()
    await mountAi(makeFakeAiRust({}), { aiEditing: 'readOnly', canMutate: true })
    expect(placeholder()).toBe(translateMobile('ko', 'aiPlaceholderAsk'))
  })
})

describe('the empty hint', () => {
  it('invites free questions', async () => {
    await mountAi(makeFakeAiRust({}))
    expect(panelText()).toContain('무엇이든 물어보')
  })
})
