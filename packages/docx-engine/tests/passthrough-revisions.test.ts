import { describe, expect, it } from 'vitest'
import { parseDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'

const AT = 'w:author="A" w:date="2026-01-01T00:00:00Z"'

// issue #2808: deleting a field with Track Changes on wraps the field's runs in
// w:del (fldChar + delInstrText + delText). A field that cannot fold into a run
// (a TOC here) keeps the paragraph's original XML as a passthrough block.
const DELETED_FIELD_P =
  '<w:p><w:r><w:t xml:space="preserve">A </w:t></w:r>' +
  `<w:del w:id="1" ${AT}>` +
  '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
  '<w:r><w:delInstrText xml:space="preserve"> TOC \\o &quot;1-3&quot; </w:delInstrText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
  '<w:r><w:delText>link text</w:delText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="end"/></w:r>' +
  '</w:del>' +
  `<w:ins w:id="90" ${AT}><w:r><w:t> other</w:t></w:r></w:ins>` +
  '</w:p>'

// the same deletion around a hyperlink: that field folds into a run, so the paragraph is editable
const DELETED_LINK_P =
  '<w:p><w:r><w:t xml:space="preserve">A </w:t></w:r>' +
  `<w:del w:id="1" ${AT}>` +
  '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
  '<w:r><w:delInstrText xml:space="preserve"> HYPERLINK &quot;https://example.com&quot; </w:delInstrText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
  '<w:r><w:delText>link text</w:delText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="end"/></w:r>' +
  '</w:del>' +
  `<w:ins w:id="90" ${AT}><w:r><w:t> other</w:t></w:r></w:ins>` +
  '</w:p>'

// a tracked edit inside a live field code: the w:del holds instruction text but no field of its own
const EDITED_CODE_P =
  '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
  '<w:r><w:instrText xml:space="preserve"> HYPERLINK &quot;https://a</w:instrText></w:r>' +
  `<w:del w:id="7" ${AT}><w:r><w:delInstrText>bc</w:delInstrText></w:r></w:del>` +
  '<w:r><w:instrText xml:space="preserve">.com&quot; </w:instrText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
  '<w:r><w:t>link text</w:t></w:r>' +
  '<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>'

describe('deleted field classification', () => {
  it.each([DELETED_FIELD_P, EDITED_CODE_P])(
    'keeps non-foldable field XML intact: %s',
    async (xml) => {
      const doc = await parseDocx(await buildDocx({ bodyXml: xml }))
      expect(doc.blocks[0]).toMatchObject({ type: 'passthrough', originalXml: xml })
    },
  )

  it('folds a wholly deleted hyperlink into an editable paragraph', async () => {
    const doc = await parseDocx(await buildDocx({ bodyXml: DELETED_LINK_P }))
    expect(doc.blocks[0].type).toBe('paragraph')
  })

  it('keeps a deletion inside a simple field result as the original XML', async () => {
    const xml =
      '<w:p><w:fldSimple w:instr=" REF _Ref123 ">' +
      `<w:del w:id="8" ${AT}><w:r><w:delText>Old result</w:delText></w:r></w:del>` +
      '<w:r><w:t>Kept result</w:t></w:r></w:fldSimple></w:p>'
    const doc = await parseDocx(await buildDocx({ bodyXml: xml }))
    expect(doc.blocks[0]).toMatchObject({ type: 'passthrough', originalXml: xml })
  })

  it('keeps a field editable when the deletion follows it', async () => {
    const xml =
      '<w:p><w:fldSimple w:instr=" REF _Ref123 ">' +
      '<w:r><w:t>Field result</w:t></w:r></w:fldSimple>' +
      `<w:del w:id="8" ${AT}><w:r><w:delText>Trailing text</w:delText></w:r></w:del></w:p>`
    const doc = await parseDocx(await buildDocx({ bodyXml: xml }))
    expect(doc.blocks[0].type).toBe('paragraph')
  })
})
