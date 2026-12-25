/** @vitest-environment jsdom */
import { act, createElement, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AgentFormReview,
  AgentFormIssue,
  AgentFormReviewOptions,
  AgentFormRepairResult,
} from '../studio-plugin/agent-plugin.mjs'
import type { AgentBridge } from '../src/renderer/ai/agent-bridge'
import { DocCheckPanel } from '../src/renderer/check/DocCheckPanel'
import { createFormReviewSession } from '../src/renderer/check/form-review-session'
import { LocaleProvider } from '../src/renderer/i18n/locale'

let root: Root
let box: HTMLElement
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  Object.assign(window, { hwpApi: { onLanguageChanged: () => () => {} } })
  box = document.createElement('div')
  document.body.append(box)
  root = createRoot(box)
})
afterEach(() => {
  act(() => root.unmount())
  box.remove()
  delete (window as { hwpApi?: unknown }).hwpApi
  vi.unstubAllGlobals()
})

function issue(
  id: string,
  label: string,
  group: AgentFormIssue['group'] = 'priority',
): AgentFormIssue {
  return {
    id,
    label,
    group,
    reasons: [
      group === 'personal' ? 'personal' : group === 'priority' ? 'required' : 'possibleBlank',
    ],
    editable: group !== 'personal',
    clipOrigin: null,
    target: {
      kind: 'cell',
      page: null,
      field: null,
      table: 1,
      row: Number(id),
      col: 2,
      place: { sec: 0, para: 1, offset: 0, length: 0 },
    },
  }
}
async function mount(field = false) {
  const doc = { documentId: 'open', revision: 1 }
  const items = [
    issue('1', 'Name'),
    issue('2', 'Date'),
    issue('3', 'Address', 'candidate'),
    issue('4', 'Signature', 'personal'),
  ]
  if (field) items[0]!.target = { ...items[0]!.target, kind: 'field', field: 1 }
  const reviewForm = vi.fn(async (options: AgentFormReviewOptions): Promise<AgentFormReview> => ({
    ...doc,
    scanId: options.scanId,
    roundId: options.roundId,
    source: options.source,
    state: 'partial',
    interrupted: false,
    mixedEdits: false,
    comparison: 'none',
    pages: { before: null, after: 2 },
    issues: [...items],
    changes: [{ kind: 'tableRemoved', before: { rows: 2, cols: 2 }, after: null, target: null }],
    coverage: [
      { area: 'metadata', status: 'excluded', reason: 'unsupported' },
      { area: 'body', status: 'partial', reason: 'limit' },
    ],
  }))
  const applyFormRepair = vi.fn(async (): Promise<AgentFormRepairResult> => {
    items.shift()
    doc.revision++
    return { status: 'applied', revision: doc.revision }
  })
  const revealFormReview = vi.fn(async () => ({ status: 'shown' }))
  const handOff = vi.fn(),
    onClose = vi.fn(),
    closeRef = createRef<() => void>()
  const bridge = {
    formReviewIdentity: async () => ({ ...doc }),
    documentProfile: async () => ({ paragraphs: [], charShapes: [], tables: [], pictures: [] }),
    reviewForm,
    applyFormRepair,
    revealFormReview,
  } as unknown as AgentBridge
  const session = createFormReviewSession(bridge)
  await act(async () =>
    root.render(
      createElement(LocaleProvider, {
        initial: 'en',
        children: createElement(DocCheckPanel, {
          bridge,
          format: 'hwp',
          onClose,
          onHandOff: handOff,
          formReview: session,
          closeRef,
        }),
      }),
    ),
  )
  await click('Form check')
  return { doc, session, handOff, applyFormRepair, revealFormReview, reviewForm, onClose, closeRef }
}
const buttons = (label: string) =>
  [...box.querySelectorAll('button')].filter((button) => button.textContent === label)
async function click(label: string, index = 0) {
  const b = buttons(label)[index]
  expect(b, label).toBeDefined()
  await act(async () => b!.click())
}
function type(value: string) {
  const input = box.querySelector<HTMLTextAreaElement>('.form-review textarea')!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  return input
}

