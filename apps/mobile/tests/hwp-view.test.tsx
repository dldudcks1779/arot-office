// HWP on the hiding floating row (design system 5.3 and 5.8): the page pill, fit to width, the
// reports of both views, the room at the end, and what view mode keeps away from the document.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'

const studio = vi.hoisted(() => ({
  frame: null as HTMLIFrameElement | null,
  seen: vi.fn(),
  execute: vi.fn(async (_command: string) => {}),
  invoke: vi.fn(async (_plugin: string, method: string, _args: unknown[]): Promise<unknown> => {
    if (method === 'pageCount') return 3
    if (method === 'printPageSizes')
      return { pageCount: 3, from: 0, sizes: [1000, 1000, 1000].map((height) => ({ height })) }
    return null
  }),
}))
/** The studio says what is under the pointer when it moves, as of where the page is then. */
const links = vi.hoisted(() => ({ at: null as ((y: number) => boolean) | null }))
function followLinks(doc: Document) {
  const container = doc.getElementById('scroll-container')!
  container.addEventListener('mousemove', (event) => {
    const on = links.at?.((event as MouseEvent).clientY + container.scrollTop) ?? false
    container.style.cursor = on ? 'pointer' : ''
    if (on) container.title = 'https://example.com'
    else container.removeAttribute('title')
  })
}
vi.mock('@rhwp/editor', () => ({
  createStudio: vi.fn(async (container: HTMLElement) => {
    const iframe = document.createElement('iframe')
    container.appendChild(iframe)
    // like the studio, whose own listeners are there before the app's
    for (const type of ['mousedown', 'mouseup', 'drop', 'contextmenu', 'keydown', 'pointerdown'])
      iframe.contentDocument!.addEventListener(type, (event) => studio.seen(event), true)
    iframe.contentDocument!.body.innerHTML =
      '<canvas id="h-ruler"></canvas>' +
      '<div id="scroll-container"><div id="scroll-content"><canvas></canvas></div></div>' +
      '<button id="sb-page">2 / 3 쪽</button>' +
      '<input id="sb-zoom-range" type="range" min="0" max="1000" aria-valuetext="50%">'
    followLinks(iframe.contentDocument!)
    studio.frame = iframe
    return {
      element: iframe,
      chrome: { set: async () => {} },
      commands: { execute: studio.execute, context: async () => ({}) },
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
vi.mock('../src/renderer/editors/hwpFlow', async (original) => ({
  ...(await original<typeof import('../src/renderer/editors/hwpFlow')>()),
  buildFlowHtml: () => '<div class="flow-p">text</div>',
}))
vi.mock('../src/renderer/editors/flowEditing', () => ({
  createFlowEditor: () => ({ setEditable: () => {}, dispose: () => {} }),
}))

import { FloatingVisibilityProvider } from '../src/renderer/ds'
import { HwpMobileEditor } from '../src/renderer/editors/HwpMobileEditor'
import { hwpEditorKind } from '../src/renderer/editors/hwpKind'
import {
  readStudioPlace,
  studioFitZoom,
  studioPageAt,
  studioPageTops,
} from '../src/renderer/editors/hwpStudioView'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { rememberLayout } from '../src/renderer/shell/layoutMemory'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('looks at the page editor', () => {
  const statusDoc = (text: string) => {
    const doc = document.implementation.createHTMLDocument()
    doc.body.innerHTML = '<button id="sb-page"></button>'
    doc.getElementById('sb-page')!.textContent = text
    return doc
  }

  it('reads only the two numbers of the status line', () => {
    expect(readStudioPlace(statusDoc('7 / 40 쪽'))).toEqual({ page: 7, count: 40 })
    expect(readStudioPlace(statusDoc('Page 101 / 5'))).toEqual({ page: 101, count: 5 })
    expect(readStudioPlace(statusDoc(''))).toBeNull()
    expect(readStudioPlace(statusDoc('1'))).toBeNull()
    expect(readStudioPlace(statusDoc('0 / 0'))).toBeNull()
    expect(readStudioPlace(document.implementation.createHTMLDocument())).toBeNull()
  })

  it('takes the fitted zoom over to another width', () => {
    expect(studioFitZoom({ zoom: 0.5, width: 440 }, 440)).toBe(0.5)
    expect(studioFitZoom({ zoom: 0.5, width: 440 }, 840)).toBe(1)
    expect(studioFitZoom(null, 440)).toBe(0)
    expect(studioFitZoom({ zoom: 0.5, width: 0 }, 440)).toBe(0)
  })

  it('finds the page at a place', () => {
    // zoom 0.5: gaps of 6, pages of 500
    const tops = studioPageTops([1000, 1000, 1000], 1524, 0.5)!
    expect(tops).toEqual([6, 512, 1018])
    expect(studioPageAt(tops, 0)).toBe(0)
    expect(studioPageAt(tops, 511)).toBe(0)
    expect(studioPageAt(tops, 512)).toBe(1)
    expect(studioPageAt(tops, 9000)).toBe(2)
    // zoom 1: gaps of 10
    expect(studioPageTops([1000, 500], 1530, 1)).toEqual([10, 1020])
    // the page editor says whole percents
    expect(studioPageTops([1000, 1000, 1000], 1524, 0.505)).not.toBeNull()
  })

  it('does not guess when the heights do not add up', () => {
    expect(studioPageTops([1000, 1000, 1000], 900, 0.5)).toBeNull()
    expect(studioPageTops([], 900, 0.5)).toBeNull()
    expect(studioPageTops([1000], 0, 0.5)).toBeNull()
  })
})

const BYTES = new Uint8Array([1])
let host: HTMLDivElement
let root: Root
let now = 1_000_000
const tops = new WeakMap<Element, number>()
const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const visibility = () => host.querySelector('.ds-floating-row')!.getAttribute('data-visibility')
const studioDoc = () => studio.frame!.contentDocument!
const surface = () => studioDoc().getElementById('scroll-container')!
const canvas = () => studioDoc().querySelector('#scroll-content canvas')!
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
  })

/** Sizes of one element; jsdom has no layout. */
function layout(el: Element, sizes: Record<string, number>) {
  for (const [name, value] of Object.entries(sizes))
    Object.defineProperty(el, name, { value, configurable: true })
  Object.defineProperty(el, 'scrollTop', {
    get: () => tops.get(el) ?? 0,
    set: (top: number) => tops.set(el, top),
    configurable: true,
  })
}

const onDone = vi.fn()

async function draw(
  options: { mode?: 'view' | 'edit'; width?: number; flow?: boolean; key?: string } = {},
) {
  const { mode = 'view', width = 390, flow = false, key = 'k' } = options
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true })
  if (flow) rememberLayout(window.localStorage, key, 'flow')
  const session: MobileDocSession = {
    sessionId: 's',
    docKey: key,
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
  const doc = opened.start({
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
  })
  const Workspace = doc.Workspace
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
              onDone: () => onDone(),
              onExitEdit: () => onDone(),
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
  if (!flow) {
    layout(surface(), { clientWidth: 440, clientHeight: 400, scrollHeight: 1524 })
    layout(studioDoc().getElementById('scroll-content')!, { offsetHeight: 1524 })
    // the sizes came after the attachment: fit and look again
    act(() => void window.dispatchEvent(new Event('orientationchange')))
    await settle()
  }
  return { render }
}

function touch(el: Element, type: string, points: ReadonlyArray<readonly [number, number]>) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'touches', {
    value: points.map(([clientX, clientY]) => ({ clientX, clientY })),
  })
  act(() => void el.dispatchEvent(event))
}
function scrollTo(el: Element, top: number, from: EventTarget = el) {
  act(() => {
    el.scrollTop = top
    from.dispatchEvent(new Event('scroll'))
  })
}
function drag(el: Element, top: number, from: EventTarget = el) {
  now += 1000
  touch(el, 'touchstart', [[100, 400]])
  touch(el, 'touchmove', [[100, 300]])
  scrollTo(el, top, from)
  touch(el, 'touchend', [])
}
function tap(el: Element, at: readonly [number, number] = [100, 100]) {
  const init = { bubbles: true, cancelable: true, clientX: at[0], clientY: at[1] }
  act(() => {
    for (const type of ['pointerdown', 'pointerup', 'mousemove', 'mousedown', 'mouseup', 'click'])
      el.dispatchEvent(new MouseEvent(type, init))
  })
}
function pinch(el: Element, during: () => void) {
  touch(el, 'touchstart', [
    [100, 400],
    [200, 400],
  ])
  during()
  touch(el, 'touchend', [])
}
function overLink(on: boolean) {
  links.at = on ? () => true : null
}
async function setZoom(percent: number) {
  act(
    () =>
      void studioDoc()
        .getElementById('sb-zoom-range')!
        .setAttribute('aria-valuetext', `${percent}%`),
  )
  await settle()
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  studio.execute.mockClear()
  studio.invoke.mockClear()
  studio.seen.mockClear()
  links.at = null
  window.localStorage.clear()
  vi.restoreAllMocks()
})

