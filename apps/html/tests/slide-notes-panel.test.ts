import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { MutableRefObject } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SlideNotes } from '../src/renderer/components/SlideNotes'
import type { SlideNote } from '../src/renderer/document/slide-notes'

vi.mock('../src/renderer/i18n/locale', () => ({
  useI18n: () => ({ lang: 'en', t: (key: string) => key }),
}))

let root: Root | null = null
let container: HTMLDivElement | null = null

beforeAll(() => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  localStorage.clear()
})

afterEach(async () => {
  if (root) await act(async () => root?.unmount())
  container?.remove()
  root = null
  container = null
})

function noteOf(text: string): SlideNote {
  return { text, where: { kind: 'attr', name: 'data-notes' } }
}

interface Props {
  slide: number
  note: SlideNote | null
  onCommit: (slide: number, text: string) => void
  flushRef?: MutableRefObject<(() => void) | null>
}

async function renderNotes(initial: Props) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(createElement(SlideNotes, initial))
    await Promise.resolve()
  })
  return container
}

async function update(props: Props) {
  await act(async () => {
    root!.render(createElement(SlideNotes, props))
    await Promise.resolve()
  })
}

async function typeInto(textarea: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  await act(async () => {
    setter?.call(textarea, value)
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await Promise.resolve()
  })
}

async function fire(target: EventTarget, event: Event) {
  await act(async () => {
    target.dispatchEvent(event)
    await Promise.resolve()
  })
}

/** React listens to focusout for onBlur */
function blurEvent(): FocusEvent {
  return new FocusEvent('focusout', { bubbles: true })
}

describe('SlideNotes rendering and committing', () => {
  it('shows the label, slide number and current note, and commits on blur only when changed', async () => {
    const onCommit = vi.fn()
    const host = await renderNotes({ slide: 0, note: noteOf('Hello'), onCommit })
    expect(host.querySelector('.hx-notes-title')?.textContent).toBe('Speaker notes')
    expect(host.querySelector('.hx-notes-number')?.textContent).toBe('Slide 1')
    const textarea = host.querySelector<HTMLTextAreaElement>('textarea')!
    expect(textarea.value).toBe('Hello')

    await fire(textarea, blurEvent())
    expect(onCommit).not.toHaveBeenCalled()

    await typeInto(textarea, 'Hello world')
    await fire(textarea, blurEvent())
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith(0, 'Hello world')

    await fire(textarea, blurEvent())
    expect(onCommit).toHaveBeenCalledTimes(1)
  })

  it('commits on Ctrl+Enter and Cmd+Enter', async () => {
    const onCommit = vi.fn()
    const host = await renderNotes({ slide: 1, note: noteOf(''), onCommit })
    const textarea = host.querySelector<HTMLTextAreaElement>('textarea')!
    await typeInto(textarea, 'first')
    await fire(
      textarea,
      new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }),
    )
    expect(onCommit).toHaveBeenCalledWith(1, 'first')
    await typeInto(textarea, 'second')
    await fire(
      textarea,
      new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }),
    )
    expect(onCommit).toHaveBeenLastCalledWith(1, 'second')
  })

  it('commits changed text to the OLD slide when the slide changes', async () => {
    const onCommit = vi.fn()
    const host = await renderNotes({ slide: 0, note: noteOf('one'), onCommit })
    const textarea = host.querySelector<HTMLTextAreaElement>('textarea')!
    await typeInto(textarea, 'one edited')
    await update({ slide: 1, note: noteOf('two'), onCommit })
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith(0, 'one edited')
    const next = host.querySelector<HTMLTextAreaElement>('textarea')!
    expect(next.value).toBe('two')
  })

  it('keeps the old slide edit even when the new slide has no editable note', async () => {
    const onCommit = vi.fn()
    const host = await renderNotes({ slide: 0, note: noteOf('one'), onCommit })
    const textarea = host.querySelector<HTMLTextAreaElement>('textarea')!
    await typeInto(textarea, 'one edited')
    await update({ slide: 1, note: null, onCommit })
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith(0, 'one edited')
    const next = host.querySelector<HTMLTextAreaElement>('textarea')!
    expect(next.disabled).toBe(true)
    expect(host.querySelector('.hx-notes-reason')?.textContent).toBe(
      'This slide was made by a script, so notes cannot be edited.',
    )
  })

  it('commits on unmount and through flushRef', async () => {
    const onCommit = vi.fn()
    const flushRef: MutableRefObject<(() => void) | null> = { current: null }
    const host = await renderNotes({ slide: 2, note: noteOf('base'), onCommit, flushRef })
    expect(typeof flushRef.current).toBe('function')
    const textarea = host.querySelector<HTMLTextAreaElement>('textarea')!
    await typeInto(textarea, 'saved by flush')
    await act(async () => {
      flushRef.current?.()
      await Promise.resolve()
    })
    expect(onCommit).toHaveBeenCalledWith(2, 'saved by flush')
    await typeInto(textarea, 'saved on unmount')
    await act(async () => {
      root!.unmount()
      await Promise.resolve()
    })
    root = null
    expect(onCommit).toHaveBeenLastCalledWith(2, 'saved on unmount')
    expect(flushRef.current).toBeNull()
  })

  it('replaces the text when the note changes outside unless the user is typing here', async () => {
    const onCommit = vi.fn()
    const host = await renderNotes({ slide: 0, note: noteOf('old'), onCommit })
    await update({ slide: 0, note: noteOf('from undo'), onCommit })
    const textarea = host.querySelector<HTMLTextAreaElement>('textarea')!
    expect(textarea.value).toBe('from undo')

    textarea.focus()
    await typeInto(textarea, 'my draft')
    await update({ slide: 0, note: noteOf('from elsewhere'), onCommit })
    expect(host.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('my draft')
    expect(onCommit).not.toHaveBeenCalled()
  })
})

