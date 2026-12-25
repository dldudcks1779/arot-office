/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AiComposer } from '../src/AiComposer'
import { useAiEscapeStop, type UseAiEscapeStopOptions } from '../src/index'

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  document.documentElement.classList.remove('genoffice-popover-open')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function Harness(props: UseAiEscapeStopOptions) {
  useAiEscapeStop(props)
  return createElement('div', { className: 'editor-surface', tabIndex: 0 }, 'Editor canvas')
}

function ComposerHarness({
  busy,
  onStop,
  isBlocked,
}: {
  busy: boolean
  onStop: () => void
  isBlocked?: (() => boolean) | undefined
}) {
  useAiEscapeStop({ busy, onStop, isBlocked })
  return createElement(AiComposer, {
    value: 'Draft text',
    busy,
    placeholder: 'Ask',
    hintIdle: 'Enter',
    hintBusy: 'Esc to stop',
    sendLabel: 'Send',
    stopLabel: 'Stop',
    onChange: () => {},
    onSend: () => {},
    onStop,
  })
}

function pressEscape(target: EventTarget = window, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key: 'Escape',
    bubbles: true,
    cancelable: true,
    ...init,
  })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

describe('useAiEscapeStop', () => {
  it('stops an active run when Escape is pressed anywhere in the editor window', () => {
    const onStop = vi.fn()
    act(() => root.render(createElement(Harness, { busy: true, onStop })))

    const surface = host.querySelector<HTMLDivElement>('.editor-surface')!
    surface.focus()
    const event = pressEscape(surface)

    expect(onStop).toHaveBeenCalledTimes(1)
    expect(event.defaultPrevented).toBe(true)
  })

  it('does not attach or fire when busy is false', () => {
    const onStop = vi.fn()
    act(() => root.render(createElement(Harness, { busy: false, onStop })))

    pressEscape(document.body)
    expect(onStop).not.toHaveBeenCalled()

    // Flips to busy, then back to idle
    act(() => root.render(createElement(Harness, { busy: true, onStop })))
    pressEscape(document.body)
    expect(onStop).toHaveBeenCalledTimes(1)

    act(() => root.render(createElement(Harness, { busy: false, onStop })))
    pressEscape(document.body)
    expect(onStop).toHaveBeenCalledTimes(1)
  })

  it('ignores non-Escape keys, repeated Escape, and modifier combos', () => {
    const onStop = vi.fn()
    act(() => root.render(createElement(Harness, { busy: true, onStop })))

    act(() => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      )
    })
    pressEscape(document.body, { repeat: true })
    pressEscape(document.body, { ctrlKey: true })
    pressEscape(document.body, { altKey: true })
    pressEscape(document.body, { metaKey: true })
    pressEscape(document.body, { shiftKey: true })

    expect(onStop).not.toHaveBeenCalled()
  })

  it('does not stop when event.defaultPrevented is already true', () => {
    const onStop = vi.fn()
    act(() => root.render(createElement(Harness, { busy: true, onStop })))

    const child = document.createElement('div')
    host.append(child)
    child.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') e.preventDefault()
    })

    pressEscape(child)
    expect(onStop).not.toHaveBeenCalled()
  })

  it('respects editor-specific isBlocked guard', () => {
    const onStop = vi.fn()
    let blocked = true
    act(() => root.render(createElement(Harness, { busy: true, onStop, isBlocked: () => blocked })))

    pressEscape(document.body)
    expect(onStop).not.toHaveBeenCalled()

    blocked = false
    pressEscape(document.body)
    expect(onStop).toHaveBeenCalledTimes(1)
  })

  it('does not stop while a modal dialog is open, but ignores closed or hidden dialogs', () => {
    const onStop = vi.fn()
    act(() => root.render(createElement(Harness, { busy: true, onStop })))

    const ariaModal = document.createElement('div')
    ariaModal.setAttribute('role', 'dialog')
    ariaModal.setAttribute('aria-modal', 'true')
    document.body.append(ariaModal)
    pressEscape(document.body)
    expect(onStop).not.toHaveBeenCalled()

    ariaModal.setAttribute('aria-hidden', 'true')
    pressEscape(document.body)
    expect(onStop).toHaveBeenCalledTimes(1)
    ariaModal.remove()

    const nativeDialog = document.createElement('dialog')
    document.body.append(nativeDialog)
    // Closed native <dialog> should not block
    pressEscape(document.body)
    expect(onStop).toHaveBeenCalledTimes(2)

    nativeDialog.setAttribute('open', '')
    pressEscape(document.body)
    expect(onStop).toHaveBeenCalledTimes(2)
    nativeDialog.remove()
  })

  it('does not stop while a menu, listbox, or popover is open', () => {
    const onStop = vi.fn()
    act(() => root.render(createElement(Harness, { busy: true, onStop })))

    const menu = document.createElement('div')
    menu.setAttribute('role', 'menu')
    document.body.append(menu)
    pressEscape(document.body)
    expect(onStop).not.toHaveBeenCalled()
    menu.remove()

    const listbox = document.createElement('div')
    listbox.setAttribute('role', 'listbox')
    document.body.append(listbox)
    pressEscape(document.body)
    expect(onStop).not.toHaveBeenCalled()
    listbox.remove()

    document.documentElement.classList.add('genoffice-popover-open')
    pressEscape(document.body)
    expect(onStop).not.toHaveBeenCalled()
    document.documentElement.classList.remove('genoffice-popover-open')

    pressEscape(document.body)
    expect(onStop).toHaveBeenCalledTimes(1)
  })

  it('does not stop when focus is in an external text input, textarea, or contenteditable', () => {
    const onStop = vi.fn()
    act(() => root.render(createElement(Harness, { busy: true, onStop })))

    const input = document.createElement('input')
    input.type = 'text'
    document.body.append(input)
    input.focus()
    pressEscape(input)
    pressEscape(window)
    expect(onStop).not.toHaveBeenCalled()
    input.remove()

    const searchInput = document.createElement('input')
    searchInput.type = 'search'
    document.body.append(searchInput)
    searchInput.focus()
    pressEscape(searchInput)
    expect(onStop).not.toHaveBeenCalled()
    searchInput.remove()

    const externalTextarea = document.createElement('textarea')
    document.body.append(externalTextarea)
    externalTextarea.focus()
    pressEscape(externalTextarea)
    expect(onStop).not.toHaveBeenCalled()
    externalTextarea.remove()

    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')
    const nested = document.createElement('span')
    editable.append(nested)
    document.body.append(editable)
    pressEscape(nested)
    expect(onStop).not.toHaveBeenCalled()
    editable.remove()

    // Non-text input (checkbox) should allow stopping
    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    document.body.append(checkbox)
    checkbox.focus()
    pressEscape(checkbox)
    expect(onStop).toHaveBeenCalledTimes(1)
    checkbox.remove()
  })

  it('does not double-fire when Escape is pressed inside AiComposer textarea', () => {
    const onStop = vi.fn()
    act(() => root.render(createElement(ComposerHarness, { busy: true, onStop })))

    const textarea = host.querySelector<HTMLTextAreaElement>('textarea')!
    textarea.focus()
    pressEscape(textarea, { cancelable: true })
    expect(onStop).toHaveBeenCalledTimes(1)

    // Even a synthetic event with cancelable: false must not double-trigger
    pressEscape(textarea, { cancelable: false })
    expect(onStop).toHaveBeenCalledTimes(2)
  })

  it('does not stop when Escape closes an open picker listbox inside AiComposer', () => {
    const onStop = vi.fn()
    act(() => root.render(createElement(ComposerHarness, { busy: true, onStop })))

    const listbox = document.createElement('div')
    listbox.setAttribute('role', 'listbox')
    host.querySelector('.ai-input-box')!.append(listbox)

    const textarea = host.querySelector<HTMLTextAreaElement>('textarea')!
    textarea.focus()
    // Simulate picker handling Escape on textarea with preventDefault
    textarea.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
        }
      },
      { once: true },
    )
    pressEscape(textarea)
    expect(onStop).not.toHaveBeenCalled()

    // Pressing Escape outside textarea while picker listbox is visible also does not stop
    pressEscape(document.body)
    expect(onStop).not.toHaveBeenCalled()
  })

  it('does not stop when a non-modal role="dialog" popover is open', () => {
    const onStop = vi.fn()
    act(() => root.render(createElement(ComposerHarness, { busy: true, onStop })))

    const popover = document.createElement('div')
    popover.setAttribute('role', 'dialog')
    document.body.append(popover)
    try {
      pressEscape(document.body)
      expect(onStop).not.toHaveBeenCalled()
    } finally {
      popover.remove()
    }
  })
})
