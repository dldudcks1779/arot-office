import { describe, expect, it } from 'vitest'
import {
  ELEMENT_CLIP_MARK,
  elementClip,
  pasteHtml,
  pasteOp,
} from '../src/renderer/document/element-clipboard'
import { insertOp } from '../src/renderer/document/insert-presets'
import { compileOps, type HtmlOp } from '../src/renderer/document/ops'
import { buildParseMap } from '../src/renderer/document/parse-map'
import { applyPatches } from '../src/renderer/document/patch'

const DOC = `<!doctype html>
<html>
<head><title>Doc</title></head>
<body>
  <main>
    <section class="slide" id="s1">
      <div class="card" id="card">
        <h2>Card &amp; title</h2>
        <p>Hello <b>world</b></p>
      </div>
      <p id="note">Second <em>note</em></p>
    </section>
    <section class="slide" id="s2"><p>Other</p></section>
  </main>
</body>
</html>
`

const EMPTY = '<main><section class="slide"></section></main>'

const CLIP_SOURCE = `<div class="card" id="card"><a href="#card">go</a><label for="card">lbl</label><span aria-labelledby="card other" id="other">x</span><svg><use xlink:href="#card"/><rect style="clip-path: url(#card)" fill="url(#card)"/></svg></div>`

const TARGET = `<html><body><main><section id="s1"><div id="card">old</div><div id="card-copy">old copy</div></section></main></body></html>`

const DECK = `<!doctype html>
<html>
<head><title>Deck</title></head>
<body>
  <div class="deck">
    <section class="slide" id="s1">
      <ul><li id="l1">one</li><li id="l2">two</li></ul>
      <table><tbody><tr id="r1"><td id="c1">a</td><td> b</td></tr><tr id="r2"><td>c</td></tr></tbody></table>
    </section>
    <section class="slide" id="s2"><p>Two</p></section>
  </div>
</body>
</html>
`

function applyOp(text: string, op: HtmlOp) {
  const map = buildParseMap(text, 1)
  const compiled = compileOps(text, map, [op])
  expect(compiled.errors).toEqual([])
  return applyPatches(text, compiled.patches)
}

describe('elementClip', () => {
  it('returns null when nothing usable is selected', () => {
    const map = buildParseMap(DOC, 1)
    expect(elementClip(DOC, map, [])).toBeNull()
    expect(elementClip(DOC, map, [99999])).toBeNull()
    expect(elementClip(DOC, map, [-1])).toBeNull()
  })

  it('carries the mark, the exact element source and its visible text', () => {
    const map = buildParseMap(DOC, 1)
    const card = map.elements.find((e) => e.tag === 'div')!
    const source = DOC.slice(card.range[0], card.range[1])
    const clip = elementClip(DOC, map, [card.sid])!
    expect(clip.html.startsWith(ELEMENT_CLIP_MARK)).toBe(true)
    expect(clip.html).toContain(source)
    expect(clip.text).toBe('Card & title\nHello world')
    expect(pasteHtml(EMPTY, clip, true)).toBe(source)
  })

  it('puts multiple elements in document order and joins their text with newlines', () => {
    const map = buildParseMap(DOC, 1)
    const card = map.elements.find((e) => e.tag === 'div')!
    const note = map.elements.filter((e) => e.tag === 'p')[1]!
    const cardSource = DOC.slice(card.range[0], card.range[1])
    const noteSource = DOC.slice(note.range[0], note.range[1])
    const clip = elementClip(DOC, map, [note.sid, card.sid])!
    expect(clip.text).toBe('Card & title\nHello world\nSecond note')
    expect(pasteHtml(EMPTY, clip, true)).toBe(`${cardSource}\n${noteSource}`)
    const same = elementClip(DOC, map, [card.sid, note.sid])!
    expect(same).toEqual(clip)
  })

  it('ignores duplicate sids and elements nested inside another selected one', () => {
    const map = buildParseMap(DOC, 1)
    const card = map.elements.find((e) => e.tag === 'div')!
    const h2 = map.elements.find((e) => e.tag === 'h2')!
    const source = DOC.slice(card.range[0], card.range[1])
    expect(pasteHtml(EMPTY, elementClip(DOC, map, [card.sid, card.sid])!, true)).toBe(source)
    expect(pasteHtml(EMPTY, elementClip(DOC, map, [h2.sid, card.sid])!, true)).toBe(source)
  })

  it('handles elements without visible text', () => {
    const text = '<main><div id="empty"><img src="a.png" alt=""></div></main>'
    const map = buildParseMap(text, 1)
    const div = map.elements.find((e) => e.tag === 'div')!
    const clip = elementClip(text, map, [div.sid])!
    expect(clip.text).toBe('')
    expect(clip.html).toContain('<div id="empty"><img src="a.png" alt=""></div>')
  })
})

