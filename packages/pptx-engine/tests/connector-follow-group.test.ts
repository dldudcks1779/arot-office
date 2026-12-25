/** Slide-level connectors attached to shapes inside groups follow the group and the child. */
import { describe, it, expect } from 'vitest'
import { parseSlide } from '../src/parse'
import { editGroupChildTransform, flipGroupChild, updateConnectorsForMoved } from '../src/index'
import type { GroupElement, Slide } from '../src/types'

const box = (x: number, y: number, cx: number, cy: number) =>
  `<a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/>`

const SP = (id: number, x: number, y: number, prst = 'rect') =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="S${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
  `<p:spPr><a:xfrm>${box(x, y, 1000, 600)}</a:xfrm>` +
  `<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom></p:spPr></p:sp>`

const GRP = (id: number, ch: string, children: string) =>
  `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="G${id}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
  `<p:grpSpPr><a:xfrm>${box(2000, 0, 1000, 600)}${ch}</a:xfrm></p:grpSpPr>${children}</p:grpSp>`

const CH_SAME = '<a:chOff x="2000" y="0"/><a:chExt cx="1000" cy="600"/>'

const CXN = (endId: number, endIdx = 1) =>
  '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="9" name="C"/>' +
  `<p:cNvCxnSpPr><a:stCxn id="2" idx="3"/><a:endCxn id="${endId}" idx="${endIdx}"/></p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr>` +
  `<p:spPr><a:xfrm>${box(1000, 300, 1000, 0)}</a:xfrm>` +
  '<a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom></p:spPr></p:cxnSp>'

const load = (group: string, cxn = CXN(3)): Slide =>
  parseSlide({
    path: 'ppt/slides/slide1.xml',
    slideXml:
      '<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree>' +
      `<p:nvGrpSpPr/><p:grpSpPr/>${SP(2, 0, 0)}${group}${cxn}</p:spTree></p:cSld></p:sld>`,
    ctx: {},
  })

const groupOf = (s: Slide) => s.elements.find((e) => e.type === 'group') as GroupElement
const cxnOf = (s: Slide) => s.elements.find((e) => e.connection)!
/** The connector starts at S2's right midpoint (1000, 300); returns where its other end lands. */
const endPoint = (s: Slide) => {
  const t = cxnOf(s).transform
  const o = t.offset
  return { x: t.flipH ? o.x : o.x + o.cx, y: t.flipV ? o.y : o.y + o.cy }
}

describe('connectors attached inside a group', () => {
  it('follow when the group moves', () => {
    const s = load(GRP(5, CH_SAME, SP(3, 2000, 0)))
    const g = groupOf(s)
    g.transform.offset = { x: 4000, y: 2000, cx: 1000, cy: 600 }
    expect(updateConnectorsForMoved(s, [g.id])).toBe(1)
    expect(endPoint(s)).toEqual({ x: 4000, y: 2300 })
    expect(cxnOf(s).dirtyTransform).toBe(true)
    // The attachment itself is untouched
    expect(cxnOf(s).connection).toEqual({ start: { id: 2, idx: 3 }, end: { id: 3, idx: 1 } })
  })

  it('map through a scaled child coordinate system', () => {
    // Child space 2000x1200 at (100, 200) shown at half size; S3 is its lower-right quarter
    const ch = '<a:chOff x="100" y="200"/><a:chExt cx="2000" cy="1200"/>'
    const s = load(GRP(5, ch, SP(3, 1100, 800)))
    const g = groupOf(s)
    g.transform.offset = { x: 4000, y: 2000, cx: 1000, cy: 600 }
    updateConnectorsForMoved(s, [g.id])
    expect(endPoint(s)).toEqual({ x: 4500, y: 2450 })
  })

  it('follow the group resize, rotation and flip', () => {
    const run = (patch: object) => {
      const s = load(GRP(5, CH_SAME, SP(3, 2000, 0)))
      const g = groupOf(s)
      Object.assign(g.transform, patch)
      updateConnectorsForMoved(s, [g.id])
      return endPoint(s)
    }
    expect(run({ offset: { x: 2000, y: 0, cx: 2000, cy: 1200 } })).toEqual({ x: 2000, y: 600 })
    // Centre (2500, 300): the left midpoint turns to the top
    expect(run({ rot: 90 * 60000 })).toEqual({ x: 2500, y: -200 })
    expect(run({ flipH: true })).toEqual({ x: 3000, y: 300 })
  })

  it('follow through nested groups', () => {
    const s = load(GRP(5, CH_SAME, GRP(6, CH_SAME, SP(3, 2000, 0))))
    const g = groupOf(s)
    g.transform.offset = { x: 4000, y: 2000, cx: 1000, cy: 600 }
    updateConnectorsForMoved(s, [g.id])
    expect(endPoint(s)).toEqual({ x: 4000, y: 2300 })
  })

  it('follow when only the child moves', () => {
    const s = load(GRP(5, CH_SAME, SP(3, 2000, 0)))
    const g = groupOf(s)
    const child = g.children[0]!
    editGroupChildTransform(s, g.id, child.id, { x: 2500, y: 900, cx: 1000, cy: 600 }, 0)
    expect(updateConnectorsForMoved(s, [child.id])).toBe(1)
    expect(endPoint(s)).toEqual({ x: 2500, y: 1200 })
  })

  it('a sibling of the attached child does not re-lay the connector', () => {
    const s = load(GRP(5, CH_SAME, SP(3, 2000, 0) + SP(4, 2000, 0)))
    expect(updateConnectorsForMoved(s, [groupOf(s).children[1]!.id])).toBe(0)
    expect(cxnOf(s).dirtyTransform).toBeFalsy()
  })

  it('an in-group end keeps its place when only the other end moves', () => {
    // Triangle site 5 is outside the approximated edge sites
    const s = load(GRP(5, CH_SAME, SP(3, 2000, 0, 'triangle')), CXN(3, 5))
    const s2 = s.elements.find((e) => e.name === 'S2')!
    s2.transform.offset = { x: 0, y: 1000, cx: 1000, cy: 600 }
    expect(updateConnectorsForMoved(s, [s2.id])).toBe(1)
    expect(endPoint(s)).toEqual({ x: 2000, y: 300 })
  })
})

describe('a child at an arbitrary angle in a non-uniformly scaled group', () => {
  // The 1000x600 child space is shown at (4000, 2000) sized 2000x600: factors 2 and 1. The
  // child box (0, 0, 1000, 600) is drawn 2000x600 about (5000, 2300), then turned, so its left
  // midpoint starts at (-1000, 0) from the centre and its top midpoint at (0, -300).
  const run = (deg: number, idx: number) => {
    const s = load(GRP(5, CH_SAME, SP(3, 2000, 0)), CXN(3, idx))
    const g = groupOf(s)
    g.children[0]!.transform.rot = deg * 60000
    g.transform.offset = { x: 4000, y: 2000, cx: 2000, cy: 600 }
    expect(updateConnectorsForMoved(s, [g.id])).toBe(1)
    return endPoint(s)
  }

  it('45 degrees', () => {
    // 1000 * cos 45 = 707.1; 300 * cos 45 = 212.1
    expect(run(45, 1)).toEqual({ x: 4293, y: 1593 })
    expect(run(45, 0)).toEqual({ x: 5212, y: 2088 })
  })

  it('30 degrees', () => {
    // 1000 * (cos 30, sin 30) = (866.0, 500); 300 * (sin 30, cos 30) = (150, 259.8)
    expect(run(30, 1)).toEqual({ x: 4134, y: 1800 })
    expect(run(30, 0)).toEqual({ x: 5150, y: 2040 })
  })
})

describe('degenerate group extents', () => {
  const ch = (cx: number, cy: number) => `<a:chOff x="2000" y="0"/><a:chExt cx="${cx}" cy="${cy}"/>`
  /** S3 sits (100, 50) into the group's child space; its left midpoint is 300 further down. */
  const run = (group: string, ext: { cx: number; cy: number }) => {
    const s = load(group)
    const g = groupOf(s)
    g.transform.offset = { x: 4000, y: 2000, ...ext }
    expect(updateConnectorsForMoved(s, [g.id])).toBe(1)
    return endPoint(s)
  }
  const child = SP(3, 2100, 50)

  it('a zero or negative chExt is 1:1 on a slide-level group', () => {
    const ext = { cx: 2000, cy: 1200 }
    expect(run(GRP(5, ch(0, 0), child), ext)).toEqual({ x: 4100, y: 2350 })
    expect(run(GRP(5, ch(-1000, -600), child), ext)).toEqual({ x: 4100, y: 2350 })
  })

  it('each axis is judged on its own', () => {
    // x: 2000 / 1000 doubles; y: zero chExt stays 1:1
    expect(run(GRP(5, ch(1000, 0), child), { cx: 2000, cy: 1200 })).toEqual({ x: 4200, y: 2350 })
  })

  it('a zero group ext collapses the child onto the group origin', () => {
    expect(run(GRP(5, ch(1000, 600), child), { cx: 0, cy: 600 })).toEqual({ x: 4000, y: 2350 })
    // Zero on both sides is 1:1 again
    expect(run(GRP(5, ch(0, 600), child), { cx: 0, cy: 600 })).toEqual({ x: 4100, y: 2350 })
  })

  it('a zero chExt inside a scaled group takes the outer scale, a negative one does not', () => {
    // The outer group doubles its 1000x600 child space, so the inner group is drawn 2000x1200
    const ext = { cx: 2000, cy: 1200 }
    const nested = (inner: string) => GRP(5, CH_SAME, GRP(6, inner, child))
    expect(run(nested(ch(0, 0)), ext)).toEqual({ x: 4200, y: 2700 })
    expect(run(nested(ch(-1000, -600)), ext)).toEqual({ x: 4100, y: 2350 })
  })
})

describe('what a connector resolves to', () => {
  it.each(['before', 'after'])('a top-level element wins a duplicate id (%s the group)', (at) => {
    const top = SP(3, 5000, 1000)
    const grp = GRP(5, CH_SAME, SP(3, 2000, 0))
    const s = load(at === 'before' ? top + grp : grp + top)
    // The group child sharing the id is not the target
    expect(updateConnectorsForMoved(s, [groupOf(s).id])).toBe(0)
    const el = s.elements.find((e) => e.nvId === '3' || e.name === 'S3')!
    el.transform.offset = { x: 6000, y: 1000, cx: 1000, cy: 600 }
    expect(updateConnectorsForMoved(s, [el.id])).toBe(1)
    expect(endPoint(s)).toEqual({ x: 6000, y: 1300 })
  })

  it('a connector inside the group stays put when the sibling it is attached to moves', () => {
    const s = load(GRP(5, CH_SAME, SP(3, 2000, 0) + CXN(3).replace('id="9"', 'id="8"')))
    const g = groupOf(s)
    const inner = g.children.find((e) => e.connection)!
    const before = structuredClone(inner)
    const bytes = CXN(3).replace('id="9"', 'id="8"')
    editGroupChildTransform(s, g.id, g.children[0]!.id, { x: 2500, y: 900, cx: 1000, cy: 600 }, 0)
    // Only the slide-level connector on the same shape follows
    expect(updateConnectorsForMoved(s, [g.children[0]!.id])).toBe(1)
    expect(endPoint(s)).toEqual({ x: 2500, y: 1200 })
    expect(inner).toEqual(before)
    expect(g.anchor.originalXml).toContain(bytes)
  })
})

describe('a group child whose transform cannot be written', () => {
  // A graphicFrame without the p:xfrm the schema requires: there is nowhere to write to
  const FRAME =
    '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="7" name="F7"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>' +
    '<a:graphic><a:graphicData uri="urn:x"/></a:graphic></p:graphicFrame>'
  const BOX = { x: 2500, y: 900, cx: 1000, cy: 600 }
  const edits: Array<[string, (s: Slide, g: string, c: string) => boolean]> = [
    ['flipGroupChild', (s, g, c) => flipGroupChild(s, g, c, 'h')],
    ['editGroupChildTransform', (s, g, c) => editGroupChildTransform(s, g, c, BOX, 0)],
  ]

  it.each(edits)('%s reports failure and changes nothing', (_name, edit) => {
    const s = load(GRP(5, CH_SAME, SP(3, 2000, 0) + FRAME))
    const g = groupOf(s)
    const frame = g.children.find((e) => e.nvId === '7')!
    const before = structuredClone(s)
    expect(edit(s, g.id, frame.id)).toBe(false)
    expect(s).toEqual(before)
  })

  it.each(edits)('%s changes nothing when the write throws', (_name, edit) => {
    const s = load(GRP(5, CH_SAME, SP(3, 2000, 0)))
    const g = groupOf(s)
    const before = structuredClone(s)
    Object.freeze(g.anchor)
    expect(() => edit(s, g.id, g.children[0]!.id)).toThrow()
    expect(s).toEqual(before)
  })

  it.each(edits)(
    '%s leaves the grandchildren of a nested group without an xfrm alone',
    (_n, edit) => {
      const nested =
        '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="6" name="G6"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
        `<p:grpSpPr bwMode="auto"/>${SP(3, 2000, 0)}</p:grpSp>`
      const s = load(GRP(5, CH_SAME, nested))
      const g = groupOf(s)
      const before = structuredClone(s)
      expect(edit(s, g.id, g.children[0]!.id)).toBe(false)
      expect(s).toEqual(before)
    },
  )

  it('setting the transform the child already has still succeeds', () => {
    const s = load(GRP(5, CH_SAME, SP(3, 2000, 0)))
    const g = groupOf(s)
    const xml = g.anchor.originalXml
    const same = { ...g.children[0]!.transform.offset }
    expect(editGroupChildTransform(s, g.id, g.children[0]!.id, same, 0)).toBe(true)
    expect(g.anchor.originalXml).toBe(xml)
  })
})
