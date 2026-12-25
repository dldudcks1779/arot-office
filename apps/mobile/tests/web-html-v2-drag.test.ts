import { describe, expect, it, vi } from 'vitest'
import { readElementSnapshot } from '../src/renderer/editors/html/htmlComputedStyle'
import {
  AUTO_SCROLL_STEP_PX,
  EDGE_GUARD_PX,
  computeAutoScrollDelta,
  computeDragGripPosition,
  resolveDropTarget,
} from '../src/renderer/editors/html/htmlDragDrop'
import { SID_ATTR } from '../src/renderer/editors/html/htmlPreview'

describe('readElementSnapshot (script-less iframe DOM inspection)', () => {
  it('reads computed typography, box and image fields in the same shape as PC inspector', () => {
    const el = document.createElement('h2')
    el.style.color = 'rgb(29, 78, 216)'
    el.style.fontSize = '24.5px'
    el.style.fontWeight = '700'
    el.style.fontStyle = 'italic'
    el.style.textAlign = 'center'
    el.style.backgroundColor = 'rgba(0, 0, 0, 0)'
    el.style.width = '300px'
    el.style.height = '40px'
    el.style.borderTopLeftRadius = '12px'
    el.style.paddingTop = '16px'
    el.style.opacity = '0.85'
    document.body.appendChild(el)

    const snap = readElementSnapshot(el, window)
    expect(snap.color).toBe('#1d4ed8')
    expect(snap.fontSize).toBe('24.5')
    expect(snap.fontWeight).toBe('700')
    expect(snap.fontStyle).toBe('italic')
    expect(snap.textAlign).toBe('center')
    expect(snap.background).toBe('')
    expect(snap.width).toBe('300')
    expect(snap.height).toBe('40')
    expect(snap.borderRadius).toBe('12')
    expect(snap.padding).toBe('16')
    expect(snap.opacity).toBe('0.85')
    expect(snap.image).toBeUndefined()
    el.remove()

    const img = document.createElement('img')
    img.setAttribute('src', 'https://example.com/pic.png')
    img.setAttribute('alt', '안내 그림')
    img.style.transform = 'rotate(90deg) scale(-1, 1)'
    img.style.marginLeft = 'auto'
    img.style.marginRight = 'auto'
    img.style.objectFit = 'cover'
    document.body.appendChild(img)
    const imgSnap = readElementSnapshot(img, window)
    expect(imgSnap.transform).toBe('rotate(90deg) scale(-1, 1)')
    expect(imgSnap.marginLeft).toBe('auto')
    expect(imgSnap.marginRight).toBe('auto')
    expect(imgSnap.objectFit).toBe('cover')
    expect(imgSnap.image?.src).toBe('https://example.com/pic.png')
    expect(imgSnap.image?.alt).toBe('안내 그림')
    img.remove()
  })
})