describe('HWP page view', () => {
  it('shows the page of the status line on the pill, which opens the previews', async () => {
    await draw()
    const pill = byId('hwp-page-number')!
    expect(pill.textContent).toBe('2 / 3')
    expect(pill.getAttribute('aria-label')).toBe('Page 2 of 3')
    studioDoc().getElementById('sb-page')!.textContent = 'Page 3 / 3'
    await settle()
    expect(byId('hwp-page-number')!.textContent).toBe('3 / 3')

    // the marked preview is the page in the middle of the view, not the page number
    surface().scrollTop = 0
    act(() => byId('hwp-page-number')!.click())
    await settle()
    expect(byId('hwp-page-thumb-0')!.getAttribute('aria-current')).toBe('page')
    expect(byId('hwp-page-thumb-2')!.getAttribute('aria-current')).toBeNull()
  })

  it('marks no preview when the page on screen cannot be told', async () => {
    await draw()
    layout(studioDoc().getElementById('scroll-content')!, { offsetHeight: 700 })
    act(() => byId('hwp-page-number')!.click())
    await settle()
    expect(byId('hwp-page-thumb-0')).not.toBeNull()
    expect(document.querySelector('.ds-thumb-cell[aria-current]')).toBeNull()
  })

  it('goes to the place of the picked page, or to its first paragraph', async () => {
    await draw()
    const pick = async () => {
      act(() => byId('hwp-page-number')!.click())
      await settle()
      act(() => byId('hwp-page-thumb-2')!.click())
      await act(() => new Promise((r) => setTimeout(r, 60)))
    }
    await pick()
    expect(surface().scrollTop).toBe(1012)
    expect(visibility()).toBe('shown')
    layout(studioDoc().getElementById('scroll-content')!, { offsetHeight: 700 })
    const plain = studio.invoke.getMockImplementation()!
    studio.invoke.mockImplementation(async (plugin, method, args) =>
      method === 'pageTarget'
        ? { ok: true, page: 2, target: { section: 1, paragraph: 4 } }
        : plain(plugin, method, args),
    )
    await pick()
    studio.invoke.mockImplementation(plain)
    expect(studio.invoke).toHaveBeenCalledWith('ieum-agent', 'reveal', [
      { sec: 1, para: 4, offset: 0, length: 0 },
    ])
  })

  it('keeps the previews button in the header from 840px and off the floating row below', async () => {
    await draw()
    expect(byId('view-tool-pageThumbs')).toBeNull()
    act(() => byId('editor-more-btn')!.click())
    expect(byId('editor-more-pageThumbs')).not.toBeNull()
    expect(byId('editor-more-docCheck')!.querySelector('svg')).not.toBeNull()
    act(() => root.unmount())
    root = createRoot(host)
    await draw({ width: 1024, key: 'wide' })
    expect(byId('view-tool-pageThumbs')).not.toBeNull()
    expect(byId('view-tool-fitWidth')).not.toBeNull()
    expect(byId('hwp-page-number')).not.toBeNull()
  })

  it('has no pill while editing', async () => {
    await draw({ mode: 'edit' })
    expect(byId('hwp-page-number')).toBeNull()
  })

  it('writes the short name and speaks the whole one', async () => {
    await draw()
    const button = byId('view-tool-flowView')!
    expect(button.textContent).toBe('Reading')
    expect(button.getAttribute('aria-label')).toBe('Reading view')
  })

  it('offers fit to width only while the zoom differs', async () => {
    await draw()
    expect(byId('view-tool-fitWidth')).toBeNull()
    await setZoom(80)
    expect(byId('view-tool-fitWidth')!.textContent).toContain('Fit to width')
    await setZoom(50)
    expect(byId('view-tool-fitWidth')).toBeNull()
  })

  it('fits the width on two taps, in view mode, when the zoom differs', async () => {
    const { render } = await draw()
    const fits = () => studio.execute.mock.calls.filter(([id]) => id === 'view:zoom-fit-width')
    studio.execute.mockClear()
    tap(canvas())
    tap(canvas())
    expect(fits()).toHaveLength(0)
    await setZoom(80)
    tap(canvas(), [300, 100])
    expect(fits()).toHaveLength(0)
    tap(canvas(), [300, 100])
    expect(fits()).toHaveLength(1)
    await settle()
    await setZoom(120)
    // a link has its own action
    overLink(true)
    tap(canvas(), [200, 100])
    tap(canvas(), [200, 100])
    overLink(false)
    expect(fits()).toHaveLength(1)
    render('edit')
    tap(canvas(), [100, 100])
    tap(canvas(), [100, 100])
    expect(fits()).toHaveLength(1)
  })

  it('hides and shows with the scrolling, taps and zooming of the pages', async () => {
    await draw()
    expect(visibility()).toBe('shown')
    scrollTo(surface(), 300) // code
    expect(visibility()).toBe('shown')
    drag(surface(), 500)
    expect(visibility()).toBe('hidden')
    drag(surface(), 450)
    expect(visibility()).toBe('shown')
    drag(surface(), 600)
    expect(visibility()).toBe('hidden')
    overLink(true)
    tap(canvas())
    expect(visibility()).toBe('hidden')
    overLink(false)
    tap(canvas())
    expect(visibility()).toBe('shown')
    drag(surface(), 1124) // the end
    expect(visibility()).toBe('shown')
    pinch(canvas(), () => expect(visibility()).toBe('hidden'))
    expect(visibility()).toBe('shown')
  })

  it.each([
    [839, 1],
    [840, 0],
  ])('fits on two taps below 840px only: %i', async (width, times) => {
    await draw({ width })
    await setZoom(80)
    studio.execute.mockClear()
    tap(canvas())
    tap(canvas())
    expect(studio.execute.mock.calls.filter(([id]) => id === 'view:zoom-fit-width')).toHaveLength(
      times,
    )
  })

  it('takes a table cell or a picture for a blank place: nothing happens there in view mode', async () => {
    await draw()
    drag(surface(), 500)
    expect(visibility()).toBe('hidden')
    surface().style.cursor = 'pointer' // a picture, without the title of a link
    tap(canvas())
    expect(visibility()).toBe('shown')
  })

  it('does not hide from 840px', async () => {
    await draw({ width: 1024 })
    drag(surface(), 500)
    expect(visibility()).toBe('shown')
  })

  it('keeps the room at the end out of the document: a style of the frame only', async () => {
    await draw()
    const css = studioDoc().getElementById('ieum-mobile-studio-style')!.textContent!
    expect(css).toContain('padding-bottom: var(--ieum-floating-reserved, 0px)')
    expect(studioDoc().documentElement.style.getPropertyValue('--ieum-floating-reserved')).toMatch(
      /^\d+px$/,
    )
    // the height the page editor set itself stays
    expect(studioDoc().getElementById('scroll-content')!.getAttribute('style')).toBeNull()
    expect(studio.invoke).not.toHaveBeenCalled()
  })

  it('keeps double clicks, which only start edits, from the page editor in view mode', async () => {
    const { render } = await draw()
    const seen = vi.fn()
    surface().addEventListener('dblclick', seen)
    const press = () => canvas().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    press()
    expect(seen).not.toHaveBeenCalled()
    render('edit')
    press()
    expect(seen).toHaveBeenCalledTimes(1)
  })
})

