// Word editing bar and sheets on the shared design system parts (BASE2-07).
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DocxToolbar } from '../src/renderer/editors/docx/ui'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import type { DocxToolbarProps } from '../src/renderer/editors/docx/contract'
import { createDocxFakeHandle } from './helpers/docxFakeHandle'

describe('Word editing bar on the shared parts', () => {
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
    document.documentElement.style.removeProperty('--m-kb')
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
    const editor = host.querySelector<HTMLElement>('[contenteditable="true"]')!
    // jsdom does not derive isContentEditable from the attribute
    Object.defineProperty(editor, 'isContentEditable', { value: true })
    return editor
  }

  const bar = () => host.querySelector<HTMLElement>('[role="toolbar"]')!
  const sheet = () => host.querySelector<HTMLElement>('[role="dialog"]')
  const named = (scope: ParentNode, label: string) =>
    [...scope.querySelectorAll('button')].find(
      (item) => (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label,
    )
  function button(label: string, scope: ParentNode = host) {
    const target = named(scope, label)
    if (!target) throw new Error(`Missing button: ${label}`)
    return target
  }
  const click = (label: string, scope: ParentNode = host) => act(() => button(label, scope).click())
  const compose = (target: Element, type: 'compositionstart' | 'compositionend') =>
    act(() => {
      target.dispatchEvent(new CompositionEvent(type, { bubbles: true, data: '한' }))
    })

  it('draws the shared bar: toggles are pressed, openers are expanded, actions are neither', () => {
    render(createDocxFakeHandle({ bold: true, inTable: true, canUndo: true }))
    expect(bar().classList.contains('ds-edit-bar')).toBe(true)
    expect(
      [...bar().querySelectorAll('button')].map(
        (b) => b.getAttribute('aria-label') ?? b.textContent,
      ),
    ).toEqual([
      'Bold',
      'Italic',
      'Underline',
      'Bulleted list',
      'Numbered list',
      'Table',
      'Insert',
      'Format',
    ])
    for (const label of ['Bold', 'Italic', 'Underline', 'Bulleted list', 'Numbered list']) {
      const pressed = label === 'Bold' ? 'true' : 'false'
      expect(button(label, bar()).getAttribute('aria-pressed'), label).toBe(pressed)
      expect(button(label, bar()).hasAttribute('aria-expanded'), label).toBe(false)
    }
    for (const label of ['Table', 'Insert', 'Format']) {
      click(label, bar())
      expect(button(label, bar()).getAttribute('aria-expanded'), label).toBe('true')
      expect(button(label, bar()).hasAttribute('aria-pressed'), label).toBe(false)
      const panel = document.getElementById(button(label, bar()).getAttribute('aria-controls')!)
      expect(panel !== null && sheet()!.contains(panel), label).toBe(true)
      click(label, bar())
      expect(button(label, bar()).getAttribute('aria-expanded'), label).toBe('false')
      expect(button(label, bar()).hasAttribute('aria-controls'), label).toBe(false)
    }
    // undo and redo are app-bar actions (useDocxHistory), not on this bar
    expect(bar().querySelector('button[aria-label="Undo"]')).toBeNull()
  })

  it('offers heading, alignment and size as one choice each and colors as swatches', () => {
    const fake = createDocxFakeHandle({ heading: null, align: 'right', color: 'rgb(198, 40, 40)' })
    render(fake)
    click('Format', bar())
    const groups = [...sheet()!.querySelectorAll('[role="radiogroup"]')]
    expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual([
      'Paragraph style',
      'Alignment',
      'Font size',
    ])
    const checked = () =>
      groups.map((g) =>
        [...g.querySelectorAll('[aria-checked="true"]')].map((b) => b.textContent?.trim()),
      )
    expect(checked()).toEqual([['Body text'], ['Align right'], ['11 pt']])
    act(() => fake.setSelection({ heading: 3, align: null, fontSizePt: 10.5 }))
    expect(checked()).toEqual([['Heading 3'], [], ['10.5 pt']])
    act(() => fake.setSelection({ fontSizePt: null }))
    expect(checked()[2]).toEqual([])

    const swatches = [...sheet()!.querySelectorAll('.ds-swatch')]
    expect(swatches.map((s) => s.getAttribute('aria-label'))).toEqual([
      'Black',
      'Red',
      'Green',
      'Blue',
      'Purple',
    ])
    expect(swatches.map((s) => s.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
      'false',
      'false',
      'false',
    ])
    act(() => fake.setSelection({ color: null }))
    expect(sheet()!.querySelector('.ds-swatch[aria-pressed="true"]')).toBeNull()
  })

  it('runs the same command for every format row, again when it is already chosen', () => {
    const fake = createDocxFakeHandle({ heading: 2, strike: true })
    const { commands } = fake
    render(fake)
    click('Format', bar())
    click('Body text')
    click('Heading 2')
    expect(commands.setHeading.mock.calls).toEqual([[null], [2]])
    for (const label of ['Align left', 'Center', 'Align right', 'Justify']) click(label)
    expect(commands.setAlign.mock.calls.map(([align]) => align)).toEqual([
      'left',
      'center',
      'right',
      'justify',
    ])
    click('Increase indent')
    click('Decrease indent')
    click('Clear formatting')
    expect(button('Strikethrough').getAttribute('aria-pressed')).toBe('true')
    click('Strikethrough')
    expect(commands.indent).toHaveBeenCalledOnce()
    expect(commands.outdent).toHaveBeenCalledOnce()
    expect(commands.clearFormatting).toHaveBeenCalledOnce()
    expect(commands.toggleStrike).toHaveBeenCalledOnce()
    for (const name of ['Font size', 'Text color']) {
      const group = sheet()!.querySelector(`[role="group"][aria-label="${name}"]`)!
      click('Default', group)
    }
    click('72 pt')
    click('Blue')
    expect(commands.setFontSize.mock.calls).toEqual([[null], [72]])
    expect(commands.setColor.mock.calls).toEqual([[null], ['#1565c0']])
  })

  it('sets the table size with steppers: one at least, no upper end', () => {
    const fake = createDocxFakeHandle()
    render(fake)
    click('Insert', bar())
    const rows = sheet()!.querySelector('.ds-stepper[aria-label="Rows"]')!
    const value = () => rows.querySelector('output')!.textContent
    expect(value()).toBe('2')
    click('Fewer rows')
    expect(value()).toBe('1')
    expect(button('Fewer rows').disabled).toBe(true)
    for (let i = 0; i < 80; i += 1) click('More rows')
    expect(value()).toBe('81')
    expect(button('More rows').disabled).toBe(false)
    click('Insert table')
    expect(fake.commands.insertTable).toHaveBeenCalledWith(81, 2)
  })

  it('turns the insert rows off while a picture is picked and reports a failure', async () => {
    let fail: (reason: Error) => void = () => {}
    render(
      createDocxFakeHandle(),
      () =>
        new Promise((_, reject) => {
          fail = reject
        }),
    )
    click('Insert', bar())
    click('Insert image')
    expect(button('Insert table').disabled).toBe(true)
    expect(button('Insert image').disabled).toBe(true)
    await act(async () => fail(new Error('no picture')))
    expect(button('Insert image').disabled).toBe(false)
    expect(sheet()!.querySelector('[role="alert"]')).not.toBeNull()
  })

  it('gives every table row an icon and runs its command', () => {
    const fake = createDocxFakeHandle({ inTable: true })
    const { commands } = fake
    render(fake)
    click('Table', bar())
    const rows = [...sheet()!.querySelectorAll<HTMLButtonElement>('.ds-action-list button')]
    expect(rows).toHaveLength(7)
    expect(rows.every((row) => row.querySelector('svg'))).toBe(true)
    for (const row of rows) act(() => row.click())
    expect(commands.addRow.mock.calls).toEqual([['before'], ['after']])
    expect(commands.addColumn.mock.calls).toEqual([['before'], ['after']])
    expect(commands.deleteRow).toHaveBeenCalledOnce()
    expect(commands.deleteColumn).toHaveBeenCalledOnce()
    expect(commands.deleteTable).toHaveBeenCalledOnce()
  })

  it('never takes the focus from the document, in the bar or in any sheet', () => {
    const editor = render(createDocxFakeHandle({ inTable: true, canUndo: true }))
    act(() => editor.focus())
    const press = (target: Element) => {
      const down = new Event('pointerdown', { bubbles: true, cancelable: true })
      expect((target.querySelector('svg, span') ?? target).dispatchEvent(down)).toBe(false)
    }
    for (const opener of ['Format', 'Insert', 'Table']) {
      press(button(opener, bar()))
      click(opener, bar())
      expect(sheet()!.querySelectorAll('button').length).toBeGreaterThan(3)
      for (const item of sheet()!.querySelectorAll('button')) press(item)
      expect(document.activeElement, opener).toBe(editor)
    }
  })

  it('holds bar and sheet commands until the Korean composition ends, then runs them in order', () => {
    vi.useFakeTimers()
    const fake = createDocxFakeHandle({ inTable: true })
    const { commands } = fake
    const editor = render(fake)
    compose(editor, 'compositionstart')
    click('Underline', bar())
    click('Numbered list', bar())
    click('Format', bar())
    expect(sheet(), 'sheets open during a composition').not.toBeNull()
    click('Heading 1')
    click('Red')
    click('24 pt')
    click('Table', bar())
    click('Insert row below')
    const held = [
      commands.toggleUnderline,
      commands.toggleList,
      commands.setHeading,
      commands.setColor,
      commands.setFontSize,
      commands.addRow,
    ]
    for (const command of held) expect(command).not.toHaveBeenCalled()
    compose(editor, 'compositionend')
    for (const command of held) expect(command).not.toHaveBeenCalled()
    act(() => vi.runAllTimers())
    const order = held.map((command) => {
      expect(command).toHaveBeenCalledOnce()
      return command.mock.invocationCallOrder[0]
    })
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it('shows the hide-keyboard button only while typing and blurs the document with it', () => {
    const editor = render()
    expect(named(bar(), 'Hide keyboard')).toBeUndefined()
    document.documentElement.style.setProperty('--m-kb', '300px')
    act(() => editor.focus())
    const hide = button('Hide keyboard', bar())
    expect(bar().lastElementChild).toBe(hide)
    expect(hide.hasAttribute('aria-pressed')).toBe(false)
    act(() => hide.click())
    expect(document.activeElement).not.toBe(editor)
    expect(named(bar(), 'Hide keyboard')).toBeUndefined()
  })
})
