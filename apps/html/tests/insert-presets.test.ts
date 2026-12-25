import { describe, expect, it } from 'vitest'
import {
  INSERT_KINDS,
  insertOp,
  insertPresetHtml,
  type InsertLabels,
} from '../src/renderer/document/insert-presets'
import { compileOps } from '../src/renderer/document/ops'
import { buildParseMap } from '../src/renderer/document/parse-map'
import { applyPatches } from '../src/renderer/document/patch'

const LABELS: InsertLabels = {
  heading: 'New heading',
  paragraph: 'Type <here> & "there".',
  listItem: 'Item',
  button: 'Button',
  sectionTitle: 'Section',
  sectionBody: 'Body',
  imageAlt: '',
  tableHeaders: ['A', 'B', 'C'],
  tableCell: 'Cell',
}

const DOC = `<!doctype html>
<html>
<head><title>T</title></head>
<body>
  <section class="hero">
    <h1 id="title">Hello</h1>
    <p class="lead">First paragraph.</p>
  </section>
  <ul>
    <li>one</li>
    <li>two</li>
  </ul>
  <table><tbody><tr><td>cell</td></tr></tbody></table>
</body>
</html>
`

/** `tag` or `tag#n` (nth element with that tag, 1-based) */
function apply(text: string, pick: string | null, html: string) {
  const map = buildParseMap(text, 1)
  const [tag, nth = '1'] = (pick ?? '').split('#')
  const selected = pick ? map.elements.filter((e) => e.tag === tag)[Number(nth) - 1] : undefined
  if (pick) expect(selected).toBeDefined()
  const op = insertOp(map, selected, html)
  expect(op).not.toBeNull()
  const compiled = compileOps(text, map, [op!])
  expect(compiled.errors).toEqual([])
  return applyPatches(text, compiled.patches)
}