describe('pasteHtml with our own html', () => {
  const map = buildParseMap(CLIP_SOURCE, 1)
  const div = map.elements.find((e) => e.tag === 'div')!
  const clip = elementClip(CLIP_SOURCE, map, [div.sid])!

  it('comes back exactly when the ids are free', () => {
    expect(pasteHtml(EMPTY, clip, true)).toBe(CLIP_SOURCE)
  })

  it('survives the Windows CF_HTML wrapper around the html read back', () => {
    const header = 'Version:0.9\r\nStartHTML:0000000105\r\nEndHTML:0000000250\r\n'
    const wrapped = `${header}<html><body><!--StartFragment-->${clip.html}<!--EndFragment--></body></html>`
    expect(pasteHtml(EMPTY, { html: wrapped, text: clip.text }, true)).toBe(CLIP_SOURCE)
    const noHeader = `<html><body><!--StartFragment-->${clip.html}<!--EndFragment--></body></html>`
    expect(pasteHtml(EMPTY, { html: noHeader, text: clip.text }, true)).toBe(CLIP_SOURCE)
    const openOnly = `Version:0.9\r\nStartHTML:1\r\n<!--StartFragment-->${clip.html}`
    expect(pasteHtml(EMPTY, { html: openOnly, text: clip.text }, true)).toBe(CLIP_SOURCE)
  })

  it('renames colliding ids and rewrites the references inside the clip', () => {
    const out = pasteHtml(TARGET, clip, true)!
    expect(out).toContain('id="card-copy-2"')
    expect(out).not.toContain('id="card"')
    expect(out).toContain('href="#card-copy-2"')
    expect(out).toContain('for="card-copy-2"')
    expect(out).toContain('aria-labelledby="card-copy-2 other"')
    expect(out).toContain('id="other"')
    expect(out).toContain('xlink:href="#card-copy-2"')
    expect(out).toContain('style="clip-path: url(#card-copy-2)"')
    expect(out).toContain('fill="url(#card-copy-2)"')
    expect(out).not.toContain('#card"')
  })

  it('does not pick an id the clip itself already uses', () => {
    const two = '<div id="card">a</div><span id="card-copy">b</span>'
    const twoMap = buildParseMap(two, 1)
    const ids = twoMap.elements.filter((e) => e.tag === 'div' || e.tag === 'span').map((e) => e.sid)
    const twoClip = elementClip(two, twoMap, ids)!
    const target = '<main><p id="card">old</p></main>'
    const out = pasteHtml(target, twoClip, true)!
    expect(out).toContain('id="card-copy-2"')
    expect(out).toContain('id="card-copy"')
  })

  it('keeps the exact source of the clip when ids are free, including entities and comments', () => {
    const source = `<div class="a" data-x='1'>\n  <!-- keep -->\n  <p>hi &amp; bye</p>\n</div>`
    const map2 = buildParseMap(source, 1)
    const el = map2.elements.find((e) => e.tag === 'div')!
    const own = elementClip(source, map2, [el.sid])!
    expect(pasteHtml('<main></main>', own, true)).toBe(source)
  })

  it('treats marked html as foreign unless the host says the clip is trusted', () => {
    const marked = `${ELEMENT_CLIP_MARK}<div data-x='1'><!-- keep --><p>Hi</p></div><!--/ieumoffice-element-clip-->`
    expect(pasteHtml('', { html: marked, text: 'ignored' }, false)).toBe(
      '<div data-x="1"><p>Hi</p></div>',
    )
    expect(pasteHtml('', { html: marked, text: 'ignored' })).toBe('<div data-x="1"><p>Hi</p></div>')
    expect(pasteHtml('', { html: marked, text: 'ignored' }, true)).toBe(
      `<div data-x='1'><!-- keep --><p>Hi</p></div>`,
    )
  })

  it('strips a script that carries the mark when the clip is not trusted', () => {
    const fake = `${ELEMENT_CLIP_MARK}<script>evil()</script><p>ok</p><!--/ieumoffice-element-clip-->`
    expect(pasteHtml('', { html: fake, text: '' })).toBe('<p>ok</p>')
    const inside = `<script>var s = "${ELEMENT_CLIP_MARK}";evil()</script><p>ok</p><!--/ieumoffice-element-clip-->`
    expect(pasteHtml('', { html: inside, text: '' })).toBe('<p>ok</p>')
    const onlyScript = `${ELEMENT_CLIP_MARK}<script>evil()</script><!--/ieumoffice-element-clip-->`
    expect(pasteHtml('', { html: onlyScript, text: 'text & more' })).toBe('<p>text &amp; more</p>')
  })
})

