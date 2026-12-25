import { describe, expect, it } from 'vitest'
import { buildParseMap, type ParseMap } from '../src/renderer/document/parse-map'
import { compileOps, type HtmlOp } from '../src/renderer/document/ops'
import { applyPatches } from '../src/renderer/document/patch'
import {
  readSlideNote,
  writeSlideNoteOps,
  type SlideNote,
} from '../src/renderer/document/slide-notes'

function mapOf(source: string): ParseMap {
  return buildParseMap(source, 1)
}

/** sids of the top-level `<section class="slide">` elements, in document order */
function slideSids(source: string, map: ParseMap): number[] {
  const out: number[] = []
  for (const entry of map.elements) {
    if (entry.tag !== 'section') continue
    const tag = source.slice(entry.startTag[0], entry.startTag[1])
    if (/\bclass\s*=\s*["']?[^"'>]*\bslide\b/.test(tag)) out.push(entry.sid)
  }
  return out
}

function apply(source: string, map: ParseMap, ops: HtmlOp[]): string {
  const compiled = compileOps(source, map, ops)
  expect(compiled.errors).toEqual([])
  return applyPatches(source, compiled.patches)
}

function write(
  source: string,
  map: ParseMap,
  sids: ReadonlyArray<number | null>,
  index: number,
  text: string,
): { applied: string; next: ParseMap; note: SlideNote } {
  const ops = writeSlideNoteOps(source, map, sids, sids[index]!, text)
  const applied = apply(source, map, ops)
  const next = buildParseMap(applied, 2, map)
  return { applied, next, note: readSlideNote(applied, next, sids[index]!) }
}

describe('readSlideNote', () => {
  it('reads data-notes, data-note and data-speaker-notes in priority order', () => {
    const source = [
      '<body>',
      '<section class="slide" data-note="note" data-speaker-notes="speaker" data-notes="notes"></section>',
      '<section class="slide" data-speaker-notes="speaker" data-note="note"></section>',
      '<section class="slide" data-speaker-notes="speaker"></section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    expect(readSlideNote(source, map, sids[0]!)).toEqual({
      text: 'notes',
      where: { kind: 'attr', name: 'data-notes' },
    })
    expect(readSlideNote(source, map, sids[1]!)).toEqual({
      text: 'note',
      where: { kind: 'attr', name: 'data-note' },
    })
    expect(readSlideNote(source, map, sids[2]!)).toEqual({
      text: 'speaker',
      where: { kind: 'attr', name: 'data-speaker-notes' },
    })
  })

  it('reads attributes in double, single and no quotes and decodes entities', () => {
    const source = [
      '<body>',
      '<section class="slide" data-notes="A &amp; B &quot;q&quot; &lt;x&gt; &#65; &#x42;"></section>',
      "<section class='slide' data-notes='it&#39;s &amp; that'></section>",
      '<section class="slide" data-notes=Plain></section>',
      '<section class="slide" data-notes="Line1&#10;Line2"></section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    expect(readSlideNote(source, map, sids[0]!).text).toBe('A & B "q" <x> A B')
    expect(readSlideNote(source, map, sids[1]!).text).toBe("it's & that")
    expect(readSlideNote(source, map, sids[2]!).text).toBe('Plain')
    expect(readSlideNote(source, map, sids[3]!).text).toBe('Line1\nLine2')
  })

  it('reads an aside.notes descendant with <br> and </p> as newlines', () => {
    const source = [
      '<body>',
      '<section class="slide"><aside class="notes">Hello<br>World &amp; more</aside></section>',
      '<section class="slide"><div class="speaker-notes"><p>One</p><p>Two</p></div></section>',
      '<section class="slide"><div><aside class="notes extra">deep <b>text</b></aside></div></section>',
      '<section class="slide"><div class="notes">boxed</div></section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const first = readSlideNote(source, map, sids[0]!)
    expect(first.text).toBe('Hello\nWorld & more')
    expect(first.where?.kind).toBe('aside')
    const asideSid = first.where?.kind === 'aside' ? first.where.sid : -1
    expect(map.bySid.get(asideSid)?.tag).toBe('aside')
    expect(readSlideNote(source, map, sids[1]!).text).toBe('One\nTwo')
    expect(readSlideNote(source, map, sids[2]!).text).toBe('deep text')
    expect(readSlideNote(source, map, sids[3]!).text).toBe('boxed')
    expect(readSlideNote(source, map, sids[3]!).where?.kind).toBe('aside')
  })

  it('prefers an attribute over an aside on the same slide', () => {
    const source =
      '<body><section class="slide" data-notes="attr"><aside class="notes">aside</aside></section></body>'
    const map = mapOf(source)
    const sid = slideSids(source, map)[0]!
    expect(readSlideNote(source, map, sid)).toEqual({
      text: 'attr',
      where: { kind: 'attr', name: 'data-notes' },
    })
  })

  it('returns an empty note and no place when the slide has none or does not exist', () => {
    const source =
      '<body><section class="slide"><aside class="sidebar">not notes</aside></section></body>'
    const map = mapOf(source)
    const sid = slideSids(source, map)[0]!
    expect(readSlideNote(source, map, sid)).toEqual({ text: '', where: null })
    expect(readSlideNote(source, map, 99999)).toEqual({ text: '', where: null })
  })
})

describe('writeSlideNoteOps', () => {
  it('returns no ops when the text is unchanged', () => {
    const source = '<body><section class="slide" data-notes="Same">x</section></body>'
    const map = mapOf(source)
    const sids = slideSids(source, map)
    expect(writeSlideNoteOps(source, map, sids, sids[0]!, 'Same')).toEqual([])
    const aside = '<body><section class="slide"><aside class="notes">Same</aside></section></body>'
    const asideMap = mapOf(aside)
    const asideSids = slideSids(aside, asideMap)
    expect(writeSlideNoteOps(aside, asideMap, asideSids, asideSids[0]!, 'Same')).toEqual([])
    const empty = '<body><section class="slide">x</section></body>'
    const emptyMap = mapOf(empty)
    const emptySids = slideSids(empty, emptyMap)
    expect(writeSlideNoteOps(empty, emptyMap, emptySids, emptySids[0]!, '')).toEqual([])
  })

  it('writes back to the same attribute and escapes quotes, ampersands and angle brackets', () => {
    const source = [
      '<body>',
      '<section class="slide" data-notes="old">keep me</section>',
      '<section class="slide" data-note=\'old\'>other</section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const text = 'New & "quoted" <tag>\nsecond line'
    const first = write(source, map, sids, 0, text)
    expect(first.note.text).toBe(text)
    expect(first.note.where).toEqual({ kind: 'attr', name: 'data-notes' })
    // set_attr escapes & and " and keeps < > and newlines in the attribute value (valid HTML)
    expect(first.applied).toContain(
      '<section class="slide" data-notes="New &amp; &quot;quoted&quot; <tag>\nsecond line">keep me</section>',
    )
    expect(first.applied).toContain('<section class="slide" data-note=\'old\'>other</section>')

    const second = write(source, map, sids, 1, "it's & <x>")
    expect(second.note.text).toBe("it's & <x>")
    expect(second.note.where).toEqual({ kind: 'attr', name: 'data-note' })
    expect(second.applied).toContain(
      '<section class="slide" data-note=\'it&#39;s &amp; <x>\'>other</section>',
    )
    expect(second.applied).toContain('<section class="slide" data-notes="old">keep me</section>')
  })

  it('writes back into the same aside, turning newlines into <br> and escaping text', () => {
    const source = [
      '<body>',
      '<section class="slide"><h1>T</h1><aside class="notes">old</aside></section>',
      '<section class="slide"><aside class="notes">untouched</aside></section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const text = 'One & <two>\nthree'
    const result = write(source, map, sids, 0, text)
    expect(result.applied).toContain('<aside class="notes">One &amp; &lt;two&gt;<br>three</aside>')
    expect(result.applied).toContain('<aside class="notes">untouched</aside>')
    expect(result.note.text).toBe(text)
    expect(result.note.where?.kind).toBe('aside')
  })

  it('removes an attribute emptied when no other slide uses that attribute', () => {
    const source = [
      '<body>',
      '<section class="slide" data-note="only">x</section>',
      '<section class="slide">y</section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const ops = writeSlideNoteOps(source, map, sids, sids[0]!, '')
    expect(ops).toEqual([{ op: 'set_attr', sid: sids[0], name: 'data-note', value: null }])
    const applied = apply(source, map, ops)
    expect(applied).toContain('<section class="slide">x</section>')
    expect(applied).not.toContain('data-note')
    const next = buildParseMap(applied, 2, map)
    expect(readSlideNote(applied, next, sids[0]!)).toEqual({ text: '', where: null })
  })

  it('keeps an attribute emptied when other slides use that attribute', () => {
    const source = [
      '<body>',
      '<section class="slide" data-note="A">x</section>',
      '<section class="slide" data-note="B">y</section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const ops = writeSlideNoteOps(source, map, sids, sids[0]!, '')
    expect(ops).toEqual([{ op: 'set_attr', sid: sids[0], name: 'data-note', value: '' }])
    const applied = apply(source, map, ops)
    expect(applied).toContain('<section class="slide" data-note="">x</section>')
    expect(applied).toContain('<section class="slide" data-note="B">y</section>')
    const next = buildParseMap(applied, 2, map)
    expect(readSlideNote(applied, next, sids[0]!)).toEqual({
      text: '',
      where: { kind: 'attr', name: 'data-note' },
    })
  })

  it('empties an aside instead of removing it', () => {
    const source = '<body><section class="slide"><aside class="notes">old</aside></section></body>'
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const note = readSlideNote(source, map, sids[0]!)
    const asideSid = note.where?.kind === 'aside' ? note.where.sid : -1
    const ops = writeSlideNoteOps(source, map, sids, sids[0]!, '')
    expect(ops).toEqual([{ op: 'set_inner_html', sid: asideSid, html: '' }])
    const applied = apply(source, map, ops)
    expect(applied).toBe(
      '<body><section class="slide"><aside class="notes"></aside></section></body>',
    )
    const next = buildParseMap(applied, 2, map)
    expect(readSlideNote(applied, next, sids[0]!)).toEqual({
      text: '',
      where: { kind: 'aside', sid: asideSid },
    })
  })

  it('uses the attribute convention of the other slides when this slide has none', () => {
    const source = [
      '<body>',
      '<section class="slide" data-note="A">one</section>',
      '<section class="slide">two</section>',
      '<section class="slide" data-note="C">three</section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const ops = writeSlideNoteOps(source, map, sids, sids[1]!, 'added')
    expect(ops).toEqual([{ op: 'set_attr', sid: sids[1], name: 'data-note', value: 'added' }])
    const result = write(source, map, sids, 1, 'added')
    expect(result.note).toEqual({
      text: 'added',
      where: { kind: 'attr', name: 'data-note' },
    })
    expect(result.applied).toContain('<section class="slide" data-note="added">two</section>')
    expect(result.applied).toContain('<section class="slide" data-note="A">one</section>')
    expect(result.applied).toContain('<section class="slide" data-note="C">three</section>')
  })

  it('uses the aside convention of the other slides when this slide has none', () => {
    const source = [
      '<body>',
      '<section class="slide"><aside class="notes">one</aside></section>',
      '<section class="slide">two</section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const text = 'added\nline & <x>'
    const ops = writeSlideNoteOps(source, map, sids, sids[1]!, text)
    expect(ops).toEqual([
      {
        op: 'insert_html',
        sid: sids[1],
        position: 'append',
        html: '<aside class="notes">added<br>line &amp; &lt;x&gt;</aside>',
      },
    ])
    const applied = apply(source, map, ops)
    expect(applied).toContain(
      '<section class="slide">two<aside class="notes">added<br>line &amp; &lt;x&gt;</aside></section>',
    )
    expect(applied).toContain('<section class="slide"><aside class="notes">one</aside></section>')
    const next = buildParseMap(applied, 2, map)
    expect(readSlideNote(applied, next, sids[1]!).text).toBe(text)
    expect(readSlideNote(applied, next, sids[1]!).where?.kind).toBe('aside')
  })

  it('copies the speaker-notes div style when that is the convention', () => {
    const source = [
      '<body>',
      '<section class="slide"><div class="speaker-notes"><p>one</p></div></section>',
      '<section class="slide">two</section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const ops = writeSlideNoteOps(source, map, sids, sids[1]!, 'added')
    expect(ops[0]).toMatchObject({
      op: 'insert_html',
      sid: sids[1],
      position: 'append',
      html: '<div class="speaker-notes">added</div>',
    })
  })

  it('falls back to data-notes when the deck has no notes anywhere', () => {
    const source =
      '<body><section class="slide">one</section><section class="slide">two</section></body>'
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const ops = writeSlideNoteOps(source, map, sids, sids[1]!, 'fresh')
    expect(ops).toEqual([{ op: 'set_attr', sid: sids[1], name: 'data-notes', value: 'fresh' }])
    const applied = apply(source, map, ops)
    expect(applied).toBe(
      '<body><section class="slide">one</section><section class="slide" data-notes="fresh">two</section></body>',
    )
  })

  it('ignores script-made slides (null sids) when choosing the convention', () => {
    const source = [
      '<body>',
      '<section class="slide" data-note="A">one</section>',
      '<section class="slide">two</section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const withNull: Array<number | null> = [sids[0]!, null, sids[1]!]
    const ops = writeSlideNoteOps(source, map, withNull, sids[1]!, 'added')
    expect(ops).toEqual([{ op: 'set_attr', sid: sids[1], name: 'data-note', value: 'added' }])
  })

  it('normalizes CRLF input text and leaves CRLF source untouched around the patch', () => {
    const source =
      '<body>\r\n<section class="slide" data-notes="old">one</section>\r\n<section class="slide"><aside class="notes">two</aside></section>\r\n</body>'
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const result = write(source, map, sids, 0, 'a\r\nb')
    expect(result.note.text).toBe('a\nb')
    expect(
      result.applied.startsWith('<body>\r\n<section class="slide" data-notes="a\nb">one</section>'),
    ).toBe(true)
    expect(result.applied).toContain(
      '\r\n<section class="slide"><aside class="notes">two</aside></section>\r\n</body>',
    )
  })

  it('returns no ops for a slide sid that is not in the map', () => {
    const source = '<body><section class="slide">x</section></body>'
    const map = mapOf(source)
    expect(writeSlideNoteOps(source, map, [1], 99999, 'text')).toEqual([])
  })

  it('keeps everything outside the edited place byte-identical through compileOps + applyPatches', () => {
    const source = [
      '<!doctype html>',
      '<html>',
      '<head><style>.slide{color:red}</style></head>',
      '<body>',
      '  <section class="slide" data-notes="first">',
      '    <h1>One</h1>',
      '  </section>',
      '  <!-- a comment between slides -->',
      '  <section class="slide">',
      '    <h1>Two</h1>',
      '    <aside class="notes">second</aside>',
      '  </section>',
      '</body>',
      '</html>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const attrOps = writeSlideNoteOps(source, map, sids, sids[0]!, 'changed first')
    const compiledAttr = compileOps(source, map, attrOps)
    expect(compiledAttr.errors).toEqual([])
    expect(compiledAttr.patches).toHaveLength(1)
    const patch = compiledAttr.patches[0]!
    const slide0 = map.bySid.get(sids[0]!)!
    expect(patch.from).toBeGreaterThanOrEqual(slide0.startTag[0])
    expect(patch.to).toBeLessThanOrEqual(slide0.startTag[1])
    const appliedAttr = applyPatches(source, compiledAttr.patches)
    expect(appliedAttr.slice(0, patch.from)).toBe(source.slice(0, patch.from))
    expect(appliedAttr.slice(patch.from + patch.text.length)).toBe(source.slice(patch.to))

    const asideOps = writeSlideNoteOps(source, map, sids, sids[1]!, 'changed second')
    const compiledAside = compileOps(source, map, asideOps)
    expect(compiledAside.errors).toEqual([])
    expect(compiledAside.patches).toHaveLength(1)
    const asidePatch = compiledAside.patches[0]!
    expect(asidePatch.from).toBeGreaterThanOrEqual(slide0.inner[0])
    const appliedAside = applyPatches(source, compiledAside.patches)
    expect(appliedAside.slice(0, asidePatch.from)).toBe(source.slice(0, asidePatch.from))
    expect(appliedAside.slice(asidePatch.from + asidePatch.text.length)).toBe(
      source.slice(asidePatch.to),
    )
  })
})
