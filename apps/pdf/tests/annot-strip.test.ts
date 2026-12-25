// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFRef, PDFString } from 'pdf-lib'
import { annotKindOf, stripAnnotsBytes, stripCommentAnnotsBytes } from '../src/main/annot-strip'

/**
 * Two pages, each with a sticky note (and its popup), a highlight, a reply to
 * the highlight, an ink drawing and a link; page 1 also has a text field.
 * Every annotation's /Contents names it, so the saved bytes show what is left.
 */
async function annotated(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const { context } = doc
  const form = doc.getForm()
  for (const n of [1, 2]) {
    const page = doc.addPage([300, 300])
    const add = (subtype: string, contents: string, extra: Record<string, unknown> = {}) => {
      const ref = context.register(
        context.obj({
          Type: 'Annot',
          Subtype: subtype,
          Rect: [10, 10, 50, 50],
          Contents: PDFString.of(contents),
          ...extra,
        }),
      )
      page.node.addAnnot(ref)
      return ref
    }
    const note = add('Text', `note-secret-${n}`)
    const popup = add('Popup', `popup-${n}`, { Parent: note })
    ;(context.lookup(note) as PDFDict).set(PDFName.of('Popup'), popup)
    const appearance = context.register(
      context.stream('0 0 1 rg 0 0 40 40 re f', { BBox: [0, 0, 40, 40] }),
    )
    const highlight = add('Highlight', `highlight-${n}`, { AP: { N: appearance } })
    add('Text', `reply-${n}`, { IRT: highlight })
    add('Ink', `ink-${n}`)
    add('Link', `link-${n}`)
    if (n === 1) form.createTextField('name').addToPage(page, { x: 100, y: 100 })
  }
  return doc.save({ useObjectStreams: false })
}

const subtypes = async (bytes: Uint8Array) => {
  const doc = await PDFDocument.load(bytes)
  return doc.getPages().map((page) =>
    (page.node.Annots()?.asArray() ?? []).map((value) => {
      const dict = (value instanceof PDFRef ? doc.context.lookup(value) : value) as PDFDict
      return dict.lookup(PDFName.of('Subtype'), PDFName).decodeText()
    }),
  )
}

const text = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1')

describe('annotKindOf', () => {
  it('groups the subtypes and never offers form fields or popups', () => {
    expect(annotKindOf('Text')).toBe('comments')
    expect(annotKindOf('StrikeOut')).toBe('highlights')
    expect(annotKindOf('Square')).toBe('drawings')
    expect(annotKindOf('Link')).toBe('links')
    expect(annotKindOf('FileAttachment')).toBe('other')
    expect(annotKindOf(undefined)).toBe('other')
    expect(annotKindOf('Widget')).toBeNull()
    expect(annotKindOf('Popup')).toBeNull()
  })
})

