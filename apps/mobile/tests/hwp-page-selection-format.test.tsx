// The HWP block menu's second row: bold, italic and underline over the block, and [Aa] for the
// format sheet. The block stays after a format, and the menu hides while the sheet is open.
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

const block = (canEditRange = true, version = 1): PageSelectionLayout => ({
  version,
  adjustable: true,
  canEditRange,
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

const q = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const menuButtons = () => [...(q('hwp-selection-menu')?.querySelectorAll('button') ?? [])]

interface Options {
  editable?: boolean
  canEditRange?: boolean
  sheetOpen?: boolean
  onFormat?: (action: 'bold' | 'italic' | 'underline') => Promise<boolean>
  onOpenFormatSheet?: () => void
  invoke?: (request: PageSelectionRequest) => Promise<unknown>
}

function draw(options: Options) {
  root.render(
    <HwpPageSelection
      frame={frame}
      editable={options.editable ?? true}
      enabled
      lang="en"
      invoke={options.invoke ?? (async () => block(options.canEditRange ?? true))}
      onFormat={options.onFormat ?? (async () => true)}
      onOpenFormatSheet={options.onOpenFormatSheet ?? (() => {})}
      formatSheetOpen={options.sheetOpen ?? false}
    />,
  )
}

async function select(options: Options) {
  vi.useFakeTimers()
  act(() => draw(options))
  hold()
  await settle()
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

describe('HWP block menu format row', () => {
  it('puts the four format buttons on a second row in edit mode, named for screen readers', async () => {
    await select({})
    const rows = q('hwp-selection-menu')!.querySelectorAll('.ds-selection-menu-row')
    expect(rows).toHaveLength(2)
    expect(menuButtons()).toHaveLength(8)
    expect([...rows[0].querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Copy',
      'Cut',
      'Paste',
      'Select all',
    ])
    const icons = [...rows[1].querySelectorAll('button')]
    expect(icons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Bold',
      'Italic',
      'Underline',
      'Format',
    ])
    expect(icons.map((b) => b.dataset.testid)).toEqual([
      'hwp-selection-bold',
      'hwp-selection-italic',
      'hwp-selection-underline',
      'hwp-selection-format',
    ])
    expect(icons.every((b) => b.querySelector('svg'))).toBe(true)
  })

  it('has no format row in view mode', async () => {
    await select({ editable: false })
    expect(menuButtons().map((b) => b.textContent)).toEqual(['Copy', 'Select all'])
    expect(q('hwp-selection-menu')!.querySelector('.ds-selection-menu-row')).toBeNull()
    expect(q('hwp-selection-bold')).toBeNull()
  })

  it('has no format row over a range that cannot be edited', async () => {
    await select({ canEditRange: false })
    expect(menuButtons()).toHaveLength(2)
    expect(q('hwp-selection-menu')!.querySelector('.ds-selection-menu-row')).toBeNull()
  })

  it('bold runs the format and keeps the block, its handles and its menu', async () => {
    const requests: PageSelectionRequest[] = []
    const invoke = vi.fn(async (request: PageSelectionRequest) => {
      requests.push(request)
      return request.action === 'formatted'
        ? {
            ...block(),
            start: { x: 40, top: 200, bottom: 220 },
            end: { x: 130, top: 200, bottom: 220 },
          }
        : block()
    })
    let finish: (ok: boolean) => void = () => {}
    const onFormat = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)))
    await select({ invoke, onFormat })
    act(() => q('hwp-selection-bold')!.click())
    expect(onFormat).toHaveBeenCalledWith('bold')
    await act(async () => finish(true))
    await settle()
    expect(requests.at(-1)).toEqual({ action: 'formatted', version: 1 })
    expect(requests.some((r) => r.action === 'clear')).toBe(false)
    expect(q('hwp-selection-menu')).not.toBeNull()
    expect(q('hwp-selection-start')).not.toBeNull()
    expect(q('hwp-selection-end')!.style.left).toBe('130px')
  })

  it('italic and underline run their own formats', async () => {
    const onFormat = vi.fn(async () => true)
    await select({ onFormat })
    act(() => q('hwp-selection-italic')!.click())
    await settle()
    act(() => q('hwp-selection-underline')!.click())
    await settle()
    expect(onFormat.mock.calls).toEqual([['italic'], ['underline']])
  })

  it('[Aa] opens the format sheet, hides the menu while it is open and brings it back after', async () => {
    const requests: PageSelectionRequest[] = []
    const invoke = vi.fn(async (request: PageSelectionRequest) => {
      requests.push(request)
      return block()
    })
    const onOpenFormatSheet = vi.fn()
    await select({ invoke, onOpenFormatSheet })
    act(() => q('hwp-selection-format')!.click())
    expect(onOpenFormatSheet).toHaveBeenCalledOnce()
    act(() => draw({ invoke, onOpenFormatSheet, sheetOpen: true }))
    expect(q('hwp-selection-menu')).toBeNull()
    expect(q('hwp-selection-start')).not.toBeNull()
    act(() => draw({ invoke, onOpenFormatSheet, sheetOpen: false }))
    await settle()
    expect(requests.at(-1)).toEqual({ action: 'formatted', version: 1 })
    expect(q('hwp-selection-menu')).not.toBeNull()
    expect(q('hwp-selection-start')).not.toBeNull()
  })
})
