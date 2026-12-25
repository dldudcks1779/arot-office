// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  editorClipPath,
  installEditorScrollFollow,
  paneKeyOfCell,
} from '../src/renderer/editor-scroll-follow'
import type { UniverRuntime } from '../src/renderer/univer-state'

/** The module resolves the bridge first, then the resize service. */
function runtimeWith(bridge: unknown, resize: unknown): UniverRuntime {
  const services = [bridge, resize]
  let next = 0
  return {
    univer: { __getInjector: () => ({ get: () => services[next++] }) },
  } as unknown as UniverRuntime
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve())
    else setTimeout(resolve, 0)
  })
}

function bridgeThat(visible: boolean, calls: string[]) {
  return {
    isVisible: () => ({ visible }),
    refreshEditCellPosition: () => calls.push('position'),
  }
}

function resizeThat(calls: string[]) {
  return { fitTextSize: () => calls.push('fit') }
}

describe('installEditorScrollFollow', () => {
  it('recomputes the layout and applies it after a wheel frame', async () => {
    const calls: string[] = []
    const follow = installEditorScrollFollow(
      runtimeWith(bridgeThat(true, calls), resizeThat(calls)),
    )
    document.dispatchEvent(new WheelEvent('wheel'))
    await nextFrame()
    expect(calls).toEqual(['position', 'fit'])
    follow.dispose()
  })

  it('does nothing when no editor is open', async () => {
    const calls: string[] = []
    const follow = installEditorScrollFollow(
      runtimeWith(bridgeThat(false, calls), resizeThat(calls)),
    )
    document.dispatchEvent(new WheelEvent('wheel'))
    await nextFrame()
    expect(calls).toEqual([])
    follow.dispose()
  })

  it('defers the refresh during a ctrl+wheel zoom gesture', async () => {
    const calls: string[] = []
    const follow = installEditorScrollFollow(
      runtimeWith(bridgeThat(true, calls), resizeThat(calls)),
    )
    document.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true }))
    await nextFrame()
    // the zoom gesture must not be re-placed per frame; it settles later
    expect(calls).toEqual([])
    follow.dispose()
  })

  it('stops listening after dispose', async () => {
    const calls: string[] = []
    const follow = installEditorScrollFollow(
      runtimeWith(bridgeThat(true, calls), resizeThat(calls)),
    )
    follow.dispose()
    document.dispatchEvent(new WheelEvent('wheel'))
    await nextFrame()
    expect(calls).toEqual([])
  })

  it('is a no-op when a service is missing', () => {
    expect(() =>
      installEditorScrollFollow(runtimeWith(undefined, undefined)).dispose(),
    ).not.toThrow()
  })
})

describe('editorClipPath', () => {
  const pane = { startX: 46, startY: 24, endX: 800, endY: 600 }
  const box = (startX: number, startY: number, width = 100, height = 40) => ({
    startX,
    startY,
    endX: startX + width,
    endY: startY + height,
  })

  it('leaves an editor whose cell is clear of the headers whole', () => {
    const cell = box(46, 24)
    expect(editorClipPath(cell, cell, pane, false)).toBe('')
  })

  it('cuts the part scrolled under the column header', () => {
    const cell = box(46, 10)
    expect(editorClipPath(cell, cell, pane, false)).toBe('inset(14px -20px -20px -20px)')
  })

  it('cuts the part scrolled under the row header', () => {
    const cell = box(16, 24)
    expect(editorClipPath(cell, cell, pane, false)).toBe('inset(-20px -20px -20px 30px)')
  })

  it('does not cut text that grew over the row header from a visible cell', () => {
    expect(editorClipPath(box(46, 24), box(6, 24, 140), pane, false)).toBe('')
  })

  it('cuts at the right edge only on a right-to-left sheet', () => {
    const cell = box(750, 24)
    expect(editorClipPath(cell, cell, pane, false)).toBe('')
    expect(editorClipPath(cell, cell, pane, true)).toBe('inset(-20px 50px -20px -20px)')
  })
})

describe('paneKeyOfCell', () => {
  it('finds the pane from the freeze', () => {
    const freeze = { startRow: 2, startColumn: 1, xSplit: 1, ySplit: 2 }
    expect(paneKeyOfCell(5, 5, undefined)).toBe('viewMain')
    expect(paneKeyOfCell(2, 1, freeze)).toBe('viewMain')
    expect(paneKeyOfCell(1, 1, freeze)).toBe('viewMainTop')
    expect(paneKeyOfCell(2, 0, freeze)).toBe('viewMainLeft')
    expect(paneKeyOfCell(0, 0, freeze)).toBe('viewMainLeftTop')
    expect(paneKeyOfCell(0, 0, { startRow: -1, startColumn: -1, xSplit: 0, ySplit: 0 })).toBe(
      'viewMain',
    )
  })
})
