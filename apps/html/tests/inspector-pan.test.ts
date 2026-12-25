import { JSDOM } from 'jsdom'
import { afterEach, describe, expect, it } from 'vitest'
import rawInspector from '../src/renderer/preview/inspector.js?raw'

const inspectorSource = rawInspector.replace('__GX_VERSION__', '1')

const W = 1000
const H = 600

const DECK_PAGE = `<!doctype html><html><head><style>
  .slide { display: none } .slide.active { display: block }
</style></head><body>
  <div class="deck">
    <div class="slide active" data-gx-sid="1">One</div>
    <div class="slide" data-gx-sid="3">Two</div>
  </div>
  <p id="para" data-gx-sid="5">Text</p>
  <input id="field" />
</body></html>`

const PLAIN_PAGE = `<!doctype html><html><head><script>
  window.pageKeys = []
  const record = (type) => (e) => window.pageKeys.push(type + ':' + e.key)
  document.addEventListener('keydown', record('keydown'))
  document.addEventListener('keyup', record('keyup'))
</script></head><body>
  <p id="para" data-gx-sid="5">Text</p>
  <input id="field" />
</body></html>`

let dom: JSDOM | null = null

afterEach(() => {
  dom?.window.close()
  dom = null
})

function rect(left: number, top: number, width: number, height: number): DOMRect {
  const box = {
    x: left,
    y: top,
    top,
    left,
    right: left + width,
    bottom: top + height,
    width,
    height,
  }
  return { ...box, toJSON: () => box } as DOMRect
}

function openPage(html: string) {
  dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true })
  const { window } = dom
  const page = window.document
  Object.defineProperty(window, 'innerWidth', { value: W, configurable: true })
  Object.defineProperty(window, 'innerHeight', { value: H, configurable: true })
  Object.defineProperty(page, 'elementFromPoint', { value: () => null, configurable: true })
  Object.defineProperty(page, 'hasFocus', { value: () => true, configurable: true })
  for (const slide of Array.from(page.querySelectorAll('.slide'))) {
    Object.defineProperty(slide, 'offsetWidth', { value: W, configurable: true })
    Object.defineProperty(slide, 'offsetHeight', { value: H, configurable: true })
    ;(slide as HTMLElement).getBoundingClientRect = () => rect(0, 0, W, H)
  }
  window.Element.prototype.scrollIntoView = () => {}
  const scrolled: Array<[number, number]> = []
  window.scrollBy = ((x: number, y: number) => {
    scrolled.push([x, y])
  }) as typeof window.scrollBy
  const messages: Array<Record<string, unknown>> = []
  window.addEventListener('message', (e) => {
    if (e.data && typeof e.data.type === 'string') messages.push(e.data)
  })
  // frame posts go out to the parent (the same window here): deliver them on the spot
  window.postMessage = ((data: unknown) => {
    window.dispatchEvent(new window.MessageEvent('message', { data }))
  }) as typeof window.postMessage
  const script = page.createElement('script')
  script.textContent = inspectorSource
  page.body.appendChild(script)
  const send = (data: unknown) => window.dispatchEvent(new window.MessageEvent('message', { data }))
  const para = page.getElementById('para') as HTMLElement
  const field = page.getElementById('field') as HTMLInputElement
  const key = (
    type: 'keydown' | 'keyup',
    k: string,
    init: KeyboardEventInit = {},
    target: EventTarget = page.body,
  ) => {
    const event = new window.KeyboardEvent(type, {
      key: k,
      code: k === ' ' ? 'Space' : k,
      bubbles: true,
      cancelable: true,
      ...init,
    })
    target.dispatchEvent(event)
    return event
  }
  const mouse = (target: EventTarget, type: string, init: MouseEventInit = {}) => {
    const event = new window.MouseEvent(type, {
      button: 0,
      buttons: 1,
      screenX: 100,
      screenY: 200,
      clientX: 10,
      clientY: 20,
      bubbles: true,
      cancelable: true,
      ...init,
    })
    target.dispatchEvent(event)
    return event
  }
  const click = (target: EventTarget) => {
    const event = new window.MouseEvent('click', { button: 0, bubbles: true, cancelable: true })
    target.dispatchEvent(event)
    return event
  }
  const pans = () =>
    messages.filter((m) => m.type === 'gx:pan').map((m) => ({ phase: m.phase, dx: m.dx, dy: m.dy }))
  const clear = () => {
    messages.length = 0
  }
  const panAttr = () => page.documentElement.hasAttribute('data-gx-inspector-pan')
  const panningAttr = () => page.documentElement.hasAttribute('data-gx-inspector-panning')
  const pageKeys = () => (window as unknown as { pageKeys: string[] }).pageKeys
  return {
    window,
    page,
    para,
    field,
    send,
    key,
    mouse,
    click,
    scrolled,
    messages,
    pans,
    clear,
    panAttr,
    panningAttr,
    pageKeys,
  }
}

