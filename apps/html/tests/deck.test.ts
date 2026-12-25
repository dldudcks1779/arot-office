import { describe, expect, it } from 'vitest'
import { changedAt, holdsSlides, slideAtOffset, slideIndexOf } from '../src/renderer/document/deck'
import { buildParseMap } from '../src/renderer/document/parse-map'

const DECK = `<!doctype html>
<html>
<head><title>Deck</title></head>
<body>
  <div class="deck">
    <section class="slide" id="s1"><h1>One</h1><p>Text</p></section>
    <section class="slide" id="s2"><h2>Two</h2><ul><li>a</li></ul></section>
    <footer>Footer</footer>
  </div>
</body>
</html>
`

const NESTED = `<section class="outer"><section class="inner"><p>x</p></section></section>`

function deckSetup() {
  const map = buildParseMap(DECK, 1)
  const slides = map.elements.filter((e) => e.tag === 'section')
  const sids = slides.map((e) => e.sid)
  return { map, slides, sids }
}

describe('deck helpers', () => {
  it('finds the slide that is, or contains, an element', () => {
    const { map, slides, sids } = deckSetup()
    const h1 = map.elements.find((e) => e.tag === 'h1')!
    const h2 = map.elements.find((e) => e.tag === 'h2')!
    const li = map.elements.find((e) => e.tag === 'li')!
    const footer = map.elements.find((e) => e.tag === 'footer')!
    const deck = map.elements.find((e) => e.tag === 'div')!
    const body = map.elements.find((e) => e.tag === 'body')!
    expect(slideIndexOf(map, sids, h1.sid)).toBe(0)
    expect(slideIndexOf(map, sids, h2.sid)).toBe(1)
    expect(slideIndexOf(map, sids, li.sid)).toBe(1)
    expect(slideIndexOf(map, sids, slides[0]!.sid)).toBe(0)
    expect(slideIndexOf(map, sids, slides[1]!.sid)).toBe(1)
    expect(slideIndexOf(map, sids, footer.sid)).toBe(-1)
    expect(slideIndexOf(map, sids, deck.sid)).toBe(-1)
    expect(slideIndexOf(map, sids, body.sid)).toBe(-1)
    expect(slideIndexOf(map, sids, 99999)).toBe(-1)
  })

  it('skips slide ids the page script made and missing sids', () => {
    const { map, sids } = deckSetup()
    const h1 = map.elements.find((e) => e.tag === 'h1')!
    const h2 = map.elements.find((e) => e.tag === 'h2')!
    const withNulls = [null, sids[0]!, null, sids[1]!]
    expect(slideIndexOf(map, withNulls, h1.sid)).toBe(1)
    expect(slideIndexOf(map, withNulls, h2.sid)).toBe(3)
    expect(slideIndexOf(map, [null, null], h1.sid)).toBe(-1)
  })

  it('picks the innermost slide when slides are nested', () => {
    const map = buildParseMap(NESTED, 1)
    const [outer, inner] = map.elements.filter((e) => e.tag === 'section')
    const p = map.elements.find((e) => e.tag === 'p')!
    const sids = [outer!.sid, inner!.sid]
    expect(slideIndexOf(map, sids, p.sid)).toBe(1)
    expect(slideIndexOf(map, sids, inner!.sid)).toBe(1)
    expect(slideIndexOf(map, sids, outer!.sid)).toBe(0)
    expect(holdsSlides(map, sids, outer!.sid)).toBe(true)
  })

  it('reports elements that hold every slide', () => {
    const { map, slides, sids } = deckSetup()
    const deck = map.elements.find((e) => e.tag === 'div')!
    const body = map.elements.find((e) => e.tag === 'body')!
    const html = map.elements.find((e) => e.tag === 'html')!
    const footer = map.elements.find((e) => e.tag === 'footer')!
    const h1 = map.elements.find((e) => e.tag === 'h1')!
    expect(holdsSlides(map, sids, deck.sid)).toBe(true)
    expect(holdsSlides(map, sids, body.sid)).toBe(true)
    expect(holdsSlides(map, sids, html.sid)).toBe(true)
    expect(holdsSlides(map, sids, slides[0]!.sid)).toBe(false)
    expect(holdsSlides(map, sids, footer.sid)).toBe(false)
    expect(holdsSlides(map, sids, h1.sid)).toBe(false)
    expect(holdsSlides(map, [slides[0]!.sid], slides[0]!.sid)).toBe(true)
    expect(holdsSlides(map, [slides[0]!.sid], deck.sid)).toBe(true)
    expect(holdsSlides(map, [], deck.sid)).toBe(false)
    expect(holdsSlides(map, [null, null], deck.sid)).toBe(false)
    expect(holdsSlides(map, [slides[0]!.sid, 99999], deck.sid)).toBe(false)
    expect(holdsSlides(map, sids, 99999)).toBe(false)
  })

  it('finds the first differing place in the new text', () => {
    expect(changedAt('abc', 'abc')).toBeNull()
    expect(changedAt('', '')).toBeNull()
    expect(changedAt('abc', 'abXc')).toBe(2)
    expect(changedAt('abc', 'Xabc')).toBe(0)
    expect(changedAt('abc', 'axc')).toBe(1)
    expect(changedAt('abc', 'abcd')).toBe(3)
    expect(changedAt('abcd', 'abc')).toBe(3)
    expect(changedAt('', 'x')).toBe(0)
    expect(changedAt('x', '')).toBe(0)
  })

  it('does not let an overlapping suffix pull the change offset left', () => {
    expect(changedAt('aa', 'aaa')).toBe(2)
    expect(changedAt('aaa', 'aa')).toBe(2)
    expect(changedAt('abab', 'ababab')).toBe(4)
    expect(changedAt('aaaa', 'aaa')).toBe(3)
  })

  it('finds the slide whose source range holds an offset', () => {
    const { map, slides, sids } = deckSetup()
    const [s1, s2] = slides
    expect(slideAtOffset(map, sids, s1!.range[0])).toBe(0)
    expect(slideAtOffset(map, sids, s1!.range[0] + 1)).toBe(0)
    expect(slideAtOffset(map, sids, s1!.range[1] - 1)).toBe(0)
    expect(slideAtOffset(map, sids, s1!.range[1])).toBe(-1)
    expect(slideAtOffset(map, sids, s2!.range[0])).toBe(1)
    expect(slideAtOffset(map, sids, s2!.range[1] - 1)).toBe(1)
    expect(slideAtOffset(map, sids, s2!.range[1])).toBe(-1)
    expect(slideAtOffset(map, sids, 0)).toBe(-1)
    expect(slideAtOffset(map, sids, -1)).toBe(-1)
    expect(slideAtOffset(map, sids, DECK.length + 10)).toBe(-1)
    expect(slideAtOffset(map, sids, Number.NaN)).toBe(-1)
    expect(slideAtOffset(map, sids, Number.POSITIVE_INFINITY)).toBe(-1)
    expect(slideAtOffset(map, [null, s2!.sid], s2!.range[0])).toBe(1)
  })

  it('locates an edit in the slide that changed after a replacement or deletion', () => {
    const before = deckSetup()
    const edited = DECK.replace('<h2>Two</h2>', '<h2>Dos</h2>')
    const offset = changedAt(DECK, edited)
    expect(offset).not.toBeNull()
    const after = buildParseMap(edited, 2)
    const afterSlides = after.elements.filter((e) => e.tag === 'section').map((e) => e.sid)
    expect(slideAtOffset(after, afterSlides, offset!)).toBe(1)
    expect(slideAtOffset(before.map, before.sids, offset!)).toBe(1)

    const deleted = DECK.replace('<h1>One</h1>', '<h1></h1>')
    const deleteAt = changedAt(DECK, deleted)
    expect(deleteAt).not.toBeNull()
    const afterDelete = buildParseMap(deleted, 2)
    const deleteSlides = afterDelete.elements.filter((e) => e.tag === 'section').map((e) => e.sid)
    expect(slideAtOffset(afterDelete, deleteSlides, deleteAt!)).toBe(0)
  })
})
