import { describe, expect, it } from 'vitest'
import { buildParseMap, type ParseMap } from '../src/renderer/document/parse-map'
import { compileOps, type HtmlOp } from '../src/renderer/document/ops'
import { applyPatches } from '../src/renderer/document/patch'
import {
  addSlideOps,
  duplicateSlideOps,
  moveSlideOps,
  removeSlideOps,
} from '../src/renderer/document/slide-ops'

function mapOf(source: string): ParseMap {
  return buildParseMap(source, 1)
}

function classTokens(tag: string): string[] {
  const m = /\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/.exec(tag)
  if (!m) return []
  return (m[1] ?? m[2] ?? m[3] ?? '').split(/\s+/).filter(Boolean)
}

/** sids of the `<section class="slide">` elements, in document order */
function slideSids(source: string, map: ParseMap): number[] {
  const out: number[] = []
  for (const entry of map.elements) {
    if (entry.tag !== 'section') continue
    const tag = source.slice(entry.startTag[0], entry.startTag[1])
    if (classTokens(tag).includes('slide')) out.push(entry.sid)
  }
  return out
}

function apply(source: string, map: ParseMap, ops: HtmlOp[]): string {
  const compiled = compileOps(source, map, ops)
  expect(compiled.errors).toEqual([])
  return applyPatches(source, compiled.patches)
}

function reparse(source: string, map: ParseMap): ParseMap {
  return buildParseMap(source, map.version + 1, map)
}

function startTagOf(source: string, map: ParseMap, sid: number): string {
  const entry = map.bySid.get(sid)!
  return source.slice(entry.startTag[0], entry.startTag[1])
}

/** the text of each slide, in document order (sid matching is positional, not identity) */
function slideTexts(source: string, map: ParseMap): string[] {
  return slideSids(source, map).map((sid) => {
    const entry = map.bySid.get(sid)!
    return source
      .slice(entry.inner[0], entry.inner[1])
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  })
}

function slideTagByText(source: string, map: ParseMap, needle: string): string {
  for (const sid of slideSids(source, map)) {
    const entry = map.bySid.get(sid)!
    if (source.slice(entry.inner[0], entry.inner[1]).includes(needle)) {
      return source.slice(entry.startTag[0], entry.startTag[1])
    }
  }
  throw new Error(`no slide contains ${needle}`)
}

const DECK = [
  '<!doctype html>',
  '<html>',
  '<body>',
  '  <main>',
  '    <section class="slide active" id="intro" data-notes="hello">',
  '      <h1 class="title">Intro</h1>',
  '      <p>First slide</p>',
  '    </section>',
  '    <section class="slide" id="body">',
  '      <h2 class="sub">Body</h2>',
  '      <p>Second slide</p>',
  '    </section>',
  '    <section class="slide" id="end">',
  '      <p>Third slide</p>',
  '    </section>',
  '  </main>',
  '</body>',
  '</html>',
  '',
].join('\n')

