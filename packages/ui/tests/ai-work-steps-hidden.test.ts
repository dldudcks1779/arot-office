/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AiWorkSteps, type AiWorkStep } from '../src/AiWorkSteps'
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

describe('AiWorkSteps hiddenFromSteps filtering', () => {
  it('hides intermediate retry failures by default and computes summary from visible steps', () => {
    const steps: AiWorkStep[] = [
      {
        name: 'edit_doc',
        summary: 'Failed retry attempt',
        isError: true,
        hiddenFromSteps: true,
      },
      {
        name: 'edit_doc',
        summary: 'Updated introduction',
        running: false,
      },
    ]

    act(() => {
      root.render(createElement(AiWorkSteps, { lang: 'en', steps }))
    })

    const summaryBtn = container.querySelector<HTMLButtonElement>('.ai-work-group-summary')!
    expect(summaryBtn).not.toBeNull()
    expect(summaryBtn.textContent).toContain(aiPanelText('en', 'workedStepOne'))
    expect(container.querySelector('.ai-work-group-summary-icon.done')).not.toBeNull()
    expect(container.querySelector('.ai-work-group-summary-icon.error')).toBeNull()

    const rows = [...container.querySelectorAll('.ai-step-row')]
    expect(rows).toHaveLength(1)
    expect(rows[0]?.textContent).toContain('Updated introduction')
    expect(container.textContent).not.toContain('Failed retry attempt')
  })

  it('renders null when all steps are hidden so no empty group is shown', () => {
    const steps: AiWorkStep[] = [
      {
        name: 'edit_doc',
        summary: 'Failed retry 1',
        isError: true,
        hiddenFromSteps: true,
      },
      {
        name: 'edit_doc',
        summary: 'Failed retry 2',
        isError: true,
        hiddenFromSteps: true,
      },
    ]

    act(() => {
      root.render(createElement(AiWorkSteps, { lang: 'ko', steps }))
    })

    expect(container.querySelector('.ai-work-group')).toBeNull()
  })

  it('reveals hidden steps when the overall run ended in error (isError=true)', () => {
    const steps: AiWorkStep[] = [
      {
        name: 'edit_doc',
        summary: 'Failed retry 1',
        isError: true,
        hiddenFromSteps: true,
      },
      {
        name: 'edit_doc',
        summary: 'Final failed attempt',
        isError: true,
      },
    ]

    act(() => {
      root.render(createElement(AiWorkSteps, { lang: 'en', steps, isError: true }))
    })

    const summaryBtn = container.querySelector<HTMLButtonElement>('.ai-work-group-summary')!
    expect(summaryBtn.textContent).toContain(aiPanelText('en', 'workFailed'))
    expect(container.querySelector('.ai-work-group-summary-icon.error')).not.toBeNull()

    const rows = [...container.querySelectorAll('.ai-step-row')]
    expect(rows).toHaveLength(2)
    expect(rows[0]?.textContent).toContain('Failed retry 1')
    expect(rows[1]?.textContent).toContain('Final failed attempt')
  })

  it('supports showHiddenOnError opt-out and shorthand flags cleanly', () => {
    const steps: AiWorkStep[] = [
      {
        name: 'edit_doc',
        summary: 'Hidden failure',
        isError: true,
        hiddenFromSteps: true,
      },
    ]

    // isError=true with showHiddenOnError=false keeps hidden steps excluded
    act(() => {
      root.render(
        createElement(AiWorkSteps, {
          lang: 'en',
          steps,
          isError: true,
          showHiddenOnError: false,
        }),
      )
    })
    expect(container.querySelector('.ai-work-group')).toBeNull()

    // showHiddenOnError=true alone reveals hidden steps
    act(() => {
      root.render(
        createElement(AiWorkSteps, {
          lang: 'en',
          steps,
          showHiddenOnError: true,
        }),
      )
    })
    expect(container.querySelectorAll('.ai-step-row')).toHaveLength(1)

    // isError=false with showHiddenOnError=true still hides hidden steps
    act(() => {
      root.render(
        createElement(AiWorkSteps, {
          lang: 'en',
          steps,
          isError: false,
          showHiddenOnError: true,
        }),
      )
    })
    expect(container.querySelector('.ai-work-group')).toBeNull()
  })

  it('preserves original step indices for hasDetail and renderDetail', () => {
    const seenIndices: number[] = []
    const steps: AiWorkStep[] = [
      {
        name: 'edit_doc',
        summary: 'Hidden step at 0',
        isError: true,
        hiddenFromSteps: true,
      },
      {
        name: 'edit_doc',
        summary: 'Visible step at 1',
        output: 'Detail text',
      },
    ]

    act(() => {
      root.render(
        createElement(AiWorkSteps, {
          lang: 'en',
          steps,
          hasDetail: (_step, index) => {
            seenIndices.push(index)
            return true
          },
          renderDetail: (_step, index) =>
            createElement('span', { className: 'idx' }, `idx=${index}`),
        }),
      )
    })

    expect(seenIndices).toEqual([1])
    const summaryBtn = container.querySelector<HTMLButtonElement>('.ai-work-group-summary')!
    act(() => summaryBtn.click())
    const stepBtn = container.querySelector<HTMLButtonElement>('.ai-step-title.clickable')!
    act(() => stepBtn.click())
    expect(container.querySelector('.idx')?.textContent).toBe('idx=1')
  })
})