describe('HWP view mode', () => {
  const fire = (el: Element, type: string, init: MouseEventInit = {}) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init })
    el.dispatchEvent(event)
    return event
  }
  const seen = () => studio.seen.mock.calls.map(([event]) => (event as Event).type)

  it('keeps presses, drops, menus, keys and the ruler from the page editor', async () => {
    const { render } = await draw({ width: 1024 })
    const ruler = studioDoc().getElementById('h-ruler')!
    const all = () => {
      studio.seen.mockClear()
      for (const type of ['mousedown', 'drop', 'contextmenu']) fire(canvas(), type)
      fire(ruler, 'mousedown')
      fire(ruler, 'pointerdown')
      canvas().dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }))
    }
    all()
    expect(seen()).toEqual([])
    // the browser must not open the file instead
    expect(fire(canvas(), 'dragover').defaultPrevented).toBe(true)
    expect(fire(canvas(), 'drop').defaultPrevented).toBe(true)
    // presses still do what the browser does (a scroll bar), and reach the app's own gestures
    expect(fire(canvas(), 'mousedown').defaultPrevented).toBe(false)
    expect(fire(canvas(), 'pointerdown').defaultPrevented).toBe(false)
    expect(seen()).toEqual(['pointerdown'])
    render('edit')
    all()
    // all but the PC menu, which never opens on mobile (hwp-context-menu.test.tsx)
    expect(seen()).toEqual(['mousedown', 'drop', 'mousedown', 'pointerdown', 'keydown'])
  })

  it('still lets a link be followed, and nothing be dragged from it', async () => {
    await draw()
    overLink(true)
    fire(canvas(), 'mousedown', { clientX: 50, clientY: 60 })
    expect(seen()).toEqual([])
    fire(canvas(), 'mouseup', { clientX: 51, clientY: 60 })
    expect(seen()).toEqual(['mousedown', 'mouseup'])
    expect(studio.seen.mock.calls[0][0]).toMatchObject({ clientX: 51, clientY: 60, button: 0 })

    studio.seen.mockClear()
    fire(canvas(), 'mousedown', { clientX: 50, clientY: 60 })
    fire(canvas(), 'mouseup', { clientX: 70, clientY: 60 })
    expect(seen()).toEqual(['mouseup'])

    studio.seen.mockClear()
    overLink(false)
    fire(canvas(), 'mousedown', { clientX: 50, clientY: 60 })
    fire(canvas(), 'mouseup', { clientX: 50, clientY: 60 })
    expect(seen()).toEqual(['mouseup'])
  })

  it('asks what is there now, not what was there when the pointer last moved', async () => {
    await draw()
    links.at = (y) => y >= 60 && y < 80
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
    // a state that keeps the studio from looking leaves no old answer behind
    surface().scrollTop = 0
    fire(canvas(), 'mousemove', { clientX: 50, clientY: 65 })
    const stop = (event: Event) => event.stopImmediatePropagation()
    studio.frame!.contentWindow!.addEventListener('mousemove', stop, true)
    press()
    release()
    studio.frame!.contentWindow!.removeEventListener('mousemove', stop, true)
    expect(seen()).toEqual(['mouseup'])
    press()
    release()
    expect(seen()).toEqual(['mousedown', 'mouseup'])
  })

  it('scrolls with the keys of a keyboard without showing them to the page editor', async () => {
    const { render } = await draw()
    const key = (name: string, init: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', {
        key: name,
        bubbles: true,
        cancelable: true,
        ...init,
      })
      canvas().dispatchEvent(event)
      return event.defaultPrevented
    }
    const at = (name: string, init?: KeyboardEventInit) => {
      key(name, init)
      return surface().scrollTop
    }
    surface().scrollTop = 300
    expect(at('ArrowDown')).toBe(340)
    expect(at('ArrowUp')).toBe(300)
    expect(at('PageDown')).toBe(660)
    expect(at('PageUp')).toBe(300)
    expect(at('End')).toBe(1524)
    expect(at('Home')).toBe(0)
    // Tab goes on to the next control as in any page
    expect(key('Tab')).toBe(false)
    expect(key('Tab', { shiftKey: true })).toBe(false)
    expect(key('ArrowDown')).toBe(true)
    for (const name of ['a', 'Enter', 'Delete', ' ', 'F8']) expect(key(name)).toBe(true)
    surface().scrollTop = 300
    for (const init of [
      { shiftKey: true },
      { ctrlKey: true },
      { altKey: true },
      { metaKey: true },
    ]) {
      expect(key('ArrowDown', init)).toBe(true)
    }
    expect(surface().scrollTop).toBe(300)
    expect(studio.seen).not.toHaveBeenCalled()
    render('edit')
    expect(at('PageDown')).toBe(300)
    expect(seen()).toEqual(['keydown'])
  })

  it('scrolls with keys while nothing in the app has the focus, as the frame gives it away', async () => {
    const { render } = await draw()
    const press = (from: Element, name: string) =>
      act(
        () =>
          void from.dispatchEvent(
            new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
          ),
      )
    press(document.body, 'ArrowDown')
    expect(surface().scrollTop).toBe(40)
    press(byId('editor-more-btn')!, 'ArrowDown')
    expect(surface().scrollTop).toBe(40)
    act(() => byId('editor-more-btn')!.click())
    press(document.body, 'ArrowDown')
    expect(surface().scrollTop).toBe(40)
    await act(async () => {
      document.querySelector<HTMLElement>('[role="dialog"] .mobile-icon-btn')!.click()
      await new Promise((r) => setTimeout(r, 400))
    })
    render('edit')
    press(document.body, 'ArrowDown')
    expect(surface().scrollTop).toBe(40)
  })

  it('takes hold of the page editor again when its document loads anew, once', async () => {
    // an owner that mounts another page editor does so after this (hwp-frame-lost.test.tsx)
    act(() =>
      root.render(
        <FloatingVisibilityProvider
          wide={false}
          editing={false}
          screenReader={false}
          hardwareKeyboard={false}
          aiBusy={false}
        >
          {() => (
            <HwpMobileEditor
              fileName="sample.hwpx"
              documentBytes={BYTES}
              mode="view"
              lang="en"
              theme="light"
              onDirty={() => {}}
            />
          )}
        </FloatingVisibilityProvider>,
      ),
    )
    await settle()
    const iframe = studio.frame!
    const load = () => act(() => void iframe.dispatchEvent(new Event('load')))
    const other = () => {
      const spare = document.createElement('iframe')
      host.parentElement!.appendChild(spare)
      const doc = spare.contentDocument!
      doc.body.innerHTML = studioDoc().body.innerHTML
      const added = vi.spyOn(doc.defaultView!, 'addEventListener')
      const removed = vi.spyOn(doc.defaultView!, 'removeEventListener')
      const count = (spy: typeof added) => spy.mock.calls.filter(([t]) => t === 'mousedown').length
      const scrolls = vi.spyOn(doc.getElementById('scroll-container')!, 'addEventListener')
      return {
        doc,
        spare,
        // of the view mode guard and of the gate that closes input
        held: () => count(added) - count(removed as unknown as typeof added),
        scrolls: () => scrolls.mock.calls.filter(([t]) => t === 'scroll').length,
        watched: () => scrolls.mock.calls.length,
      }
    }
    const put = (doc: Document) => {
      Object.defineProperty(iframe, 'contentDocument', { value: doc, configurable: true })
      Object.defineProperty(iframe, 'contentWindow', {
        value: doc.defaultView,
        configurable: true,
      })
    }
    const first = studioDoc()
    load() // the same document: nothing to do
    const second = other()
    put(second.doc)
    load()
    await settle()
    expect(second.held()).toBe(2)
    expect(second.doc.getElementById('ieum-mobile-studio-style')).not.toBeNull()
    expect(second.doc.documentElement.getAttribute('data-ieum-readonly')).toBe('true')
    expect(second.doc.documentElement.dataset.ieumMobileTextSelection).toBe('view')
    // the floating row and the selection follow the new pages
    expect(second.scrolls()).toBe(2)
    const watched = second.watched()
    load()
    await settle()
    expect(second.held()).toBe(2)
    expect(second.watched()).toBe(watched)
    // the old document is let go
    studio.seen.mockClear()
    fire(first.querySelector('#scroll-content canvas')!, 'mousedown')
    expect(seen()).toEqual(['mousedown'])

    const third = other()
    put(third.doc)
    load()
    await settle()
    expect(second.held()).toBe(0)
    expect(third.held()).toBe(2)
    expect(third.scrolls()).toBe(2)
    act(() => root.unmount())
    expect(third.held()).toBe(0)
    root = createRoot(host)
    second.spare.remove()
    third.spare.remove()
  })
})

