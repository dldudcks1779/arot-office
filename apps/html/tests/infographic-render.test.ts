import { describe, expect, it } from 'vitest'
import { LANGS } from '@genoffice/i18n'
import {
  INFOGRAPHIC_KINDS,
  verifyInfographicRequest,
  type InfographicKind,
  type InfographicRequest,
  type InfographicRow,
} from '@genoffice/pipelines/infographics'
import {
  estimateTextWidth,
  infographicPhrases,
  INFOGRAPHIC_PHRASES,
  renderInfographic,
  type RenderInfographicOptions,
} from '../src/renderer/ai/infographics'

function row(fields: Partial<InfographicRow>): InfographicRow {
  return { label: '', text: '', value: null, unit: '', period: '', evidence: '', ...fields }
}

function request(
  kind: InfographicKind,
  rows: InfographicRow[],
  extra: Partial<InfographicRequest> = {},
): InfographicRequest {
  return { kind, title: `A ${kind} figure`, sample: false, rows, ...extra }
}

const EN: RenderInfographicOptions = { lang: 'en', measureText: estimateTextWidth }
const KO: RenderInfographicOptions = { lang: 'ko-KR', measureText: estimateTextWidth }

function render(req: InfographicRequest, options = EN, sources: string[] = ['report.pdf']) {
  return renderInfographic({ request: req, sources }, options)
}

function html(req: InfographicRequest, options = EN, sources: string[] = ['report.pdf']): string {
  const result = render(req, options, sources)
  if (!result.ok) throw new Error(`render failed: ${result.reason}`)
  return result.html
}

/** Parses the fragment the way a document would hold it. */
function parse(fragment: string): HTMLElement {
  const host = document.createElement('div')
  host.innerHTML = fragment
  return host
}

function figureOf(fragment: string) {
  const host = parse(fragment)
  expect(host.children).toHaveLength(1)
  const figure = host.firstElementChild as HTMLElement
  expect(figure.tagName).toBe('FIGURE')
  const svg = figure.querySelector('svg')!
  expect(svg).not.toBeNull()
  return { host, figure, svg }
}

/** Visible text of the drawing, one string per <text>, lines joined with a space. */
function svgTexts(svg: Element): string[] {
  return [...svg.querySelectorAll('text')].map((text) => {
    const spans = [...text.querySelectorAll('tspan')]
    return (spans.length ? spans.map((span) => span.textContent) : [text.textContent]).join(' ')
  })
}

function svgText(svg: Element): string {
  return svgTexts(svg).join('\n')
}

/** The text a reader gets outside the drawing. */
function descriptionText(figure: Element): string {
  return [...figure.children]
    .filter((child) => child.tagName !== 'svg' && !child.querySelector('svg'))
    .map((child) => child.textContent ?? '')
    .join('\n')
}

