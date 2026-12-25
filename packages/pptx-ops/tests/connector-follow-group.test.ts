/** setTransform on a group or a group child carries attached connectors, through save and reopen. */
import { describe, it, expect } from 'vitest'
import {
  addElement,
  createBlankPptx,
  elementSpid,
  groupChildSlices,
  materializeSlide,
  openPptx,
  savePptx,
  setElementConnection,
  type GroupElement,
  type OpenedPptx,
} from '@genoffice/pptx-engine'
import { runTxn } from '../src/ops/executor'
import '../src/ops/index'

async function setup(): Promise<{ opened: OpenedPptx; group: GroupElement; childSpid: number }> {
  const opened = await openPptx(await createBlankPptx())
  const slide = opened.deck.slides[0]!
  const rect = (x: number) =>
    addElement(slide, { kind: 'rect', offset: { x, y: 0, cx: 200000, cy: 100000 } })
  const a = rect(0)
  const b = rect(1000000)
  const c = rect(1300000)
  const cxn = addElement(slide, {
    kind: 'lineArrow',
    offset: { x: 200000, y: 50000, cx: 800000, cy: 0 },
  })
  const childSpid = elementSpid(b)!
  setElementConnection(slide, cxn.id, {
    start: { id: elementSpid(a)!, idx: 3 },
    end: { id: childSpid, idx: 1 },
  })
  const r = runTxn(opened, {
    ops: [{ op: 'groupElements', target: { slide: 0 }, els: [b.id, c.id] }],
  })
  expect(r.failures ?? []).toEqual([])
  const group = opened.deck.slides[0]!.elements.find((e) => e.type === 'group') as GroupElement
  return { opened, group, childSpid }
}

const savedConnector = async (opened: OpenedPptx) =>
  (await openPptx(await savePptx(opened))).deck.slides[0]!.elements.find((e) => e.connection)!

describe('setTransform re-lays connectors attached inside a group', () => {
  it('when the group moves', async () => {
    const { opened, group, childSpid } = await setup()
    const o = group.transform.offset
    const r = runTxn(opened, {
      ops: [
        { op: 'setTransform', target: { slide: 0, el: group.id }, box: { ...o, y: o.y + 500000 } },
      ],
    })
    expect(r.applied).toBe(true)
    const cxn = await savedConnector(opened)
    expect(cxn.transform.offset).toEqual({ x: 200000, y: 50000, cx: 800000, cy: 500000 })
    expect(cxn.connection!.end).toEqual({ id: childSpid, idx: 1 })
  })

  it('when only the child moves', async () => {
    const { opened, group, childSpid } = await setup()
    const child = group.children.find((e) => e.nvId === String(childSpid))!
    const r = runTxn(opened, {
      ops: [
        {
          op: 'setTransform',
          target: { slide: 0, el: child.id },
          group: group.id,
          absBox: { x: 1000000, y: 300000, cx: 200000, cy: 100000 },
        },
      ],
    })
    expect(r.applied).toBe(true)
    const cxn = await savedConnector(opened)
    expect(cxn.transform.offset).toEqual({ x: 200000, y: 50000, cx: 800000, cy: 300000 })
  })
})

