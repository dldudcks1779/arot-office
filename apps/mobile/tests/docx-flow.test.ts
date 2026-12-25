import JSZip from 'jszip'
import { describe, expect, it, vi } from 'vitest'
import { buildDocx, TINY_PNG_BASE64 } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { renderDocxFlow } from '../src/renderer/editors/docx/read/flow'
import { parseDocxForRead } from '../src/renderer/editors/docx/read/parse'
import { DOCX_READ_MAX_BYTES } from '../src/renderer/editors/docx/read/limits'
import { parseDocxOffThread } from '../src/renderer/editors/docx/read/parseOffThread'

const w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const text = (value: string) => `<w:p><w:r><w:t>${value}</w:t></w:r></w:p>`

describe('mobile DOCX flow', () => {
  it('renders numbered paragraphs, a two-axis merge, notes and both page bands', async () => {
    const list = (value: string) =>
      `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr><w:r><w:t>${value}</w:t></w:r></w:p>`
    const docx = await buildDocx({
      numberingXml: `<w:numbering xmlns:w="${w}"><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="5"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`,
      headerXml: text('School header'),
      footerXml: text('School footer'),
      bodyXml:
        list('Item one') +
        list('Item two') +
        `<w:tbl><w:tblGrid><w:gridCol w:w="960"/><w:gridCol w:w="960"/><w:gridCol w:w="960"/></w:tblGrid>
          <w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/><w:vMerge w:val="restart"/></w:tcPr>${text('Merged')}</w:tc><w:tc>${text('Right')}</w:tc></w:tr>
          <w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/><w:vMerge/></w:tcPr><w:p/></w:tc><w:tc>${text('Next')}</w:tc></w:tr>
        </w:tbl><w:p><w:r><w:t>Reference</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r></w:p>`,
      extraRels:
        '<Relationship Id="rIdFoot" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>',
      extraParts: [
        {
          path: 'word/footnotes.xml',
          contentType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',
          xml: `<w:footnotes xmlns:w="${w}"><w:footnote w:id="2">${text('A footnote')}</w:footnote></w:footnotes>`,
        },
      ],
    })
    const parsed = await parseDocxForRead(docx)
    const root = document.createElement('div')
    const ready = vi.fn()
    const close = renderDocxFlow(root, parsed, ready)
    try {
      await vi.waitFor(() => expect(ready).toHaveBeenCalledOnce())
      expect(root.textContent).toContain('5. Item one')
      expect(root.textContent).toContain('6. Item two')
      expect(root.querySelector('td')?.colSpan).toBe(2)
      expect(root.querySelector('td')?.rowSpan).toBe(2)
      expect(root.querySelector('header')?.textContent).toBe('School header')
      expect(root.querySelector('footer')?.textContent).toBe('School footer')
      expect(root.querySelector('sup a')?.getAttribute('href')).toBe('#docx-note-footnote%3A2')
      expect(root.querySelector('aside p')?.textContent).toContain('A footnote')
    } finally {
      close()
    }
    expect(root.childElementCount).toBe(0)
  })

  it('puts text in the DOM before starting embedded images and ignores external URLs', async () => {
    const parsed = await parseDocxForRead(await buildDocx({ bodyXml: text('First screen') }))
    parsed.blocks.push(
      {
        id: 'external',
        type: 'image',
        docxIndex: null,
        originalXml: null,
        imageDataUrl: 'https://example.invalid/picture.png',
      },
      {
        id: 'local',
        type: 'image',
        docxIndex: null,
        originalXml: null,
        imageDataUrl: `data:image/png;base64,${TINY_PNG_BASE64}`,
      },
    )
    const root = document.createElement('div')
    const ready = vi.fn(() => {
      expect(root.textContent).toContain('First screen')
      expect(root.querySelectorAll('img')).toHaveLength(1)
      expect(root.querySelector('img')?.hasAttribute('src')).toBe(false)
    })
    const close = renderDocxFlow(root, parsed, ready)
    try {
      await vi.waitFor(() => expect(root.querySelector('img')?.src).toMatch(/^data:image\/png/))
      expect(ready).toHaveBeenCalledOnce()
    } finally {
      close()
    }
  })

  it('refuses oversized transport and oversized expanded DOCX parts', async () => {
    await expect(parseDocxForRead(new Uint8Array(DOCX_READ_MAX_BYTES + 1))).rejects.toMatchObject({
      key: 'docxReadTooLarge',
    })
    const zip = new JSZip()
    zip.file('word/document.xml', new Uint8Array(DOCX_READ_MAX_BYTES + 1))
    const compressed = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
    await expect(parseDocxForRead(compressed)).rejects.toMatchObject({ key: 'docxReadTooLarge' })
  })

  it('terminates the parse worker when the document closes', async () => {
    const terminate = vi.fn()
    const postMessage = vi.fn()
    vi.stubGlobal(
      'Worker',
      class {
        terminate = terminate
        postMessage = postMessage
      },
    )
    try {
      const task = parseDocxOffThread(new Uint8Array([1, 2, 3]))
      expect(postMessage).toHaveBeenCalledOnce()
      task.dispose()
      await expect(task.result).resolves.toBeNull()
      expect(terminate).toHaveBeenCalledOnce()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
