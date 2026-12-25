import { expect, it } from 'vitest'
import JSZip from 'jszip'
import { parseDocx, saveDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'

const untouched = '<w:p><w:r><w:t xml:space="preserve">  untouched  </w:t></w:r></w:p>'

function field(instruction: string, result: string | null, deleted: boolean): string {
  const tag = deleted ? 'w:delInstrText' : 'w:instrText'
  const textTag = deleted ? 'w:delText' : 'w:t'
  return (
    '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
    `<w:r><${tag} xml:space="preserve"> ${instruction} </${tag}></w:r>` +
    (result === null
      ? ''
      : '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
        `<w:r><${textTag}>${result}</${textTag}></w:r>`) +
    '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
  )
}

it('preserves the deleted and live REF and XE instructions when saving an edited paragraph', async () => {
  const ref = 'REF _Ref1 \\h'
  const xe = 'XE "term"'
  const bodyXml =
    '<w:p><w:r><w:t>Before</w:t></w:r>' +
    `<w:del w:id="1" w:author="Reviewer">${field(ref, 'Section 1', true)}</w:del>` +
    `<w:del w:id="2" w:author="Reviewer">${field(xe, null, true)}</w:del>` +
    field(ref, 'Section 1', false) +
    field(xe, null, false) +
    '</w:p>' +
    untouched
  const doc = await parseDocx(await buildDocx({ bodyXml }))
  const [paragraph, sibling] = doc.blocks
  expect(paragraph.type).toBe('paragraph')
  const [first, ...fields] = paragraph.runs!
  expect(fields).toHaveLength(4)

  const saved = await saveDocx(doc, [
    {
      kind: 'generated',
      block: { type: 'paragraph', runs: [{ ...first, text: 'Edited' }, ...fields] },
    },
    { kind: 'original', docxIndex: sibling.docxIndex! },
  ])
  const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')

  const deletions = xml.match(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/g) ?? []
  expect(deletions).toHaveLength(2)
  for (const [i, instruction] of [ref, xe].entries()) {
    expect(deletions[i]).toContain(
      `<w:delInstrText xml:space="preserve"> ${instruction} </w:delInstrText>`,
    )
    expect(deletions[i]).not.toMatch(/<w:instrText\b/)
  }
  expect(xml.match(/<w:instrText\b/g)).toHaveLength(2)
  expect(xml).toContain('<w:t xml:space="preserve">Edited</w:t>')
  expect(xml).toContain(untouched)

  const reparsed = await parseDocx(saved)
  const [, ...savedFields] = reparsed.blocks[0].runs!
  expect(savedFields).toEqual(fields)
})
