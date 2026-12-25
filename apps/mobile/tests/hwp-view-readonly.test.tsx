// View mode keeps the open HWP document as it is: nothing that changes it reaches the page
// editor. Links, scrolling and the app's own gestures stay, and edit mode hands everything on.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'

const studio = vi.hoisted(() => ({
  frame: null as HTMLIFrameElement | null,
  /** Every event the studio's own listeners got to see. */
  seen: vi.fn(),
  /** Where a link is, in the scrolled content. */
  linkAt: null as ((y: number) => boolean) | null,
  invoke: vi.fn(async (_plugin: string, _method: string, _args: unknown[]): Promise<unknown> => {
    return null
  }),
}))

vi.mock('@rhwp/editor', () => ({
  createStudio: vi.fn(async (container: HTMLElement) => {
    const iframe = document.createElement('iframe')
    container.appendChild(iframe)
    const doc = iframe.contentDocument!
    // like the studio, whose listeners are there before the app's
    for (const type of ['mousedown', 'mouseup', 'dblclick', 'drop', 'contextmenu', 'pointerdown'])
      doc.addEventListener(type, (event) => studio.seen(event), true)
    doc.body.innerHTML =
      '<div id="h-ruler"></div>' +
      '<div id="scroll-container"><div id="scroll-content"><canvas></canvas></div></div>'
    // the studio says what is under the pointer when it moves, as of where the page is then
    const surface = doc.getElementById('scroll-container')!
    surface.addEventListener('mousemove', (event) => {
      const on = studio.linkAt?.((event as MouseEvent).clientY + surface.scrollTop) ?? false
      surface.style.cursor = on ? 'pointer' : ''
      if (on) surface.title = 'https://example.com'
      else surface.removeAttribute('title')
    })
    studio.frame = iframe
    return {
      element: iframe,
      chrome: { set: async () => {} },
      commands: { execute: async () => {}, context: async () => ({}) },
      plugins: { load: async () => {}, invoke: studio.invoke },
      loadFile: async () => {},
      destroy: () => iframe.remove(),
    }
  }),
}))
vi.mock('../src/renderer/assets/fonts', () => ({ registerMobileKoreanFonts: async () => {} }))
vi.mock('../src/renderer/editors/rhwpEngine', () => ({
  openFlowDocument: async () => ({ free: () => {} }),
  releaseRhwpEngine: () => {},
}))

import { hwpEditorKind } from '../src/renderer/editors/hwpKind'
import { MobileLocaleProvider } from '../src/renderer/i18n'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
const studioDoc = () => studio.frame!.contentDocument!
const surface = () => studioDoc().getElementById('scroll-container')!
const canvas = () => studioDoc().querySelector('#scroll-content canvas')!
const seen = () => studio.seen.mock.calls.map(([event]) => (event as Event).type)
const settle = (ms = 0) =>
  act(async () => {
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, ms))
  })

function fire(el: Element, type: string, init: MouseEventInit = {}) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init })
  act(() => void el.dispatchEvent(event))
  return event
}

async function draw(mode: 'view' | 'edit' = 'view') {
  const session: MobileDocSession = {
    sessionId: 's',
    docKey: 'k',
    name: 'sample.hwpx',
    ext: 'hwpx',
    format: 'hwpx',
    writable: true,
    ephemeral: false,
  }
  const client = {
    readFileBytes: async () => ({ bytesBase64: btoa('PK\x03\x04') }),
  } as unknown as MobileClient
  const opened = await hwpEditorKind.open({ session, client, isUntitled: false })
  const noop = () => {}
  const Workspace = opened.start({
    client,
    markDirty: noop,
    updateSession: noop,
    setNotice: noop,
    showToast: noop,
    contentChanged: noop,
    refreshHome: async () => {},
    openSession: async () => {},
    translate: (name) => name,
    windowClass: () => 'compact',
  }).Workspace
  const render = (at: 'view' | 'edit') =>
    act(() =>
      root.render(
        <MobileLocaleProvider lang="en">
          <Workspace
            frame={{
              docTitle: 'sample.hwpx',
              docFormat: 'hwpx',
              saveState: 'saved',
              mode: at,
              canEdit: true,
              aiEnabled: false,
              aiPanelContent: null,
              onBack: noop,
              onEnterEdit: noop,
              onDone: noop,
              onExitEdit: noop,
              onSave: noop,
              onShare: noop,
              onOpenBackups: noop,
            }}
            mode={at}
            canEdit
            lang="en"
            theme="light"
          />
        </MobileLocaleProvider>,
      ),
    )
  render(mode)
  await settle()
  return { render }
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  studio.seen.mockClear()
  studio.invoke.mockReset()
  studio.linkAt = null
  window.localStorage.clear()
  vi.restoreAllMocks()
})

