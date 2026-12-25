import { JSDOM } from 'jsdom'
import { afterEach, describe, expect, it } from 'vitest'
import rawInspector from '../src/renderer/preview/inspector.js?raw'

const inspectorSource = rawInspector.replace('__GX_VERSION__', '1')

const W = 1000
const H = 600

const PAGE = `<!doctype html><html><body>
  <div id="card" data-gx-sid="1" style="width: 300px; height: 120px">Card</div>
  <div id="tiny" data-gx-sid="2" style="width: 80px; height: 40px">Tiny</div>
  <div id="other" data-gx-sid="3" style="width: 400px; height: 100px">Other</div>
  <div id="row" data-gx-sid="4" style="width: 600px">
    <img id="slide" data-gx-sid="5" style="width: 200px; height: 100px" alt="slide" />
  </div>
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

/** jsdom lays nothing out: give the element its layout box and a rect on the frame */
function lay(el: Element, w: number, h: number, left = 0, top = 0, scale = 1) {
  Object.defineProperty(el, 'offsetWidth', { value: w, configurable: true })
  Object.defineProperty(el, 'offsetHeight', { value: h, configurable: true })
  el.getBoundingClientRect = () => rect(left, top, w * scale, h * scale)
}

function openPage() {
  dom = new JSDOM(PAGE, { runScripts: 'dangerously', pretendToBeVisual: true })
  const { window } = dom
  const page = window.document
  Object.defineProperty(window, 'innerWidth', { value: W, configurable: true })
  Object.defineProperty(window, 'innerHeight', { value: H, configurable: true })
  Object.defineProperty(page, 'elementFromPoint', { value: () => null, configurable: true })
  let dropTargets: Element[] = []
  Object.defineProperty(page, 'elementsFromPoint', {
    value: () => dropTargets,
    configurable: true,
  })
  window.Element.prototype.scrollIntoView = () => {}
  const scrolled: Array<[number, number]> = []
  window.scrollBy = ((x: number, y: number) => {
    scrolled.push([x, y])
  }) as typeof window.scrollBy

  const card = page.getElementById('card') as HTMLElement
  const tiny = page.getElementById('tiny') as HTMLElement
  const other = page.getElementById('other') as HTMLElement
  const row = page.getElementById('row') as HTMLElement
  const slide = page.getElementById('slide') as HTMLElement
  lay(card, 300, 120, 100, 100)
  lay(tiny, 80, 40, 450, 100)
  lay(other, 400, 100, 100, 400)
  lay(row, 600, 100, 0, 0, 0.5)
  Object.defineProperty(row, 'clientWidth', { value: 600, configurable: true })
  lay(slide, 200, 100, 0, 0, 0.5)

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
  const handle = (dir: string) =>
    page.querySelector(`[data-gx-inspector-handle="${dir}"]`) as HTMLElement
  const label = page.querySelector('[data-gx-inspector-label]') as HTMLElement
  const grip = page.querySelector('[data-gx-inspector-grip]') as HTMLElement
  const dropBar = page.querySelector('[data-gx-inspector-drop]') as HTMLElement
  const pin = () => page.querySelector('[data-gx-inspector-pin]') as HTMLElement
  const styleText = () =>
    (page.querySelector('style[data-gx-inspector]') as HTMLStyleElement).textContent ?? ''
  const mouse = (
    target: EventTarget,
    type: string,
    x: number,
    y: number,
    init: MouseEventInit = {},
  ) =>
    target.dispatchEvent(
      new window.MouseEvent(type, {
        button: 0,
        buttons: 1,
        clientX: x,
        clientY: y,
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    )
  return {
    window,
    page,
    card,
    tiny,
    other,
    slide,
    send,
    handle,
    label,
    grip,
    dropBar,
    pin,
    styleText,
    mouse,
    scrolled,
    messages,
    setDropTargets: (list: Element[]) => {
      dropTargets = list
    },
  }
}

const px = (el: HTMLElement, prop: string, window: JSDOM['window']) =>
  parseFloat(window.getComputedStyle(el).getPropertyValue(prop))

describe('editing marks keep their screen size at a 0.3 frame scale', () => {
  it('keeps a handle 9 screen px across, with its border and corner offset', () => {
    const { window, send, handle, styleText } = openPage()
    send({ type: 'gx:chromeScale', scale: 0.3 })
    send({ type: 'gx:select', sid: 1 })
    const se = handle('se')
    expect(px(se, 'width', window) * 0.3).toBeCloseTo(9, 3)
    expect(px(se, 'height', window) * 0.3).toBeCloseTo(9, 3)
    // jsdom does not expand the border shorthand, so read it from the stylesheet
    expect(styleText()).toContain(
      'width: 30px; height: 30px; box-sizing: border-box; border: 5px solid var(--gx-select, #0f7fff);',
    )
    // the card's bottom-right corner is (400, 220): a 30px handle centered on it sits at (385, 205)
    expect(se.style.display).toBe('block')
    expect(se.style.left).toBe('385px')
    expect(se.style.top).toBe('205px')
  })

  it('scales the label, grip, pins, outlines and band border', () => {
    const { send, label, grip, pin, handle, styleText, window } = openPage()
    send({ type: 'gx:chromeScale', scale: 0.3 })
    send({ type: 'gx:select', sid: 1 })
    send({ type: 'gx:mark', marks: [{ sid: 1, label: '1' }] })
    // page content is untouched
    const card = window.document.getElementById('card') as HTMLElement
    expect(card.style.width).toBe('300px')
    expect(card.style.height).toBe('120px')
    // label sits above the box by its own 18px height (60 at 0.3)
    expect(label.style.left).toBe('100px')
    expect(label.style.top).toBe('40px')
    // grip beside the left edge: 15px gap and half of its 22px height
    expect(parseFloat(grip.style.left)).toBeCloseTo(50, 3)
    expect(parseFloat(grip.style.top)).toBeCloseTo(123.3333, 3)
    // pin covers the top-right corner by half its 18px width / height
    const p = pin()
    expect(parseFloat(p.style.left)).toBeCloseTo(370, 3)
    expect(parseFloat(p.style.top)).toBeCloseTo(70, 3)
    expect(handle('nw').style.left).toBe('85px')
    expect(handle('nw').style.top).toBe('85px')
    const css = styleText()
    expect(css).toContain('width: 30px; height: 30px;')
    expect(css).toContain('border: 5px solid var(--gx-select')
    expect(css).toContain('font: 36.6667px/1')
    expect(css).toContain('padding: 6.6667px 20px; border-radius: 10px;')
    expect(css).toContain('outline: 5px dashed')
    expect(css).toContain('outline: 6.6667px solid')
    expect(css).toContain('outline-offset: -3.3333px')
    expect(css).toContain('box-shadow: inset 0 -6.6667px 0')
    expect(css).toContain('min-width: 60px; height: 60px; padding: 0 16.6667px')
    expect(css).toContain('font: 600 36.6667px/60px')
    expect(css).toContain('width: 40px; height: 73.3333px')
    expect(css).toContain('font: 700 33.3333px/73.3333px')
    expect(css).toContain('letter-spacing: -3.3333px')
    expect(css).toContain('border-radius: 6.6667px; box-shadow: 0 0 0 3.3333px #fff;')
    expect(css).toContain('border: 3.3333px solid var(--gx-select')
  })

  it('scales the tiny-side rule that hides mid-edge handles', () => {
    const { window, send, handle } = openPage()
    send({ type: 'gx:chromeScale', scale: 0.3 })
    send({ type: 'gx:select', sid: 2 })
    // 80x40 frame px is only 24x12 screen px: the mid-edge handles would crowd the corners
    expect(handle('n').style.display).toBe('none')
    expect(handle('s').style.display).toBe('none')
    expect(handle('e').style.display).toBe('none')
    expect(handle('w').style.display).toBe('none')
    for (const dir of ['nw', 'ne', 'se', 'sw']) expect(handle(dir).style.display).toBe('block')
    // at scale 1 the same box is 80x40 screen px and keeps every handle
    send({ type: 'gx:chromeScale', scale: 1 })
    for (const dir of ['n', 's', 'e', 'w', 'nw', 'ne', 'se', 'sw'])
      expect(handle(dir).style.display).toBe('block')
    expect(px(handle('nw'), 'width', window)).toBe(9)
    expect(handle('nw').style.left).toBe('445.5px')
  })

  it('starts a drag after 5 screen px and snaps after 8 screen px', () => {
    const { send, card, slide, mouse, messages } = openPage()
    send({ type: 'gx:chromeScale', scale: 0.3 })
    send({ type: 'gx:select', sid: 1 })
    mouse(card, 'mousedown', 120, 110)
    // 12 frame px is 3.6 screen px: below the 5px drag start
    mouse(card, 'mousemove', 132, 110)
    expect(messages.filter((m) => m.type === 'gx:drag' && m.active)).toEqual([])
    // 17 frame px is 5.1 screen px: the drag starts
    mouse(card, 'mousemove', 137, 110)
    expect(messages.some((m) => m.type === 'gx:drag' && m.active === true)).toBe(true)
    mouse(card, 'mouseup', 137, 110, { buttons: 0 })
    messages.length = 0

    send({ type: 'gx:select', sid: 5 })
    mouse(slide, 'mousedown', 100, 50)
    // 26 frame px = 52 layout px at the element's 0.5 scale, within the 8 screen px snap
    mouse(slide, 'mousemove', 126, 50)
    expect(slide.style.marginLeft).toBe('0px')
    expect(slide.style.marginRight).toBe('auto')
    // 30 frame px = 60 layout px, beyond 8 screen px: left alone
    mouse(slide, 'mousemove', 130, 50)
    expect(slide.style.marginLeft).toBe('60px')
    mouse(slide, 'mouseup', 130, 50, { buttons: 0 })
  })

  it('measures the band start, side snap and edge scroll on screen', () => {
    const { page, send, mouse, scrolled } = openPage()
    send({ type: 'gx:chromeScale', scale: 0.3 })
    const bands = () => page.querySelectorAll('[data-gx-inspector-band]')
    mouse(page.body, 'mousedown', 500, 300)
    // 10 frame px is 3 screen px: below the 5 screen px band start
    mouse(page.body, 'mousemove', 510, 300)
    expect(bands()).toHaveLength(0)
    // 17 frame px is 5.1 screen px: the band starts
    mouse(page.body, 'mousemove', 517, 300)
    expect(bands()).toHaveLength(1)
    expect(scrolled).toEqual([])
    // x=100 is 30 screen px from the left: inside the 32 screen px edge zone
    mouse(page.body, 'mousemove', 100, 300)
    expect(scrolled).toHaveLength(1)
    expect(scrolled[0][0]).toBeLessThan(0)
    // x=40 is inside the 16 screen px side snap: the band reaches the page edge
    mouse(page.body, 'mousemove', 40, 300)
    const box = bands()[0] as HTMLElement
    expect(box.style.left).toBe('0px')
    mouse(page.body, 'mouseup', 40, 300, { buttons: 0 })
  })

  it('scales the drop bar', () => {
    const { page, send, card, other, dropBar, mouse, setDropTargets } = openPage()
    send({ type: 'gx:chromeScale', scale: 0.3 })
    send({ type: 'gx:select', sid: 1 })
    setDropTargets([other])
    mouse(card, 'mousedown', 120, 110)
    mouse(page.body, 'mousemove', 120, 200)
    mouse(page.body, 'mousemove', 120, 420)
    expect(dropBar.style.display).toBe('block')
    expect(dropBar.style.left).toBe('100px')
    expect(parseFloat(dropBar.style.top)).toBeCloseTo(395, 3)
    expect(dropBar.style.width).toBe('400px')
    expect(parseFloat(dropBar.style.height)).toBeCloseTo(10, 3)
    mouse(page.body, 'mouseup', 120, 420, { buttons: 0 })
  })

  it('clamps the frame scale to 0.05..8', () => {
    const { window, send, handle } = openPage()
    send({ type: 'gx:select', sid: 1 })
    send({ type: 'gx:chromeScale', scale: 0.01 })
    expect(px(handle('se'), 'width', window)).toBeCloseTo(9 * 20, 3)
    send({ type: 'gx:chromeScale', scale: 100 })
    expect(px(handle('se'), 'width', window)).toBeCloseTo(9 / 8, 3)
    // a bad value changes nothing
    send({ type: 'gx:chromeScale', scale: Number.NaN })
    expect(px(handle('se'), 'width', window)).toBeCloseTo(9 / 8, 3)
  })
})

describe('editing marks at scale 1 keep the existing output', () => {
  it('leaves the stylesheet and positions byte for byte as before', () => {
    const { window, page, send, handle, label, grip, pin, styleText, mouse, scrolled } = openPage()
    const before = styleText()
    expect(before).toContain('border-radius: 2px; transition: none;')
    expect(before).toContain('outline: 1.5px dashed')
    expect(before).toContain('outline: 2px solid')
    expect(before).toContain('outline-offset: -1px;')
    expect(before).toContain('box-shadow: inset 0 -2px 0')
    expect(before).toContain('font: 11px/1')
    expect(before).toContain('padding: 2px 6px; border-radius: 3px;')
    expect(before).toContain('min-width: 18px; height: 18px; padding: 0 5px')
    expect(before).toContain('font: 600 11px/18px')
    expect(before).toContain('width: 9px; height: 9px;')
    expect(before).toContain('border: 1.5px solid')
    expect(before).toContain('width: 12px; height: 22px;')
    expect(before).toContain('font: 700 10px/22px')
    expect(before).toContain('letter-spacing: -1px;')
    expect(before).toContain('box-shadow: 0 0 0 1px #fff;')
    expect(before).toContain('border: 1px solid var(--gx-select')

    send({ type: 'gx:select', sid: 1 })
    send({ type: 'gx:mark', marks: [{ sid: 1, label: '1' }] })
    expect(handle('nw').style.left).toBe('95.5px')
    expect(handle('nw').style.top).toBe('95.5px')
    expect(label.style.top).toBe('82px')
    expect(grip.style.left).toBe('85px')
    expect(grip.style.top).toBe('149px')
    expect(pin().style.left).toBe('391px')
    expect(pin().style.top).toBe('91px')

    send({ type: 'gx:chromeScale', scale: 1 })
    expect(styleText()).toBe(before)
    send({ type: 'gx:chromeScale', scale: 0.3 })
    expect(styleText()).not.toBe(before)
    send({ type: 'gx:chromeScale', scale: 1 })
    expect(styleText()).toBe(before)
    expect(px(handle('nw'), 'width', window)).toBe(9)
    expect(handle('nw').style.left).toBe('95.5px')
    expect(label.style.top).toBe('82px')
    expect(grip.style.left).toBe('85px')
    expect(pin().style.left).toBe('391px')

    // at scale 1 the band starts after 5 px, snaps after 16 px and scrolls near 32 px
    const bands = () => page.querySelectorAll('[data-gx-inspector-band]')
    mouse(page.body, 'mousedown', 500, 300)
    mouse(page.body, 'mousemove', 504, 300)
    expect(bands()).toHaveLength(0)
    mouse(page.body, 'mousemove', 505, 300)
    expect(bands()).toHaveLength(1)
    mouse(page.body, 'mousemove', 100, 300)
    expect(scrolled).toEqual([])
    mouse(page.body, 'mousemove', 40, 300)
    expect((bands()[0] as HTMLElement).style.left).toBe('40px')
    mouse(page.body, 'mouseup', 40, 300, { buttons: 0 })
  })
})
