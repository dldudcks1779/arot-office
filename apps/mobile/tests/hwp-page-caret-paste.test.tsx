// HWP page view paste at a collapsed caret (no text range selected):
// (a) tapping an already-placed caret or long-pressing an empty spot in edit mode opens a compact
//     Paste-only menu without reading the clipboard until Paste is pressed,
// (b) works on blank documents / empty paragraphs where mobileTextSelection.begin returns null,
// (c) never shows Paste in view-only / read-only mode.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  clipboardRead: vi.fn(async (_cmd: string, _args?: Record<string, unknown>) => 'Copied note text'),
  iframe: null as HTMLIFrameElement | null,
  inputKind: 'textarea' as 'textarea' | 'contenteditable',
  pastedTexts: [] as string[],
  studioActive: true,
  caretVisible: true,
  caretRect: new DOMRect(60, 200, 2, 20),
  invoke: vi.fn(async (_id: string, _method: string, _args: unknown[]): Promise<unknown> => null),
}))

vi.mock('@genoffice/mobile-bridge/transport', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@genoffice/mobile-bridge/transport')>()
  return {
    ...actual,
    createTauriMobileTransport: () => ({
      invoke: (cmd: string, args?: Record<string, unknown>) => mocks.clipboardRead(cmd, args),
    }),
  }
})

vi.mock('@rhwp/editor', () => ({
  createStudio: vi.fn(async (container: HTMLElement) => {
    const iframe = document.createElement('iframe')
    container.appendChild(iframe)
    const doc = iframe.contentDocument!
    doc.body.innerHTML =
      '<main><div id="scroll-container"><div id="scroll-content"><canvas class="document-page-canvas"></canvas></div></div></main>'
    const main = doc.querySelector('main')!
    const content = doc.getElementById('scroll-content')!
    const canvas = doc.querySelector('.document-page-canvas') as HTMLCanvasElement
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 40, 360, 560))

    const caret = doc.createElement('div')
    caret.className = 'caret'
    caret.style.display = mocks.caretVisible ? 'block' : 'none'
    vi.spyOn(caret, 'getBoundingClientRect').mockImplementation(() => mocks.caretRect)
    content.appendChild(caret)

    // Studio places its hidden text input in <main>: contenteditable div on iOS, textarea elsewhere.
    const input =
      mocks.inputKind === 'contenteditable'
        ? doc.createElement('div')
        : doc.createElement('textarea')
    if (mocks.inputKind === 'contenteditable') input.setAttribute('contenteditable', 'true')
    input.setAttribute('aria-label', '문서 편집 입력')
    input.addEventListener('paste', (event) => {
      if (!mocks.studioActive) return
      event.preventDefault()
      const text = (event as ClipboardEvent).clipboardData?.getData('text/plain') ?? ''
      if (text) mocks.pastedTexts.push(text)
    })
    main.appendChild(input)

    // Simulate rhwp-studio activating and placing the caret on mousedown inside the page.
    const surface = doc.getElementById('scroll-container')!
    surface.addEventListener('mousedown', (event) => {
      if ((event as MouseEvent).button !== 0) return
      mocks.studioActive = true
      if (mocks.caretVisible) caret.style.display = 'block'
    })

    mocks.iframe = iframe
    return {
      element: iframe,
      chrome: { set: vi.fn(async () => {}) },
      commands: {
        execute: vi.fn(async () => {}),
        context: vi.fn(async () => ({ isDirty: false })),
      },
      plugins: {
        load: vi.fn(async () => {}),
        invoke: vi.fn(async (id: string, method: string, args: unknown[]) =>
          mocks.invoke(id, method, args),
        ),
      },
      loadFile: vi.fn(async () => {}),
      exportHwp: vi.fn(async () => new Uint8Array([1])),
      exportHwpx: vi.fn(async () => new Uint8Array([1])),
      notifySaved: vi.fn(async () => {}),
      destroy: vi.fn(() => iframe.remove()),
    }
  }),
}))

vi.mock('../src/renderer/assets/fonts', () => ({
  registerMobileKoreanFonts: vi.fn(async () => {}),
}))

import { HwpMobileEditor } from '../src/renderer/editors/HwpMobileEditor'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