describe('duplicateSlideOps', () => {
  it('inserts a copy after the slide, drops the shown class and keeps the rest byte-identical', () => {
    const map = mapOf(DECK)
    const sids = slideSids(DECK, map)
    const ops = duplicateSlideOps(DECK, map, sids, 0)
    expect(ops).not.toBeNull()
    expect(ops!.map((op) => op.op)).toEqual(['insert_html'])
    const applied = apply(DECK, map, ops!)
    expect(applied).toBe(
      [
        '<!doctype html>',
        '<html>',
        '<body>',
        '  <main>',
        '    <section class="slide active" id="intro" data-notes="hello">',
        '      <h1 class="title">Intro</h1>',
        '      <p>First slide</p>',
        '    </section>',
        '    <section class="slide" id="intro-2" data-notes="hello">',
        '      <h1 class="title">Intro</h1>',
        '      <p>First slide</p>',
        '    </section>',
        '    <section class="slide" id="body">',
        '      <h2 class="sub">Body</h2>',
        '      <p>Second slide</p>',
        '    </section>',
        '    <section class="slide" id="end">',
        '      <p>Third slide</p>',
        '    </section>',
        '  </main>',
        '</body>',
        '</html>',
        '',
      ].join('\n'),
    )
    const next = reparse(applied, map)
    const nextSids = slideSids(applied, next)
    expect(nextSids).toHaveLength(4)
    expect(slideTexts(applied, next)).toEqual([
      'Intro First slide',
      'Intro First slide',
      'Body Second slide',
      'Third slide',
    ])
    expect(classTokens(startTagOf(applied, next, nextSids[1]!))).not.toContain('active')
    expect(classTokens(startTagOf(applied, next, nextSids[0]!))).toContain('active')
    expect(startTagOf(applied, next, nextSids[0]!)).toBe(
      '<section class="slide active" id="intro" data-notes="hello">',
    )
  })

  it('leaves the shown class off a duplicated hidden slide and keeps its hidden state', () => {
    const map = mapOf(DECK)
    const sids = slideSids(DECK, map)
    const applied = apply(DECK, map, duplicateSlideOps(DECK, map, sids, 1)!)
    const next = reparse(applied, map)
    const nextSids = slideSids(applied, next)
    expect(nextSids).toHaveLength(4)
    const copyTag = startTagOf(applied, next, nextSids[2]!)
    expect(classTokens(copyTag)).toEqual(['slide'])
    expect(copyTag).toContain('id="body-2"')
    expect(classTokens(startTagOf(applied, next, nextSids[1]!))).toEqual(['slide'])
    expect(applied).toContain('      <h2 class="sub">Body</h2>\n      <p>Second slide</p>')
  })

  it('copies inline display:none to a copy of the shown slide, leaving other declarations', () => {
    const source = [
      '<body>',
      '  <section class="slide active">',
      '    <p>one</p>',
      '  </section>',
      '  <section class="slide" style="display: none; color: red">',
      '    <p>two</p>',
      '  </section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const applied = apply(source, map, duplicateSlideOps(source, map, sids, 0)!)
    expect(applied).toBe(
      [
        '<body>',
        '  <section class="slide active">',
        '    <p>one</p>',
        '  </section>',
        '  <section class="slide" style="display: none">',
        '    <p>one</p>',
        '  </section>',
        '  <section class="slide" style="display: none; color: red">',
        '    <p>two</p>',
        '  </section>',
        '</body>',
      ].join('\n'),
    )
  })

  it('copies hidden and aria-hidden to a copy of the shown slide', () => {
    const source = [
      '<body>',
      '  <section class="slide active">',
      '    <p>one</p>',
      '  </section>',
      '  <section class="slide" hidden aria-hidden="true">',
      '    <p>two</p>',
      '  </section>',
      '  <section class="slide" hidden="" aria-hidden="true">',
      '    <p>three</p>',
      '  </section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const applied = apply(source, map, duplicateSlideOps(source, map, sids, 0)!)
    expect(applied).toContain(
      '  <section class="slide" hidden="" aria-hidden="true">\n    <p>one</p>',
    )
    // duplicating a hidden slide leaves its state alone
    const hiddenCopy = apply(source, map, duplicateSlideOps(source, map, sids, 1)!)
    expect(hiddenCopy).toContain(
      '  <section class="slide" hidden aria-hidden="true">\n    <p>two</p>\n  </section>\n  <section class="slide" hidden aria-hidden="true">\n    <p>two</p>',
    )
  })

  it('detects the shown slide from aria-hidden or display when no class marks it', () => {
    const aria = [
      '<body>',
      '  <section class="slide"><p>one</p></section>',
      '  <section class="slide" aria-hidden="true"><p>two</p></section>',
      '</body>',
    ].join('\n')
    const ariaMap = mapOf(aria)
    const ariaSids = slideSids(aria, ariaMap)
    const ariaApplied = apply(aria, ariaMap, duplicateSlideOps(aria, ariaMap, ariaSids, 0)!)
    expect(ariaApplied).toContain(
      '  <section class="slide"><p>one</p></section>\n  <section class="slide" aria-hidden="true"><p>one</p></section>',
    )

    const display = [
      '<body>',
      '  <section class="slide"><p>one</p></section>',
      '  <section class="slide" style="display:none"><p>two</p></section>',
      '</body>',
    ].join('\n')
    const displayMap = mapOf(display)
    const displaySids = slideSids(display, displayMap)
    const displayApplied = apply(
      display,
      displayMap,
      duplicateSlideOps(display, displayMap, displaySids, 0)!,
    )
    expect(displayApplied).toContain(
      '  <section class="slide"><p>one</p></section>\n  <section class="slide" style="display: none"><p>one</p></section>',
    )
  })

  it('renames every id inside the copy and follows references in the copy only', () => {
    const source = [
      '<body>',
      '  <section class="slide active" id="s1">',
      '    <h1 id="title">Hello</h1>',
      '    <p id="note-2">used elsewhere</p>',
      '    <label for="field">Name</label>',
      '    <input id="field" aria-labelledby="title field-label" aria-describedby="note" aria-controls="panel other" data-target="panel" data-other="panel-suffix">',
      '    <a href="#panel">go</a>',
      '    <a href="https://example.com/#panel">away</a>',
      '    <div id="panel" data-ref="other">panel text: panel</div>',
      '    <span id="field-label">Field</span>',
      '    <p id="note">Note</p>',
      '    <a href="#icon">icon</a>',
      '    <div id="icon"></div>',
      '  </section>',
      '  <section class="slide" id="s2">',
      '    <p id="note-2">other slide</p>',
      '  </section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const applied = apply(source, map, duplicateSlideOps(source, map, sids, 0)!)
    const copyStart = applied.indexOf('  <section class="slide" id="s1-2">')
    const copyEnd = applied.indexOf('  <section class="slide" id="s2">')
    expect(copyStart).toBeGreaterThan(0)
    const copy = applied.slice(copyStart, copyEnd)
    expect(copy).toBe(
      [
        '  <section class="slide" id="s1-2">',
        '    <h1 id="title-2">Hello</h1>',
        '    <p id="note-2-2">used elsewhere</p>',
        '    <label for="field-2">Name</label>',
        '    <input id="field-2" aria-labelledby="title-2 field-label-2" aria-describedby="note-3" aria-controls="panel-2 other" data-target="panel-2" data-other="panel-suffix">',
        '    <a href="#panel-2">go</a>',
        '    <a href="https://example.com/#panel">away</a>',
        '    <div id="panel-2" data-ref="other">panel text: panel</div>',
        '    <span id="field-label-2">Field</span>',
        '    <p id="note-3">Note</p>',
        '    <a href="#icon-2">icon</a>',
        '    <div id="icon-2"></div>',
        '  </section>',
        '',
      ].join('\n'),
    )
    // the original slide and the other slide are untouched
    expect(applied.slice(0, copyStart)).toBe(
      source.slice(0, source.indexOf('  <section class="slide" id="s2">')),
    )
    expect(applied.slice(copyEnd)).toBe(
      source.slice(source.indexOf('  <section class="slide" id="s2">')),
    )
    const next = reparse(applied, map)
    const nextSids = slideSids(applied, next)
    expect(nextSids).toHaveLength(3)
    // the two originals keep their duplicate id; the copy uses a free one
    expect(applied.match(/id="note-2"/g)).toHaveLength(2)
    expect(applied.match(/id="note-3"/g)).toHaveLength(1)
    expect(applied.match(/id="note-2-2"/g)).toHaveLength(1)
  })

  it('handles single-quoted and unquoted attributes and keeps each attribute quote style', () => {
    const source = [
      '<body>',
      "  <section class='slide active' id='one' style='display: block; color: red'>",
      '    <p id=inner>text</p>',
      '  </section>',
      "  <section class='slide' style='display: none'>",
      '    <p>two</p>',
      '  </section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const applied = apply(source, map, duplicateSlideOps(source, map, sids, 0)!)
    expect(applied).toContain(
      "  <section class='slide' id='one-2' style='color: red; display: none'>\n    <p id=\"inner-2\">text</p>\n  </section>",
    )
    expect(applied).toContain("  <section class='slide' style='display: none'>")
  })

  it('keeps CRLF line endings and comments between slides', () => {
    const source = [
      '<body>',
      '  <section class="slide active">',
      '    <p>one</p>',
      '  </section>',
      '  <!-- second -->',
      '  <section class="slide">',
      '    <p>two</p>',
      '  </section>',
      '</body>',
      '',
    ].join('\r\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const applied = apply(source, map, duplicateSlideOps(source, map, sids, 0)!)
    expect(applied).toBe(
      [
        '<body>',
        '  <section class="slide active">',
        '    <p>one</p>',
        '  </section>',
        '  <section class="slide">',
        '    <p>one</p>',
        '  </section>',
        '  <!-- second -->',
        '  <section class="slide">',
        '    <p>two</p>',
        '  </section>',
        '</body>',
        '',
      ].join('\r\n'),
    )
    expect(applied.replace(/\r\n/g, '')).not.toContain('\n')
  })

  it('keeps nested sections inside the copy and renames their ids', () => {
    const source = [
      '<body>',
      '  <section class="slide active" id="outer">',
      '    <h1 id="heading">Title</h1>',
      '    <section class="inner" id="block">',
      '      <p id="para">Nested</p>',
      '      <a href="#para">link</a>',
      '    </section>',
      '  </section>',
      '  <section class="slide">',
      '    <p>Two</p>',
      '  </section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const applied = apply(source, map, duplicateSlideOps(source, map, sids, 0)!)
    const next = reparse(applied, map)
    const nextSids = slideSids(applied, next)
    expect(nextSids).toHaveLength(3)
    expect(applied).toContain(
      [
        '  <section class="slide" id="outer-2">',
        '    <h1 id="heading-2">Title</h1>',
        '    <section class="inner" id="block-2">',
        '      <p id="para-2">Nested</p>',
        '      <a href="#para-2">link</a>',
        '    </section>',
        '  </section>',
      ].join('\n'),
    )
    const copySid = nextSids[1]!
    const copyEntry = next.bySid.get(copySid)!
    const inner = next.elements.find(
      (e) =>
        e.tag === 'section' &&
        classTokens(applied.slice(e.startTag[0], e.startTag[1])).includes('inner') &&
        e.parentSid === copySid,
    )
    expect(inner).toBeDefined()
    expect(copyEntry.parentSid).toBe(next.bySid.get(nextSids[0]!)!.parentSid)
  })

  it('drops every known shown class the slide uniquely carries', () => {
    const source = [
      '<body>',
      '  <section class="slide active current">',
      '    <p>one</p>',
      '  </section>',
      '  <section class="slide">',
      '    <p>two</p>',
      '  </section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const copy = apply(source, map, duplicateSlideOps(source, map, sids, 0)!)
    expect(copy).toContain('  <section class="slide active current">')
    expect(copy).toContain('  <section class="slide">\n    <p>one</p>\n  </section>')
    const added = apply(source, map, addSlideOps(source, map, sids, 0, { title: 'T', body: 'B' })!)
    expect(added).toContain(
      '  <section class="slide">\n    <div>\n      <p>B</p>\n    </div>\n  </section>',
    )
    const removed = apply(source, map, removeSlideOps(source, map, sids, 0)!)
    expect(removed).toContain('  <section class="slide active current">\n    <p>two</p>')
  })

  it('returns null for a null sid, an out-of-range index, or slides under different parents', () => {
    const map = mapOf(DECK)
    const sids = slideSids(DECK, map)
    expect(duplicateSlideOps(DECK, map, [null, ...sids.slice(1)], 0)).toBeNull()
    expect(duplicateSlideOps(DECK, map, sids, -1)).toBeNull()
    expect(duplicateSlideOps(DECK, map, sids, sids.length)).toBeNull()
    expect(duplicateSlideOps(DECK, map, sids, 1.5)).toBeNull()

    const split = [
      '<body>',
      '  <section class="slide active"><p>one</p></section>',
      '  <div>',
      '    <section class="slide"><p>two</p></section>',
      '  </div>',
      '</body>',
    ].join('\n')
    const splitMap = mapOf(split)
    const splitSids = slideSids(split, splitMap)
    expect(splitSids).toHaveLength(2)
    expect(duplicateSlideOps(split, splitMap, splitSids, 0)).toBeNull()
    expect(duplicateSlideOps(split, splitMap, splitSids, 1)).toBeNull()
  })
})

describe('addSlideOps', () => {
  it('adds a slide after the neighbour with the same tag, classes and layout, without ids or notes', () => {
    const source = [
      '<body>',
      '  <main>',
      '    <section class="slide active" id="intro" data-notes="hello" data-layout="title" style="display: block; color: red">',
      '      <h1 class="title">Intro &amp; more</h1>',
      '      <p>First slide</p>',
      '    </section>',
      '    <section class="slide" style="display: none">',
      '      <p>Two</p>',
      '    </section>',
      '  </main>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const ops = addSlideOps(source, map, sids, 0, {
      title: 'A <new> & "slide"',
      body: 'Body <b>text</b> & more',
    })
    expect(ops).not.toBeNull()
    expect(ops!.map((op) => op.op)).toEqual(['insert_html'])
    const applied = apply(source, map, ops!)
    const next = reparse(applied, map)
    const nextSids = slideSids(applied, next)
    expect(nextSids).toHaveLength(3)
    const newTag = startTagOf(applied, next, nextSids[1]!)
    expect(newTag).toContain('class="slide"')
    expect(newTag).not.toContain('active')
    expect(newTag).not.toContain('id=')
    expect(newTag).not.toContain('data-notes')
    expect(newTag).toContain('data-layout="title"')
    expect(newTag).toContain('style="color: red; display: none"')
    expect(applied).toContain(
      [
        '    <section class="slide" data-layout="title" style="color: red; display: none">',
        '      <div>',
        '        <h1 class="title">A &lt;new&gt; &amp; "slide"</h1>',
        '        <p>Body &lt;b&gt;text&lt;/b&gt; &amp; more</p>',
        '      </div>',
        '    </section>',
      ].join('\n'),
    )
    // everything outside the inserted slide is byte-identical
    const insertAt = applied.indexOf('    <section class="slide" data-layout="title"')
    expect(applied.slice(0, insertAt)).toBe(
      source.slice(0, source.indexOf('    <section class="slide" style="display: none">')),
    )
    expect(
      applied.slice(applied.indexOf('    <section class="slide" style="display: none">')),
    ).toBe(source.slice(source.indexOf('    <section class="slide" style="display: none">')))
  })

  it('omits the heading when the neighbour has none and uses the neighbour heading tag', () => {
    const noHeading = [
      '<body>',
      '  <section class="slide active">',
      '    <p>old</p>',
      '  </section>',
      '  <section class="slide">',
      '    <p>two</p>',
      '  </section>',
      '</body>',
    ].join('\n')
    const map = mapOf(noHeading)
    const sids = slideSids(noHeading, map)
    const applied = apply(
      noHeading,
      map,
      addSlideOps(noHeading, map, sids, 0, { title: 'T', body: 'B' })!,
    )
    expect(applied).toContain(
      '  <section class="slide">\n    <div>\n      <p>B</p>\n    </div>\n  </section>\n  <section class="slide">\n    <p>two</p>',
    )
    expect(applied).not.toContain('T')

    const h3 = [
      '<body>',
      '  <section class="slide active">',
      '    <h4>Small</h4>',
      '    <h3 class="head">Title</h3>',
      '  </section>',
      '  <section class="slide">',
      '    <p>two</p>',
      '  </section>',
      '</body>',
    ].join('\n')
    const h3Map = mapOf(h3)
    const h3Sids = slideSids(h3, h3Map)
    const h3Applied = apply(
      h3,
      h3Map,
      addSlideOps(h3, h3Map, h3Sids, 0, { title: 'New', body: 'Body' })!,
    )
    expect(h3Applied).toContain(
      '  <section class="slide">\n    <div>\n      <h3 class="head">New</h3>\n      <p>Body</p>\n    </div>\n  </section>',
    )
  })

  it('sizes the title and body when asked: h2 when the neighbour has no heading, p font-size always', () => {
    const source = [
      '<body>',
      '  <section class="slide active">',
      '    <p>old</p>',
      '  </section>',
      '  <section class="slide">',
      '    <p>two</p>',
      '  </section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const applied = apply(
      source,
      map,
      addSlideOps(source, map, sids, 0, {
        title: 'A <new> & "slide"',
        body: 'Body & more',
        titleSize: 64,
        bodySize: 32,
      })!,
    )
    expect(applied).toContain(
      [
        '  <section class="slide">',
        '    <div>',
        '      <h2 style="font-size: 64px">A &lt;new&gt; &amp; "slide"</h2>',
        '      <p style="font-size: 32px">Body &amp; more</p>',
        '    </div>',
        '  </section>',
      ].join('\n'),
    )

    // a neighbour heading keeps its tag and class; the caller's title size is not added to it
    const headed = [
      '<body>',
      '  <section class="slide active">',
      '    <h1 class="title">One</h1>',
      '  </section>',
      '  <section class="slide">',
      '    <p>two</p>',
      '  </section>',
      '</body>',
    ].join('\n')
    const headedMap = mapOf(headed)
    const headedSids = slideSids(headed, headedMap)
    const headedApplied = apply(
      headed,
      headedMap,
      addSlideOps(headed, headedMap, headedSids, 0, {
        title: 'New',
        body: 'Body',
        titleSize: 64,
        bodySize: 32,
      })!,
    )
    expect(headedApplied).toContain(
      [
        '  <section class="slide">',
        '    <div>',
        '      <h1 class="title">New</h1>',
        '      <p style="font-size: 32px">Body</p>',
        '    </div>',
        '  </section>',
      ].join('\n'),
    )

    // no sizes at all stays as before; invalid sizes are ignored
    const plain = apply(
      source,
      map,
      addSlideOps(source, map, sids, 0, {
        title: 'T',
        body: 'B',
        titleSize: 0,
        bodySize: Number.NaN,
      })!,
    )
    expect(plain).toContain(
      '  <section class="slide">\n    <div>\n      <p>B</p>\n    </div>\n  </section>',
    )
    expect(plain).not.toContain('font-size')
    expect(plain).not.toContain('h2')
  })

  it('gives a copied data-title the new title and leaves a slide without one alone', () => {
    const source = [
      '<body>',
      '  <section class="slide active" data-title="Old &amp; stale" data-kind="intro">',
      '    <h1>Old</h1>',
      '  </section>',
      '  <section class="slide" data-title=\'Other\'>',
      '    <h1>Other</h1>',
      '  </section>',
      '  <section class="slide">',
      '    <h1>Plain</h1>',
      '  </section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const applied = apply(
      source,
      map,
      addSlideOps(source, map, sids, 0, { title: 'New "title" & more', body: 'Body' })!,
    )
    expect(applied).toContain(
      '  <section class="slide" data-title="New &quot;title&quot; &amp; more" data-kind="intro">',
    )
    expect(applied).toContain(
      '  <section class="slide active" data-title="Old &amp; stale" data-kind="intro">',
    )
    expect(applied).toContain('  <section class="slide" data-title=\'Other\'>')
    const single = apply(
      source,
      map,
      addSlideOps(source, map, sids, 1, { title: 'Fresh', body: 'Body' })!,
    )
    expect(single).toContain('  <section class="slide" data-title=\'Fresh\'>')
    const plain = apply(
      source,
      map,
      addSlideOps(source, map, sids, 2, { title: 'Tail', body: 'Body' })!,
    )
    const nextMap = mapOf(plain)
    const nextSids = slideSids(plain, nextMap)
    expect(startTagOf(plain, nextMap, nextSids[3]!)).not.toContain('data-title')
  })

  it('adds a compact slide when the neighbour is on one line, after the last slide too', () => {
    const source = [
      '<body>',
      '  <section class="slide active"><h1>One</h1><p>a</p></section>',
      '  <section class="slide"><h1>Two</h1><p>b</p></section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const middle = apply(
      source,
      map,
      addSlideOps(source, map, sids, 0, { title: 'New', body: 'Body' })!,
    )
    expect(middle).toBe(
      [
        '<body>',
        '  <section class="slide active"><h1>One</h1><p>a</p></section>',
        '  <section class="slide"><div><h1>New</h1><p>Body</p></div></section>',
        '  <section class="slide"><h1>Two</h1><p>b</p></section>',
        '</body>',
      ].join('\n'),
    )
    const last = apply(
      source,
      map,
      addSlideOps(source, map, sids, 1, { title: 'End', body: 'Tail' })!,
    )
    expect(last).toBe(
      [
        '<body>',
        '  <section class="slide active"><h1>One</h1><p>a</p></section>',
        '  <section class="slide"><h1>Two</h1><p>b</p></section>',
        '  <section class="slide"><div><h1>End</h1><p>Tail</p></div></section>',
        '</body>',
      ].join('\n'),
    )
  })

  it('keeps CRLF indentation and copies the hidden state of a display-only deck', () => {
    const source = [
      '<body>',
      '  <section class="slide active">',
      '    <h1>One</h1>',
      '  </section>',
      '  <section class="slide" style="display: none">',
      '    <p>two</p>',
      '  </section>',
      '</body>',
      '',
    ].join('\r\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const applied = apply(
      source,
      map,
      addSlideOps(source, map, sids, 0, { title: 'New', body: 'Body' })!,
    )
    expect(applied).toContain(
      [
        '  <section class="slide" style="display: none">',
        '    <div>',
        '      <h1>New</h1>',
        '      <p>Body</p>',
        '    </div>',
        '  </section>',
      ].join('\r\n'),
    )
    expect(applied.replace(/\r\n/g, '')).not.toContain('\n')
  })

  it('copies hidden and aria-hidden state and heading class from a nested heading', () => {
    const source = [
      '<body>',
      '  <section class="slide active">',
      '    <div class="wrap">',
      '      <h2 id="h" class="head big">Title</h2>',
      '    </div>',
      '  </section>',
      '  <section class="slide" hidden aria-hidden="true">',
      '    <p>two</p>',
      '  </section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const applied = apply(
      source,
      map,
      addSlideOps(source, map, sids, 0, { title: 'New', body: 'Body' })!,
    )
    expect(applied).toContain(
      '  <section class="slide" hidden="" aria-hidden="true">\n    <div>\n      <h2 class="head big">New</h2>\n      <p>Body</p>\n    </div>\n  </section>',
    )
  })

  it('returns null for a null sid or an out-of-range index', () => {
    const map = mapOf(DECK)
    const sids = slideSids(DECK, map)
    expect(
      addSlideOps(DECK, map, [null, ...sids.slice(1)], 0, { title: 't', body: 'b' }),
    ).toBeNull()
    expect(addSlideOps(DECK, map, sids, -1, { title: 't', body: 'b' })).toBeNull()
    expect(addSlideOps(DECK, map, sids, sids.length, { title: 't', body: 'b' })).toBeNull()
    expect(addSlideOps(DECK, map, sids, 0.5, { title: 't', body: 'b' })).toBeNull()
  })
})

describe('removeSlideOps', () => {
  it('removes a hidden slide and leaves the others byte-identical', () => {
    const map = mapOf(DECK)
    const sids = slideSids(DECK, map)
    const ops = removeSlideOps(DECK, map, sids, 1)
    expect(ops).toEqual([{ op: 'remove', sid: sids[1] }])
    const applied = apply(DECK, map, ops!)
    expect(applied).toBe(
      [
        '<!doctype html>',
        '<html>',
        '<body>',
        '  <main>',
        '    <section class="slide active" id="intro" data-notes="hello">',
        '      <h1 class="title">Intro</h1>',
        '      <p>First slide</p>',
        '    </section>',
        '    <section class="slide" id="end">',
        '      <p>Third slide</p>',
        '    </section>',
        '  </main>',
        '</body>',
        '</html>',
        '',
      ].join('\n'),
    )
    const next = reparse(applied, map)
    expect(slideTexts(applied, next)).toEqual(['Intro First slide', 'Third slide'])
  })

  it('hands the shown mark to the next slide, or to the previous one when deleting the last', () => {
    const map = mapOf(DECK)
    const sids = slideSids(DECK, map)
    const applied = apply(DECK, map, removeSlideOps(DECK, map, sids, 0)!)
    const next = reparse(applied, map)
    expect(slideTexts(applied, next)).toEqual(['Body Second slide', 'Third slide'])
    expect(slideTagByText(applied, next, 'Second slide')).toBe(
      '<section class="slide active" id="body">',
    )
    expect(applied).not.toContain('id="intro"')
    expect(applied.slice(0, applied.indexOf('    <section class="slide active" id="body">'))).toBe(
      '<!doctype html>\n<html>\n<body>\n  <main>\n',
    )

    const tail = [
      '<body>',
      '  <section class="slide" id="a">',
      '    <p>one</p>',
      '  </section>',
      '  <section class="slide" id="b">',
      '    <p>two</p>',
      '  </section>',
      '  <section class="slide active" id="c">',
      '    <p>three</p>',
      '  </section>',
      '</body>',
    ].join('\n')
    const tailMap = mapOf(tail)
    const tailSids = slideSids(tail, tailMap)
    const last = apply(tail, tailMap, removeSlideOps(tail, tailMap, tailSids, 2)!)
    expect(last).toBe(
      [
        '<body>',
        '  <section class="slide" id="a">',
        '    <p>one</p>',
        '  </section>',
        '  <section class="slide active" id="b">',
        '    <p>two</p>',
        '  </section>',
        '</body>',
      ].join('\n'),
    )
  })

  it('clears hidden, aria-hidden and inline display on the slide that becomes shown', () => {
    const source = [
      '<body>',
      '  <section class="slide active">',
      '    <p>one</p>',
      '  </section>',
      '  <section class="slide" hidden aria-hidden="true" style="display: none; color: red">',
      '    <p>two</p>',
      '  </section>',
      '  <section class="slide" hidden aria-hidden="true" style="display: none">',
      '    <p>three</p>',
      '  </section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const applied = apply(source, map, removeSlideOps(source, map, sids, 0)!)
    expect(applied).toBe(
      [
        '<body>',
        '  <section class="slide active" style="color: red">',
        '    <p>two</p>',
        '  </section>',
        '  <section class="slide" hidden aria-hidden="true" style="display: none">',
        '    <p>three</p>',
        '  </section>',
        '</body>',
      ].join('\n'),
    )
  })

  it('removes the whole style attribute when display was the only declaration', () => {
    const source = [
      '<body>',
      '  <section class="slide">',
      '    <p>one</p>',
      '  </section>',
      '  <section class="slide" style="display:none">',
      '    <p>two</p>',
      '  </section>',
      '</body>',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const applied = apply(source, map, removeSlideOps(source, map, sids, 0)!)
    expect(applied).toBe(
      ['<body>', '  <section class="slide">', '    <p>two</p>', '  </section>', '</body>'].join(
        '\n',
      ),
    )
  })

  it('leaves comments and CRLF alone when removing a slide', () => {
    const source = [
      '<body>',
      '  <section class="slide active">',
      '    <p>one</p>',
      '  </section>',
      '  <!-- keep -->',
      '  <section class="slide">',
      '    <p>two</p>',
      '  </section>',
      '</body>',
      '',
    ].join('\r\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const applied = apply(source, map, removeSlideOps(source, map, sids, 1)!)
    expect(applied).not.toContain('<p>two</p>')
    expect(applied).toContain(
      '  <section class="slide active">\r\n    <p>one</p>\r\n  </section>\r\n  <!-- keep -->\r\n',
    )
    expect(applied).toContain('</body>\r\n')
    const next = reparse(applied, map)
    expect(slideTexts(applied, next)).toEqual(['one'])
  })

  it('never deletes the last remaining slide and refuses touched null sids', () => {
    const one = '<body>\n  <section class="slide active"><p>only</p></section>\n</body>\n'
    const oneMap = mapOf(one)
    const oneSids = slideSids(one, oneMap)
    expect(removeSlideOps(one, oneMap, oneSids, 0)).toBeNull()

    const map = mapOf(DECK)
    const sids = slideSids(DECK, map)
    expect(removeSlideOps(DECK, map, sids, -1)).toBeNull()
    expect(removeSlideOps(DECK, map, sids, sids.length)).toBeNull()
    expect(removeSlideOps(DECK, map, [null, ...sids.slice(1)], 0)).toBeNull()
    // deleting the shown slide when the next one is script-made
    expect(removeSlideOps(DECK, map, [sids[0]!, null, sids[2]!], 0)).toBeNull()
  })
})

describe('moveSlideOps', () => {
  it('moves a slide after a later slide and before an earlier one', () => {
    const map = mapOf(DECK)
    const sids = slideSids(DECK, map)
    const forward = moveSlideOps(DECK, map, sids, 0, 2)
    expect(forward).toEqual([{ op: 'move', sid: sids[0], position: 'after', ref_sid: sids[2] }])
    const forwardApplied = apply(DECK, map, forward!)
    const forwardMap = reparse(forwardApplied, map)
    expect(slideTexts(forwardApplied, forwardMap)).toEqual([
      'Body Second slide',
      'Third slide',
      'Intro First slide',
    ])
    expect(classTokens(slideTagByText(forwardApplied, forwardMap, 'First slide'))).toContain(
      'active',
    )

    const back = moveSlideOps(DECK, map, sids, 2, 0)
    expect(back).toEqual([{ op: 'move', sid: sids[2], position: 'before', ref_sid: sids[0] }])
    const backApplied = apply(DECK, map, back!)
    const backMap = reparse(backApplied, map)
    expect(slideTexts(backApplied, backMap)).toEqual([
      'Third slide',
      'Intro First slide',
      'Body Second slide',
    ])
    expect(classTokens(slideTagByText(backApplied, backMap, 'First slide'))).toContain('active')
  })

  it('keeps comments between slides in place when moving', () => {
    const source = [
      '<body>',
      '  <section class="slide active">',
      '    <p>one</p>',
      '  </section>',
      '  <!-- keep -->',
      '  <section class="slide">',
      '    <p>two</p>',
      '  </section>',
      '</body>',
      '',
    ].join('\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const applied = apply(source, map, moveSlideOps(source, map, sids, 1, 0)!)
    expect(applied).toBe(
      [
        '<body>',
        '  <section class="slide">',
        '    <p>two</p>',
        '  </section>',
        '  <section class="slide active">',
        '    <p>one</p>',
        '  </section>',
        '  <!-- keep -->',
        '</body>',
        '',
      ].join('\n'),
    )
  })

  it('re-parses CRLF decks in the new order', () => {
    const source = [
      '<body>',
      '  <section class="slide active">',
      '    <p>one</p>',
      '  </section>',
      '  <section class="slide">',
      '    <p>two</p>',
      '  </section>',
      '</body>',
      '',
    ].join('\r\n')
    const map = mapOf(source)
    const sids = slideSids(source, map)
    const applied = apply(source, map, moveSlideOps(source, map, sids, 0, 1)!)
    const next = reparse(applied, map)
    expect(slideTexts(applied, next)).toEqual(['two', 'one'])
    expect(applied).toContain('<p>one</p>')
    expect(applied).toContain('<p>two</p>')
  })

  it('returns null for a same-index move, null sids, out-of-range indexes or split parents', () => {
    const map = mapOf(DECK)
    const sids = slideSids(DECK, map)
    expect(moveSlideOps(DECK, map, sids, 1, 1)).toBeNull()
    expect(moveSlideOps(DECK, map, sids, -1, 1)).toBeNull()
    expect(moveSlideOps(DECK, map, sids, 0, sids.length)).toBeNull()
    expect(moveSlideOps(DECK, map, sids, 0.5, 1)).toBeNull()
    expect(moveSlideOps(DECK, map, [null, ...sids.slice(1)], 0, 1)).toBeNull()
    expect(moveSlideOps(DECK, map, [null, ...sids.slice(1)], 1, 0)).toBeNull()
    expect(moveSlideOps(DECK, map, sids, 0, 0.5)).toBeNull()

    const split = [
      '<body>',
      '  <section class="slide active"><p>one</p></section>',
      '  <div>',
      '    <section class="slide"><p>two</p></section>',
      '  </div>',
      '</body>',
    ].join('\n')
    const splitMap = mapOf(split)
    const splitSids = slideSids(split, splitMap)
    expect(moveSlideOps(split, splitMap, splitSids, 0, 1)).toBeNull()
  })
})
