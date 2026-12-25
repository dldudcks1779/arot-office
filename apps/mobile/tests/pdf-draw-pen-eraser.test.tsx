// PDF drawing layer and the pen eraser signal (spec S4 "S Pen button"): a pen whose side
// button is held erases pending drawings with whatever tool is chosen, whether the webview
// reports the button (Pointer Events bits) or the Android app reports it (native state).
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import type { LocalDrawing } from '../../pdf/src/renderer/DrawLayer'
import type { PageGeom } from '../../pdf/src/renderer/annotations'
import type { DrawingInput } from '../../pdf/src/shared/ipc'
import { DrawPageLayer } from '../src/renderer/editors/pdf/features/draw/DrawPageLayer'
import {
  createPenInputRouter,
  NATIVE_PEN_ERASER_EVENT,
} from '../src/renderer/editors/shared/penInput'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const geom: PageGeom = { pw: 400, ph: 500, rot: 0, x0: 0, y0: 0, userUnit: 1 }

/** A horizontal line across the page at view y = 100 (PDF y = 400). */
const LINE: LocalDrawing = {
  id: 'line-1',
  input: { kind: 'ink', pageIndex: 0, color: [0, 0, 0], width: 2, paths: [[50, 400, 350, 400]] },
}

const roots: { root: Root; host: HTMLElement }[] = []
afterEach(() => {
  for (const { root, host } of roots.splice(0)) {
    act(() => root.unmount())
    host.remove()
  }
  window.dispatchEvent(new CustomEvent(NATIVE_PEN_ERASER_EVENT, { detail: { active: false } }))
})

function mountLayer() {
  const commits: DrawingInput[] = []
  const erased: string[][] = []
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push({ root, host })
  act(() =>
    root.render(
      <DrawPageLayer
        page={{ pageIndex: 0, geom, scale: 1, width: 400, height: 500, rendered: true }}
        drawings={[LINE]}
        active
        tool="ink"
        style={{ color: [1, 0, 0], width: 2 }}
        fingerDraws
        router={createPenInputRouter()}
        onCommit={(_page, input) => commits.push(input)}
        onErase={(ids) => erased.push(ids)}
      />,
    ),
  )
  const layer = host.querySelector('[data-testid="pdf-draw-layer-0"]')!
  return { layer, commits, erased }
}

function pen(
  el: Element,
  type: string,
  x: number,
  y: number,
  buttons: { button: number; buttons: number },
) {
  act(() => {
    el.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 9,
        pointerType: 'pen',
        clientX: x,
        clientY: y,
        ...buttons,
      }),
    )
  })
}

describe('pen eraser signal on the PDF drawing layer', () => {
  it('erases with the ink tool while the app reports the side button held', () => {
    const { layer, commits, erased } = mountLayer()
    window.dispatchEvent(new CustomEvent(NATIVE_PEN_ERASER_EVENT, { detail: { active: true } }))
    // what the webview sends once the app took the button bits off: a plain pen
    pen(layer, 'pointerdown', 200, 100, { button: 0, buttons: 1 })
    pen(layer, 'pointerup', 200, 100, { button: 0, buttons: 0 })
    expect(erased).toEqual([['line-1']])
    expect(commits).toEqual([])
  })

  it('erases with the ink tool when the webview reports the side button', () => {
    const { layer, commits, erased } = mountLayer()
    pen(layer, 'pointerdown', 200, 100, { button: 2, buttons: 2 })
    pen(layer, 'pointerup', 200, 100, { button: 2, buttons: 0 })
    expect(erased).toEqual([['line-1']])
    expect(commits).toEqual([])
  })

  it('still draws with a plain pen', () => {
    const { layer, commits, erased } = mountLayer()
    pen(layer, 'pointerdown', 100, 200, { button: 0, buttons: 1 })
    pen(layer, 'pointermove', 150, 220, { button: -1, buttons: 1 })
    pen(layer, 'pointermove', 200, 240, { button: -1, buttons: 1 })
    pen(layer, 'pointerup', 200, 240, { button: 0, buttons: 0 })
    expect(erased).toEqual([])
    expect(commits.map((c) => c.kind)).toEqual(['ink'])
  })
})