function dispatchPointer(
  el: Element,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  x: number,
  y: number,
  kind: 'touch' | 'pen' | 'mouse' = 'touch',
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
  })
  Object.defineProperties(event, {
    pointerType: { value: kind },
    pointerId: { value: 1 },
    isPrimary: { value: true },
  })
  act(() => void el.dispatchEvent(event))
}

async function flush() {
  await act(async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve()
  })
}

function renderEditor(mode: 'view' | 'edit', canEdit = true) {
  act(() =>
    root.render(
      <HwpMobileEditor
        fileName="blank.hwpx"
        documentBytes={new Uint8Array([0x50, 0x4b, 0x03, 0x04])}
        mode={mode}
        canEdit={canEdit}
        lang="ko"
        theme="light"
        onDirty={() => {}}
      />,
    ),
  )
}

const q = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const surface = () => mocks.iframe!.contentDocument!.getElementById('scroll-container')!

beforeEach(() => {
  for (const name of ['clientWidth', 'clientHeight'] as const) {
    Object.defineProperty(HTMLIFrameElement.prototype, name, {
      get: () => (name === 'clientWidth' ? 390 : 700),
      configurable: true,
    })
  }
  mocks.clipboardRead.mockReset()
  mocks.clipboardRead.mockResolvedValue('Copied note text')
  mocks.invoke.mockReset()
  mocks.invoke.mockResolvedValue(null)
  mocks.pastedTexts = []
  mocks.inputKind = 'textarea'
  mocks.studioActive = true
  mocks.caretVisible = true
  mocks.caretRect = new DOMRect(60, 200, 2, 20)
  mocks.iframe = null
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  delete (HTMLIFrameElement.prototype as { clientWidth?: number }).clientWidth
  delete (HTMLIFrameElement.prototype as { clientHeight?: number }).clientHeight
  vi.useRealTimers()
})

