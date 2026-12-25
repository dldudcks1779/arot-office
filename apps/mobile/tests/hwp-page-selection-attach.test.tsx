// The page's text selection takes hold of the page even when the frame it is given has no page
// yet, or gets another document later: a long press must select whatever was there first.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HwpPageSelection } from '../src/renderer/editors/HwpPageSelection'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
let frame: HTMLIFrameElement

const page = (doc: Document) => {
  doc.body.innerHTML = '<div id="scroll-container"><div id="scroll-content"></div></div>'
  return doc.getElementById('scroll-container')!
}

function hold(surface: HTMLElement) {
  const at = (type: string) => {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: 30,
      clientY: 50,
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

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  frame = document.createElement('iframe')
  document.body.appendChild(frame)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  frame.remove()
  vi.useRealTimers()
})

describe('HWP page selection attaching to the page', () => {
  it('waits for a page that is not there yet and takes it when the frame loads', () => {
    vi.useFakeTimers()
    const invoke = vi.fn(async () => null)
    act(() =>
      root.render(<HwpPageSelection frame={frame} editable enabled lang="en" invoke={invoke} />),
    )
    const surface = page(frame.contentDocument!)
    act(() => void frame.dispatchEvent(new Event('load')))
    hold(surface)
    expect(invoke).toHaveBeenCalledWith({ action: 'begin', x: 30, y: 50 })
  })

  it('moves to the page of a document the frame loaded later', () => {
    vi.useFakeTimers()
    const invoke = vi.fn(async () => null)
    page(frame.contentDocument!)
    act(() =>
      root.render(<HwpPageSelection frame={frame} editable enabled lang="en" invoke={invoke} />),
    )
    const spare = document.createElement('iframe')
    document.body.appendChild(spare)
    const next = page(spare.contentDocument!)
    Object.defineProperty(frame, 'contentDocument', {
      value: spare.contentDocument,
      configurable: true,
    })
    act(() => void frame.dispatchEvent(new Event('load')))
    hold(next)
    expect(invoke).toHaveBeenCalledWith({ action: 'begin', x: 30, y: 50 })
    spare.remove()
  })
})
