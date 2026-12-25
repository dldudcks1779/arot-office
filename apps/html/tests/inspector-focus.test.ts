import { JSDOM } from 'jsdom'
import { afterEach, describe, expect, it } from 'vitest'
import rawInspector from '../src/renderer/preview/inspector.js?raw'

const inspectorSource = rawInspector.replace('__GX_VERSION__', '1')

const PAGE = `<!doctype html><html><body>
  <p id="para" data-gx-sid="1">Hello</p>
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
  let focused = false
  Object.defineProperty(page, 'hasFocus', { value: () => focused, configurable: true })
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
  const para = () => page.getElementById('para') as HTMLElement
  const focus = () => {
    focused = true
    window.dispatchEvent(new window.Event('focus'))
  }
  const waitFor = async (test: () => boolean, ms = 1000) => {
    for (let i = 0; i < ms / 10; i++) {
      if (test()) return
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    throw new Error('condition was not met in time')
  }
  const edits = () =>
    messages.filter((m) =>
      ['gx:textEditCommit', 'gx:textEditCancel', 'gx:htmlEditCommit'].includes(m.type as string),
    )
  return { window, page, send, para, focus, waitFor, edits }
}

describe('beginTextEdit waits for the frame to regain focus after a reload', () => {
  it('waits for window focus, then opens the edit on the next tick', async () => {
    const { window, send, para, focus, waitFor, edits } = openPage()
    send({ type: 'gx:beginTextEdit', sid: 1 })
    // focus has not returned to the frame yet: nothing is editable and the host's blur is harmless
    expect(para().getAttribute('contenteditable')).toBeNull()
    window.dispatchEvent(new window.Event('blur'))
    para().dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }))
    expect(para().getAttribute('contenteditable')).toBeNull()
    expect(edits()).toEqual([])

    focus()
    // even on focus the edit starts one tick later, after the focusout already passed
    expect(para().getAttribute('contenteditable')).toBeNull()
    await waitFor(() => para().getAttribute('contenteditable') === 'true')
    expect(edits()).toEqual([])
    expect(window.document.activeElement).toBe(para())
  })

  it('starts on its own after 300ms when focus never returns', async () => {
    const { send, para, waitFor } = openPage()
    send({ type: 'gx:beginTextEdit', sid: 1 })
    expect(para().getAttribute('contenteditable')).toBeNull()
    // still waiting before the deadline
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(para().getAttribute('contenteditable')).toBeNull()
    await waitFor(() => para().getAttribute('contenteditable') === 'true', 1000)
    expect(para().getAttribute('contenteditable')).toBe('true')
  })

  it('opens right away when the frame already has focus', () => {
    const { window, page, send, para, focus } = openPage()
    focus()
    send({ type: 'gx:beginTextEdit', sid: 1 })
    expect(para().getAttribute('contenteditable')).toBe('true')
    expect(window.document.activeElement).toBe(para())
    // a late focus event does not open a second edit or disturb the open one
    focus()
    expect(page.querySelectorAll('[contenteditable="true"]')).toHaveLength(1)
  })
})