const FIXTURES: Record<InfographicKind, InfographicRequest> = {
  kpi: request('kpi', [
    row({ label: 'Visitors', value: 12500, unit: 'people', period: '2024' }),
    row({ label: 'Revenue', value: 3.25, unit: 'bn USD', period: '2024' }),
    row({ label: 'Satisfaction', value: 87, unit: '%', period: '2024' }),
  ]),
  steps: request('steps', [
    row({ label: 'Apply', text: 'Fill in the form' }),
    row({ label: 'Review', text: 'A committee checks it' }),
    row({ label: 'Decide' }),
  ]),
  compare: request('compare', [
    row({ label: 'Plan A', text: 'Cost: low setup fee' }),
    row({ label: 'Plan B', text: 'Cost: no setup fee' }),
    row({ label: 'Plan A', text: 'Speed: two days' }),
    row({ label: 'Plan B', text: 'Speed: one week' }),
  ]),
  timeline: request('timeline', [
    row({ period: '1998', label: 'Founded', text: 'Opened the first office' }),
    row({ period: '2010', text: 'Went public' }),
    row({ period: '2023', label: 'Expansion', text: 'Entered three new markets' }),
  ]),
  pyramid: request('pyramid', [
    row({ label: 'Vision' }),
    row({ label: 'Strategy', text: 'Three-year goals' }),
    row({ label: 'Operations' }),
  ]),
  cycle: request('cycle', [
    row({ label: 'Plan' }),
    row({ label: 'Do' }),
    row({ label: 'Check' }),
    row({ label: 'Act' }),
  ]),
  radial: request('radial', [
    row({ label: 'Customer' }),
    row({ label: 'Price' }),
    row({ label: 'Service', text: 'Support hours' }),
    row({ label: 'Quality' }),
  ]),
  matrix: request('matrix', [
    row({ label: 'Low effort', text: 'High effort' }),
    row({ label: 'Low impact', text: 'High impact' }),
    row({ label: 'Quick wins', text: 'Do first' }),
    row({ label: 'Big bets' }),
    row({ label: 'Fill-ins' }),
    row({ label: 'Money pits', text: 'Avoid' }),
  ]),
  bar: request('bar', [
    row({ label: 'North', value: 120, unit: 'units', period: '2024' }),
    row({ label: 'South', value: -30, unit: 'units', period: '2024' }),
    row({ label: 'East', value: 0, unit: 'units', period: '2024' }),
  ]),
  line: request('line', [
    row({ label: 'Sales', period: '2020', value: 10, unit: 'kt' }),
    row({ label: 'Sales', period: '2021', value: 14, unit: 'kt' }),
    row({ label: 'Sales', period: '2022', value: null }),
    row({ label: 'Sales', period: '2023', value: 18, unit: 'kt' }),
    row({ label: 'Sales', period: '2024', value: 21, unit: 'kt' }),
  ]),
  donut: request('donut', [
    row({ label: 'Rice', value: 3, unit: 'people', period: '2024' }),
    row({ label: 'Bread', value: 1, unit: 'people', period: '2024' }),
    row({ label: 'Noodles', value: 3, unit: 'people', period: '2024' }),
  ]),
  target: request('target', [
    row({ label: 'Sales target', value: 80, unit: 'units', period: 'Q1' }),
    row({ label: 'Sales', value: 90, unit: 'units', period: 'Q1' }),
  ]),
}

