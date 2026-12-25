import { describe, expect, it } from 'vitest'
import { frontmatterInner, parseDocText, serializeDocText } from '../src/renderer/markdown/docText'
describe('frontmatter closing fences with horizontal whitespace', () => {
  it.each(['--- ', '---\t', '--- \t '])('recognizes the complete fence %s', (close) => {
    const raw = `---\ntitle: Example\n${close}\n\n# Body\n`
    const doc = parseDocText(raw)
    expect(doc.body).toBe('# Body\n')
    expect(frontmatterInner(doc.frontmatter)).toBe('title: Example')
    expect(serializeDocText(doc, doc.body)).toBe(raw)
  })
  it('preserves a BOM and CRLF envelope while reading a padded closing fence', () => {
    const raw = '\uFEFF---\r\ntitle: x\r\n--- \r\n\r\nBody'
    const doc = parseDocText(raw)
    expect(doc.body).toBe('Body')
    expect(serializeDocText(doc, doc.body)).toBe(raw)
  })
  it('does not accept a fence with following text', () => {
    expect(parseDocText('---\nx: 1\n--- text\nBody').frontmatter).toBe('')
  })
})
