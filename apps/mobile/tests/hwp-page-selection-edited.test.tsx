// A document change the block does not own (undo, redo, typing, an AI edit) may take the
// selection out of the page editor: the handles and the block menu must not stay on screen for a
// selection the editor no longer holds. Formats from the block menu keep the block.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HwpPageSelection } from '../src/renderer/editors/HwpPageSelection'
import type {
  PageSelectionLayout,
  PageSelectionRequest,
} from '../src/renderer/editors/hwpPageSelectionModel'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
let frame: HTMLIFrameElement
let surface: HTMLElement

const block = (): PageSelectionLayout => ({
  version: 1,
  adjustable: true,
  canEditRange: true,
  start: { x: 40, top: 200, bottom: 220 },
  end: { x: 120, top: 200, bottom: 220 },
})

function hold() {
  const at = (type: string) => {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: 60,
      clientY: 210,
    })
    Object.defineProperties(event, {
      pointerType: { value: 'touch' },
      pointerId: { value: 1 },
      isPrimary: { value: true },
    })
    surface.dispatchEvent(event)
  }
  at('pointerdown')
  act(() => void vi.advanceTimersByTime(600))
  at('pointerup')
}

async function settle() {
  await act(async () => {
    for (let i = 0; i < 6; i += 1) await Promise.resolve()
  })
}

/** The page editor's document changed, as the studio plugin tells the frame's window. */
async function edited() {
  act(() => void frame.contentWindow!.dispatchEvent(new CustomEvent('ieum:mobile-document-edited')))
  act(() => void vi.advanceTimersByTime(50))
  await settle()
}

const q = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`)

async function select(
  invoke: (request: PageSelectionRequest) => Promise<unknown>,
  onFormat: (format: 'bold' | 'italic' | 'underline') => Promise<boolean> = async () => true,
) {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'],
  })
  act(() =>
    root.render(
      <HwpPageSelection
        frame={frame}
        editable
        enabled
        lang="en"
        invoke={invoke}
        onFormat={onFormat}
        onOpenFormatSheet={() => {}}
      />,
    ),
  )
  hold()
  await settle()
  expect(q('hwp-selection-menu')).not.toBeNull()
}

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  frame = document.createElement('iframe')
  document.body.appendChild(frame)
  Object.defineProperties(frame, {
    clientWidth: { value: 400, configurable: true },
    clientHeight: { value: 700, configurable: true },
  })
  const doc = frame.contentDocument!
  doc.body.innerHTML = '<div id="scroll-container"><div id="scroll-content"></div></div>'
  surface = doc.getElementById('scroll-container')!
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  frame.remove()
  vi.useRealTimers()
})

describe('HWP page selection after a document change it does not own', () => {
  it('hides the handles and the menu when the editor dropped the selection (undo)', async () => {
    const requests: PageSelectionRequest[] = []
    // The plugin answers null once the document changed under a range it did not format.
    const invoke = vi.fn(async (request: PageSelectionRequest) => {
      requests.push(request)
      return request.action === 'begin' ? block() : null
    })
    await select(invoke)
    await edited()
    expect(requests.at(-1)).toEqual({ action: 'layout' })
    expect(q('hwp-page-selection')).toBeNull()
    expect(q('hwp-selection-menu')).toBeNull()
    expect(q('hwp-selection-start')).toBeNull()
    expect(q('hwp-selection-end')).toBeNull()
  })

  it('keeps the block when the editor still holds it after the change', async () => {
    const invoke = vi.fn(async () => block())
    await select(invoke)
    await edited()
    expect(q('hwp-selection-start')).not.toBeNull()
  })

  it('keeps the block through the change a format from the block menu makes', async () => {
    const requests: PageSelectionRequest[] = []
    const invoke = vi.fn(async (request: PageSelectionRequest) => {
      requests.push(request)
      // 'layout' after the format's change would lose the block: only 'formatted' keeps it.
      return request.action === 'layout' ? null : block()
    })
    let finish: (ok: boolean) => void = () => {}
    const onFormat = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)))
    await select(invoke, onFormat)
    act(() => q('hwp-selection-underline')!.click())
    await edited()
    await act(async () => finish(true))
    await settle()
    expect(requests.some((r) => r.action === 'layout')).toBe(false)
    expect(q('hwp-selection-menu')).not.toBeNull()
    expect(q('hwp-selection-start')).not.toBeNull()
  })

  it('does not ask the editor when it holds no block', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'],
    })
    const invoke = vi.fn(async () => null)
    act(() =>
      root.render(<HwpPageSelection frame={frame} editable enabled lang="en" invoke={invoke} />),
    )
    await edited()
    expect(invoke).not.toHaveBeenCalled()
  })
})
