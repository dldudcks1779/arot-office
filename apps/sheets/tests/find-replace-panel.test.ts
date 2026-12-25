// @vitest-environment jsdom
import { FindReplaceState, type IFindReplaceService } from '@univerjs/find-replace'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { BehaviorSubject } from 'rxjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FindReplacePanel } from '../src/renderer/FindReplacePanel'

vi.mock('../src/renderer/i18n/locale', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}))

const setInputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!

describe('FindReplacePanel', () => {
  let host: HTMLDivElement
  let root: ReturnType<typeof createRoot>
  let univerState: FindReplaceState

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
    univerState = new FindReplaceState()
    univerState.changeState({ revealed: true, replaceRevealed: true })
    const service = {
      get revealed() {
        return univerState.revealed
      },
      get replaceRevealed() {
        return univerState.replaceRevealed
      },
      _state: univerState,
      state$: univerState.state$,
      stateUpdates$: univerState.stateUpdates$,
      currentMatch$: new BehaviorSubject(null),
      replaceables$: new BehaviorSubject([]),
      changeInputtingFindString: (value: string) =>
        univerState.changeState({ inputtingFindString: value }),
      changeReplaceString: (value: string) => univerState.changeState({ replaceString: value }),
    } as unknown as IFindReplaceService
    act(() =>
      root.render(
        createElement(FindReplacePanel, {
          service,
          getWorkbook: () => null,
          onJumpTo: () => {},
          onClose: () => {},
          registerContainer: () => () => {},
        }),
      ),
    )
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  })

  it('keeps the replacement input in sync with Univer across unrelated state emissions', () => {
    const input = host.querySelector<HTMLInputElement>('input[list="fr-replace-history"]')!
    act(() => {
      setInputValue.call(input, 'replacement')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(univerState.replaceString).toBe('replacement')
    expect(input.value).toBe('replacement')

    act(() => univerState.changeState({ matchesCount: 5 }))
    expect(input.value).toBe('replacement')
    act(() => univerState.changeState({ replaceString: '' }))
    expect(input.value).toBe('')
  })

  it.each(['find', 'replace'])(
    'pastes the displayed merged date into the %s input selection',
    (field) => {
      act(() =>
        univerState.changeState({ inputtingFindString: 'pre-post', replaceString: 'pre-post' }),
      )
      const input = host.querySelector<HTMLInputElement>(`input[list="fr-${field}-history"]`)!
      input.setSelectionRange(3, 4)
      const event = new Event('paste', { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'clipboardData', {
        value: {
          getData: (type: string) =>
            type === 'text/html'
              ? '<google-sheets-html-origin><table data-copy-id="abc"><tr><td colspan="2">2026/12/09</td></tr></table>'
              : '46365\t',
        },
      })
      act(() => {
        input.dispatchEvent(event)
      })
      expect(event.defaultPrevented).toBe(true)
      expect(input.value).toBe('pre2026/12/09post')
      expect(field === 'find' ? univerState.inputtingFindString : univerState.replaceString).toBe(
        'pre2026/12/09post',
      )
      expect(input.selectionStart).toBe(13)

      act(() => {
        setInputValue.call(input, 'pre-post')
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
      expect(field === 'find' ? univerState.inputtingFindString : univerState.replaceString).toBe(
        'pre-post',
      )
    },
  )

  it('leaves a multi-cell paste to the input', () => {
    const input = host.querySelector<HTMLInputElement>('input[list="fr-find-history"]')!
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', {
      value: {
        getData: (type: string) =>
          type === 'text/html'
            ? '<table><tr><td colspan="2">first</td><td>second</td></tr></table>'
            : 'first\t\tsecond',
      },
    })
    act(() => {
      input.dispatchEvent(event)
    })
    expect(event.defaultPrevented).toBe(false)
  })
})
