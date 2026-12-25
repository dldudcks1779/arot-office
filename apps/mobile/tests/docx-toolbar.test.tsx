import { LANGS } from '@genoffice/i18n'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDocxCompositionGuard } from '../src/renderer/editors/docx/ui/compositionGuard'
import { DocxToolbar } from '../src/renderer/editors/docx/ui'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { docxUiStrings } from '../src/renderer/i18n/docx/ui'
import type { DocxToolbarProps } from '../src/renderer/editors/docx/contract'
import { createDocxFakeHandle } from './helpers/docxFakeHandle'

function composition(target: Element, type: 'compositionstart' | 'compositionend', data = '') {
  target.dispatchEvent(new CompositionEvent(type, { bubbles: true, data }))
}

describe('DOCX composition guard', () => {
  let stage: HTMLElement
  let editor: HTMLElement
  let guard: ReturnType<typeof createDocxCompositionGuard>

  beforeEach(() => {
    vi.useFakeTimers()
    stage = document.createElement('main')
    stage.innerHTML =
      '<article contenteditable><span>text</span></article><div contenteditable="false"></div>'
    editor = stage.querySelector('article')!
    guard = createDocxCompositionGuard(stage)
  })

  afterEach(() => {
    guard.dispose()
    vi.useRealTimers()
  })

  it('runs an action immediately outside a composition', () => {
    const action = vi.fn()
    guard.run(action)
    expect(action).toHaveBeenCalledOnce()
  })

  it('runs queued actions in order after the editor processes the commit', () => {
    const events: string[] = []
    editor.addEventListener('compositionend', () => events.push('commit'))
    composition(editor.querySelector('span')!, 'compositionstart')
    guard.run(() => events.push('bold'))
    vi.advanceTimersByTime(1200)
    expect(events).toEqual([])
    composition(editor, 'compositionend')
    guard.run(() => events.push('italic'))
    expect(events).toEqual(['commit'])
    vi.runAllTimers()
    expect(events).toEqual(['commit', 'bold', 'italic'])
  })

  it('waits for a new composition that starts while the earlier commit settles', () => {
    const action = vi.fn()
    composition(editor, 'compositionstart')
    guard.run(action)
    composition(editor, 'compositionend')
    composition(editor, 'compositionstart')
    vi.runAllTimers()
    expect(action).not.toHaveBeenCalled()
    composition(editor, 'compositionend')
    vi.runAllTimers()
    expect(action).toHaveBeenCalledOnce()
  })

  it('ignores other surfaces and cancels queued actions on focus loss', () => {
    const outside = document.createElement('aside')
    outside.setAttribute('contenteditable', 'true')
    composition(outside, 'compositionstart')
    composition(stage.querySelector('[contenteditable="false"]')!, 'compositionstart')
    const direct = vi.fn()
    guard.run(direct)
    expect(direct).toHaveBeenCalledOnce()

    const queued = vi.fn()
    composition(editor, 'compositionstart')
    guard.run(queued)
    editor.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    composition(editor, 'compositionend')
    vi.runAllTimers()
    expect(queued).not.toHaveBeenCalled()
  })

  it('cancels a scheduled flush when the toolbar is detached', () => {
    const action = vi.fn()
    composition(editor, 'compositionstart')
    guard.run(action)
    composition(editor, 'compositionend')
    guard.dispose()
    vi.runAllTimers()
    expect(action).not.toHaveBeenCalled()
  })
})

it('has the same nonempty DOCX toolbar keys and heading placeholder in every language', () => {
  const keys = Object.keys(docxUiStrings.en).sort()
  expect(Object.keys(docxUiStrings).sort()).toEqual([...LANGS].sort())
  for (const lang of LANGS) {
    expect(Object.keys(docxUiStrings[lang]).sort(), lang).toEqual(keys)
    expect(
      Object.values(docxUiStrings[lang]).every((value) => value.trim()),
      lang,
    ).toBe(true)
    expect(docxUiStrings[lang].docxUiHeadingLevel).toContain('{level}')
  }
})

