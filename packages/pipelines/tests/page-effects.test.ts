import { openPptx } from '@genoffice/pptx-engine'
import { buildRenderSlide, HeuristicMetrics } from '@genoffice/pptx-render'
import { describe, expect, it } from 'vitest'
import { buildPagePptx, parsePageSpecObject } from '../src/slides/page-spec'
import { pageColors } from '../src/slides/stage-check'

const linear = {
  kind: 'linear',
  angleDeg: 135,
  stops: [
    { offset: 0, color: '#12345680' },
    { offset: 1, color: '#ABCDEF' },
  ],
}
const focus = { left: 0.25, top: 0.5, right: 0.75, bottom: 0.5 }
const path = (kind: string) => ({ kind: 'path', path: kind, focus, stops: linear.stops })
const box = { type: 'shape', shape: 'rect', x: 100, y: 100, w: 240, h: 160, fill: '#fedcba' }
const geometry = {
  width: 100,
  height: 100,
  commands: [
    { op: 'M', points: [0, 0] },
    { op: 'L', points: [100, 0] },
    { op: 'C', points: [100, 20, 90, 30, 100, 100] },
    { op: 'Q', points: [30, 80, 0, 100] },
    { op: 'Z', points: [] },
  ],
}
const pattern = { kind: 'pattern', preset: 'divot', foreground: '#11223380', background: '#203040' }
const stroke = { color: '#222222', widthPt: 2.5, dash: 'lgDashDot', gradient: linear }
const effects = {
  outerShadow: { color: '#11112280', blurPx: 8, distancePx: 12, angleDeg: 45 },
  glow: { color: '#9944AA', radiusPx: 6 },
}

async function roundTrip(background: unknown, elements: unknown[]) {
  const parsed = parsePageSpecObject({ background, elements })
  if (!parsed.ok) throw new Error(parsed.error)
  expect(parsed.warnings).toEqual([])
  const { bytes } = await buildPagePptx(parsed.spec, {
    fetchImage: async () => {
      throw new Error('Effects must not fetch resources')
    },
    fontMetrics: new HeuristicMetrics(),
  })
  const reopened = await openPptx(bytes)
  const slide = reopened.deck.slides[0]!
  const xml = new TextDecoder().decode(reopened.archive.entries.get(slide.path)!)
  const render = buildRenderSlide(slide, reopened.deck.size, {
    fitWidthPx: 1280,
    metrics: new HeuristicMetrics(),
  })
  return { xml, slide, render, spec: parsed.spec }
}

