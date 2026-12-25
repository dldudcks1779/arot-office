import type { Editor } from '@tiptap/core'
import { parseDocx } from '@genoffice/docx-engine'
import { describe, expect, it, vi } from 'vitest'
import { docxSave } from '../src/renderer/editors/docx/save'
import { docxEditorFixtures, useDocxEditorFixtures } from './helpers/docxEditorFixtures'

const notice = 'packages/docx2hwp/tests/fixtures/notice.docx'
const tables = docxEditorFixtures + '11-multi-tables.docx'
const numbering =
  'packages/docx-engine/tests/fixtures/truths/numbering-ind-merge-precedence/probe.docx'
const footnotes = docxEditorFixtures + '06-with-footnotes.docx'
const open = useDocxEditorFixtures()
type Fixture = Awaited<ReturnType<typeof open>>

function atStart(fixture: Fixture, paragraph: HTMLElement) {
  // Set the selection through the mounted Tiptap view; edits still use the phone commands.
  const view = fixture.element.querySelector<HTMLElement & { editor: Editor }>('.ProseMirror')!
  const position = view.editor.view.posAtDOM(paragraph, 0)
  view.editor.commands.setTextSelection(position)
  return { tiptap: view.editor, position }
}

function bodyParagraph(fixture: Fixture) {
  const paragraph = [
    ...fixture.element.querySelectorAll<HTMLElement>('.doc-page > p[data-idx]'),
  ].find((p) => p.textContent?.trim() && !p.querySelector('img, [data-note-ref]'))
  if (!paragraph) throw new Error('Expected an editable body paragraph')
  return paragraph
}

async function saveAndReopen({ editor, originalBytes }: Fixture) {
  expect(editor.isDirty()).toBe(true)
  const input = editor.getSaveInput()
  const saved = await docxSave.buildBytes(input, originalBytes)
  await docxSave.verify(saved, input)
  expect(Buffer.from(saved).equals(Buffer.from(originalBytes))).toBe(false)
  return parseDocx(saved)
}