describe('HWP page view caret paste', () => {
  it('(a) opens a Paste-only menu on tapping the caret and pastes into the iOS contenteditable input only on tap', async () => {
    mocks.inputKind = 'contenteditable'
    renderEditor('edit')
    await flush()

    // Tap directly on the blinking caret (at x=60, y=200..220).
    dispatchPointer(surface(), 'pointerdown', 64, 210)
    dispatchPointer(surface(), 'pointerup', 64, 210)
    await flush()

    const menu = q('hwp-selection-menu')
    expect(menu).not.toBeNull()
    expect(q('hwp-selection-start')).toBeNull()
    expect(q('hwp-selection-end')).toBeNull()
    expect([...menu!.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['붙여넣기'])
    // Clipboard must NOT be read until the user explicitly presses Paste (iOS paste permission prompt).
    expect(mocks.clipboardRead).not.toHaveBeenCalled()

    act(() => q('hwp-selection-paste')!.click())
    await flush()

    expect(mocks.clipboardRead).toHaveBeenCalledExactlyOnceWith('mobile_clipboard_text', {
      text: null,
    })
    expect(mocks.pastedTexts).toEqual(['Copied note text'])
    expect(q('hwp-selection-menu')).toBeNull()
  })

  it('(b) opens the Paste-only menu on long-press in a blank document or empty paragraph where begin returns null', async () => {
    vi.useFakeTimers()
    mocks.studioActive = false
    mocks.caretVisible = true
    renderEditor('edit')
    await flush()

    // Initially hide the caret as in a newly opened blank document before first tap.
    const caret = mocks.iframe!.contentDocument!.querySelector('.caret') as HTMLElement
    caret.style.display = 'none'

    // Long-press inside the blank page canvas (x=140, y=210).
    dispatchPointer(surface(), 'pointerdown', 140, 210)
    act(() => void vi.advanceTimersByTime(500))
    dispatchPointer(surface(), 'pointerup', 140, 210)
    await flush()

    expect(mocks.invoke).toHaveBeenCalledWith('ieum-agent', 'mobileTextSelection', [
      { action: 'begin', x: 140, y: 210 },
    ])
    const menu = q('hwp-selection-menu')
    expect(menu).not.toBeNull()
    expect([...menu!.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['붙여넣기'])
    expect(mocks.clipboardRead).not.toHaveBeenCalled()

    act(() => q('hwp-selection-paste')!.click())
    await flush()

    expect(mocks.pastedTexts).toEqual(['Copied note text'])
    expect(q('hwp-selection-menu')).toBeNull()
  })

  it('(c) never shows the caret Paste menu in view-only or read-only mode', async () => {
    vi.useFakeTimers()
    renderEditor('view', false)
    await flush()

    // Tap where the caret sits.
    dispatchPointer(surface(), 'pointerdown', 64, 210)
    dispatchPointer(surface(), 'pointerup', 64, 210)
    await flush()
    expect(q('hwp-selection-menu')).toBeNull()

    // Long-press empty space on the page.
    dispatchPointer(surface(), 'pointerdown', 140, 210)
    act(() => void vi.advanceTimersByTime(500))
    dispatchPointer(surface(), 'pointerup', 140, 210)
    await flush()
    expect(q('hwp-selection-menu')).toBeNull()
    expect(mocks.clipboardRead).not.toHaveBeenCalled()
  })

  it('dismisses the caret menu on typing, scrolling, or tapping again, and ignores long-press outside the paper', async () => {
    vi.useFakeTimers()
    renderEditor('edit')
    await flush()

    // Long-press outside the paper (canvas is x: 20..380, y: 40..600).
    dispatchPointer(surface(), 'pointerdown', 8, 10)
    act(() => void vi.advanceTimersByTime(500))
    dispatchPointer(surface(), 'pointerup', 8, 10)
    await flush()
    expect(q('hwp-selection-menu')).toBeNull()

    // Tap the caret to open, then tap again to dismiss.
    dispatchPointer(surface(), 'pointerdown', 60, 210)
    dispatchPointer(surface(), 'pointerup', 60, 210)
    await flush()
    expect(q('hwp-selection-menu')).not.toBeNull()

    dispatchPointer(surface(), 'pointerdown', 60, 210)
    dispatchPointer(surface(), 'pointerup', 60, 210)
    await flush()
    expect(q('hwp-selection-menu')).toBeNull()

    // Re-open after double-tap interval, then dismiss on typing (keydown).
    vi.advanceTimersByTime(400)
    dispatchPointer(surface(), 'pointerdown', 60, 210)
    dispatchPointer(surface(), 'pointerup', 60, 210)
    await flush()
    expect(q('hwp-selection-menu')).not.toBeNull()

    act(() => {
      mocks.iframe!.contentDocument!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'a', bubbles: true }),
      )
    })
    await flush()
    expect(q('hwp-selection-menu')).toBeNull()

    // Re-open, then dismiss on scroll.
    vi.advanceTimersByTime(400)
    dispatchPointer(surface(), 'pointerdown', 60, 210)
    dispatchPointer(surface(), 'pointerup', 60, 210)
    await flush()
    expect(q('hwp-selection-menu')).not.toBeNull()

    act(() => void surface().dispatchEvent(new Event('scroll')))
    await flush()
    expect(q('hwp-selection-menu')).toBeNull()
  })

  it('activates an inactive caret on Paste retry and leaves state intact when clipboard is denied or empty', async () => {
    mocks.studioActive = false
    renderEditor('edit')
    await flush()

    // Tap the visible caret (e.g. shown via reveal before first studio mousedown).
    dispatchPointer(surface(), 'pointerdown', 60, 210)
    dispatchPointer(surface(), 'pointerup', 60, 210)
    await flush()
    expect(q('hwp-selection-menu')).not.toBeNull()

    // Denied clipboard read keeps the menu available for retry and pastes nothing.
    mocks.clipboardRead.mockRejectedValueOnce(new Error('denied'))
    act(() => q('hwp-selection-paste')!.click())
    await flush()
    expect(mocks.pastedTexts).toEqual([])
    expect(q('hwp-selection-menu')).not.toBeNull()

    // Empty clipboard pastes nothing.
    mocks.clipboardRead.mockResolvedValueOnce('')
    act(() => q('hwp-selection-paste')!.click())
    await flush()
    expect(mocks.pastedTexts).toEqual([])

    // Allowed clipboard read activates the caret if needed and pastes once.
    mocks.clipboardRead.mockResolvedValueOnce('Line 1\nLine 2')
    act(() => q('hwp-selection-paste')!.click())
    await flush()
    expect(mocks.pastedTexts).toEqual(['Line 1\nLine 2'])
    expect(q('hwp-selection-menu')).toBeNull()
  })
})