describe('pasteHtml with foreign html', () => {
  it('takes body content and strips dangerous elements, attributes and urls', () => {
    const dirty = `<!doctype html><html><head><title>Bad</title><style>p{color:red}</style><script>evil()</script><meta charset="utf-8"><link rel="stylesheet" href="x.css"></head><body><h1 onclick="evil()">Title</h1><p>Safe <b>bold</b></p><script>bad()</script><style>.x{}</style><iframe src="https://example.com"></iframe><object data="x"></object><embed src="x"><link href="x"><meta name="x"><a href="javascript:alert(1)">js</a><a href=" JaVa\tScRiPt:alert(1)">js2</a><a href="java&#115;cript:alert(1)">js3</a><img src="vbscript:x" onerror="x"><a href="data:text/html,hi">data</a><a href="data:text/plain,hi">data2</a><p style="background:url(javascript:alert(1))">styled</p><button formaction="javascript:evil()">b</button><a href="https://example.com/ok">ok</a></body></html>`
    const out = pasteHtml('', { html: dirty, text: 'ignored' })!
    expect(out).not.toMatch(/<(script|style|iframe|object|embed|link|meta)\b/i)
    expect(out).not.toMatch(/\son\w+\s*=/i)
    expect(out).not.toMatch(/javascript:|vbscript:|data:text/i)
    expect(out).not.toContain('Bad')
    expect(out).not.toContain('color:red')
    expect(out).not.toContain('evil()')
    expect(out).not.toContain('background:')
    expect(out).not.toContain('formaction')
    expect(out).toBe(
      '<h1>Title</h1><p>Safe <b>bold</b></p><a>js</a><a>js2</a><a>js3</a><img><a>data</a><a>data2</a><p>styled</p><button>b</button><a href="https://example.com/ok">ok</a>',
    )
  })

  it('handles fragments, CF_HTML wrappers and safe data image urls', () => {
    expect(pasteHtml('', { html: '<p>Hi <i>there</i></p><script>x</script>', text: '' })).toBe(
      '<p>Hi <i>there</i></p>',
    )
    const wrapped =
      'Version:0.9\r\nStartHTML:1\r\n<html><body><!--StartFragment--><p>Wrapped</p><script>bad()</script><!--EndFragment--></body></html>'
    expect(pasteHtml('', { html: wrapped, text: '' })).toBe('<p>Wrapped</p>')
    expect(
      pasteHtml('', {
        html: '<img src="data:image/png;base64,AAAA" srcset="https://ok/a.png 1x, javascript:alert(1) 2x" alt="x">',
        text: '',
      }),
    ).toBe('<img src="data:image/png;base64,AAAA" alt="x">')
  })

  it('falls back to escaped paragraphs for text-only input', () => {
    expect(pasteHtml('', { html: '', text: 'first & <tag>\n\n  second line  \n' })).toBe(
      '<p>first &amp; &lt;tag&gt;</p>\n<p>second line</p>',
    )
    expect(pasteHtml('', { html: '   \n ', text: 'only text' })).toBe('<p>only text</p>')
    expect(pasteHtml('', { html: '<script>bad()</script>', text: 'fallback & text' })).toBe(
      '<p>fallback &amp; text</p>',
    )
    expect(pasteHtml('', { html: 'line one\nline two', text: 'ignored' })).toBe(
      '<p>line one</p>\n<p>line two</p>',
    )
    expect(pasteHtml('', { html: '<meta charset="utf-8">', text: 'from text' })).toBe(
      '<p>from text</p>',
    )
  })

  it('returns null when there is nothing usable', () => {
    expect(pasteHtml('', { html: '', text: '' })).toBeNull()
    expect(pasteHtml('', { html: '   ', text: ' \n \n ' })).toBeNull()
    expect(pasteHtml('', { html: '<script>bad()</script>', text: '' })).toBeNull()
    expect(pasteHtml('', { html: '<!-- only a comment -->', text: '' })).toBeNull()
  })
})