describe('HWP view mode', () => {
  it('keeps presses, double clicks, drops, menus and the ruler from the page editor', async () => {
    const { render } = await draw()
    const ruler = studioDoc().getElementById('h-ruler')!
    const all = () => {
      studio.seen.mockClear()
      for (const type of ['mousedown', 'dblclick', 'drop', 'contextmenu']) fire(canvas(), type)
      fire(ruler, 'mousedown')
      fire(ruler, 'pointerdown')
    }
    all()
    expect(seen()).toEqual([])
    // the browser must not open the file instead
    expect(fire(canvas(), 'dragover').defaultPrevented).toBe(true)
    expect(fire(canvas(), 'drop').defaultPrevented).toBe(true)
    render('edit')
    all()
    // all but the PC menu, which never opens on mobile (hwp-context-menu.test.tsx)
    expect(seen()).toEqual(['mousedown', 'dblclick', 'drop', 'mousedown', 'pointerdown'])
    expect(fire(canvas(), 'dragover').defaultPrevented).toBe(false)
    render('view')
    all()
    expect(seen()).toEqual([])
  })

  it('leaves the scroll bar and the gestures of the app alone', async () => {
    await draw()
    expect(fire(canvas(), 'mousedown').defaultPrevented).toBe(false)
    expect(fire(canvas(), 'pointerdown').defaultPrevented).toBe(false)
    expect(seen()).toEqual(['pointerdown'])
  })

  it('still lets a link be followed, and nothing be dragged from it', async () => {
    await draw()
    studio.linkAt = () => true
    fire(canvas(), 'mousedown', { clientX: 50, clientY: 60 })
    expect(seen()).toEqual([])
    fire(canvas(), 'mouseup', { clientX: 51, clientY: 60 })
    expect(seen()).toEqual(['mousedown', 'mouseup'])
    expect(studio.seen.mock.calls[0][0]).toMatchObject({ clientX: 51, clientY: 60, button: 0 })

    studio.seen.mockClear()
    fire(canvas(), 'mousedown', { clientX: 50, clientY: 60 })
    fire(canvas(), 'mouseup', { clientX: 70, clientY: 60 })
    fire(canvas(), 'mousedown', { clientX: 50, clientY: 60, button: 2 })
    fire(canvas(), 'mouseup', { clientX: 50, clientY: 60, button: 2 })
    expect(seen()).toEqual(['mouseup', 'mouseup'])
  })

  it('asks what is there now, not what was there when the pointer last moved', async () => {
    await draw()
    studio.linkAt = (y) => y >= 60 && y < 80
    const press = () => {
      studio.seen.mockClear()
      fire(canvas(), 'mousedown', { clientX: 50, clientY: 65 })
    }
    const release = () => fire(canvas(), 'mouseup', { clientX: 50, clientY: 65 })
    fire(canvas(), 'mousemove', { clientX: 50, clientY: 65 })
    expect(surface().title).not.toBe('')
    // a wheel put something else under the pointer before the press
    surface().scrollTop = 100
    press()
    release()
    expect(seen()).toEqual(['mouseup'])
    // between the press and the release
    surface().scrollTop = 0
    press()
    surface().scrollTop = 100
    release()
    expect(seen()).toEqual(['mouseup'])
    surface().scrollTop = 0
    press()
    release()
    expect(seen()).toEqual(['mousedown', 'mouseup'])
  })
})
