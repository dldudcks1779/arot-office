// The page editor's PC menu (cut, copy, paste, shape copy, char shape ...) never opens on a
// phone or a tablet: not with a finger, a pen or a mouse button, in view mode or in edit mode,
// while cells are selected, and not before the app's text selection is there to take the press.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const studio = vi.hoisted(() => ({
  frame: null as HTMLIFrameElement | null,
  /** Every event the studio's own listeners got to see. */
  seen: vi.fn(),
  /** Holds back loading the document into the studio. */
  beforeLoad: null as Promise<void> | null,
  invoke: vi.fn(
    async (_plugin: string, _method: string, _args: unknown[]): Promise<unknown> => null,
  ),
}))

/** Builds the studio's page in a document, with its listeners there first. */
function buildStudioPage(doc: Document) {
  for (const type of ['contextmenu', 'mousedown'])
    doc.addEventListener(type, (event) => studio.seen(event), true)
  doc.body.innerHTML =
    '<main><div id="scroll-container"><div id="scroll-content"><canvas></canvas></div></div>' +
    '<div class="dialog"><input id="find" /></div></main>'
}

vi.mock('@rhwp/editor', () => ({
  createStudio: vi.fn(async (container: HTMLElement) => {
    const iframe = document.createElement('iframe')
    container.appendChild(iframe)
    buildStudioPage(iframe.contentDocument!)
    studio.frame = iframe
    return {
      element: iframe,
      chrome: { set: async () => {} },
      commands: { execute: async () => {}, context: async () => ({}) },
      plugins: { load: async () => {}, invoke: studio.invoke },
      loadFile: async () => {
        await studio.beforeLoad
      },
      destroy: () => iframe.remove(),
    }
  }),
}))
vi.mock('../src/renderer/assets/fonts', () => ({ registerMobileKoreanFonts: async () => {} }))

import { HwpMobileEditor } from '../src/renderer/editors/HwpMobileEditor'
import type { MobileTableState } from '../src/renderer/editors/hwpTableModel'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
const studioDoc = () => studio.frame!.contentDocument!
const canvas = () => studioDoc().querySelector('#scroll-content canvas')!
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
  })

/** Asks for a menu on `el` the way a press of this kind does; true when the studio saw it. */
function menu(el: Element, kind: 'touch' | 'pen' | 'mouse' = 'touch') {
  const event = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    button: kind === 'mouse' ? 2 : 0,
    clientX: 40,
    clientY: 60,
  })
  Object.defineProperty(event, 'pointerType', { value: kind })
  studio.seen.mockClear()
  act(() => void el.dispatchEvent(event))
  const reached = studio.seen.mock.calls.some(([e]) => (e as Event).type === 'contextmenu')
  return { reached, prevented: event.defaultPrevented }
}

function draw(
  mode: 'view' | 'edit',
  { tableState = null as MobileTableState | null, hidden = false } = {},
) {
  act(() =>
    root.render(
      <HwpMobileEditor
        fileName="sample.hwpx"
        documentBytes={new Uint8Array([0x50, 0x4b, 0x03, 0x04])}
        mode={mode}
        canEdit
        hidden={hidden}
        lang="en"
        theme="light"
        onDirty={() => {}}
        tableState={tableState}
      />,
    ),
  )
}

const cellSelection = {
  inCellSelectionMode: true,
  hasMultiCellSelection: true,
} as unknown as MobileTableState

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  studio.seen.mockClear()
  studio.beforeLoad = null
  studio.invoke.mockClear()
  window.localStorage.clear()
  vi.restoreAllMocks()
})

describe('HWP page editor PC menu on mobile', () => {
  it('never opens in edit or view mode, for a finger, a pen or a mouse button', async () => {
    draw('edit')
    await settle()
    for (const kind of ['touch', 'pen', 'mouse'] as const) {
      expect(menu(canvas(), kind)).toEqual({ reached: false, prevented: true })
    }
    draw('view')
    await settle()
    for (const kind of ['touch', 'pen', 'mouse'] as const) {
      expect(menu(canvas(), kind)).toEqual({ reached: false, prevented: true })
    }
  })

  it('is kept away before the text selection takes the page (document still loading)', async () => {
    let finish = () => {}
    studio.beforeLoad = new Promise<void>((resolve) => (finish = resolve))
    draw('edit')
    await settle()
    expect(menu(canvas())).toEqual({ reached: false, prevented: true })
    finish()
    await settle()
    expect(menu(canvas())).toEqual({ reached: false, prevented: true })
  })

  it('is kept away while cells are selected and the text selection is off', async () => {
    draw('edit', { tableState: cellSelection })
    await settle()
    expect(menu(canvas())).toEqual({ reached: false, prevented: true })
    expect(menu(canvas(), 'mouse')).toEqual({ reached: false, prevented: true })
  })

  it('leaves the system menu of a text field in a studio dialog in edit mode', async () => {
    draw('edit')
    await settle()
    const field = studioDoc().getElementById('find')!
    expect(menu(field)).toEqual({ reached: true, prevented: false })
  })

  it.each(['view', 'edit'] as const)(
    'selects from the system long press in %s mode (cancel, then menu)',
    async (mode) => {
      draw(mode)
      await settle()
      const pointer = (type: string, kind: string) => {
        const event = new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: 40,
          clientY: 60,
        })
        Object.defineProperties(event, {
          pointerType: { value: kind },
          pointerId: { value: 7 },
          isPrimary: { value: true },
        })
        act(() => void canvas().dispatchEvent(event))
      }
      for (const kind of ['touch', 'pen']) {
        studio.invoke.mockClear()
        pointer('pointerdown', kind)
        pointer('pointercancel', kind)
        expect(menu(canvas(), kind as 'touch')).toEqual({ reached: false, prevented: true })
        await settle()
        const begins = studio.invoke.mock.calls.filter(
          ([, method, [request]]) =>
            method === 'mobileTextSelection' && (request as { action: string }).action === 'begin',
        )
        expect(begins.map(([, , [request]]) => request)).toEqual([
          { action: 'begin', x: 40, y: 60 },
        ])
      }
    },
  )

  it('is kept away in a frame that loaded anew', async () => {
    draw('edit')
    await settle()
    const frame = studio.frame!
    const spare = document.createElement('iframe')
    document.body.appendChild(spare)
    buildStudioPage(spare.contentDocument!)
    Object.defineProperty(frame, 'contentDocument', {
      value: spare.contentDocument,
      configurable: true,
    })
    Object.defineProperty(frame, 'contentWindow', {
      value: spare.contentWindow,
      configurable: true,
    })
    act(() => void frame.dispatchEvent(new Event('load')))
    await settle()
    expect(menu(canvas())).toEqual({ reached: false, prevented: true })
    spare.remove()
  })
})