describe('renderInfographic: every kind', () => {
  it('has a fixture for each of the 12 kinds', () => {
    expect(Object.keys(FIXTURES).sort()).toEqual([...INFOGRAPHIC_KINDS].sort())
  })

  it.each(INFOGRAPHIC_KINDS)(
    '%s: one figure, an accessible static drawing, caption, description and source',
    (kind) => {
      const req = FIXTURES[kind]
      const { figure, svg } = figureOf(html(req))
      const caption = figure.querySelector('figcaption')!
      expect(caption.textContent).toBe(req.title)
      expect(figure.firstElementChild).toBe(caption)
      expect(svg.getAttribute('role')).toBe('img')
      expect(svg.firstElementChild?.tagName.toLowerCase()).toBe('title')
      expect(svg.firstElementChild?.textContent).toContain(req.title)
      expect(svg.getAttribute('viewBox')).toMatch(/^0 0 640 \d+(\.\d+)?$/)
      // Readable at the base size: no text smaller than 13px.
      for (const text of svg.querySelectorAll('text'))
        expect(Number(text.getAttribute('font-size'))).toBeGreaterThanOrEqual(13)
      // Every label is written out, in the drawing and in the description.
      const description = descriptionText(figure)
      for (const r of req.rows) {
        if (r.label) expect(description).toContain(r.label)
        if (r.period) expect(description).toContain(r.period)
      }
      expect(description).toContain('Source: report.pdf')
      expect(figure.querySelector('details')).toBeNull()
    },
  )

  it('kpi: same-size cards, value with unit and period', () => {
    const { figure, svg } = figureOf(html(FIXTURES.kpi))
    const cards = [...svg.querySelectorAll('rect')]
    expect(cards).toHaveLength(3)
    expect(new Set(cards.map((c) => c.getAttribute('width'))).size).toBe(1)
    expect(new Set(cards.map((c) => c.getAttribute('height'))).size).toBe(1)
    const text = svgText(svg)
    expect(text).toContain('12,500 people')
    expect(text).toContain('3.25 bn USD')
    expect(text).toContain('87%')
    expect(text).toContain('2024')
    expect(descriptionText(figure)).toContain('Visitors: 12,500 people (2024)')
  })

  it('steps: numbered, arrows only forward, none from the last back to the first', () => {
    const { figure, svg } = figureOf(html(FIXTURES.steps))
    expect(svg.querySelectorAll('circle')).toHaveLength(3)
    expect(svgTexts(svg)).toEqual(expect.arrayContaining(['1', '2', '3']))
    expect(svg.querySelectorAll('path')).toHaveLength(2)
    expect(figure.querySelector('ol')!.children).toHaveLength(3)
    expect(descriptionText(figure)).toContain('Review — A committee checks it')
  })

  it('compare: both subjects as headers and both sides of every criterion', () => {
    const { figure, svg } = figureOf(html(FIXTURES.compare))
    const text = svgText(svg)
    for (const piece of ['Plan A', 'Plan B', 'Cost', 'low setup fee', 'no setup fee', 'Speed'])
      expect(text).toContain(piece)
    expect(descriptionText(figure)).toContain('Cost — Plan A: low setup fee; Plan B: no setup fee')
  })

  it('timeline: each event stays with its own time', () => {
    const { figure, svg } = figureOf(html(FIXTURES.timeline))
    expect(svg.querySelectorAll('circle')).toHaveLength(3)
    const texts = svgTexts(svg)
    expect(texts.indexOf('2010') + 1).toBe(texts.indexOf('Went public'))
    expect(descriptionText(figure)).toContain('2023: Expansion — Entered three new markets')
  })

  it('pyramid: one band per level, top first, with the note that width is not an amount', () => {
    const { figure, svg } = figureOf(html(FIXTURES.pyramid))
    expect(svg.querySelectorAll('polygon')).toHaveLength(3)
    const texts = svgTexts(svg)
    expect(texts.indexOf('Vision')).toBeLessThan(texts.indexOf('Operations'))
    const note = infographicPhrases('en').pyramidNote
    expect(svgText(svg)).toContain(note)
    expect(descriptionText(figure)).toContain(note)
  })

  it('cycle: one arrow per stage including the link back to the start', () => {
    const { figure, svg } = figureOf(html(FIXTURES.cycle))
    expect(svg.querySelectorAll('path')).toHaveLength(4)
    expect(svg.querySelectorAll('polygon')).toHaveLength(4)
    const back = infographicPhrases('en').cycleBack
    expect(svgText(svg)).toContain(back)
    expect(descriptionText(figure)).toContain(back)
  })

  it('radial: the center and one spoke per item', () => {
    const { figure, svg } = figureOf(html(FIXTURES.radial))
    expect(svg.querySelectorAll('line')).toHaveLength(3)
    expect(svgText(svg)).toContain('Customer')
    expect(descriptionText(figure)).toContain('Service — Support hours')
  })

  it('matrix: four quadrants in order and both ends of both axes', () => {
    const { figure, svg } = figureOf(html(FIXTURES.matrix))
    expect(svg.querySelectorAll('rect')).toHaveLength(4)
    const text = svgText(svg)
    for (const piece of ['Low effort', 'High effort', 'Low impact', 'High impact', 'Do first'])
      expect(text).toContain(piece)
    const description = descriptionText(figure)
    expect(description).toContain('↖ Quick wins — Do first')
    expect(description).toContain('↘ Money pits — Avoid')
  })

  it('bar: zero baseline, negative bar on the other side, zero kept', () => {
    const { figure, svg } = figureOf(html(FIXTURES.bar))
    const bars = [...svg.querySelectorAll('rect')]
    expect(bars).toHaveLength(3)
    const zero = svg.querySelector('line')!
    const zeroX = Number(zero.getAttribute('x1'))
    const [north, south, east] = bars
    expect(Number(north!.getAttribute('x'))).toBeCloseTo(zeroX)
    expect(Number(south!.getAttribute('x')) + Number(south!.getAttribute('width'))).toBeCloseTo(
      zeroX,
    )
    expect(Number(east!.getAttribute('width'))).toBe(0)
    const text = svgText(svg)
    expect(text).toContain('-30 units')
    expect(text).toContain('0 units')
    expect(descriptionText(figure)).toContain('South: -30 units')
  })

  it('line: no line across a missing time, and the gap is named', () => {
    const { figure, svg } = figureOf(html(FIXTURES.line))
    const paths = [...svg.querySelectorAll('path')]
    expect(paths).toHaveLength(2)
    for (const path of paths) expect(path.getAttribute('d')!.match(/[ML]/g)).toHaveLength(2)
    expect(svg.querySelectorAll('circle')).toHaveLength(4)
    expect(descriptionText(figure)).toContain('2022: No data')
    expect(descriptionText(figure)).toContain('2023: 18 kt')
  })

  it('donut: computed shares kept apart from the original values', () => {
    const { figure, svg } = figureOf(html(FIXTURES.donut))
    expect(svg.querySelectorAll('path')).toHaveLength(3)
    const description = descriptionText(figure)
    expect(description).toContain('Rice: 3 people (≈42.9%)')
    expect(description).toContain('Bread: 1 people (≈14.3%)')
    expect(description).toContain(infographicPhrases('en').shareNote)
    expect(description).toContain('Total: 7 people')
    expect(svgText(svg)).toContain('3 people (≈42.9%)')
  })

  it('donut in percent: the given percentages, no second computed share', () => {
    const req = request('donut', [
      row({ label: 'Yes', value: 60, unit: '%' }),
      row({ label: 'No', value: 40, unit: '%' }),
    ])
    const { figure } = figureOf(html(req))
    const description = descriptionText(figure)
    expect(description).toContain('Yes: 60%')
    expect(description).not.toContain('≈')
    expect(description).not.toContain(infographicPhrases('en').shareNote)
  })

  it('donut share that rounds to itself shows no approximation sign', () => {
    const req = request('donut', [
      row({ label: 'A', value: 1, unit: 'cases' }),
      row({ label: 'B', value: 1, unit: 'cases' }),
    ])
    expect(descriptionText(figureOf(html(req)).figure)).toContain('A: 1 cases (50%)')
  })

  it('target: the part above the target stays visible beyond the marker', () => {
    const { figure, svg } = figureOf(html(FIXTURES.target))
    const phrases = infographicPhrases('en')
    const description = descriptionText(figure)
    expect(description).toContain(`${phrases.achieved}: 112.5%`)
    expect(description).toContain(`${phrases.above}: +10 units`)
    expect(description).toContain('Sales target: 80 units (Q1)')
    const marker = svg.querySelector('line')!
    const markerX = Number(marker.getAttribute('x1'))
    const excess = [...svg.querySelectorAll('rect')].find(
      (rect) => Number(rect.getAttribute('x')) >= markerX - 0.01 && rect.getAttribute('width'),
    )
    expect(excess).toBeDefined()
    expect(Number(excess!.getAttribute('width'))).toBeGreaterThan(0)
  })

  it('target below the goal: shortfall named, nothing above', () => {
    const req = request('target', [
      row({ label: 'Goal', value: 200, unit: 'kg' }),
      row({ label: 'Collected', value: 150, unit: 'kg' }),
    ])
    const description = descriptionText(figureOf(html(req)).figure)
    const phrases = infographicPhrases('en')
    expect(description).toContain(`${phrases.achieved}: 75%`)
    expect(description).toContain(`${phrases.below}: 50 kg`)
    expect(description).not.toContain(phrases.above)
  })
})

