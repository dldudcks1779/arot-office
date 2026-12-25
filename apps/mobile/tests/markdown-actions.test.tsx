import { act, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  MarkdownMobileEditor,
  type MarkdownMobileEditorHandle,
} from '../src/renderer/editors/MarkdownMobileEditor'

const containers: HTMLElement[] = []
afterEach(() => {
  vi.useRealTimers()
  while (containers.length > 0) containers.pop()?.remove()
})

function mount(initial: string, startMode: 'view' | 'edit' = 'edit') {
  let value = initial
  let mode = startMode
  const ref = createRef<MarkdownMobileEditorHandle>()
  const el = document.createElement('div')
  document.body.appendChild(el)
  containers.push(el)
  const root = createRoot(el)
  const renderNow = () =>
    act(() =>
      root.render(
        <MarkdownMobileEditor
          ref={ref}
          value={value}
          mode={mode}
          onChange={(next) => {
            value = next
            renderNow()
          }}
        />,
      ),
    )
  renderNow()
  const textarea = el.querySelector('textarea') as HTMLTextAreaElement
  return {
    ref,
    textarea,
    edit() {
      mode = 'edit'
      renderNow()
      return el.querySelector('textarea')
    },
    get value() {
      return value
    },
  }
}

describe('marking a place without the focus', () => {
  const rects = () =>
    vi
      .spyOn(Range.prototype, 'getClientRects')
      .mockReturnValue([new DOMRect(20, 30, 45, 18)] as unknown as DOMRectList)
  const marks = (ed: ReturnType<typeof mount>) =>
    ed.textarea.parentElement?.querySelectorAll('[data-testid="markdown-marks"] > span').length

  if (typeof Range.prototype.getClientRects !== 'function') {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  }
  afterEach(() => vi.restoreAllMocks())

  it('draws the place and leaves the focus and the selection alone', () => {
    rects()
    const ed = mount('장소: 대강당')
    act(() => ed.textarea.blur())
    ed.textarea.setSelectionRange(0, 0)
    act(() => ed.ref.current?.markRange(4, 7))
    expect(marks(ed)).toBe(1)
    expect(document.activeElement).not.toBe(ed.textarea)
    expect(ed.ref.current?.getSelection()).toEqual({ start: 0, end: 0 })
    act(() => ed.ref.current?.clearMark())
    expect(marks(ed)).toBe(0)
  })

  it('takes the mark off when the text changes or the person goes into it', () => {
    rects()
    const ed = mount('장소: 대강당')
    act(() => ed.textarea.blur())
    act(() => ed.ref.current?.markRange(4, 7))
    act(() => ed.ref.current?.setMarkdown('장소: 소강당'))
    expect(marks(ed)).toBe(0)
    act(() => ed.ref.current?.markRange(4, 7))
    expect(marks(ed)).toBe(1)
    act(() => ed.textarea.focus())
    expect(marks(ed)).toBe(0)
  })
})

describe('entering edit mode', () => {
  it('puts the caret in the text', () => {
    const ed = mount('본문')
    expect(document.activeElement).toBe(ed.textarea)
  })

  it('leaves the caret where it is when the AI switched to editing', () => {
    const composer = document.createElement('input')
    document.body.appendChild(composer)
    containers.push(composer)
    const ed = mount('본문', 'view')
    composer.focus()
    act(() => ed.ref.current?.keepFocusOnEdit())
    expect(ed.edit()).not.toBeNull()
    expect(document.activeElement).toBe(composer)
  })
})

describe('markdown format actions', () => {
  it('replaces a line marker instead of stacking, and the same marker toggles off', () => {
    const ed = mount('first\nsecond line')
    ed.textarea.setSelectionRange(8, 8)
    act(() => ed.ref.current?.runAction('heading'))
    expect(ed.value).toBe('first\n# second line')
    ed.textarea.setSelectionRange(10, 10)
    act(() => ed.ref.current?.runAction('heading2'))
    expect(ed.value).toBe('first\n## second line')
    ed.textarea.setSelectionRange(10, 10)
    act(() => ed.ref.current?.runAction('taskList'))
    expect(ed.value).toBe('first\n- [ ] second line')
    ed.textarea.setSelectionRange(12, 12)
    act(() => ed.ref.current?.runAction('taskList'))
    expect(ed.value).toBe('first\nsecond line')
  })

  it('holds a format command while Hangul is being composed', () => {
    vi.useFakeTimers()
    const ed = mount('가나')
    ed.textarea.setSelectionRange(0, 2)
    act(() => {
      ed.textarea.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    })
    act(() => ed.ref.current?.runAction('bold'))
    expect(ed.value).toBe('가나')
    act(() => {
      ed.textarea.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    })
    act(() => vi.runAllTimers())
    expect(ed.value).toBe('**가나**')
  })

  it('keeps typed characters when selectionchange fires before React onChange or during IME', () => {
    let value = ''
    let selection = { start: 0, end: 0 }
    const el = document.createElement('div')
    document.body.appendChild(el)
    containers.push(el)
    const root = createRoot(el)
    const renderNow = () =>
      act(() =>
        root.render(
          <MarkdownMobileEditor
            value={value}
            mode="edit"
            editorLabel="마크다운 문서 편집기"
            onChange={(next) => {
              value = next
              renderNow()
            }}
            onSelectionChange={(start, end) => {
              // Simulate a parent state update re-rendering the controlled textarea.
              selection = { start, end }
              renderNow()
            }}
          />,
        ),
      )
    renderNow()
    const textarea = el.querySelector('textarea') as HTMLTextAreaElement
    expect(textarea.getAttribute('data-testid')).toBe('markdown-editor-textarea')
    expect(textarea.getAttribute('aria-label')).toBe('마크다운 문서 편집기')

    // Simulate Android WebView / Gboard IME updating DOM value and firing selectionchange
    // + native input before React's root-level onChange commits the new value.
    act(() => {
      textarea.focus()
      textarea.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
      setter?.call(textarea, 'markdownq')
      textarea.setSelectionRange(9, 9)
      document.dispatchEvent(new Event('selectionchange'))
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
      textarea.dispatchEvent(
        new CompositionEvent('compositionend', { bubbles: true, data: 'markdownq' }),
      )
    })

    expect(value).toBe('markdownq')
    expect(textarea.value).toBe('markdownq')
    expect(selection).toEqual({ start: 9, end: 9 })
  })
})

describe('markdown view of an empty file (phone check 12-04)', () => {
  function view(text: string) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    containers.push(el)
    act(() =>
      createRoot(el).render(
        <MarkdownMobileEditor
          value={text}
          mode="view"
          onChange={() => {}}
          imageInputLabel="그림 넣기"
          emptyText="빈 문서입니다."
        />,
      ),
    )
    return el
  }

  it('says the file is empty instead of leaving a bare page', () => {
    const el = view(' \n\n')
    expect(el.querySelector('[data-testid="markdown-empty"]')?.textContent).toBe('빈 문서입니다.')
  })

  it('shows the text, not the empty line, when there is text', () => {
    const el = view('# 제목')
    expect(el.querySelector('[data-testid="markdown-empty"]')).toBeNull()
  })

  it('names the hidden picture field in the screen language', () => {
    const el = view('')
    expect(el.querySelector('input[type="file"]')?.getAttribute('aria-label')).toBe('그림 넣기')
  })
})