describe('insert presets', () => {
  it('every kind produces markup that parses back to exactly one new top-level element', () => {
    for (const kind of INSERT_KINDS) {
      const html = insertPresetHtml(kind, LABELS, { imageSrc: 'assets/a.png' })
      const next = apply(DOC, null, html)
      const before = buildParseMap(DOC, 1)
      const after = buildParseMap(next, 2)
      const body = after.elements.find((e) => e.tag === 'body')!
      const topLevelBefore = before.elements.filter((e) => e.depth === body.depth + 1).length
      const topLevelAfter = after.elements.filter((e) => e.depth === body.depth + 1).length
      expect(topLevelAfter, kind).toBe(topLevelBefore + 1)
      expect(after.errorCount, kind).toBe(before.errorCount)
    }
  })

  it('escapes placeholder text and the image source', () => {
    expect(insertPresetHtml('paragraph', LABELS)).toBe(
      '<p>Type &lt;here> &amp; &quot;there&quot;.</p>',
    )
    expect(insertPresetHtml('image', LABELS, { imageSrc: 'a"b.png' })).toContain(
      'src="a&quot;b.png"',
    )
  })

  it('lands right after the selected element, on its own line', () => {
    const next = apply(DOC, 'h1', '<p>x</p>')
    expect(next).toContain('<h1 id="title">Hello</h1>\n<p>x</p>\n    <p class="lead">')
  })

  it('appends to the body when nothing is selected', () => {
    const next = apply(DOC, null, '<hr>')
    expect(next).toMatch(/<\/table><hr>\n<\/body>|<\/table>\n<hr>\n<\/body>/)
    const after = buildParseMap(next, 2)
    const hr = after.elements.find((e) => e.tag === 'hr')!
    expect(after.bySid.get(hr.parentSid!)!.tag).toBe('body')
  })

  it('never puts a block between list items or table cells: it goes after the whole list / table', () => {
    for (const path of ['li#2', 'td']) {
      const next = apply(DOC, path, '<p>x</p>')
      const after = buildParseMap(next, 2)
      const p = after.elements.find((e) => e.tag === 'p' && !e.path.includes('section'))!
      expect(after.bySid.get(p.parentSid!)!.tag, path).toBe('body')
    }
  })

  it('without a body in the map, lands after the last top-level content element', () => {
    const text = '<div>only</div>'
    const map = buildParseMap(text, 1)
    const stripped = { ...map, elements: map.elements.filter((e) => e.tag !== 'body') }
    const div = stripped.elements.find((e) => e.tag === 'div')!
    expect(insertOp(stripped, undefined, '<p>x</p>')).toEqual({
      op: 'insert_html',
      sid: div.sid,
      position: 'after',
      html: '\n<p>x</p>',
    })
  })

  it('the table preset has one header row and two body rows with a cell per header', () => {
    const next = apply(DOC, null, insertPresetHtml('table', LABELS))
    const after = buildParseMap(next, 2)
    const tables = after.elements.filter((e) => e.tag === 'table')
    expect(tables).toHaveLength(2)
    const fresh = tables[1]!
    const inside = (tag: string) =>
      after.elements.filter(
        (e) => e.tag === tag && e.range[0] > fresh.range[0] && e.range[1] < fresh.range[1],
      )
    expect(inside('th')).toHaveLength(3)
    expect(inside('td')).toHaveLength(6)
    expect(inside('tr')).toHaveLength(3)
  })

  it('the table preset sizes to the picked columns and body rows', () => {
    const html = insertPresetHtml(
      'table',
      { ...LABELS, tableHeaders: ['A', 'B'] },
      { tableBodyRows: 4 },
    )
    const next = apply(DOC, null, html)
    const after = buildParseMap(next, 2)
    const fresh = after.elements.filter((e) => e.tag === 'table')[1]!
    const inside = (tag: string) =>
      after.elements.filter(
        (e) => e.tag === tag && e.range[0] > fresh.range[0] && e.range[1] < fresh.range[1],
      )
    expect(inside('th')).toHaveLength(2)
    expect(inside('td')).toHaveLength(8)
    expect(inside('tr')).toHaveLength(5)
  })

  it('documents without an explicit body still get an insert point', () => {
    const at = (doc: string) => {
      const map = buildParseMap(doc, 1)
      const op = insertOp(map, undefined, '<p>x</p>')
      return op && op.op === 'insert_html'
        ? { tag: map.bySid.get(op.sid)!.tag, position: op.position }
        : op
    }
    expect(at('<h1>x</h1><p>y</p>')).toEqual({ tag: 'p', position: 'after' })
    expect(
      at('<!doctype html><html><head><title>t</title></head><h1>x</h1><p>y</p></html>'),
    ).toEqual({
      tag: 'p',
      position: 'after',
    })
    expect(at('<html><head><title>t</title></head></html>')).toEqual({
      tag: 'head',
      position: 'after',
    })
    expect(at('<html><body><main><h1>a</h1></main></body></html>')).toEqual({
      tag: 'main',
      position: 'append',
    })
    expect(at('just text')).toBeNull()
  })

  it('writes inline font sizes when fontPx is given, and nothing when it is not', () => {
    const fontPx = { heading: 56, body: 28 }
    expect(insertPresetHtml('heading', LABELS)).toBe('<h2>New heading</h2>')
    expect(insertPresetHtml('heading', LABELS, { fontPx })).toBe(
      '<h2 style="font-size: 56px;">New heading</h2>',
    )
    expect(insertPresetHtml('paragraph', LABELS)).toBe(
      '<p>Type &lt;here> &amp; &quot;there&quot;.</p>',
    )
    expect(insertPresetHtml('paragraph', LABELS, { fontPx })).toBe(
      '<p style="font-size: 28px;">Type &lt;here> &amp; &quot;there&quot;.</p>',
    )
    expect(insertPresetHtml('list', LABELS, { fontPx })).toContain('<ul style="font-size: 28px;">')
    expect(insertPresetHtml('button', LABELS, { fontPx })).toBe(
      '<button type="button" style="font-size: 28px;">Button</button>',
    )
    expect(insertPresetHtml('table', LABELS, { fontPx })).toContain(
      '<table style="width: 100%; border-collapse: collapse; font-size: 28px;">',
    )
    expect(insertPresetHtml('section', LABELS)).toBe(
      '<section style="padding: 32px 24px;">\n  <h2>Section</h2>\n  <p>Body</p>\n</section>',
    )
    expect(insertPresetHtml('section', LABELS, { fontPx })).toBe(
      '<section style="padding: 32px 24px; font-size: 28px;">\n  <h2 style="font-size: 56px;">Section</h2>\n  <p style="font-size: 28px;">Body</p>\n</section>',
    )
    expect(insertPresetHtml('image', LABELS, { imageSrc: 'a.png' })).toBe(
      insertPresetHtml('image', LABELS, { imageSrc: 'a.png', fontPx }),
    )
    expect(insertPresetHtml('divider', LABELS)).toBe(
      insertPresetHtml('divider', LABELS, { fontPx }),
    )
  })

  it('sized presets still parse to exactly one new top-level element', () => {
    for (const kind of INSERT_KINDS) {
      const html = insertPresetHtml(kind, LABELS, {
        imageSrc: 'assets/a.png',
        fontPx: { heading: 56, body: 28 },
      })
      expect(() => apply(DOC, null, html), kind).not.toThrow()
    }
  })
})