describe('renderInfographic: text safety', () => {
  const evil = "<script>alert(1)</script>\"><img src=x onerror=alert(2)> & &amp; 'q'"

  it('writes hostile strings as characters only, everywhere', () => {
    const req = request(
      'kpi',
      [row({ label: evil, value: 1, unit: '<b>u</b>', period: 'javascript:alert(3)' })],
      { title: evil },
    )
    const out = html(req, EN, [evil])
    expect(out).not.toMatch(/<script/i)
    expect(out).not.toMatch(/<img/i)
    expect(out).not.toMatch(/<b>/)
    const { host, figure, svg } = figureOf(out)
    expect(host.querySelectorAll('script, img, b, iframe')).toHaveLength(0)
    for (const element of host.querySelectorAll('*'))
      for (const attribute of element.getAttributeNames())
        expect(attribute.startsWith('on')).toBe(false)
    expect(figure.querySelector('figcaption')!.textContent).toBe(evil)
    expect(svg.querySelector('title')!.textContent).toBe(evil)
    // "&amp;" stays the five characters it was, not escaped twice or decoded.
    expect(svgText(svg)).toContain('& &amp;')
    expect(descriptionText(figure)).toContain(`Source: ${evil}`)
  })

  it('needs no script, network, frame, link, url() or import', () => {
    for (const kind of INFOGRAPHIC_KINDS) {
      const out = html(FIXTURES[kind])
      for (const pattern of [
        /<script/i,
        /<iframe/i,
        /<img/i,
        /<image/i,
        /<foreignObject/i,
        /<use/i,
        /href=/i,
        /url\(/i,
        /@import/i,
        /http/i,
        /<style/i,
      ])
        expect(out).not.toMatch(pattern)
    }
  })

  it('adds no id, class, data attribute or style block, so two copies never clash', () => {
    for (const kind of INFOGRAPHIC_KINDS) {
      const once = html(FIXTURES[kind])
      const host = parse(once + once)
      expect(host.children).toHaveLength(2)
      expect(host.querySelectorAll('[id], [class], style')).toHaveLength(0)
      for (const element of host.querySelectorAll('*'))
        for (const attribute of element.getAttributeNames())
          expect(attribute.startsWith('data-')).toBe(false)
      expect(html(FIXTURES[kind])).toBe(once)
    }
  })

  it('keeps the figure together on a printed page and uses the brief palette', () => {
    const { figure, svg } = figureOf(html(FIXTURES.bar))
    expect(figure.getAttribute('style')).toContain('break-inside:avoid')
    expect(svg.outerHTML).toContain('var(--brief-primary,')
    expect(svg.getAttribute('style')).toContain('max-width:640px')
  })
})

describe('renderInfographic: fitting text', () => {
  it('wraps a long Korean title and labels without dropping a character', () => {
    const title =
      '우리 학교 학생들이 하루 평균 스마트폰을 사용하는 시간과 그 시간 동안 주로 하는 일에 관한 설문 결과 요약'
    const label = '스마트폰으로 동영상을 보거나 친구와 메시지를 주고받는 시간'
    const req = request(
      'bar',
      [
        row({ label, value: 95, unit: '분' }),
        row({ label: '학습 앱 사용', value: 30, unit: '분' }),
      ],
      { title },
    )
    const { figure, svg } = figureOf(html(req, KO))
    expect(figure.querySelector('figcaption')!.textContent).toBe(title)
    const wrapped = [...svg.querySelectorAll('text')].find((text) =>
      (text.textContent ?? '').startsWith('스마트폰'),
    )!
    const lines = [...wrapped.querySelectorAll('tspan')].map((span) => span.textContent ?? '')
    expect(lines.length).toBeGreaterThan(1)
    expect(lines.join(' ')).toBe(label)
    expect(svgText(svg)).toContain('95분')
    expect(descriptionText(figure)).toContain(`${label}: 95분`)
  })

  it('proposes a split instead of cutting a label that does not fit', () => {
    const long = 'word '.repeat(38).trim()
    const req = request('bar', [
      row({ label: long, value: 1, unit: 'u' }),
      row({ label: 'Short', value: 2, unit: 'u' }),
    ])
    const result = render(req)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.split).toBe(true)
    expect(result.reason).toMatch(/rows\[0\]/)
    expect(result.reason).toMatch(/split/i)
  })

  it('proposes a split when the drawing would be taller than a printed page', () => {
    const rows = Array.from({ length: 40 }, (_, i) =>
      row({ label: `Step ${i + 1}`, text: 'Do the next thing carefully' }),
    )
    const result = render(request('steps', rows))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.split).toBe(true)
  })

  it('uses the injected measurement for line breaks', () => {
    const narrow: RenderInfographicOptions = {
      lang: 'en',
      measureText: (t, px) => t.length * px * 2,
    }
    const wide: RenderInfographicOptions = { lang: 'en', measureText: () => 1 }
    const req = request('steps', [
      row({ label: 'Gather the documents', text: 'Collect every receipt from the year' }),
      row({ label: 'Send' }),
    ])
    const tspans = (options: RenderInfographicOptions) =>
      figureOf(html(req, options)).svg.querySelectorAll('tspan').length
    expect(tspans(narrow)).toBeGreaterThan(tspans(wide))
  })

  it('falls back to an estimate when no measurement is given', () => {
    const result = renderInfographic({ request: FIXTURES.steps, sources: [] }, { lang: '' })
    expect(result.ok).toBe(true)
  })

  it('estimates full-width characters wider than Latin ones', () => {
    expect(estimateTextWidth('가나다', 10)).toBeGreaterThan(estimateTextWidth('abc', 10))
    expect(estimateTextWidth('가', 10)).toBe(10)
  })
})