describe('SlideNotes and Korean IME composition', () => {
  it('never commits mid-composition on blur or Ctrl+Enter, then commits on compositionend', async () => {
    const onCommit = vi.fn()
    const host = await renderNotes({ slide: 0, note: noteOf(''), onCommit })
    const textarea = host.querySelector<HTMLTextAreaElement>('textarea')!
    await fire(textarea, new Event('compositionstart', { bubbles: true }))
    await typeInto(textarea, '한글')
    await fire(textarea, blurEvent())
    expect(onCommit).not.toHaveBeenCalled()
    await fire(
      textarea,
      new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }),
    )
    expect(onCommit).not.toHaveBeenCalled()
    await fire(textarea, new Event('compositionend', { bubbles: true }))
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith(0, '한글')
  })

  it('commits the composed text to the old slide when the slide changes mid-composition', async () => {
    const onCommit = vi.fn()
    const host = await renderNotes({ slide: 0, note: noteOf(''), onCommit })
    const textarea = host.querySelector<HTMLTextAreaElement>('textarea')!
    await fire(textarea, new Event('compositionstart', { bubbles: true }))
    await typeInto(textarea, '조합 중')
    await update({ slide: 1, note: noteOf('next'), onCommit })
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith(0, '조합 중')
    expect(host.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('next')
  })

  it('commits the composed text to the old slide even when the new slide is disabled', async () => {
    const onCommit = vi.fn()
    const host = await renderNotes({ slide: 0, note: noteOf(''), onCommit })
    const textarea = host.querySelector<HTMLTextAreaElement>('textarea')!
    await fire(textarea, new Event('compositionstart', { bubbles: true }))
    await typeInto(textarea, '조합 중')
    await update({ slide: 1, note: null, onCommit })
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith(0, '조합 중')
  })

  it('commits composed text on unmount and on flush', async () => {
    const onCommit = vi.fn()
    const flushRef: MutableRefObject<(() => void) | null> = { current: null }
    const host = await renderNotes({ slide: 3, note: noteOf(''), onCommit, flushRef })
    const textarea = host.querySelector<HTMLTextAreaElement>('textarea')!
    await fire(textarea, new Event('compositionstart', { bubbles: true }))
    await typeInto(textarea, '저장 전 조합')
    await act(async () => {
      flushRef.current?.()
      await Promise.resolve()
    })
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith(3, '저장 전 조합')
    await typeInto(textarea, '끝 조합')
    await act(async () => {
      root!.unmount()
      await Promise.resolve()
    })
    root = null
    expect(onCommit).toHaveBeenLastCalledWith(3, '끝 조합')
  })
})