describe('where editing starts', () => {
  const word = {
    version: 1,
    adjustable: true,
    canEditRange: true,
    start: { x: 100, top: 100, bottom: 112 },
    end: { x: 160, top: 100, bottom: 112 },
  }
  const asked = () =>
    studio.invoke.mock.calls
      .filter(([, method]) => method !== 'pageCount' && method !== 'printPageSizes')
      .map(([, method, args]) => {
        const request = args[0] as { action?: string } | undefined
        return request?.action ? { ...request } : { method, ...request }
      })
  const answer = (moved = word as typeof word | null, first = word as typeof word | null) =>
    studio.invoke.mockImplementation(async (_plugin, method, args) => {
      const action = (args[0] as { action?: string } | undefined)?.action
      if (method === 'selection')
        return { ok: true, segments: [{ sec: 1, para: 2, offset: 7, length: 4, text: 'word' }] }
      return action === 'begin' ? first : action === 'move' ? moved : null
    })
  const press = async (x: number, y: number) => {
    const init = { bubbles: true, cancelable: true, clientX: x, clientY: y }
    act(() => {
      for (const type of ['pointerdown', 'pointerup', 'mousemove', 'mousedown', 'mouseup', 'click'])
        canvas().dispatchEvent(new MouseEvent(type, init))
    })
    await act(() => new Promise((r) => setTimeout(r, 80)))
  }
  const edit = async (render: (at: 'view' | 'edit') => void) => {
    studio.invoke.mockClear()
    act(() => byId('editor-mode-toggle')!.click())
    render('edit')
    await act(() => new Promise((r) => setTimeout(r, 120)))
  }
  const plain = studio.invoke.getMockImplementation()!
  afterEach(() => void studio.invoke.mockImplementation(plain))

  it('is the character that was tapped last while reading', async () => {
    const { render } = await draw()
    answer({ ...word, version: 2, end: { ...word.end, x: 131 } })
    await press(130, 105)
    expect(asked()).toEqual([])
    await edit(render)
    expect(asked()).toEqual([
      { action: 'begin', x: 130, y: 105 },
      { action: 'move', edge: 'end', x: 130, y: 105 },
      { action: 'clear' },
    ])
    // once
    render('view')
    await edit(render)
    expect(asked()).toEqual([])
  })

  it('is before a word tapped at its first character', async () => {
    const { render } = await draw()
    answer(word)
    await press(102, 105)
    await edit(render)
    expect(asked().slice(2)).toEqual([
      { method: 'selection' },
      { action: 'clear' },
      { method: 'reveal', sec: 1, para: 2, offset: 7, length: 0 },
    ])
  })

  it('is after a word tapped at its last character', async () => {
    const { render } = await draw()
    answer(word)
    await press(159, 105)
    await edit(render)
    expect(asked().slice(2)).toEqual([{ action: 'clear' }])
  })

  it.each([
    ['not on a word (a field, a header, an empty place)', null],
    ['on a place the page editor moved', { ...word, start: { x: 100, top: 300, bottom: 312 } }],
  ])('is left alone %s', async (_name, first) => {
    const { render } = await draw()
    answer(word, first as typeof word | null)
    await press(130, 105)
    await edit(render)
    expect(asked().filter((r) => 'action' in r && r.action === 'move')).toEqual([])
    expect(asked().some((r) => 'method' in r && r.method === 'reveal')).toBe(false)
  })

  it('is left alone on a link, an object and a table border', async () => {
    const { render } = await draw()
    answer()
    overLink(true)
    await press(130, 105)
    overLink(false)
    await edit(render)
    expect(asked()).toEqual([])
    for (const cursor of ['pointer', 'col-resize', 'row-resize']) {
      render('view')
      // the page editor answers in a later frame
      const late = () => requestAnimationFrame(() => (surface().style.cursor = cursor))
      surface().addEventListener('mousemove', late)
      await press(130, 105)
      surface().removeEventListener('mousemove', late)
      surface().style.cursor = ''
      await edit(render)
      expect(asked()).toEqual([])
    }
  })

  it('is left alone after a scroll, a zoom, a selection, a drag or another window', async () => {
    const { render } = await draw()
    answer()
    const after = async (change: () => void | Promise<void>) => {
      render('view')
      surface().scrollTop = 0
      await setZoom(50)
      await press(130, 105)
      await change()
      await edit(render)
      // (a selection of its own is let go)
      expect(asked().filter((r) => 'action' in r && r.action !== 'clear')).toEqual([])
    }
    await after(() => void (surface().scrollTop = 200))
    await after(() => setZoom(80))
    await after(async () => {
      // a long press selects
      const init = { bubbles: true, clientX: 130, clientY: 105, pointerType: 'touch' }
      const down = new MouseEvent('pointerdown', init)
      Object.defineProperty(down, 'pointerType', { value: 'touch' })
      act(() => void canvas().dispatchEvent(down))
      await act(() => new Promise((r) => setTimeout(r, 520)))
    })
    await after(() => {
      const at = (type: string, x: number) =>
        new MouseEvent(type, { bubbles: true, clientX: x, clientY: 105 })
      canvas().dispatchEvent(at('mousedown', 130))
      canvas().dispatchEvent(at('mouseup', 190))
    })
    await after(() => layout(surface(), { clientWidth: 500 }))
    layout(surface(), { clientWidth: 440 })
  })

  it.each(
    (['begin', 'move', 'selection', 'clear'] as const).flatMap((step) =>
      (
        [
          ['pointerdown', 'page'],
          ['keydown', 'page'],
          ['beforeinput', 'page'],
          ['compositionstart', 'page'],
          ['pointerdown', 'app'],
          ['keydown', 'app'],
        ] as const
      ).map(([type, where]) => [step, type, where] as const),
    ),
  )('is let go when, during %s, there is a %s in the %s', async (step, type, where) => {
    const { render } = await draw()
    answer(word)
    const usual = studio.invoke.getMockImplementation()!
    let go = () => {}
    const held = new Promise<void>((resolve) => {
      go = resolve
    })
    studio.invoke.mockImplementation(async (plugin, method, args) => {
      const action = (args[0] as { action?: string } | undefined)?.action
      if ((action ?? method) === step) await held
      return usual(plugin, method, args)
    })
    await press(102, 105)
    await edit(render)
    const name = (r: ReturnType<typeof asked>[number]) =>
      'action' in r ? r.action : (r as { method: unknown }).method
    expect(asked().map(name).at(-1)).toBe(step)
    const before = asked().length
    act(() => {
      const target = where === 'page' ? canvas() : document.body
      target.dispatchEvent(new Event(type, { bubbles: true }))
    })
    await act(async () => {})
    // its own selection, in front of what the press or key asks for
    expect(asked().slice(before).map(name)).toEqual(['clear'])
    await act(async () => {
      go()
      await new Promise((r) => setTimeout(r, 60))
    })
    expect(asked().slice(before).map(name)).toEqual(['clear'])
    // and it does not go on listening
    act(() => void canvas().dispatchEvent(new Event(type, { bubbles: true })))
    await act(async () => {})
    expect(asked()).toHaveLength(before + 1)
  })

  it('is left alone when the reader taps in the page first, or the AI starts editing', async () => {
    const { render } = await draw()
    answer()
    await press(130, 105)
    act(() => byId('editor-mode-toggle')!.click())
    studio.invoke.mockClear()
    render('edit')
    act(() => void canvas().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })))
    await act(() => new Promise((r) => setTimeout(r, 120)))
    expect(asked()).toEqual([])
    render('view')
    await press(130, 105)
    studio.invoke.mockClear()
    render('edit') // not by the button
    await act(() => new Promise((r) => setTimeout(r, 120)))
    expect(asked()).toEqual([])
  })
})