describe('flipElements on a group child', () => {
  const flip = (opened: OpenedPptx, group: GroupElement, childSpid: number, axis: 'h' | 'v') =>
    runTxn(opened, {
      ops: [
        {
          op: 'flipElements',
          target: { slide: 0 },
          els: [group.children.find((e) => e.nvId === String(childSpid))!.id],
          axis,
          group: group.id,
        },
      ],
    })
  const reopen = async (opened: OpenedPptx, childSpid: number) => {
    const els = (await openPptx(await savePptx(opened))).deck.slides[0]!.elements
    const g = els.find((e) => e.type === 'group') as GroupElement
    return {
      child: g.children.find((e) => e.nvId === String(childSpid))!,
      sibling: g.children.find((e) => e.nvId !== String(childSpid))!,
      cxn: els.find((e) => e.connection)!,
    }
  }

  it('survives save and reopen, and carries the connector to the mirrored side', async () => {
    const { opened, group, childSpid } = await setup()
    expect(flip(opened, group, childSpid, 'h').applied).toBe(true)
    const { child, sibling, cxn } = await reopen(opened, childSpid)
    expect(child.transform).toMatchObject({ flipH: true, flipV: false })
    expect(child.transform.offset).toEqual({ x: 1000000, y: 0, cx: 200000, cy: 100000 })
    expect(sibling.transform).toMatchObject({ flipH: false, flipV: false })
    expect(cxn.transform.offset).toEqual({ x: 200000, y: 50000, cx: 1000000, cy: 0 })
  })

  it('flips vertically, and a second flip restores the original', async () => {
    const { opened, group, childSpid } = await setup()
    flip(opened, group, childSpid, 'v')
    expect((await reopen(opened, childSpid)).child.transform.flipV).toBe(true)
    flip(opened, group, childSpid, 'v')
    expect((await reopen(opened, childSpid)).child.transform.flipV).toBe(false)
  })

  it('fails without touching the deck when the child cannot be located in the group XML', async () => {
    const { opened, group, childSpid } = await setup()
    const child = group.children.find((e) => e.nvId === String(childSpid))!
    child.nvId = '9999'
    const r = runTxn(opened, {
      ops: [
        { op: 'flipElements', target: { slide: 0 }, els: [child.id], axis: 'h', group: group.id },
      ],
    })
    expect(r.applied).toBe(false)
    expect(r.failures![0]!.error).toContain('could not be located')
    const g = opened.deck.slides[0]!.elements.find((e) => e.type === 'group') as GroupElement
    expect(g.children.every((e) => !e.transform.flipH)).toBe(true)
  })

  it('flips several children at once and re-lays the connector', async () => {
    const { opened, group, childSpid } = await setup()
    const r = runTxn(opened, {
      ops: [
        {
          op: 'flipElements',
          target: { slide: 0 },
          els: group.children.map((e) => e.id),
          axis: 'h',
          group: group.id,
        },
      ],
    })
    expect(r.applied).toBe(true)
    const { child, sibling, cxn } = await reopen(opened, childSpid)
    expect([child.transform.flipH, sibling.transform.flipH]).toEqual([true, true])
    expect(cxn.transform.offset).toEqual({ x: 200000, y: 50000, cx: 1000000, cy: 0 })
  })
})

describe('a group child whose XML has no transform to write to', () => {
  /** The second child becomes a graphicFrame without its p:xfrm. */
  async function setupFrame() {
    const { opened, group, childSpid } = await setup()
    const other = group.children.find((e) => e.nvId !== String(childSpid))!
    const slice = groupChildSlices(group.anchor.originalXml).find((s) => s.nvId === other.nvId)!
    group.anchor.originalXml = group.anchor.originalXml.replace(
      slice.xml,
      `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${other.nvId}" name="F"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>` +
        '<a:graphic><a:graphicData uri="urn:x"/></a:graphic></p:graphicFrame>',
    )
    const slide = materializeSlide(opened, 0)!
    const g = slide.elements.find((e) => e.type === 'group') as GroupElement
    const shape = g.children.find((e) => e.nvId === String(childSpid))!
    const frame = g.children.find((e) => e.nvId === other.nvId)!
    expect(frame.type).toBe('passthrough')
    return { opened, g, shape, frame }
  }

  it.each(['atomic', 'per_op'] as const)(
    'flipElements fails and rolls back the child it had already flipped (%s)',
    async (isolation) => {
      const { opened, g, shape, frame } = await setupFrame()
      const before = structuredClone(opened.deck.slides[0]!)
      const r = runTxn(opened, {
        isolation,
        ops: [
          {
            op: 'flipElements',
            target: { slide: 0 },
            els: [shape.id, frame.id],
            axis: 'h',
            group: g.id,
          },
        ],
      })
      expect(r.applied).toBe(false)
      expect(r.failures![0]!.error).toContain('has no transform to write to')
      expect(opened.deck.slides[0]!).toEqual(before)
    },
  )

  it('setTransform fails and rolls back the ops before it', async () => {
    const { opened, g, shape, frame } = await setupFrame()
    const before = structuredClone(opened.deck.slides[0]!)
    const move = (el: string) => ({
      op: 'setTransform',
      target: { slide: 0, el },
      group: g.id,
      box: { x: 1000000, y: 300000, cx: 200000, cy: 100000 },
    })
    const r = runTxn(opened, { ops: [move(shape.id), move(frame.id)] })
    expect(r.applied).toBe(false)
    expect(r.failures![0]!.index).toBe(1)
    expect(r.failures![0]!.error).toContain('has no transform to write to')
    expect(opened.deck.slides[0]!).toEqual(before)
  })

  it('setTransform to the box the child already has still succeeds', async () => {
    const { opened, g, shape } = await setupFrame()
    const r = runTxn(opened, {
      ops: [
        {
          op: 'setTransform',
          target: { slide: 0, el: shape.id },
          group: g.id,
          box: { ...shape.transform.offset },
        },
      ],
    })
    expect(r.applied).toBe(true)
  })
})