describe('renderInfographic: language, sample and source', () => {
  it('writes the sample notice inside the drawing and in the description', () => {
    const req = { ...FIXTURES.bar, sample: true }
    const ko = infographicPhrases('ko').sample
    const { figure, svg } = figureOf(html(req, KO, []))
    expect(svgText(svg)).toContain(ko)
    expect(svg.querySelector('title')!.textContent).toContain(ko)
    expect(descriptionText(figure)).toContain(ko)
    expect(descriptionText(figure)).not.toContain(infographicPhrases('ko').source)
  })

  it('formats numbers in the document language', () => {
    const req = request('kpi', [row({ label: 'Wert', value: 1234.5, unit: 'EUR' })])
    expect(
      svgText(figureOf(html(req, { lang: 'de-DE', measureText: estimateTextWidth })).svg),
    ).toContain('1.234,5 EUR')
  })

  it('keeps the decimals the value was given with', () => {
    const req = request('kpi', [row({ label: 'Rate', value: 0.125, unit: '' })])
    expect(svgText(figureOf(html(req)).svg)).toContain('0.125')
  })

  it('uses the Korean phrases for a ko-KR document and English for an unknown one', () => {
    const req = { ...FIXTURES.target }
    expect(descriptionText(figureOf(html(req, KO)).figure)).toContain(
      infographicPhrases('ko').achieved,
    )
    expect(infographicPhrases('xx-YY')).toEqual(INFOGRAPHIC_PHRASES.en)
    expect(infographicPhrases('')).toEqual(INFOGRAPHIC_PHRASES.en)
    expect(infographicPhrases('zh-Hant-TW')).toEqual(INFOGRAPHIC_PHRASES['zh-TW'])
  })

  it('has every phrase in all UI languages', () => {
    const keys = Object.keys(INFOGRAPHIC_PHRASES.en).sort()
    expect(Object.keys(INFOGRAPHIC_PHRASES).sort()).toEqual([...LANGS].sort())
    for (const lang of LANGS) {
      const phrases = INFOGRAPHIC_PHRASES[lang]
      expect(Object.keys(phrases).sort()).toEqual(keys)
      for (const value of Object.values(phrases)) expect(value.trim()).not.toBe('')
    }
  })

  it('numbers the sources when there are several and marks each row', () => {
    const out = renderInfographic(
      {
        request: FIXTURES.kpi,
        sources: ['a.pdf', 'b.docx'],
        rowSources: [['a.pdf'], ['b.docx'], ['a.pdf', 'b.docx']],
      },
      EN,
    )
    expect(out.ok).toBe(true)
    if (!out.ok) return
    const description = descriptionText(figureOf(out.html).figure)
    expect(description).toContain('Source: [1] a.pdf; [2] b.docx')
    expect(description).toContain('Revenue: 3.25 bn USD (2024) [2]')
    expect(description).toContain('Satisfaction: 87% (2024) [1, 2]')
  })

  it('renders a request straight from verifyInfographicRequest', () => {
    const material = { name: 'notes.txt', text: 'Club members in 2024: 30 people. Volunteers: 12.' }
    const verified = verifyInfographicRequest(
      {
        kind: 'kpi',
        title: 'Club in 2024',
        sample: false,
        rows: [
          {
            label: 'members',
            text: '',
            value: 30,
            unit: 'people',
            period: '2024',
            evidence: 'members in 2024: 30 people',
          },
        ],
      },
      [material],
    )
    if (!verified.ok) throw new Error(JSON.stringify(verified.problems))
    const out = renderInfographic(verified, EN)
    expect(out.ok).toBe(true)
    if (out.ok) expect(descriptionText(figureOf(out.html).figure)).toContain('Source: notes.txt')
  })

  it('refuses a request that does not pass the request checks', () => {
    const bad = request('target', [row({ label: 'Only one', value: 1 })])
    const out = render(bad)
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.split).toBeFalsy()
  })
})