describe('studio dialogs when editing ends', () => {
  const add = (html: string) => {
    const holder = studioDoc().createElement('div')
    holder.innerHTML = html
    const el = holder.firstElementChild as HTMLElement
    studioDoc().body.appendChild(el)
    return el
  }
  /** A studio dialog: closing it is cancelling it. */
  const dialog = (name: string, log: string[], inner = '') => {
    const el = add(
      `<div class="${name}"><div class="dialog-wrap"><button class="dialog-close"></button>${inner}` +
        '<button class="dialog-btn dialog-btn-primary"></button></div></div>',
    )
    el.querySelector('.dialog-close')!.addEventListener('click', () => {
      log.push(`cancel ${name} ${studioDoc().querySelectorAll('.modal-overlay').length}`)
      el.remove()
    })
    el.querySelector('.dialog-btn-primary')!.addEventListener('click', () => log.push('confirm'))
    return el
  }

  /** Done asks the page editor for unreported changes first, and then leaves. */
  const pressDone = async () => {
    act(() => byId('editor-mode-toggle')!.click())
    await act(() => new Promise((r) => setTimeout(r, 20)))
  }

  it('are cancelled, the topmost first, before anything is saved', async () => {
    const log: string[] = []
    onDone.mockImplementation(() => log.push('done'))
    await draw({ mode: 'edit' })
    dialog('modal-overlay', log)
    dialog('modal-overlay', log)
    dialog('find-dialog', log)
    dialog('compare-dialog', log)
    await pressDone()
    expect(log).toEqual([
      'cancel modal-overlay 2',
      'cancel modal-overlay 1',
      'cancel compare-dialog 0',
      'cancel find-dialog 0',
      'done',
    ])
    onDone.mockReset()
  })

  it('that only know the Escape key get it', async () => {
    const log: string[] = []
    onDone.mockImplementation(() => log.push('done'))
    await draw({ mode: 'edit' })
    const menu = add('<div class="context-menu"></div>')
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      log.push('escape')
      menu.remove()
    }
    studioDoc().addEventListener('keydown', onKey, true)
    await pressDone()
    expect(log).toEqual(['escape', 'done'])
    onDone.mockReset()
  })

  it('that do not go away do not keep the app waiting', async () => {
    const log: string[] = []
    onDone.mockImplementation(() => log.push('done'))
    await draw({ mode: 'edit' })
    add('<div class="modal-overlay"></div>')
    await pressDone()
    expect(log).toEqual(['done'])
    onDone.mockReset()
  })

  it('are closed as well when edit mode ends without the button', async () => {
    const log: string[] = []
    const { render } = await draw({ mode: 'edit' })
    dialog('modal-overlay', log)
    render('view')
    expect(log).toEqual(['cancel modal-overlay 1'])
  })
})

describe('HWP reading view', () => {
  const frame = () => host.querySelector<HTMLIFrameElement>('.mobile-hwp-flow-frame')!

  it('reports scrolling and zooming, and has no pill', async () => {
    await draw({ flow: true })
    act(() => void frame().dispatchEvent(new Event('load')))
    const doc = frame().contentDocument!
    layout(doc.documentElement, { clientHeight: 400, scrollHeight: 4000 })
    expect(byId('hwp-page-number')).toBeNull()
    expect(byId('view-tool-pageView')!.textContent).toBe('Page')
    expect(visibility()).toBe('shown')
    drag(doc.documentElement, 500, doc)
    drag(doc.documentElement, 900, doc)
    expect(visibility()).toBe('hidden')
    drag(doc.documentElement, 600, doc)
    expect(visibility()).toBe('shown')
    pinch(doc.body, () => expect(visibility()).toBe('hidden'))
    expect(visibility()).toBe('shown')
  })

  it('keeps room at the end in the frame only', async () => {
    await draw({ flow: true })
    act(() => void frame().dispatchEvent(new Event('load')))
    const pad = frame().contentDocument!.documentElement.style.getPropertyValue('--flow-bottom-pad')
    expect(pad).toMatch(/^\d+px$/)
  })
})