describe('mobile Word editor and save round trip', () => {
  it.each([
    ['Korean notice', notice],
    ['tables', tables],
    ['numbered lists', numbering],
    ['footnotes', footnotes],
  ])('returns the original bytes for an unedited %s', async (_, path) => {
    const { editor, originalBytes } = await open(path)
    expect(editor.isDirty()).toBe(false)
    const input = editor.getSaveInput()
    const saved = await docxSave.buildBytes(input, originalBytes)
    expect(Buffer.from(saved).equals(Buffer.from(originalBytes))).toBe(true)
    await docxSave.verify(saved, input)
  })

  it('reopens inserted text with bold formatting in the Korean notice', async () => {
    const fixture = await open(notice)
    const paragraph = bodyParagraph(fixture)
    const index = Number(paragraph.dataset.idx)
    const { tiptap, position } = atStart(fixture, paragraph)
    const { commands } = fixture.editor
    const text = 'Mobile bold round trip. '
    commands.insertText(text)
    tiptap.commands.setTextSelection({ from: position, to: position + text.length })
    expect(commands.selectedText()).toBe(text)
    commands.clearFormatting()
    commands.toggleBold()
    expect(fixture.editor.getSelectionState().bold).toBe(true)

    const reopened = await saveAndReopen(fixture)
    const runs = reopened.blocks.find((block) => block.docxIndex === index)?.runs ?? []
    expect(
      runs
        .filter((run) => run.bold)
        .map((run) => run.text)
        .join(''),
    ).toContain(text.trim())
  })

  it('saves a single font in both script slots of only the selected Korean and Latin text', async () => {
    const fixture = await open(notice)
    const paragraph = bodyParagraph(fixture)
    const index = Number(paragraph.dataset.idx)
    const { tiptap, position } = atStart(fixture, paragraph)
    const { commands } = fixture.editor
    const selected = '한글 Latin'
    const text = selected + ' 바깥 '
    const select = (length: number) =>
      tiptap.commands.setTextSelection({ from: position, to: position + length })

    commands.insertText(text)
    select(text.length)
    commands.setFontFamily('Arial')
    select(2)
    commands.setFontFamily('Calibri')
    commands.setFontSize(14)
    select(selected.length)
    expect(fixture.editor.getSelectionState().fontFamilyState).toBe('mixed')

    commands.setFontFamily('맑은 고딕')
    expect(fixture.editor.getSelectionState()).toMatchObject({
      fontFamily: '맑은 고딕',
      fontFamilyState: 'specified',
    })

    const reopened = await saveAndReopen(fixture)
    const runs = reopened.blocks.find((block) => block.docxIndex === index)?.runs ?? []
    const selectedRuns = runs.slice(0, 2)
    expect(selectedRuns.map((run) => run.text).join('')).toBe(selected)
    expect(selectedRuns.map((run) => [run.fontAscii, run.eastAsiaFont])).toEqual([
      ['맑은 고딕', '맑은 고딕'],
      ['맑은 고딕', '맑은 고딕'],
    ])
    expect(selectedRuns[0]).toMatchObject({ text: '한글', sizeHalfPoints: 28 })
    expect(runs.find((run) => run.text.includes('바깥'))).toMatchObject({
      fontAscii: 'Arial',
      eastAsiaFont: 'Arial',
    })
  })

  it('uses the picked font for subsequent caret input and preserves the unedited document until typing', async () => {
    const fixture = await open(notice)
    const paragraph = bodyParagraph(fixture)
    const index = Number(paragraph.dataset.idx)
    atStart(fixture, paragraph)
    fixture.editor.commands.setFontFamily('나눔고딕')
    expect(fixture.editor.getSelectionState().fontFamily).toBe('나눔고딕')
    expect(fixture.editor.isDirty()).toBe(false)
    fixture.editor.commands.insertText('새 글 text')

    const reopened = await saveAndReopen(fixture)
    expect(reopened.blocks.find((block) => block.docxIndex === index)?.runs?.[0]).toMatchObject({
      text: '새 글 text',
      fontAscii: '나눔고딕',
      eastAsiaFont: '나눔고딕',
    })
  })

  it('reopens an added table row and its cell text', async () => {
    const fixture = await open(tables)
    const table = fixture.element.querySelector<HTMLTableElement>('.m-docx-table-scroll > table')!
    const index = Number(table.dataset.idx)
    const original = fixture.parsed.blocks.find((block) => block.docxIndex === index)?.table
    expect(original?.rows.length).toBeGreaterThan(1)
    atStart(fixture, table.rows[0]!.cells[0]!.querySelector('p')!)
    expect(fixture.editor.getSelectionState().inTable).toBe(true)
    fixture.editor.commands.addRow('after')
    const updated = fixture.element.querySelector<HTMLTableElement>('.m-docx-table-scroll > table')!
    expect(updated.rows).toHaveLength(original!.rows.length + 1)
    atStart(fixture, updated.rows[1]!.cells[0]!.querySelector('p')!)
    fixture.editor.commands.insertText('Mobile inserted row')

    const reopened = await saveAndReopen(fixture)
    const rows = reopened.blocks.find((block) => block.docxIndex === index)?.table?.rows
    expect(rows).toHaveLength(original!.rows.length + 1)
    expect(rows?.[1]?.[0]?.paras).toEqual(['Mobile inserted row'])
    expect(rows?.[2]?.[0]?.paras).toEqual(original!.rows[1]![0]!.paras)
  })

  it('preserves the existing numbering when editing a list item', async () => {
    const fixture = await open(numbering)
    const original = fixture.parsed.blocks.find(
      (block) => block.list?.kind === 'ordered' && block.docxIndex !== null,
    )
    if (!original?.list) throw new Error('Expected a Word numbering definition in the fixture')
    const index = original.docxIndex
    const item = fixture.element.querySelector<HTMLElement>(`.doc-li-ordered[data-idx="${index}"]`)
    if (!item) throw new Error('Expected the numbered paragraph in the mounted editor')
    atStart(fixture, item)
    fixture.editor.commands.insertText('Mobile list edit. ')

    const reopened = await saveAndReopen(fixture)
    const block = reopened.blocks.find((candidate) => candidate.docxIndex === index)
    expect(block?.list).toEqual(original.list)
    expect(reopened.numbering.get(original.list.numId)).toEqual(
      fixture.parsed.numbering.get(original.list.numId),
    )
    expect(block?.runs?.map((run) => run.text).join('')).toMatch(/^Mobile list edit\. /)
  })

  it('reopens a new list definition without changing existing footnotes', async () => {
    const fixture = await open(footnotes)
    const paragraph = bodyParagraph(fixture)
    const index = Number(paragraph.dataset.idx)
    expect(fixture.parsed.footnotes.length).toBeGreaterThan(0)
    atStart(fixture, paragraph)
    fixture.editor.commands.toggleList('bullet')
    expect(fixture.editor.getSelectionState().list).toBe('bullet')

    const reopened = await saveAndReopen(fixture)
    const list = reopened.blocks.find((block) => block.docxIndex === index)?.list
    expect(list?.kind).toBe('bullet')
    expect(reopened.numbering.get(list!.numId)?.levels[0]?.numFmt).toBe('bullet')
    expect(reopened.footnotes).toEqual(fixture.parsed.footnotes)
  })

  it('reopens the original PNG bytes after inserting a picture', async () => {
    const fixture = await open(notice)
    const encoded =
      'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8Dwn4GBgYGJAQoAHxcCAk+Uz0cAAAAASUVORK5CYII='
    const dataUrl = `data:image/png;base64,${encoded}`
    const decode = vi.fn()
    class FixtureImage {
      readonly naturalWidth = 2
      readonly naturalHeight = 2
      onload?: () => void

      set src(url: string) {
        decode(url)
        queueMicrotask(() => this.onload?.())
      }
    }
    // jsdom does not decode images; only provide the PNG dimensions/lifecycle.
    atStart(fixture, bodyParagraph(fixture))
    const browserImage = globalThis.Image
    vi.stubGlobal('Image', FixtureImage)
    try {
      await fixture.editor.commands.insertImage(
        new Uint8Array(Buffer.from(encoded, 'base64')),
        'image/png',
        'mobile-round-trip.png',
      )
    } finally {
      vi.stubGlobal('Image', browserImage)
    }
    expect(decode).toHaveBeenCalledExactlyOnceWith(dataUrl)

    const reopened = await saveAndReopen(fixture)
    const inserted = reopened.blocks.find((block) => block.imageDataUrl === dataUrl)
    expect(inserted).toMatchObject({ type: 'image', imageWidthPx: 2, imageHeightPx: 2 })
  })
})