describe('native page effects', () => {
  it('combines path fill, a gradient dashed stroke, rotation, editable geometry, shadow and glow', async () => {
    const { xml, slide, render, spec } = await roundTrip(linear, [
      { ...box, fill: path('rect'), stroke, effects, rotationDeg: 25, geometry },
      { ...box, x: 400, fill: pattern, stroke: { color: '#40206080', widthPt: 1, dash: 'sysDot' } },
    ])
    expect(xml).toContain('<a:lin ang="8100000"')
    expect(xml).toContain(
      '<a:path path="rect"><a:fillToRect l="25000" t="50000" r="75000" b="50000"',
    )
    expect(xml).toContain('<a:alpha val="50196"')
    expect(xml).toContain('<a:custGeom>')
    expect(xml).toContain('<a:quadBezTo>')
    expect(xml).toContain('<a:cubicBezTo>')
    expect(xml).toContain('rot="1500000"')
    expect(xml).toContain('<a:prstDash val="lgDashDot"')
    expect(xml).toContain('<a:outerShdw')
    expect(xml).toContain('<a:glow')
    expect(xml).toContain('<a:pattFill prst="divot">')
    expect(xml).toMatch(/<a:ln[^>]*>[^]*?<a:gradFill/)
    expect(slide.background).toMatchObject({ type: 'gradient', angle: 8100000 })
    expect(slide.elements[0]).toMatchObject({
      type: 'shape',
      fill: { type: 'gradient', path: 'rect', fillTo: { l: 0.25, t: 0.5, r: 0.75, b: 0.5 } },
      stroke: { dash: 'lgDashDot', fill: { type: 'gradient' } },
    })
    expect(render.nodes[0]).toMatchObject({ type: 'shape', box: { rotationDeg: 25 } })
    expect(render.nodes[1]).toMatchObject({ type: 'shape', fill: { kind: 'pattern' } })
    expect(pageColors(spec)).toEqual(
      expect.arrayContaining([
        '#123456',
        '#ABCDEF',
        '#112233',
        '#203040',
        '#111122',
        '#9944AA',
        '#402060',
      ]),
    )
  })

  it.each(['circle', 'rect', 'shape'])('writes a %s path as a true background', async (kind) => {
    const { xml, slide } = await roundTrip(path(kind), [box])
    expect(xml).toContain(`<p:bgPr><a:gradFill`)
    expect(xml).toContain(`<a:path path="${kind}"`)
    expect(slide.elements).toHaveLength(1)
    expect(slide.background).toMatchObject({ type: 'gradient', path: kind })
  })

  it('renders editable gradient text, including an escaped multiline run', async () => {
    const { xml, slide, render } = await roundTrip(undefined, [
      {
        type: 'text',
        x: 90,
        y: 100,
        w: 450,
        h: 140,
        paragraphs: [
          {
            runs: [
              {
                text: 'A < B & C\nSecond line',
                font: 'Pretendard',
                bold: true,
                sizePt: 24,
                gradient: linear,
              },
              { text: ' solid', color: '#575757', sizePt: 18 },
            ],
          },
        ],
      },
    ])
    expect(xml).toContain('<a:t>A &lt; B &amp; C</a:t>')
    expect(xml).toContain('<a:t>Second line</a:t>')
    expect(xml).toContain('<a:br/>')
    expect(xml.match(/<a:rPr[^>]*><a:gradFill/g)).toHaveLength(2)
    expect(slide.elements[0]).toMatchObject({
      type: 'text',
      text: {
        paragraphs: [
          {
            runs: [
              expect.objectContaining({
                text: 'A < B & C',
                bold: true,
                fontSize: 24,
                gradient: expect.any(Object),
              }),
              expect.any(Object),
              expect.objectContaining({ text: 'Second line', gradient: expect.any(Object) }),
              expect.objectContaining({ text: ' solid', color: '#575757' }),
            ],
          },
        ],
      },
    })
    const text = render.nodes[0]!
    if (text.type !== 'text') throw new Error('expected an editable text box')
    for (const line of text.text!.lines) {
      expect(line.runs[0]?.gradient).toMatchObject({
        angleDeg: 135,
        stops: [
          { pos: 0, color: '#12345680' },
          { pos: 1, color: '#ABCDEF' },
        ],
      })
    }
  })

  it.each([{ effects: 'invalid-outer-shadow' }, { effects: null }, { effects: [] }])(
    'warns and keeps the shape when its effects container is malformed ($effects)',
    ({ effects }) => {
      const parsed = parsePageSpecObject({ elements: [{ ...box, effects }] })
      if (!parsed.ok) throw new Error(parsed.error)
      expect(parsed.warnings).toEqual(['element 0 effects: invalid optional effect, dropped'])
      expect(parsed.spec.elements[0]).toMatchObject({ type: 'shape', fill: '#FEDCBA' })
      expect(parsed.spec.elements[0]).not.toHaveProperty('effects')
    },
  )

  it('keeps an editable labeled shape when its optional fill is malformed', async () => {
    const paragraphs = [{ runs: [{ text: 'Route label', color: '#112233' }] }]
    const parsed = parsePageSpecObject({
      elements: [
        { ...box, geometry, paragraphs, fill: { ...linear, stops: [linear.stops[0]] } },
        { ...box, x: 500, paragraphs, fill: undefined },
      ],
    })
    if (!parsed.ok) throw new Error(parsed.error)
    expect(parsed.warnings).toEqual([
      'element 0 fill: invalid optional effect, dropped',
      'element 1: shape without fill or stroke, dropped',
    ])
    expect(parsed.spec.elements).toHaveLength(1)
    expect(parsed.spec.elements[0]).toMatchObject({ type: 'shape', geometry, paragraphs })
    expect(parsed.spec.elements[0]).not.toHaveProperty('fill')
    const { bytes } = await buildPagePptx(parsed.spec, { fetchImage: async () => null })
    const slide = (await openPptx(bytes)).deck.slides[0]!
    expect(slide.elements).toHaveLength(1)
    expect(slide.elements[0]).toMatchObject({
      type: 'shape',
      customGeometry: expect.anything(),
      text: { paragraphs: [{ runs: [{ text: 'Route label', color: '#112233' }] }] },
    })
  })

  it('keeps legitimate style when invalid optional effects are discarded', () => {
    const parsed = parsePageSpecObject({
      background: { ...linear, stops: [...linear.stops].reverse() },
      elements: [
        {
          ...box,
          stroke: {
            color: '#123',
            widthPt: 2,
            dash: 'custom',
            gradient: { ...linear, angleDeg: 900 },
          },
          effects: { outerShadow: { ...effects.outerShadow, distancePx: 129 }, glow: effects.glow },
          geometry: { ...geometry, commands: [{ op: 'M', points: [101, 0] }] },
          rotationDeg: '20',
        },
        {
          ...box,
          x: 380,
          fill: { kind: 'pattern', preset: 'https://invalid', rawFillXml: '<a:noFill/>' },
          stroke: { color: '#123' },
        },
        {
          ...box,
          x: 640,
          paragraphs: [
            {
              runs: [{ text: 'Legible', color: '#012', gradient: { kind: 'raw', text: '</a:r>' } }],
            },
          ],
        },
      ],
    })
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.warnings).toHaveLength(8)
    expect(parsed.spec.background).toBeUndefined()
    expect(parsed.spec.elements[0]).toMatchObject({
      fill: '#FEDCBA',
      stroke: { color: '#112233', widthPt: 2 },
      effects: { glow: effects.glow },
    })
    expect(parsed.spec.elements[0]).not.toHaveProperty('rotationDeg')
    expect(parsed.spec.elements[0]).not.toHaveProperty('geometry')
    expect(parsed.spec.elements[1]).not.toHaveProperty('fill')
    expect(parsed.spec.elements[2]).toMatchObject({
      paragraphs: [{ runs: [{ text: 'Legible', color: '#001122' }] }],
    })
    expect(JSON.stringify(parsed.spec)).not.toMatch(/rawFillXml|<\/a:r>|https:\/\/invalid/)
  })
})