describe('space and middle-button pan', () => {
  it('arms on Space and pans with the left button in screen px', () => {
    const { para, window, send, key, mouse, click, messages, pans, clear, panAttr, panningAttr } =
      openPage(DECK_PAGE)
    send({ type: 'gx:select', sid: 5 })
    clear()
    const clicks: string[] = []
    para.addEventListener('click', () => clicks.push('para'))
    const down = key('keydown', ' ')
    expect(down.defaultPrevented).toBe(true)
    expect(panAttr()).toBe(true)
    expect(panningAttr()).toBe(false)

    mouse(para, 'mousedown', { screenX: 100, screenY: 200, clientX: 10, clientY: 20 })
    expect(panningAttr()).toBe(true)
    // screen travel differs from client travel: the screen delta is what goes out
    mouse(para, 'mousemove', { screenX: 130, screenY: 180, clientX: 999, clientY: 999 })
    mouse(para, 'mouseup', { button: 0, buttons: 0, screenX: 130, screenY: 180 })
    expect(pans()).toEqual([
      { phase: 'start', dx: 0, dy: 0 },
      { phase: 'move', dx: 30, dy: -20 },
      { phase: 'end', dx: 0, dy: 0 },
    ])
    expect(panningAttr()).toBe(false)
    // Space is still down: the grab cursor stays until it comes up
    expect(panAttr()).toBe(true)
    // the click that follows the gesture is swallowed, and nothing was dragged or selected
    click(para)
    expect(clicks).toEqual([])
    expect(messages.filter((m) => m.type === 'gx:drag')).toEqual([])
    expect(messages.filter((m) => m.type === 'gx:select')).toEqual([])
    // the next click selects again as usual
    click(para)
    expect(messages.filter((m) => m.type === 'gx:select')).toHaveLength(1)
    expect(clicks).toEqual([])
    const up = key('keyup', ' ')
    expect(up.defaultPrevented).toBe(true)
    expect(panAttr()).toBe(false)
    expect(window.document.querySelectorAll('[data-gx-inspector-band]')).toHaveLength(0)
  })

  it('ends the pan when the button is released outside the frame', () => {
    const { para, key, mouse, pans, clear, panAttr, panningAttr } = openPage(DECK_PAGE)
    key('keydown', ' ')
    clear()
    mouse(para, 'mousedown', { screenX: 100, screenY: 100 })
    mouse(para, 'mousemove', { screenX: 120, screenY: 90, buttons: 0 })
    expect(pans()).toEqual([
      { phase: 'start', dx: 0, dy: 0 },
      { phase: 'end', dx: 0, dy: 0 },
    ])
    expect(panningAttr()).toBe(false)
    expect(panAttr()).toBe(true)
    key('keyup', ' ')
    expect(panAttr()).toBe(false)
  })

  it('ignores key repeat and cleans up on mouseleave and blur', () => {
    const { page, para, window, key, mouse, pans, clear, panAttr, panningAttr } =
      openPage(DECK_PAGE)
    const repeat = key('keydown', ' ', { repeat: true })
    expect(repeat.defaultPrevented).toBe(true)
    expect(panAttr()).toBe(false)
    key('keydown', ' ')
    expect(panAttr()).toBe(true)
    // a repeat while Space is held changes nothing
    key('keydown', ' ', { repeat: true })
    expect(panAttr()).toBe(true)
    mouse(para, 'mousedown')
    expect(panningAttr()).toBe(true)
    page.documentElement.dispatchEvent(
      new window.MouseEvent('mouseleave', { bubbles: false, cancelable: true }),
    )
    expect(panningAttr()).toBe(false)
    expect(panAttr()).toBe(false)
    expect(pans()).toEqual([
      { phase: 'start', dx: 0, dy: 0 },
      { phase: 'end', dx: 0, dy: 0 },
    ])

    clear()
    key('keydown', ' ')
    mouse(para, 'mousedown')
    expect(panningAttr()).toBe(true)
    window.dispatchEvent(new window.Event('blur'))
    expect(panningAttr()).toBe(false)
    expect(panAttr()).toBe(false)
    expect(pans()).toEqual([
      { phase: 'start', dx: 0, dy: 0 },
      { phase: 'end', dx: 0, dy: 0 },
    ])
    // the keyup of the Space that blur released is harmless
    key('keyup', ' ')
    expect(pans()).toHaveLength(2)
  })

  it('takes a middle-button drag on a deck only, and ends it on a lost button', () => {
    const deck = openPage(DECK_PAGE)
    const field = deck.field
    // a press in a page field belongs to the field
    const inField = deck.mouse(field, 'mousedown', { button: 1, buttons: 4 })
    expect(inField.defaultPrevented).toBe(false)
    expect(deck.pans()).toEqual([])
    deck.mouse(deck.para, 'mousedown', { button: 1, buttons: 4, screenX: 50, screenY: 60 })
    deck.mouse(deck.para, 'mousemove', {
      button: 1,
      buttons: 4,
      screenX: 70,
      screenY: 45,
    })
    deck.mouse(deck.para, 'mousemove', { button: 1, buttons: 0, screenX: 90, screenY: 45 })
    expect(deck.pans()).toEqual([
      { phase: 'start', dx: 0, dy: 0 },
      { phase: 'move', dx: 20, dy: -15 },
      { phase: 'end', dx: 0, dy: 0 },
    ])
    expect(deck.panningAttr()).toBe(false)
    // middle button on the deck needs no Space and leaves no grab cursor behind
    deck.clear()
    deck.mouse(deck.para, 'mousedown', { button: 1, buttons: 4 })
    deck.mouse(deck.para, 'mouseup', { button: 1, buttons: 0 })
    expect(deck.pans()).toEqual([
      { phase: 'start', dx: 0, dy: 0 },
      { phase: 'end', dx: 0, dy: 0 },
    ])
    expect(deck.panAttr()).toBe(false)
    dom?.window.close()
    dom = null

    const plain = openPage(PLAIN_PAGE)
    const middle = plain.mouse(plain.para, 'mousedown', { button: 1, buttons: 4 })
    expect(middle.defaultPrevented).toBe(false)
    plain.mouse(plain.para, 'mousemove', { button: 1, buttons: 4, screenX: 120, screenY: 200 })
    plain.mouse(plain.para, 'mouseup', { button: 1, buttons: 0 })
    expect(plain.pans()).toEqual([])
    expect(plain.panningAttr()).toBe(false)
  })

  it('scrolls a page that is not a deck, by the travel and on a Space tap', () => {
    const { para, key, mouse, click, scrolled, pans, panAttr, panningAttr, pageKeys } =
      openPage(PLAIN_PAGE)
    const down = key('keydown', ' ')
    expect(down.defaultPrevented).toBe(true)
    // a non-deck page keeps the key: its own Space handler still sees it
    expect(pageKeys()).toContain('keydown: ')
    expect(panAttr()).toBe(true)
    mouse(para, 'mousedown', { screenX: 100, screenY: 100, clientX: 40, clientY: 40 })
    mouse(para, 'mousemove', { screenX: 110, screenY: 95, clientX: 50, clientY: 35 })
    expect(scrolled).toEqual([[-10, 5]])
    expect(pans()).toEqual([
      { phase: 'start', dx: 0, dy: 0 },
      { phase: 'move', dx: 10, dy: -5 },
    ])
    mouse(para, 'mouseup', { button: 0, buttons: 0 })
    expect(panningAttr()).toBe(false)
    expect(click(para).defaultPrevented).toBe(true)
    const up = key('keyup', ' ')
    expect(up.defaultPrevented).toBe(true)
    expect(panAttr()).toBe(false)
    // the keyup is stopped from paging the browser down, but the page's listener still sees it
    expect(pageKeys()).toContain('keyup: ')
    // a dragged pan does not also page down on release
    expect(scrolled).toEqual([[-10, 5]])

    // a bare Space tap scrolls the page down a screen like a browser does
    scrolled.length = 0
    key('keydown', ' ')
    key('keyup', ' ')
    expect(scrolled).toEqual([[0, Math.round(H * 0.9)]])
  })

  it('pages a non-deck page up on Shift+Space without arming the pan', () => {
    const { key, scrolled, panAttr, pageKeys } = openPage(PLAIN_PAGE)
    const down = key('keydown', ' ', { shiftKey: true })
    expect(down.defaultPrevented).toBe(true)
    expect(panAttr()).toBe(false)
    expect(scrolled).toEqual([[0, -Math.round(H * 0.9)]])
    // a held key does not page twice, and releasing it does not page down
    const repeat = key('keydown', ' ', { shiftKey: true, repeat: true })
    expect(repeat.defaultPrevented).toBe(true)
    const up = key('keyup', ' ', { shiftKey: true })
    expect(up.defaultPrevented).toBe(true)
    expect(scrolled).toEqual([[0, -Math.round(H * 0.9)]])
    // the page's own key listeners still saw the key
    expect(pageKeys()).toContain('keydown: ')
    expect(pageKeys()).toContain('keyup: ')
  })

  it('does not pan while a text edit is open or the press is in a page field', () => {
    const { para, field, send, key, mouse, pans, clear, panAttr } = openPage(DECK_PAGE)
    key('keydown', ' ')
    expect(panAttr()).toBe(true)
    const inField = mouse(field, 'mousedown', { button: 0, buttons: 1 })
    expect(inField.defaultPrevented).toBe(false)
    expect(pans()).toEqual([])
    key('keyup', ' ')

    send({ type: 'gx:beginTextEdit', sid: 5 })
    expect(para.getAttribute('contenteditable')).toBe('true')
    clear()
    const space = key('keydown', ' ', {}, para)
    // the open edit stops the key before the frame's own Space handling
    expect(space.defaultPrevented).toBe(false)
    expect(panAttr()).toBe(false)
    mouse(para, 'mousedown', { button: 0, buttons: 1 })
    mouse(para, 'mousemove', { button: 0, buttons: 1, screenX: 120, screenY: 220 })
    mouse(para, 'mouseup', { button: 0, buttons: 0 })
    expect(pans()).toEqual([])
    // middle button in an open edit does not pan either
    mouse(para, 'mousedown', { button: 1, buttons: 4 })
    expect(pans()).toEqual([])
  })
})