describe('stripAnnotsBytes', () => {
  it('removes comments with their popups, and the text leaves the file', async () => {
    const input = await annotated()
    const { bytes, removed } = await stripAnnotsBytes(input, { kinds: ['comments'], pages: null })
    expect(removed).toBe(4)
    expect(await subtypes(bytes)).toEqual([
      ['Highlight', 'Ink', 'Link', 'Widget'],
      ['Highlight', 'Ink', 'Link'],
    ])
    expect(text(bytes)).not.toMatch(/note-secret|popup-|reply-/)
    expect(text(bytes)).toMatch(/highlight-1/)
  })

  it('takes a reply and the appearance stream along with a removed highlight', async () => {
    const { bytes } = await stripAnnotsBytes(await annotated(), {
      kinds: ['highlights'],
      pages: null,
    })
    expect(await subtypes(bytes)).toEqual([
      ['Text', 'Popup', 'Ink', 'Link', 'Widget'],
      ['Text', 'Popup', 'Ink', 'Link'],
    ])
    expect(text(bytes)).not.toMatch(/highlight-|reply-|0 0 1 rg/)
  })

  it('keeps links and form fields unless links are asked for, and only on the chosen pages', async () => {
    const all = ['comments', 'highlights', 'drawings', 'stamps', 'other'] as const
    const { bytes } = await stripAnnotsBytes(await annotated(), { kinds: all, pages: [1] })
    expect(await subtypes(bytes)).toEqual([
      ['Text', 'Popup', 'Highlight', 'Text', 'Ink', 'Link', 'Widget'],
      ['Link'],
    ])
    const withLinks = await stripAnnotsBytes(await annotated(), {
      kinds: [...all, 'links'],
      pages: null,
    })
    expect(await subtypes(withLinks.bytes)).toEqual([['Widget'], []])
    // the form still works
    const doc = await PDFDocument.load(withLinks.bytes)
    expect(doc.getForm().getTextField('name')).toBeTruthy()
  })

  /** `annotated` with /F `flags` on the annotations whose /Contents is listed */
  async function lockedFile(flags: number, contents: readonly string[]): Promise<Uint8Array> {
    const doc = await PDFDocument.load(await annotated(), { updateMetadata: false })
    for (const [, object] of doc.context.enumerateIndirectObjects()) {
      const said = object instanceof PDFDict && object.lookup(PDFName.of('Contents'))
      if (said instanceof PDFString && contents.includes(said.decodeText()))
        (object as PDFDict).set(PDFName.of('F'), PDFNumber.of(flags))
    }
    return doc.save({ useObjectStreams: false })
  }
  const every = { kinds: ['comments', 'highlights', 'drawings'] as const, pages: null }

  it('leaves locked annotations with their popups and appearances when asked to', async () => {
    for (const flags of [68, 132, 516]) {
      const input = await lockedFile(flags, ['note-secret-1', 'highlight-2'])
      const kept = await stripAnnotsBytes(input, { ...every, keepLocked: true })
      expect(kept).toMatchObject({ removed: 6, lockedKept: 2 })
      expect(await subtypes(kept.bytes)).toEqual([
        ['Text', 'Popup', 'Link', 'Widget'],
        ['Highlight', 'Link'],
      ])
      expect(text(kept.bytes)).toMatch(/note-secret-1/)
      expect(text(kept.bytes)).toMatch(/0 0 1 rg/)
      expect(text(kept.bytes)).not.toMatch(/note-secret-2|highlight-1|\(ink-|reply-/)
    }
    const plain = await stripAnnotsBytes(await lockedFile(4, ['ink-1']), {
      ...every,
      keepLocked: true,
    })
    expect(plain).toMatchObject({ removed: 8, lockedKept: 0 })
  })

  it('leaves a locked reply to a removed annotation as a comment of its own', async () => {
    const input = await lockedFile(132, ['reply-1'])
    const { bytes, lockedKept } = await stripAnnotsBytes(input, {
      kinds: ['highlights'],
      pages: null,
      keepLocked: true,
    })
    expect(lockedKept).toBe(1)
    expect((await subtypes(bytes))[0]).toEqual(['Text', 'Popup', 'Text', 'Ink', 'Link', 'Widget'])
    expect(text(bytes)).toMatch(/reply-1/)
    expect(text(bytes)).not.toMatch(/\/IRT|highlight-/)
  })

  it('keeps a removed one’s appearance that a kept one draws from inside its own', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([300, 300])
    const { context } = doc
    const form = (content: string, extra = {}) =>
      context.register(context.stream(content, { Subtype: 'Form', BBox: [0, 0, 40, 40], ...extra }))
    const inner = form('0 0 1 rg 0 0 40 40 re f')
    const outer = form('/X Do', { Resources: { XObject: { X: inner } } })
    for (const [N, F] of [
      [inner, 4],
      [outer, 132],
    ] as const) {
      const stamp = { Type: 'Annot', Subtype: 'Stamp', Rect: [0, 0, 40, 40], F, AP: { N } }
      page.node.addAnnot(context.register(context.obj(stamp)))
    }
    const { bytes, removed } = await stripAnnotsBytes(await doc.save(), {
      kinds: ['stamps'],
      pages: null,
      keepLocked: true,
    })
    expect(removed).toBe(1)
    expect(text(bytes)).toMatch(/0 0 1 rg/)
  })

  it('takes locked ones too for a copy without annotations', async () => {
    const input = await lockedFile(132, ['note-secret-1', 'ink-2'])
    expect(await stripCommentAnnotsBytes(input)).toMatchObject({ removed: 8, lockedKept: 0 })
  })

  it('counts nothing and keeps every annotation when none of the kinds is there', async () => {
    const input = await annotated()
    const { bytes, removed } = await stripAnnotsBytes(input, { kinds: ['stamps'], pages: null })
    expect(removed).toBe(0)
    expect((await subtypes(bytes))[1]).toHaveLength(6)
  })
})