const DECK = `<!doctype html>
<html>
<head><title>Deck</title></head>
<body>
  <div class="deck">
    <section class="slide" id="s1">
      <h1>One</h1>
      <p>Body</p>
    </section>
    <section class="slide" id="s2">
      <h2>Two</h2>
    </section>
  </div>
</body>
</html>
`

function deckSetup() {
  const map = buildParseMap(DECK, 1)
  const slides = map.elements.filter((e) => e.tag === 'section')
  const pick = (tag: string, nth = 1) => map.elements.filter((e) => e.tag === tag)[nth - 1]
  return { map, slides, pick }
}

function applyOp(text: string, op: NonNullable<ReturnType<typeof insertOp>>) {
  const map = buildParseMap(text, 1)
  const compiled = compileOps(text, map, [op])
  expect(compiled.errors).toEqual([])
  return applyPatches(text, compiled.patches)
}

describe('insertOp with a shown slide', () => {
  it('appends inside the shown slide when nothing is selected', () => {
    const { map, slides } = deckSetup()
    const op = insertOp(map, undefined, '<p>new</p>', slides[0]!.sid)
    expect(op).toEqual({
      op: 'insert_html',
      sid: slides[0]!.sid,
      position: 'append',
      html: '<p>new</p>\n',
    })
    const next = applyOp(DECK, op!)
    const after = buildParseMap(next, 2)
    const firstSlide = after.elements.filter((e) => e.tag === 'section')[0]!
    const fresh = after.elements.filter((e) => e.tag === 'p').at(-1)!
    expect(after.bySid.get(fresh.parentSid!)!.sid).toBe(firstSlide.sid)
    expect(fresh.range[0]).toBeGreaterThan(firstSlide.range[0])
    expect(fresh.range[1]).toBeLessThan(firstSlide.range[1])
    const secondSlide = after.elements.filter((e) => e.tag === 'section')[1]!
    expect(secondSlide.range[1] - secondSlide.range[0]).toBeGreaterThan(0)
    expect(next).toContain('<p>new</p>')
  })

  it('appends inside the shown slide when the slide itself is selected', () => {
    const { map, slides } = deckSetup()
    const op = insertOp(map, slides[0], '<hr>', slides[0]!.sid)
    expect(op).toEqual({
      op: 'insert_html',
      sid: slides[0]!.sid,
      position: 'append',
      html: '<hr>\n',
    })
    const next = applyOp(DECK, op!)
    const after = buildParseMap(next, 2)
    const hr = after.elements.find((e) => e.tag === 'hr')!
    expect(after.bySid.get(hr.parentSid!)!.tag).toBe('section')
  })

  it('appends inside the shown slide for a wrapper or body selected over the slides', () => {
    const { map, slides, pick } = deckSetup()
    const wrapper = pick('div')!
    const body = pick('body')!
    for (const selected of [wrapper, body]) {
      const op = insertOp(map, selected, '<p>x</p>', slides[1]!.sid)
      expect(op?.op).toBe('insert_html')
      if (op?.op === 'insert_html') {
        expect(op.sid).toBe(slides[1]!.sid)
        expect(op.position).toBe('append')
        expect(op.html).toBe('<p>x</p>\n')
      }
      const next = applyOp(DECK, op!)
      const after = buildParseMap(next, 2)
      const p = after.elements.filter((e) => e.tag === 'p').at(-1)!
      expect(after.bySid.get(p.parentSid!)!.tag, selected.tag).toBe('section')
    }
  })

  it('keeps landing after an element selected inside the slide', () => {
    const { map, slides, pick } = deckSetup()
    const h1 = pick('h1')!
    expect(insertOp(map, h1, '<p>x</p>', slides[0]!.sid)).toEqual({
      op: 'insert_html',
      sid: h1.sid,
      position: 'after',
      html: '\n<p>x</p>',
    })
  })

  it('keeps landing after another selected slide, not inside the shown one', () => {
    const { map, slides } = deckSetup()
    expect(insertOp(map, slides[1], '<p>x</p>', slides[0]!.sid)).toEqual({
      op: 'insert_html',
      sid: slides[1]!.sid,
      position: 'after',
      html: '\n<p>x</p>',
    })
  })

  it('behaves as before when the slide sid is unknown or missing', () => {
    const { map, pick } = deckSetup()
    const body = pick('body')!
    expect(insertOp(map, undefined, '<hr>', 99999)).toEqual({
      op: 'insert_html',
      sid: body.sid,
      position: 'append',
      html: '<hr>\n',
    })
    expect(insertOp(map, undefined, '<hr>')).toEqual(insertOp(map, undefined, '<hr>', 99999))
    expect(insertOp(map, undefined, '<hr>', body.sid)).toEqual({
      op: 'insert_html',
      sid: body.sid,
      position: 'append',
      html: '<hr>\n',
    })
  })
})