describe('htmlDragDrop geometry, edge guard and drop target rules', () => {
  it('keeps the 48px drag grip outside the 24px screen edge zone', () => {
    // Element flush against the left edge
    const leftEdge = computeDragGripPosition(
      { left: 0, top: 80, width: 40, height: 32 },
      { width: 390, height: 700 },
    )
    expect(leftEdge.left).toBeGreaterThanOrEqual(EDGE_GUARD_PX)

    // Element flush against the right edge
    const rightEdge = computeDragGripPosition(
      { left: 340, top: 80, width: 50, height: 32 },
      { width: 390, height: 700 },
    )
    expect(rightEdge.left + rightEdge.width).toBeLessThanOrEqual(390 - EDGE_GUARD_PX)

    // Element at top edge places the grip below it rather than clipping off-screen
    const topEdge = computeDragGripPosition(
      { left: 40, top: 4, width: 200, height: 40 },
      { width: 390, height: 700 },
    )
    expect(topEdge.top).toBeGreaterThanOrEqual(44)
  })

  it('computes auto-scroll delta only near top and bottom edges of the stage', () => {
    expect(computeAutoScrollDelta(110, 100, 600)).toBe(-AUTO_SCROLL_STEP_PX)
    expect(computeAutoScrollDelta(585, 100, 600)).toBe(AUTO_SCROLL_STEP_PX)
    expect(computeAutoScrollDelta(350, 100, 600)).toBe(0)
  })

  it('resolves vertical, horizontal flex and table/list-part drop targets like PC inspector', () => {
    const root = document.createElement('div')
    root.innerHTML = `
      <section ${SID_ATTR}="10">
        <p ${SID_ATTR}="11">A</p>
        <p ${SID_ATTR}="12">B</p>
        <ul ${SID_ATTR}="20">
          <li ${SID_ATTR}="21">L1</li>
          <li ${SID_ATTR}="22">L2</li>
        </ul>
      </section>
      <div ${SID_ATTR}="30" style="display: flex; flex-direction: row">
        <div ${SID_ATTR}="31">Col 1</div>
        <div ${SID_ATTR}="32">Col 2</div>
      </div>
    `
    document.body.appendChild(root)

    const p1 = root.querySelector(`[${SID_ATTR}="11"]`)!
    const p2 = root.querySelector(`[${SID_ATTR}="12"]`)!
    const ul = root.querySelector(`[${SID_ATTR}="20"]`)!
    const li1 = root.querySelector(`[${SID_ATTR}="21"]`)!
    const li2 = root.querySelector(`[${SID_ATTR}="22"]`)!
    const col1 = root.querySelector(`[${SID_ATTR}="31"]`)!
    const col2 = root.querySelector(`[${SID_ATTR}="32"]`)!

    const rect = (x: number, y: number, w: number, h: number): DOMRect =>
      ({ left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, x, y }) as DOMRect

    vi.spyOn(p2, 'getBoundingClientRect').mockReturnValue(rect(20, 100, 300, 40))
    vi.spyOn(ul, 'getBoundingClientRect').mockReturnValue(rect(20, 160, 300, 80))
    vi.spyOn(li2, 'getBoundingClientRect').mockReturnValue(rect(20, 200, 300, 30))
    vi.spyOn(col2, 'getBoundingClientRect').mockReturnValue(rect(180, 300, 140, 60))

    // Vertical split: top half -> before, bottom half -> after
    ;(
      document as unknown as { elementsFromPoint: (x: number, y: number) => Element[] }
    ).elementsFromPoint = () => [p2, root, document.body]
    expect(resolveDropTarget(document, p1, 100, 110)).toMatchObject({
      refSid: 12,
      position: 'before',
      horizontal: false,
    })
    expect(resolveDropTarget(document, p1, 100, 130)).toMatchObject({
      refSid: 12,
      position: 'after',
      horizontal: false,
    })

    // Dragging a non-list block over an <li> lands next to the whole <ul>
    ;(
      document as unknown as { elementsFromPoint: (x: number, y: number) => Element[] }
    ).elementsFromPoint = () => [li2, ul, root, document.body]
    expect(resolveDropTarget(document, p1, 100, 220)).toMatchObject({
      refSid: 20,
      position: 'after',
    })

    // Dragging an <li> only pairs with another <li>, not with a <p>
    ;(
      document as unknown as { elementsFromPoint: (x: number, y: number) => Element[] }
    ).elementsFromPoint = () => [p2, root, document.body]
    expect(resolveDropTarget(document, li1, 100, 110)).toBeNull()
    ;(
      document as unknown as { elementsFromPoint: (x: number, y: number) => Element[] }
    ).elementsFromPoint = () => [li2, ul, root, document.body]
    expect(resolveDropTarget(document, li1, 100, 225)).toMatchObject({
      refSid: 22,
      position: 'after',
    })

    // Horizontal flex row splits left/right
    ;(
      document as unknown as { elementsFromPoint: (x: number, y: number) => Element[] }
    ).elementsFromPoint = () => [col2, root, document.body]
    expect(resolveDropTarget(document, col1, 200, 330)).toMatchObject({
      refSid: 32,
      position: 'before',
      horizontal: true,
    })
    expect(resolveDropTarget(document, col1, 300, 330)).toMatchObject({
      refSid: 32,
      position: 'after',
      horizontal: true,
    })

    // Dragging a parent over its own descendant returns null
    const section = root.querySelector(`[${SID_ATTR}="10"]`)!
    ;(
      document as unknown as { elementsFromPoint: (x: number, y: number) => Element[] }
    ).elementsFromPoint = () => [p2, section, document.body]
    expect(resolveDropTarget(document, section, 100, 110)).toBeNull()

    // Dragging over a latex formula's inner <svg> resolves to the outer formula element
    const formula = document.createElement('span')
    formula.setAttribute('data-latex', 'x^2')
    formula.setAttribute(SID_ATTR, '40')
    formula.innerHTML = `<svg ${SID_ATTR}="41"><path ${SID_ATTR}="42"/></svg>`
    root.appendChild(formula)
    vi.spyOn(formula, 'getBoundingClientRect').mockReturnValue(rect(20, 400, 100, 30))
    const formulaPath = formula.querySelector(`[${SID_ATTR}="42"]`)!
    ;(
      document as unknown as { elementsFromPoint: (x: number, y: number) => Element[] }
    ).elementsFromPoint = () => [formulaPath, formula, root, document.body]
    expect(resolveDropTarget(document, p1, 30, 405)).toMatchObject({
      refSid: 40,
      position: 'before',
    })

    root.remove()
  })
})
