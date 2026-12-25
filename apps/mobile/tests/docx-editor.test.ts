import JSZip from 'jszip'
import { describe, expect, it, vi } from 'vitest'
import { docxEditorFixtures, useDocxEditorFixtures } from './helpers/docxEditorFixtures'

const openFixture = useDocxEditorFixtures()
function open(file = '01-simple-english.docx', editable = true) {
  return openFixture(docxEditorFixtures + file, editable)
}

describe('mobile Word flow editor', () => {
  it.each([
    ['minorEastAsia', '맑은 고딕'],
    ['minorEastAsia', '바탕'],
    ['minorEastAsia', "Unbundled, Editor's Hangul"],
    ['majorEastAsia', '나눔고딕'],
  ])('uses the %s Hangul font %s for bold runs when the slot is empty', async (slot, font) => {
    const zip = new JSZip()
    const w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
    zip.file(
      'word/document.xml',
      `<w:document xmlns:w="${w}"><w:body><w:p>
        <w:r><w:t>보통</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>굵게</w:t></w:r>
        <w:r><w:rPr><w:rFonts w:eastAsia="함초롬바탕"/></w:rPr><w:t>직접 지정</w:t></w:r>
      </w:p></w:body></w:document>`,
    )
    zip.file(
      'word/styles.xml',
      `<w:styles xmlns:w="${w}"><w:docDefaults><w:rPrDefault><w:rPr>
        <w:rFonts w:asciiTheme="minorHAnsi" w:eastAsiaTheme="${slot}"/>
        <w:lang w:eastAsia="en-US"/>
      </w:rPr></w:rPrDefault></w:docDefaults></w:styles>`,
    )
    zip.file(
      'word/theme/theme1.xml',
      `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <a:themeElements><a:fontScheme>
          <a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/>
            <a:font script="Hang" typeface="${slot === 'majorEastAsia' ? font : 'Heading Hangul'}"/>
          </a:majorFont>
          <a:minorFont><a:latin typeface="Cambria"/><a:ea typeface=""/>
            <a:font script="Hang" typeface="${slot === 'minorEastAsia' ? font : 'Body Hangul'}"/>
          </a:minorFont>
        </a:fontScheme></a:themeElements>
      </a:theme>`,
    )
    const { element, parsed } = await openFixture(await zip.generateAsync({ type: 'uint8array' }))
    expect(parsed.docDefaults?.eaThemeSlot).toBe(true)
    const body = element.querySelector('.doc-page')!
    expect(body.querySelector('strong .doc-east-asian-font')?.textContent).toBe('굵게')
    const explicit = body.querySelector<HTMLElement>('[data-doc-style*="함초롬바탕"]')!
    expect(explicit.style.getPropertyValue('--doc-east-asian-font')).toMatch(/^'함초롬바탕'/)
    const paper = element.querySelector<HTMLElement>('.m-docx-flow-editor')!
    const fallback = paper.style.getPropertyValue('--doc-east-asian-font')
    expect(fallback.startsWith(`'${CSS.escape(font)}','Cambria',`)).toBe(true)
  })

  it('exposes the PC model and freezes the submitted baseline while more edits arrive', async () => {
    const { editor, parsed } = await open()
    const change = vi.fn()
    const off = editor.onChange(change)
    expect(editor.isDirty()).toBe(false)
    editor.commands.insertText('first')
    const submitted = editor.getSaveInput()
    expect(submitted.parsed).toBe(parsed)
    expect(submitted.docxIndex).toBeInstanceOf(Map)
    expect(submitted.media).toEqual([])
    expect(Date.parse(String(submitted.editedAt))).not.toBeNaN()
    expect(JSON.stringify(submitted.doc)).toContain('first')
    editor.commands.insertText('second')
    editor.markSaved()
    expect(editor.isDirty()).toBe(true)
    expect(JSON.stringify(submitted.doc)).not.toContain('second')
    expect(change).toHaveBeenCalledTimes(2)
    off()
    editor.commands.insertText('third')
    expect(change).toHaveBeenCalledTimes(2)
  })

  it('keeps the contents selectable in view mode and blocks writing commands', async () => {
    const { editor, element } = await open(undefined, false)
    const body = element.querySelector<HTMLElement>('.ProseMirror')!
    expect(body.getAttribute('contenteditable')).toBe('false')
    editor.commands.selectAll()
    const text = editor.commands.selectedText()
    expect(text).toMatch(/\S/)
    editor.commands.deleteSelection()
    editor.commands.insertText('blocked')
    expect(editor.commands.selectedText()).toBe(text)
    expect(editor.isDirty()).toBe(false)
    editor.setEditable(true)
    expect(body.getAttribute('contenteditable')).toBe('true')
    editor.commands.insertText('allowed')
    expect(editor.isDirty()).toBe(true)
    editor.destroy()
    expect(element.childNodes).toHaveLength(0)
  })

  it('marks the paper as editing only while editing', async () => {
    const { editor, element } = await open(undefined, false)
    const paper = element.querySelector<HTMLElement>('.m-docx-flow-editor')!
    expect(paper.dataset.docxEditing).toBe('false')
    editor.setEditable(true)
    expect(paper.dataset.docxEditing).toBe('true')
    editor.setEditable(false)
    expect(paper.dataset.docxEditing).toBe('false')
  })

  it('offers undo again when editing is taken up where it was left', async () => {
    const { editor } = await open()
    const published = vi.fn()
    const last = () => published.mock.lastCall?.[0]
    let off = editor.onSelectionChange(published)
    editor.commands.insertText('kept')
    await vi.waitFor(() => expect(last()).toMatchObject({ canUndo: true }))

    // 완료: the app bar stops listening and the paper turns read-only
    off()
    editor.setEditable(false)
    await new Promise((resolve) => setTimeout(resolve, 50))

    // [편집] again: the bar reads the state before the paper is editable, then listens
    published.mockClear()
    off = editor.onSelectionChange(published)
    expect(editor.getSelectionState().canUndo).toBe(false)
    editor.setEditable(true)
    await vi.waitFor(() => expect(last()).toMatchObject({ canUndo: true }))
    editor.commands.undo()
    expect(editor.isDirty()).toBe(false)
    off()
  })

  it('puts the caret at the end of the document when the blank paper is tapped', async () => {
    const { editor, element } = await open()
    const paper = element.querySelector<HTMLElement>('.m-docx-flow-editor')!
    const body = element.querySelector<HTMLElement>('.ProseMirror')!
    vi.spyOn(body, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 200))
    // Tapping the text is left to ProseMirror.
    body.firstElementChild!.dispatchEvent(new MouseEvent('click', { bubbles: true, clientY: 100 }))
    expect(document.activeElement).not.toBe(body)
    paper.dispatchEvent(new MouseEvent('click', { bubbles: true, clientY: 500 }))
    await vi.waitFor(() => expect(document.activeElement).toBe(body))
    editor.commands.insertText('tail')
    const doc = editor.getSaveInput().doc as { content: unknown[] }
    expect(JSON.stringify(doc.content.at(-1))).toContain('tail')
  })

  it('ignores taps on the blank paper outside editing', async () => {
    const { editor, element } = await open(undefined, false)
    const paper = element.querySelector<HTMLElement>('.m-docx-flow-editor')!
    const body = element.querySelector<HTMLElement>('.ProseMirror')!
    paper.dispatchEvent(new MouseEvent('click', { bubbles: true, clientY: 500 }))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(document.activeElement).not.toBe(body)
    expect(editor.isDirty()).toBe(false)
  })

  it('cannot delete footnote references through a text selection', async () => {
    const { editor, element } = await open('06-with-footnotes.docx')
    const count = element.querySelectorAll('[data-note-ref]').length
    expect(count).toBeGreaterThan(0)
    editor.commands.selectAll()
    editor.commands.deleteSelection()
    expect(element.querySelectorAll('[data-note-ref]')).toHaveLength(count)
    expect(editor.isDirty()).toBe(false)
  })
})