describe('local form review in Document check', () => {
  it('distinguishes partial counts, collapsed candidates, personal slots, and unsupported areas', async () => {
    const h = await mount()
    expect(box.textContent).toContain('Items to review in the areas checked: 2')
    expect(box.textContent).toContain('Cannot compare with the form before filling.')
    expect(box.textContent).toContain('Outside the scope of this check')
    expect(box.querySelector('.form-review details[data-group="candidate"][open]')).toBeNull()
    expect(box.querySelector('[data-group="personal"]')!.textContent).toContain('Signature')
    expect(box.querySelector('[data-group="personal"]')!.textContent).not.toContain('Enter value')
    expect(box.querySelector('[data-group="changes"] button')).toBeNull()
    await act(async () => box.querySelector<HTMLButtonElement>('.form-review-location')!.click())
    expect(h.revealFormReview).toHaveBeenCalledWith(
      expect.objectContaining({ issueId: '1', revision: 1 }),
    )
  })
  it('keeps input local, ignores composing Enter and double clicks, then checks only after applying', async () => {
    const h = await mount()
    await click('Enter value')
    const input = type('private-value')
    expect(document.activeElement).toBe(input)
    act(() => {
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }),
      )
    })
    expect(h.applyFormRepair).not.toHaveBeenCalled()
    const apply = buttons('Apply')[0]!
    await act(async () => {
      apply.click()
      apply.click()
    })
    expect(h.applyFormRepair).toHaveBeenCalledTimes(1)
    expect(h.applyFormRepair).toHaveBeenCalledWith(
      expect.objectContaining({
        documentId: 'open',
        revision: 1,
        issueId: '1',
        value: 'private-value',
      }),
    )
    expect(h.reviewForm).toHaveBeenCalledTimes(2)
    expect(h.reviewForm.mock.calls[1]![0].source).toBe('repair')
    expect(JSON.stringify(h.reviewForm.mock.calls)).not.toContain('private-value')
    expect(h.handOff).not.toHaveBeenCalled()
    expect(box.textContent).toContain('Items to review in the areas checked: 1')
    expect(box.querySelector('textarea')).toBeNull()
  })
  it('asks before changing the target or closing, and never carries the value to another slot', async () => {
    const h = await mount()
    await click('Enter value')
    type('private-value')
    await click('Enter value', 1)
    await click('Keep editing')
    expect(box.querySelector('textarea')!.value).toBe('private-value')
    await click('Enter value', 1)
    await click('Discard value')
    expect(box.querySelector('textarea')!.value).toBe('')
    type('second')
    act(() => h.closeRef.current!())
    expect(h.onClose).not.toHaveBeenCalled()
    await click('Discard value')
    expect(h.onClose).toHaveBeenCalledOnce()
  })
  it('keeps the draft on a revision conflict, clearing it only on explicit discard or document replacement', async () => {
    const h = await mount()
    await click('Enter value')
    type('draft')
    h.doc.revision++
    await click('Apply')
    expect(h.applyFormRepair).not.toHaveBeenCalled()
    expect(box.querySelector('textarea')!.value).toBe('draft')
    expect(box.textContent).toContain('The document changed.')
    expect(box.querySelector('.form-review-location')).toBeNull()
    h.doc.documentId = 'replacement'
    await act(async () => h.session.checkRevision())
    expect(box.querySelector('textarea')).toBeNull()
  })
  it('keeps a rejected edit for correction, distinguishes failed recheck, and cannot replay the write', async () => {
    const h = await mount()
    h.applyFormRepair.mockResolvedValueOnce({ status: 'blocked', reason: 'locked' })
    await click('Enter value')
    type('answer')
    await click('Apply')
    expect(box.querySelector('textarea')!.value).toBe('answer')
    expect(box.textContent).toContain('Finish editing the memo and try again.')
    h.reviewForm.mockRejectedValueOnce(new Error('cannot read'))
    await click('Apply')
    expect(box.textContent).toContain('Value applied, but the new check failed.')
    await click('Check again')
    expect(h.applyFormRepair).toHaveBeenCalledTimes(2)
    expect(box.querySelector('textarea')).toBeNull()
  })
  it('does not discard a draft on invalid input or let a running request take a local value', async () => {
    const h = await mount()
    const enter = buttons('Enter value')[0]!
    await click('Enter value')
    type('   ')
    await click('Apply')
    expect(box.textContent).toContain('Enter a value.')
    type('not sent')
    let run!: ReturnType<typeof h.session.beginRun>
    act(() => {
      run = h.session.beginRun()
    })
    expect(buttons('Apply')[0]!.disabled).toBe(true)
    expect(buttons('Check again')[0]!.disabled).toBe(true)
    expect(box.textContent).toContain('Wait for the current task to finish.')
    await act(async () => run.finish(false))
    await click('Cancel')
    expect(document.activeElement).toBe(enter)
    expect(h.applyFormRepair).not.toHaveBeenCalled()
    expect(h.handOff).not.toHaveBeenCalled()
  })
  it('explains why a multiline value cannot be applied to a field without sending it', async () => {
    const h = await mount(true)
    await click('Enter value')
    const input = type('first\nsecond')
    await click('Apply')
    expect(box.textContent).toContain('Enter the field value on one line.')
    expect(h.applyFormRepair).not.toHaveBeenCalled()
    expect(input.value).toBe('first\nsecond')
    expect(document.activeElement).toBe(input)
  })
  it('uses only trusted guidance for rejection reasons and unexpected errors', async () => {
    const h = await mount()
    const secret = 'private-repair-input'
    h.applyFormRepair
      .mockResolvedValueOnce({ status: 'blocked', reason: 'protected' })
      .mockResolvedValueOnce({ status: 'invalid', reason: 'empty' })
      .mockResolvedValueOnce({ status: 'invalid', reason: 'format' })
      .mockRejectedValueOnce(new Error('editor error: ' + secret))
    await click('Enter value')
    const input = type(secret)
    for (const message of [
      'This item is protected. Check it in the document.',
      'Enter a value.',
      'Check the value you entered.',
      'Could not apply the value.',
    ]) {
      await click('Apply')
      const status = box.querySelector('.form-review [role="status"]')!.textContent!
      expect(status).toContain(message)
      expect(status).not.toContain(secret)
      expect(status).not.toContain('editor error')
      expect(input.value).toBe(secret)
    }
  })
  it('leaves a stale notice if an ordinary edit overtakes the repair receipt', async () => {
    const h = await mount()
    await click('Enter value')
    type('answer')
    let finish!: (x: AgentFormRepairResult) => void
    h.applyFormRepair.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    await click('Apply')
    h.doc.revision += 2
    await act(async () => h.session.checkRevision())
    await act(async () => finish({ status: 'applied', revision: 2 }))
    expect(h.reviewForm).toHaveBeenCalledOnce()
    expect(h.session.getSnapshot().review?.state).toBe('stale')
    expect(box.textContent).toContain('The document changed.')
    expect(box.querySelector('textarea')).toBeNull()
    await click('Check again')
    expect(h.session.getSnapshot().review?.revision).toBe(3)
    expect(h.session.getSnapshot().review?.state).toBe('partial')
    expect(h.applyFormRepair).toHaveBeenCalledOnce()
  })
  it('blocks overlapping writes and drops an in-flight reply after tab reset', async () => {
    const h = await mount()
    await click('Enter value')
    type('answer')
    let finish!: (x: AgentFormRepairResult) => void
    h.applyFormRepair.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    await click('Apply')
    act(() => h.session.reset())
    await act(async () => finish({ status: 'applied', revision: 2 }))
    expect(h.reviewForm).toHaveBeenCalledOnce()
    expect(box.textContent).not.toContain('Value applied.')
    expect(box.querySelector('textarea')).toBeNull()
  })
})