describe('pasteOp', () => {
  function setup() {
    const map = buildParseMap(DECK, 1)
    const slides = map.elements.filter((e) => e.tag === 'section')
    const li = map.elements.filter((e) => e.tag === 'li')
    const td = map.elements.filter((e) => e.tag === 'td')
    const tr = map.elements.filter((e) => e.tag === 'tr')
    const wrapper = map.elements.find((e) => e.tag === 'div')!
    return { map, slides, li, td, tr, wrapper }
  }

  it('returns null for empty html', () => {
    const { map, slides } = setup()
    expect(pasteOp(map, undefined, '   ', slides[0]!.sid)).toBeNull()
  })

  it('lands inside the shown slide when nothing, the slide or a wrapper is selected', () => {
    const { map, slides, wrapper } = setup()
    const html = '<p>x</p>'
    const inside = {
      op: 'insert_html',
      sid: slides[0]!.sid,
      position: 'append',
      html: '<p>x</p>\n',
    }
    expect(pasteOp(map, undefined, html, slides[0]!.sid)).toEqual(inside)
    expect(pasteOp(map, slides[0], html, slides[0]!.sid)).toEqual(inside)
    expect(pasteOp(map, wrapper, html, slides[0]!.sid)).toEqual(inside)
    expect(pasteOp(map, undefined, html, slides[0]!.sid)).toEqual(
      insertOp(map, undefined, html, slides[0]!.sid),
    )
  })

  it('lands after the selection for elements inside or in place of the selection', () => {
    const { map, slides } = setup()
    const p = map.elements.find((e) => e.tag === 'p')!
    expect(pasteOp(map, p, '<p>x</p>', slides[0]!.sid)).toEqual({
      op: 'insert_html',
      sid: p.sid,
      position: 'after',
      html: '\n<p>x</p>',
    })
    expect(pasteOp(map, slides[1], '<p>x</p>', slides[0]!.sid)).toEqual({
      op: 'insert_html',
      sid: slides[1]!.sid,
      position: 'after',
      html: '\n<p>x</p>',
    })
  })

  it('puts a pasted list item right after the selected list item', () => {
    const { map, li } = setup()
    const op = pasteOp(map, li[0], '<li>new</li>')
    expect(op).toEqual({
      op: 'insert_html',
      sid: li[0]!.sid,
      position: 'after',
      html: '\n<li>new</li>',
    })
    const next = applyOp(DECK, op!)
    expect(next.indexOf('<li id="l1">one</li>')).toBeLessThan(next.indexOf('<li>new</li>'))
    expect(next.indexOf('<li>new</li>')).toBeLessThan(next.indexOf('<li id="l2">two</li>'))
    const after = buildParseMap(next, 2)
    const fresh = after.elements.find(
      (e) => e.tag === 'li' && next.slice(e.range[0], e.range[1]).includes('new'),
    )!
    expect(after.bySid.get(fresh.parentSid!)!.tag).toBe('ul')
    expect(pasteOp(map, li[0], '\n<li>spaced</li>\n')).toMatchObject({ sid: li[0]!.sid })
  })

  it('puts a pasted cell or row right after the selected part of the same kind', () => {
    const { map, td, tr } = setup()
    const cellOp = pasteOp(map, td[0], '<td>new cell</td>')
    expect(cellOp).toEqual({
      op: 'insert_html',
      sid: td[0]!.sid,
      position: 'after',
      html: '\n<td>new cell</td>',
    })
    const withCell = applyOp(DECK, cellOp!)
    expect(withCell.indexOf('<td id="c1">a</td>')).toBeLessThan(
      withCell.indexOf('<td>new cell</td>'),
    )
    expect(withCell.indexOf('<td>new cell</td>')).toBeLessThan(withCell.indexOf('<td> b</td>'))
    const afterCell = buildParseMap(withCell, 2)
    const freshCell = afterCell.elements.find(
      (e) => e.tag === 'td' && withCell.slice(e.range[0], e.range[1]).includes('new cell'),
    )!
    expect(afterCell.bySid.get(freshCell.parentSid!)!.tag).toBe('tr')

    const rowOp = pasteOp(map, tr[0], '<tr><td>row</td></tr>')
    expect(rowOp).toEqual({
      op: 'insert_html',
      sid: tr[0]!.sid,
      position: 'after',
      html: '\n<tr><td>row</td></tr>',
    })
    const withRow = applyOp(DECK, rowOp!)
    expect(withRow.indexOf('<tr id="r1">')).toBeLessThan(withRow.indexOf('<tr><td>row</td></tr>'))
    expect(withRow.indexOf('<tr><td>row</td></tr>')).toBeLessThan(withRow.indexOf('<tr id="r2">'))
    const afterRow = buildParseMap(withRow, 2)
    const freshRow = afterRow.elements.find(
      (e) => e.tag === 'tr' && withRow.slice(e.range[0], e.range[1]).includes('row'),
    )!
    expect(afterRow.bySid.get(freshRow.parentSid!)!.tag).toBe('tbody')
  })

  it('keeps the existing rule for other elements and other kinds of parts', () => {
    const { map, li, td } = setup()
    const block = pasteOp(map, li[0], '<p>x</p>')!
    expect(block.op).toBe('insert_html')
    if (block.op === 'insert_html') {
      expect(block.sid).not.toBe(li[0]!.sid)
      expect(block.position).toBe('after')
    }
    const next = applyOp(DECK, block)
    expect(next.indexOf('</ul>')).toBeLessThan(next.indexOf('<p>x</p>'))
    expect(next.indexOf('<p>x</p>')).toBeLessThan(next.indexOf('<table>'))
    const after = buildParseMap(next, 2)
    const p = after.elements.find(
      (e) => e.tag === 'p' && next.slice(e.range[0], e.range[1]) === '<p>x</p>',
    )!
    expect(after.bySid.get(p.parentSid!)!.tag).toBe('section')

    const list = pasteOp(map, li[0], '<ul><li>inner</li></ul>')!
    const withList = applyOp(DECK, list)
    expect(withList).toContain('</ul>\n<ul><li>inner</li></ul>')
    const afterList = buildParseMap(withList, 2)
    const freshList = afterList.elements.filter((e) => e.tag === 'ul')[1]!
    expect(afterList.bySid.get(freshList.parentSid!)!.tag).toBe('section')

    const div = pasteOp(map, td[0], '<div>x</div>')!
    const withDiv = applyOp(DECK, div)
    expect(withDiv.indexOf('</table>')).toBeLessThan(withDiv.indexOf('<div>x</div>'))
    const afterDiv = buildParseMap(withDiv, 2)
    const freshDiv = afterDiv.elements.find((e) => e.tag === 'div' && e.path.includes('section'))!
    expect(afterDiv.bySid.get(freshDiv.parentSid!)!.tag).toBe('section')
  })

  it('works with html prepared by pasteHtml (copy, paste, apply)', () => {
    const map = buildParseMap(DECK, 1)
    const slides = map.elements.filter((e) => e.tag === 'section')
    const clipMap = buildParseMap(CLIP_SOURCE, 1)
    const div = clipMap.elements.find((e) => e.tag === 'div')!
    const clip = elementClip(CLIP_SOURCE, clipMap, [div.sid])!
    const html = pasteHtml(DECK, clip, true)!
    expect(html).toContain('id="card"')
    const op = pasteOp(map, li(map), html, slides[0]!.sid)!
    const next = applyOp(DECK, op)
    expect(next).toContain(CLIP_SOURCE)
    const after = buildParseMap(next, 2)
    const pasted = after.elements.find(
      (e) => e.tag === 'div' && next.slice(e.range[0], e.range[1]) === CLIP_SOURCE,
    )!
    expect(after.bySid.get(pasted.parentSid!)!.tag).toBe('section')

    const foreign = pasteHtml('', { html: '<p onclick="x()">Hi</p>', text: '' })!
    expect(foreign).toBe('<p>Hi</p>')
    const foreignOp = pasteOp(map, undefined, foreign, slides[0]!.sid)!
    const withForeign = applyOp(DECK, foreignOp)
    expect(withForeign).toContain('<p>Hi</p>')
    const afterForeign = buildParseMap(withForeign, 2)
    const pastedP = afterForeign.elements.find(
      (e) => e.tag === 'p' && withForeign.slice(e.range[0], e.range[1]) === '<p>Hi</p>',
    )!
    expect(afterForeign.bySid.get(pastedP.parentSid!)!.tag).toBe('section')
  })
})

function li(map: ReturnType<typeof buildParseMap>) {
  const first = map.elements.find((e) => e.tag === 'li')!
  return first
}
