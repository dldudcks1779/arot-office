// Self-test of tests/helpers/pdfStageLayout.ts on a hand-built stage (no viewer):
// the scrollTop spy records writes without breaking them, and the stage items are
// reported with their place relative to the pages.
import { afterEach, describe, expect, it } from 'vitest'
import { spyScrollTop, stageItems, stageItemsAbovePages } from './helpers/pdfStageLayout'

function stage(): HTMLElement {
  const host = document.createElement('div')
  host.innerHTML = `
    <div class="m-pdf-stage" data-testid="pdf-stage">
      <div data-testid="before-bar" class="bar"></div>
      <div class="m-pdf-viewport"><div class="m-pdf-scroll" data-testid="pdf-scroll"></div></div>
      <div data-testid="after-chip" class="chip"></div>
      <div data-testid="ordered-bar" style="order: -1"></div>
    </div>`
  document.body.appendChild(host)
  return host
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('pdf stage layout helper', () => {
  it('records scrollTop writes on the page scroll area and still applies them', () => {
    const host = stage()
    const scroll = host.querySelector<HTMLElement>('.m-pdf-scroll')!
    const spy = spyScrollTop(host)
    expect(spy.writes).toEqual([])
    void scroll.scrollTop // reads are not writes
    scroll.scrollTop = 120
    scroll.scrollTop = 0
    expect(spy.writes).toEqual([120, 0])
    expect(scroll.scrollTop).toBe(0)

    spy.clear()
    expect(spy.writes).toEqual([])
    spy.restore()
    scroll.scrollTop = 30
    expect(spy.writes).toEqual([])
    expect(Object.getOwnPropertyDescriptor(scroll, 'scrollTop')).toBeUndefined()
  })

  it('reports the stage items around the pages and which of them show above', () => {
    const host = stage()
    expect(stageItems(host).map((i) => [i.testId, i.domPosition, i.order])).toEqual([
      ['before-bar', 'before', 0],
      ['after-chip', 'after', 0],
      ['ordered-bar', 'after', -1],
    ])
    expect(stageItemsAbovePages(host).map((i) => i.testId)).toEqual(['before-bar', 'ordered-bar'])
    // a caller that knows the stylesheet can supply the order itself
    const above = stageItemsAbovePages(host, { orderOf: () => 0 })
    expect(above.map((i) => i.testId)).toEqual(['before-bar'])
  })

  it('throws when there is no stage or no scroll area', () => {
    expect(() => spyScrollTop(document.createElement('div'))).toThrow(/stage/)
  })
})
