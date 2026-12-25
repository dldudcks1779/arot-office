/** @vitest-environment jsdom */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AiWorkSteps, type AiWorkStep } from '../src/AiWorkSteps'
import { workByTurn } from '../src/work-by-turn'
import { aiPanelText } from '../src/strings-ai-panel'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('AiWorkSteps', () => {
  it('returns null when steps is empty', () => {
    act(() => {
      root.render(<AiWorkSteps lang="ko" steps={[]} />)
    })
    expect(container.querySelector('.ai-work-group')).toBeNull()
  })

  it('shows current activity without opening the timeline', () => {
    const runningSteps: AiWorkStep[] = [
      { name: 'read_doc', summary: 'Read document', running: false },
      { name: 'edit_doc', summary: 'Edit paragraph', running: true },
    ]
    act(() => {
      root.render(<AiWorkSteps lang="ko" steps={runningSteps} />)
    })
    const btn = container.querySelector<HTMLButtonElement>('.ai-work-group-summary')!
    expect(btn.getAttribute('aria-expanded')).toBe('false')
    expect(btn.textContent).toContain(aiPanelText('ko', 'workEdit'))

    const doneSteps: AiWorkStep[] = [
      { name: 'read_doc', summary: 'Read document', running: false, output: 'ok' },
      { name: 'edit_doc', summary: 'Edit paragraph', running: false },
    ]
    act(() => {
      root.render(<AiWorkSteps lang="ko" steps={doneSteps} />)
    })
    expect(btn.getAttribute('aria-expanded')).toBe('false')
    expect(btn.textContent).toContain(aiPanelText('ko', 'workedSteps', { n: 2 }))
  })

  it('honors manual toggle over automatic state and expands step output details', () => {
    const doneSteps: AiWorkStep[] = [
      { name: 'read_doc', summary: 'Read document', running: false, output: 'Paragraph 1' },
    ]
    act(() => {
      root.render(<AiWorkSteps lang="en" steps={doneSteps} />)
    })
    const summaryBtn = container.querySelector<HTMLButtonElement>('.ai-work-group-summary')!
    expect(summaryBtn.getAttribute('aria-expanded')).toBe('false')

    act(() => {
      summaryBtn.click()
    })
    expect(summaryBtn.getAttribute('aria-expanded')).toBe('true')

    const stepBtn = container.querySelector<HTMLButtonElement>('.ai-step-title.clickable')!
    expect(stepBtn).not.toBeNull()
    act(() => {
      stepBtn.click()
    })
    expect(container.querySelector('.ai-tool-output-pre')?.textContent).toBe('Paragraph 1')
  })
})

it('keeps one disclosure across segments, between calls and through completion', () => {
  const render = (active: boolean, running: boolean) => {
    const rows = workByTurn(
      [
        { role: 'user' },
        { role: 'assistant', tools: [{ name: 'read_attachment', summary: 'Read' }] },
        { role: 'assistant', tools: [{ name: 'build_document', summary: 'Built', running }] },
        { role: 'assistant' },
      ],
      active,
      () => false,
    )
    act(() =>
      root.render(
        <>
          {rows.map(({ work, workBusy }, i) => (
            <AiWorkSteps key={i} lang="ko" steps={work} active={workBusy} />
          ))}
        </>,
      ),
    )
  }
  render(true, true)
  expect(container.querySelectorAll('.ai-work-group')).toHaveLength(1)
  const button = container.querySelector('button')!
  expect(button.textContent).toContain(aiPanelText('ko', 'workBuild'))
  act(() => button.click())
  render(true, false)
  expect(button.textContent).toContain(aiPanelText('ko', 'workingSteps'))
  render(false, false)
  expect(button.getAttribute('aria-expanded')).toBe('true')
  expect(button.textContent).toContain(aiPanelText('ko', 'workedSteps', { n: 2 }))
})

it('keeps receipts at their original message and propagates a later error only in that turn', () => {
  const step = { name: 'read' }
  const question = { name: 'ask_questions' }
  const rows = workByTurn(
    [
      { role: 'assistant', tools: [question, step, question, step] },
      { role: 'assistant', tools: [step, question] },
      { role: 'assistant', isError: true },
      { role: 'user' },
      { role: 'assistant', tools: [step] },
    ],
    true,
    (t) => t.name === question.name,
    true,
  )
  expect(rows[0]?.work).toEqual([question, step, step, step, question])
  expect(rows[1]?.work).toEqual([question])
  expect(rows[0]).toMatchObject({ workError: true, workBusy: false })
  expect(rows[4]).toMatchObject({ workError: false, workBusy: true })
})

it('distinguishes a partial failure from a failed request', () => {
  const steps = [
    { name: 'a', summary: 'ok' },
    { name: 'b', summary: 'failed', isError: true },
  ]
  act(() => root.render(<AiWorkSteps lang="ko" steps={steps} />))
  expect(container.querySelector('button')?.textContent).toContain(aiPanelText('ko', 'workPartial'))
  act(() => root.render(<AiWorkSteps lang="ko" steps={steps} isError />))
  expect(container.querySelector('button')?.textContent).toContain(aiPanelText('ko', 'workFailed'))
})

it('does not call a run partly failed when a refused batch was sent again and went through', () => {
  const refused = { name: 'propose_operations', summary: 'refused', isError: true }
  const applied = { name: 'propose_operations', summary: 'applied' }
  const headline = (steps: AiWorkStep[]) => {
    act(() => root.render(<AiWorkSteps lang="ko" steps={steps} />))
    return container.querySelector('button')?.textContent
  }
  expect(headline([refused, applied])).toContain(aiPanelText('ko', 'workedSteps', { n: 2 }))
  // the refusal still stands in the list
  expect(container.querySelectorAll('.ai-step-icon.error')).toHaveLength(1)
  // nothing made these good
  expect(headline([applied, refused])).toContain(aiPanelText('ko', 'workPartial'))
  expect(headline([refused, { name: 'read_range', summary: 'read' }])).toContain(
    aiPanelText('ko', 'workPartial'),
  )
  expect(
    headline([
      { name: 'edit_doc', summary: 'a', isError: true },
      { name: 'edit_doc', summary: 'b' },
    ]),
  ).toContain(aiPanelText('ko', 'workPartial'))
})
