import { JSDOM } from 'jsdom'
import { afterEach, describe, expect, it } from 'vitest'
import rawInspector from '../src/renderer/preview/inspector.js?raw'

const inspectorSource = rawInspector.replace('__GX_VERSION__', '1')

const PAGE = `<!doctype html><html><body>
  <p id="plain" data-gx-sid="1">Hello</p>
  <pre id="pre" data-gx-sid="2" style="white-space: pre-wrap">ab</pre>
  <li id="item" data-gx-sid="4">Item<ul><li>sub</li></ul></li>
  <p id="rich" data-gx-sid="5">a<br></p>
  <p id="mixed" data-gx-sid="6">Hi <strong>there</strong></p>
</body></html>`

let dom: JSDOM | null = null

afterEach(() => {
  dom?.window.close()
  dom = null
})

function openPage() {
  dom = new JSDOM(PAGE, { runScripts: 'dangerously', pretendToBeVisual: true })
  const { window } = dom
  const page = window.document
  Object.defineProperty(page, 'elementFromPoint', { value: () => null, configurable: true })
  Object.defineProperty(page, 'hasFocus', { value: () => true, configurable: true })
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
  const bySid = (sid: number) => page.querySelector(`[data-gx-sid="${sid}"]`) as HTMLElement
  const begin = (sid: number) => {
    send({ type: 'gx:beginTextEdit', sid })
    return bySid(sid)
  }
  /** put the caret at offset `at` of the element's first direct text node */
  const caret = (el: HTMLElement, at: number) => {
    const node = Array.from(el.childNodes).find((n) => n.nodeType === 3)!
    const range = page.createRange()
    range.setStart(node, at)
    range.collapse(true)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)
  }
  const caretIn = (el: HTMLElement) => {
    const range = page.createRange()
    range.selectNodeContents(el)
    range.collapse(false)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)
  }
  const beforeinput = (el: HTMLElement, inputType: string) => {
    const event = new window.InputEvent('beforeinput', {
      inputType,
      bubbles: true,
      cancelable: true,
    })
    el.dispatchEvent(event)
    return event
  }
  const keydown = (el: EventTarget, key: string, init: KeyboardEventInit = {}) =>
    el.dispatchEvent(
      new window.KeyboardEvent('keydown', {
        key,
        code: key,
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    )
  const escape = (el: EventTarget) => keydown(el, 'Escape')
  const ofType = (type: string) => messages.filter((m) => m.type === type)
  return {
    window,
    page,
    send,
    bySid,
    begin,
    caret,
    caretIn,
    beforeinput,
    keydown,
    escape,
    messages,
    ofType,
  }
}

describe('line breaks in an inline text edit', () => {
  it('turns Enter in a text run into a real break, committed as rich text', () => {
    const { begin, caret, beforeinput, escape, bySid, ofType } = openPage()
    const p = begin(1)
    caret(p, 5)
    beforeinput(p, 'insertParagraph')
    expect(p.querySelectorAll('br')).toHaveLength(2)
    escape(p)
    expect(p.getAttribute('contenteditable')).toBeNull()
    expect(bySid(1)).toBe(p)
    expect(ofType('gx:htmlEditCommit')).toEqual([
      { type: 'gx:htmlEditCommit', sid: 1, html: 'Hello<br>', version: 1 },
    ])
    expect(ofType('gx:textEditCommit')).toEqual([])
  })

  it('does the same for Shift+Enter (insertLineBreak)', () => {
    const { begin, caret, beforeinput, escape, ofType } = openPage()
    const p = begin(1)
    caret(p, 2)
    beforeinput(p, 'insertLineBreak')
    escape(p)
    const commits = ofType('gx:htmlEditCommit')
    expect(commits).toHaveLength(1)
    expect((commits[0] as { html: string }).html).toBe('He<br>llo')
  })

  it('keeps the newline where white-space preserves it', () => {
    const { begin, caret, beforeinput, escape, ofType } = openPage()
    const pre = begin(2)
    caret(pre, 2)
    const event = beforeinput(pre, 'insertLineBreak')
    expect(event.defaultPrevented).toBe(true)
    expect(pre.querySelector('br')).toBeNull()
    escape(pre)
    expect(ofType('gx:htmlEditCommit')).toEqual([])
    expect(ofType('gx:textEditCommit')).toEqual([
      {
        type: 'gx:textEditCommit',
        sid: 2,
        textNodeIndex: 0,
        newText: 'ab\n',
        version: 1,
      },
    ])
  })

  it('keeps a space next to block children instead of adding a break', () => {
    const { begin, caret, beforeinput, escape, ofType } = openPage()
    const item = begin(4)
    caret(item, 4)
    beforeinput(item, 'insertParagraph')
    expect(item.querySelector('br')).toBeNull()
    escape(item)
    expect(ofType('gx:htmlEditCommit')).toEqual([])
    expect(ofType('gx:textEditCommit')).toEqual([
      {
        type: 'gx:textEditCommit',
        sid: 4,
        textNodeIndex: 0,
        newText: 'Item ',
        version: 1,
      },
    ])
    // the nested list stays put
    expect(item.querySelector('ul li')?.textContent).toBe('sub')
  })

  it('does not commit the browser caret filler after a trailing break', () => {
    const { begin, caretIn, beforeinput, escape, ofType } = openPage()
    const rich = begin(5)
    caretIn(rich)
    beforeinput(rich, 'insertParagraph')
    // the source run ended in <br>: the new break and the caret filler join it
    expect(rich.innerHTML).toBe('a<br><br><br>')
    escape(rich)
    expect(ofType('gx:htmlEditCommit')).toEqual([
      { type: 'gx:htmlEditCommit', sid: 5, html: 'a<br><br>', version: 1 },
    ])
  })

  it('still commits typed text on Escape', () => {
    const { begin, escape, bySid, ofType } = openPage()
    const p = begin(1)
    p.firstChild!.textContent = 'Hello!'
    escape(p)
    expect(ofType('gx:textEditCommit')).toEqual([
      {
        type: 'gx:textEditCommit',
        sid: 1,
        textNodeIndex: 0,
        newText: 'Hello!',
        version: 1,
      },
    ])
    expect(bySid(1).querySelector('[contenteditable]')).toBeNull()
  })

  it('leaves rich text with inline children editable as one html run', () => {
    const { begin, caretIn, beforeinput, escape, ofType } = openPage()
    const mixed = begin(6)
    caretIn(mixed)
    beforeinput(mixed, 'insertParagraph')
    expect(mixed.querySelectorAll('br')).toHaveLength(2)
    escape(mixed)
    expect(ofType('gx:htmlEditCommit')).toEqual([
      {
        type: 'gx:htmlEditCommit',
        sid: 6,
        html: 'Hi <strong>there</strong><br>',
        version: 1,
      },
    ])
  })
})

describe('line breaks during IME composition', () => {
  it('does not break the line on the Enter that ends a composition', () => {
    const { window, begin, caret, beforeinput, keydown, escape, ofType } = openPage()
    const p = begin(1)
    caret(p, 5)
    p.dispatchEvent(new window.Event('compositionstart', { bubbles: true }))
    keydown(p, 'Enter', { keyCode: 229, isComposing: true })
    const event = beforeinput(p, 'insertParagraph')
    expect(event.defaultPrevented).toBe(true)
    expect(p.querySelector('br')).toBeNull()
    p.dispatchEvent(new window.Event('compositionend', { bubbles: true }))
    escape(p)
    expect(ofType('gx:htmlEditCommit')).toEqual([])
    expect(ofType('gx:textEditCancel')).toHaveLength(1)
  })

  it('breaks the line on the next Enter once the composition ended', () => {
    const { window, begin, caret, beforeinput, keydown, escape, ofType } = openPage()
    const p = begin(1)
    caret(p, 5)
    p.dispatchEvent(new window.Event('compositionstart', { bubbles: true }))
    keydown(p, 'Enter', { keyCode: 229, isComposing: true })
    beforeinput(p, 'insertParagraph')
    p.dispatchEvent(new window.Event('compositionend', { bubbles: true }))
    beforeinput(p, 'insertParagraph')
    expect(p.querySelectorAll('br')).toHaveLength(2)
    escape(p)
    expect(ofType('gx:htmlEditCommit')).toEqual([
      { type: 'gx:htmlEditCommit', sid: 1, html: 'Hello<br>', version: 1 },
    ])
  })
})