describe('SlideNotes keys, collapse and resize', () => {
  it('stops plain keys from reaching app shortcuts but lets Ctrl/Cmd ones through', async () => {
    const onCommit = vi.fn()
    const host = await renderNotes({ slide: 0, note: noteOf(''), onCommit })
    const textarea = host.querySelector<HTMLTextAreaElement>('textarea')!
    const seen: string[] = []
    const onWindowKey = (e: KeyboardEvent) => seen.push(e.key)
    window.addEventListener('keydown', onWindowKey)
    try {
      await fire(textarea, new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
      await fire(textarea, new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }))
      await fire(textarea, new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true }))
    } finally {
      window.removeEventListener('keydown', onWindowKey)
    }
    expect(seen).toEqual(['s', 'z'])
  })

  it('starts open, collapses from the header and remembers the choice', async () => {
    const onCommit = vi.fn()
    const host = await renderNotes({ slide: 0, note: noteOf(''), onCommit })
    const toggle = host.querySelector<HTMLButtonElement>('button.hx-notes-toggle')!
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(toggle.getAttribute('aria-label')).toBe('Hide notes')
    expect(host.querySelector('textarea')).toBeTruthy()
    await act(async () => {
      toggle.click()
      await Promise.resolve()
    })
    expect(localStorage.getItem('htmlapp.notesOpen')).toBe('0')
    expect(host.querySelector('textarea')).toBeNull()
    expect(host.querySelector('button.hx-notes-toggle')!.getAttribute('aria-label')).toBe(
      'Show notes',
    )
    await act(async () => {
      root!.unmount()
      await Promise.resolve()
    })
    root = null
    const again = await renderNotes({ slide: 0, note: noteOf(''), onCommit })
    expect(again.querySelector('textarea')).toBeNull()
    expect(localStorage.getItem('htmlapp.notesOpen')).toBe('0')
  })

  it('resizes from the top edge within 72..240px and remembers the height', async () => {
    const onCommit = vi.fn()
    const host = await renderNotes({ slide: 0, note: noteOf(''), onCommit })
    const handle = host.querySelector<HTMLElement>('.hx-notes-resize')!
    const textarea = host.querySelector<HTMLTextAreaElement>('textarea')!
    const startHeight = Number.parseFloat(textarea.style.height)
    await fire(handle, new MouseEvent('pointerdown', { bubbles: true, button: 0, clientY: 200 }))
    await fire(window, new MouseEvent('pointermove', { clientY: 100 }))
    expect(Number.parseFloat(textarea.style.height)).toBe(Math.min(240, startHeight + 100))
    await fire(window, new MouseEvent('pointermove', { clientY: -100 }))
    expect(Number.parseFloat(textarea.style.height)).toBe(240)
    await fire(window, new MouseEvent('pointermove', { clientY: 900 }))
    expect(Number.parseFloat(textarea.style.height)).toBe(72)
    await fire(window, new MouseEvent('pointerup', { clientY: 900 }))
    expect(localStorage.getItem('htmlapp.notesHeight')).toBe('72')

    await act(async () => {
      root!.unmount()
      await Promise.resolve()
    })
    root = null
    const again = await renderNotes({ slide: 0, note: noteOf(''), onCommit })
    expect(again.querySelector<HTMLTextAreaElement>('textarea')!.style.height).toBe('72px')
  })
})
