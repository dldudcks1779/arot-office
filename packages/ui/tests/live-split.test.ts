/** @vitest-environment jsdom */
// 창 나누기 for a DOM editor (decision 0228): the editor's box stays the edited pane, a copy of its
// content sits beside it, and a press in the copy trades the two places. jsdom has no layout, so
// what is pinned here is the copy, its inertness, the order and sizes, and the trade itself; the
// built editor is driven by e2e/docs-live-split.spec.ts.
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  LiveSplit,
  inertCopy,
  liveSplitDividerOutcome,
  liveSplitLayout,
  liveSplitMaxWait,
} from '../src/live-split'

function page() {
  document.body.innerHTML = `
    <div class="editor-area">
      <main class="editor-scroll" id="scroller">
        <div class="doc-zoom"><div class="ProseMirror ProseMirror-focused" contenteditable="true" tabindex="0" id="pm"><p>FIRST</p></div></div>
      </main>
    </div>`
  return {
    area: document.querySelector('.editor-area') as HTMLElement,
    real: document.querySelector('main.editor-scroll') as HTMLElement,
  }
}

async function frames() {
  await new Promise((resolve) => setTimeout(resolve, 200))
  await new Promise((resolve) => requestAnimationFrame(() => resolve(null)))
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('the pure parts', () => {
  it('orders and sizes the two panes by which one the editor stands in', () => {
    const left = liveSplitLayout(0.5, 0)
    expect(left.real.order).toBe('1')
    expect(left.mirror.order).toBe('3')
    expect(left.divider.order).toBe('2')
    const right = liveSplitLayout(0.3, 1)
    expect(right.real.order).toBe('3')
    expect(right.real.basis).toBe('calc((100% - 6px) * 0.7)')
    expect(right.mirror.basis).toBe('calc((100% - 6px) * 0.3)')
  })

  it('closes the pane pushed against an edge, and keeps a share in between', () => {
    expect(liveSplitDividerOutcome(0.02)).toEqual({ close: 0 })
    expect(liveSplitDividerOutcome(0.98)).toEqual({ close: 1 })
    expect(liveSplitDividerOutcome(0.5)).toEqual({ keep: 0.5 })
    expect(liveSplitDividerOutcome(0.05)).toEqual({ keep: 0.08 })
  })

  it('waits for quiet up to a second, longer when a copy is costly', () => {
    expect(liveSplitMaxWait(0)).toBe(1000)
    expect(liveSplitMaxWait(56)).toBe(1000)
    expect(liveSplitMaxWait(256)).toBe(1536)
  })

  it('makes a copy that cannot be edited, focused or found by id', () => {
    const { real } = page()
    const copy = inertCopy(real.firstElementChild!)
    const pm = copy.querySelector('.ProseMirror')!
    expect(pm.getAttribute('contenteditable')).toBe('false')
    expect(pm.getAttribute('tabindex')).toBe('-1')
    expect(pm.classList.contains('ProseMirror-focused')).toBe(false)
    expect(copy.querySelector('[id]')).toBeNull()
  })
})

describe('the split', () => {
  it('adds an inert copy after the editor box, so the first match stays the editor', () => {
    const { area, real } = page()
    const split = new LiveSplit({ area, real, orientation: 'side' })
    const mirror = area.querySelector('.live-split-mirror') as HTMLElement
    expect(real.nextElementSibling).toBe(mirror)
    expect(document.querySelector('.editor-scroll')).toBe(real)
    expect(mirror.getAttribute('aria-hidden')).toBe('true')
    expect(mirror.querySelector('[contenteditable="true"]')).toBeNull()
    expect(mirror.textContent).toContain('FIRST')
    expect(area.style.flexDirection).toBe('row')
    split.close()
  })

  it('copies the editor again when it changes', async () => {
    const { area, real } = page()
    const split = new LiveSplit({ area, real, orientation: 'stack' })
    real.querySelector('p')!.textContent = 'CHANGED'
    await frames()
    expect(split.mirror.textContent).toContain('CHANGED')
    split.close()
  })

  it('trades places on a press in the copy and puts the caret where it was', () => {
    const { area, real } = page()
    const placeCaret = vi.fn()
    const split = new LiveSplit({ area, real, orientation: 'side', placeCaret })
    Object.defineProperty(split.mirror, 'clientWidth', { value: 400 })
    Object.defineProperty(split.mirror, 'clientHeight', { value: 600 })
    split.mirror.scrollTop = 300
    real.scrollTop = 20
    split.mirror.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 50, clientY: 70 }),
    )
    expect(real.style.order).toBe('3')
    expect(split.mirror.style.order).toBe('1')
    expect(real.scrollTop).toBe(300)
    expect(split.mirror.scrollTop).toBe(20)
    expect(placeCaret).toHaveBeenCalledWith(50, 70)
    split.close()
  })

  it('leaves a press on the copy scroll bar to the scroll bar', () => {
    const { area, real } = page()
    const placeCaret = vi.fn()
    const split = new LiveSplit({ area, real, orientation: 'side', placeCaret })
    Object.defineProperty(split.mirror, 'clientWidth', { value: 400 })
    Object.defineProperty(split.mirror, 'clientHeight', { value: 600 })
    split.mirror.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, clientX: 405, clientY: 70 }),
    )
    expect(placeCaret).not.toHaveBeenCalled()
    expect(real.style.order).toBe('1')
    split.close()
  })

  it('takes everything away again when closed', () => {
    const { area, real } = page()
    const split = new LiveSplit({ area, real, orientation: 'stack' })
    split.close()
    expect(split.isOpen).toBe(false)
    expect(area.querySelector('.live-split-mirror')).toBeNull()
    expect(area.querySelector('.live-split-divider')).toBeNull()
    expect(area.classList.contains('live-split')).toBe(false)
    expect(area.style.flexDirection).toBe('')
    expect(real.style.order).toBe('')
  })
})