describe('DOCX toolbar', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  function render(
    fake = createDocxFakeHandle(),
    pickImage: DocxToolbarProps['pickImage'] = async () => null,
  ) {
    act(() =>
      root.render(
        <MobileLocaleProvider lang="en">
          <section className="mobile-editor-stage">
            <div contentEditable suppressContentEditableWarning tabIndex={0}>
              Document text
            </div>
            <DocxToolbar handle={fake.handle} pickImage={pickImage} />
          </section>
        </MobileLocaleProvider>,
      ),
    )
    return host.querySelector<HTMLElement>('[contenteditable="true"]')!
  }

  function button(label: string) {
    const target = [...host.querySelectorAll('button')].find(
      (item) => (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label,
    )
    if (!target) throw new Error(`Missing toolbar button: ${label}`)
    return target
  }

  const click = (label: string) => act(() => button(label).click())
  const sheet = () => host.querySelector('[role="dialog"]')

  it('reflects the initial selection and updates pressed, disabled, and contextual controls', () => {
    const fake = createDocxFakeHandle({ bold: true, canUndo: true })
    render(fake)
    expect(host.querySelector('[role="toolbar"]')?.getAttribute('aria-label')).toBe('Editing tools')
    expect(button('Bold').getAttribute('aria-pressed')).toBe('true')
    // undo and redo live in the app bar (useDocxHistory), not in this bar
    expect(host.querySelector('button[aria-label="Undo"]')).toBeNull()
    expect(host.querySelector('button[aria-label="Table"]')).toBeNull()

    act(() =>
      fake.setSelection({
        bold: false,
        list: 'ordered',
        canUndo: false,
        canRedo: true,
        inTable: true,
      }),
    )
    expect(button('Bold').getAttribute('aria-pressed')).toBe('false')
    expect(button('Numbered list').getAttribute('aria-pressed')).toBe('true')
    expect(button('Table').getAttribute('aria-expanded')).toBe('false')
  })

  it('opens and closes sheets and invokes formatting commands', () => {
    const fake = createDocxFakeHandle({ canUndo: true })
    render(fake)
    click('Bold')
    click('Bulleted list')
    expect(fake.commands.toggleBold).toHaveBeenCalledOnce()
    expect(fake.commands.toggleList).toHaveBeenCalledWith('bullet')

    click('Format')
    expect(button('Format').getAttribute('aria-expanded')).toBe('true')
    expect(sheet()?.getAttribute('aria-label')).toBe('Format')
    // arrow keys of an external keyboard move on without changing the document
    act(
      () =>
        void button('Heading 1').dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
        ),
    )
    expect(fake.commands.setHeading).not.toHaveBeenCalled()
    click('Heading 2')
    click('Center')
    expect(fake.commands.setHeading).toHaveBeenCalledWith(2)
    expect(fake.commands.setAlign).toHaveBeenCalledWith('center')
    act(() => fake.setSelection({ heading: 2, align: 'center' }))
    expect(button('Heading 2').getAttribute('aria-checked')).toBe('true')
    click('Close')
    expect(sheet()).toBeNull()

    click('Insert')
    expect(sheet()?.getAttribute('aria-label')).toBe('Insert')
    click('Insert')
    expect(sheet()).toBeNull()
  })

  it('shows the selected font and refuses a stale font choice after composition', () => {
    vi.useFakeTimers()
    const fake = createDocxFakeHandle({
      fontFamily: 'Fixture Serif',
      fontFamilyState: 'specified',
    })
    const editor = render(fake)
    click('Format')
    click('Font: Fixture Serif')
    expect(button('Font: Fixture Serif').getAttribute('aria-expanded')).toBe('true')

    composition(editor, 'compositionstart')
    click('맑은 고딕')
    expect(fake.commands.setFontFamily).not.toHaveBeenCalled()

    act(() => fake.setSelection({ selectionRevision: 1 }))
    composition(editor, 'compositionend', '한글')
    act(() => vi.runAllTimers())
    expect(fake.commands.setFontFamily).not.toHaveBeenCalled()
    expect(button('Font: Fixture Serif').getAttribute('aria-expanded')).toBe('false')

    click('Font: Fixture Serif')
    click('맑은 고딕')
    expect(fake.commands.setFontFamily).toHaveBeenCalledExactlyOnceWith('맑은 고딕')
  })

  it('passes the chosen table dimensions and closes table tools when the caret leaves the table', () => {
    const fake = createDocxFakeHandle()
    render(fake)
    click('Insert')
    click('More rows')
    click('Fewer columns')
    click('Insert table')
    expect(fake.commands.insertTable).toHaveBeenCalledWith(3, 1)
    expect(sheet()).toBeNull()

    act(() => fake.setSelection({ inTable: true }))
    click('Table')
    expect(sheet()?.getAttribute('aria-label')).toBe('Table')
    click('Insert row above')
    click('Delete column')
    expect(fake.commands.addRow).toHaveBeenCalledWith('before')
    expect(fake.commands.deleteColumn).toHaveBeenCalledOnce()
    act(() => fake.setSelection({ inTable: false }))
    expect(sheet()).toBeNull()
    expect(host.querySelector('button[aria-label="Table"]')).toBeNull()
  })

  it('passes the picked picture through the editor contract', async () => {
    const fake = createDocxFakeHandle()
    const picture = { bytes: new Uint8Array([1, 2]), mime: 'image/png', name: 'image.png' }
    const pickImage = vi.fn(async () => picture)
    render(fake, pickImage)
    click('Insert')
    await act(async () => button('Insert image').click())
    expect(pickImage).toHaveBeenCalledOnce()
    expect(fake.commands.insertImage).toHaveBeenCalledWith(
      picture.bytes,
      picture.mime,
      picture.name,
    )
    expect(sheet()).toBeNull()
  })

  it('cancels pointerdown on toolbar and sheet buttons to preserve editor focus', () => {
    const editor = render()
    act(() => editor.focus())
    expect(document.activeElement).toBe(editor)
    for (const label of ['Bold', 'Format', 'Heading 2', 'Close']) {
      const target = button(label)
      const pointerdown = new Event('pointerdown', { bubbles: true, cancelable: true })
      expect((target.querySelector('svg') ?? target).dispatchEvent(pointerdown), label).toBe(false)
      act(() => target.click())
      expect(document.activeElement, label).toBe(editor)
    }
    expect(sheet()).toBeNull()
  })

  it('defers actual toolbar commands until the Korean composition is committed', () => {
    vi.useFakeTimers()
    const fake = createDocxFakeHandle()
    const editor = render(fake)
    const commits = vi.fn()
    editor.addEventListener('compositionend', commits)
    composition(editor, 'compositionstart')
    click('Bold')
    click('Italic')
    expect(fake.commands.toggleBold).not.toHaveBeenCalled()
    expect(fake.commands.toggleItalic).not.toHaveBeenCalled()

    composition(editor, 'compositionend', '\uD55C\uAE00')
    expect(commits).toHaveBeenCalledOnce()
    expect(fake.commands.toggleBold).not.toHaveBeenCalled()
    act(() => vi.runAllTimers())
    expect(fake.commands.toggleBold).toHaveBeenCalledOnce()
    expect(fake.commands.toggleItalic).toHaveBeenCalledOnce()
    expect(fake.commands.toggleBold.mock.invocationCallOrder[0]).toBeLessThan(
      fake.commands.toggleItalic.mock.invocationCallOrder[0],
    )
  })
})
