import { describe, expect, it } from 'vitest'
import { droppedFileKind, isPdfFile, sortDroppedFiles } from '../src/renderer/pdf-drop'

describe('dropped PDF helpers', () => {
  it('knows PDFs by type, or by name when the type is missing', () => {
    expect(isPdfFile({ name: 'a.bin', type: 'application/pdf' })).toBe(true)
    expect(isPdfFile({ name: 'Report.PDF', type: '' })).toBe(true)
    expect(isPdfFile({ name: 'a.pdf', type: 'image/png' })).toBe(false)
    expect(isPdfFile({ name: 'a.docx', type: '' })).toBe(false)
  })

  it('sorts a mixed drop into PDFs, pictures and other files, keeping the order', () => {
    const files = [
      { name: 'b.png', type: 'image/png' },
      { name: 'a.pdf', type: 'application/pdf' },
      { name: 'c.docx', type: '' },
      { name: 'd.pdf', type: '' },
      { name: 'e.jpg', type: '' },
    ]
    expect(sortDroppedFiles(files).map((f) => [f.file.name, f.kind])).toEqual([
      ['b.png', 'image'],
      ['a.pdf', 'pdf'],
      ['c.docx', 'other'],
      ['d.pdf', 'pdf'],
      ['e.jpg', 'image'],
    ])
    expect(droppedFileKind({ name: 'x.svg', type: 'image/svg+xml' })).toBe('other')
  })
})
