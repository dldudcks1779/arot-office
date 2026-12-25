/**
 * Output regression of the infographic figures: a presentation, a report and
 * a dashboard that hold the 12 kinds are written through the HTML editor's
 * real write path (write_page, write_document, apply_ops with markers, the
 * material of the conversation and the open document), then every figure is
 * compared with its material: texts, numbers, units, sources, the example
 * notice and the relations the drawing shows. The finished pages are the
 * committed fixtures in tests/fixtures/infographics/; when the writer changes
 * on purpose, run with UPDATE_INFOGRAPHIC_FIXTURES=1 to write them again.
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AgentMessage } from '@genoffice/agent-core'
import type { InfographicRequest } from '@genoffice/pipelines/infographics'
import { buildParseMap, type ParseMap } from '../src/renderer/document/parse-map'
import { compileOps, type HtmlOp } from '../src/renderer/document/ops'
import { applyPatches } from '../src/renderer/document/patch'
import { createHtmlSkillCore, type HtmlDocAccess } from '../src/renderer/ai/tools'
import { infographicMarker, INFOGRAPHIC_MARKER_ATTR } from '../src/renderer/ai/infographic-guide'
import { conversationInfographicSources } from '../src/renderer/ai/infographic-markers'
import { estimateTextWidth, infographicPhrases } from '../src/renderer/ai/infographics'
import {
  attachmentOutput,
  DIAGRAMS,
  REPORT_WITHHELD,
  SCENARIOS,
  type DiagramCase,
  type FixtureDoc,
  type FixtureScenario,
} from './fixtures/infographics/scenario'

const FIXTURES = join(__dirname, 'fixtures', 'infographics', '/')
const UPDATE = process.env.UPDATE_INFOGRAPHIC_FIXTURES === '1'
const sha = (text: string) => createHash('sha256').update(text).digest('hex')

// ── the write path, as in tests/infographic-write.test.ts ───────────────────

/** in-memory stand-in for the App: compile → apply → version bookkeeping */
function fakeAccess(initial: string, extra: Partial<HtmlDocAccess> = {}) {
  let text = initial
  let version = 1
  let map: ParseMap | null = null
  const writes: string[] = []
  const getMap = () => {
    if (!map || map.version !== version) map = buildParseMap(text, version, map)
    return map
  }
  const access: HtmlDocAccess = {
    getText: () => text,
    getVersion: () => version,
    getMap,
    getLastManualVersion: () => 0,
    getFilePath: () => '/tmp/page.html',
    getSelectedSid: () => null,
    applyOps: (ops: HtmlOp[]) => {
      const compiled = compileOps(text, getMap(), ops)
      if (compiled.errors.length) return { ok: false, errors: compiled.errors }
      text = applyPatches(text, compiled.patches)
      writes.push(text)
      version++
      return { ok: true, ranges: compiled.patches.map((p) => [p.from, p.from + p.text.length]) }
    },
    replaceAll: (html) => {
      text = html
      writes.push(text)
      version++
    },
    ...extra,
  }
  return {
    access,
    writes,
    restore(snapshot: string) {
      text = snapshot
      version++
    },
    get text() {
      return text
    },
  }
}

/** the conversation: the person's message, then the AI reading every attachment */
function conversation(scenario: FixtureScenario): AgentMessage[] {
  return [
    { role: 'user', text: scenario.user },
    {
      role: 'assistant',
      text: '',
      toolCalls: scenario.attachments.map((_, index) => ({
        id: `read${index}`,
        name: 'read_attachment',
        input: { index },
      })),
    },
    {
      role: 'tool',
      results: scenario.attachments.map((attachment, index) => ({
        id: `read${index}`,
        name: 'read_attachment',
        output: attachmentOutput(attachment),
      })),
    },
  ]
}

const withMarkers = (html: string, requests: Record<string, InfographicRequest> = {}) =>
  html.replace(/\{\{viz:([\w-]+)\}\}/g, (_, id: string) =>
    infographicMarker(requests[id] ?? DIAGRAMS[id]!.request),
  )

const call = (name: string, input: Record<string, unknown>) => ({ id: 'c1', name, input })

interface Written {
  text: string
  writes: number
  samplesAsked: number[]
}

async function write(scenario: FixtureScenario): Promise<Written> {
  const messages = conversation(scenario)
  const samplesAsked: number[] = []
  let page = ''
  const doc = fakeAccess(scenario.initial, {
    modelWritesPage: () => true,
    writePage: async () => ({ ok: true, html: page }),
    getInfographicSources: () => conversationInfographicSources([scenario.user], messages, 'en'),
    confirmSampleInfographics: async (count) => {
      samplesAsked.push(count)
      return true
    },
  })
  const core = createHtmlSkillCore(doc.access, { infographics: true })
  core.buildContext()
  for (const step of scenario.writes) {
    let result
    if (step.tool === 'write_page')
      result = await core.executeTool(call('write_page', { html: withMarkers(step.html) }))
    else if (step.tool === 'write_document') {
      page = withMarkers(step.html)
      result = await core.executeTool(call('write_document', { plan: 'the page' }))
    } else
      result = await core.executeTool(
        call('apply_ops', {
          ops: step.ops.map((op) => ({ ...op, new: withMarkers(op.new) })),
        }),
      )
    expect(result.isError, result.output).toBeFalsy()
  }
  return { text: doc.text, writes: doc.writes.length, samplesAsked }
}

// ── reading a figure back ───────────────────────────────────────────────────

interface FigureParts {
  figure: HTMLElement
  title: string
  svg: SVGSVGElement
  /** every <text> of the drawing, its lines joined */
  drawing: string[]
  items: string[]
  notes: string[]
}

const squash = (text: string) => text.replace(/\s+/g, '')

function figuresOf(html: string): FigureParts[] {
  const host = new DOMParser().parseFromString(html, 'text/html')
  return [...host.querySelectorAll('figure')].map((figure) => {
    const svg = figure.querySelector('svg')! as SVGSVGElement
    return {
      figure: figure as HTMLElement,
      title: figure.querySelector('figcaption')!.textContent!,
      svg,
      drawing: [...svg.querySelectorAll('text')].map((t) =>
        [...t.childNodes].map((n) => n.textContent).join(' '),
      ),
      items: [...figure.querySelectorAll(':scope > ul > li, :scope > ol > li')].map(
        (li) => li.textContent!,
      ),
      notes: [...figure.querySelectorAll(':scope > p')].map((p) => p.textContent!),
    }
  })
}

const num = (el: Element, name: string) => Number(el.getAttribute(name))

/** where a <text> line sits once the translate() of its groups is applied */
function offsetOf(el: Element): [number, number] {
  let dx = 0
  let dy = 0
  for (let at = el.parentElement; at && at.tagName.toLowerCase() !== 'svg'; at = at.parentElement) {
    const m = /translate\(\s*([-\d.]+)[\s,]+([-\d.]+)\s*\)/.exec(at.getAttribute('transform') ?? '')
    if (m) {
      dx += Number(m[1])
      dy += Number(m[2])
    }
  }
  return [dx, dy]
}

interface LineBox {
  text: string
  x0: number
  x1: number
  y0: number
  y1: number
}

/**
 * The box of every text line, measured the way the fixtures were laid out
 * (estimateTextWidth, the measure used where no canvas exists): the ink from
 * the ascent above the baseline to the descent below it.
 */
function lineBoxes(svg: SVGSVGElement): LineBox[] {
  const boxes: LineBox[] = []
  for (const text of svg.querySelectorAll('text')) {
    const size = num(text, 'font-size')
    const bold = text.getAttribute('font-weight') === '600'
    const anchor = text.getAttribute('text-anchor') ?? 'start'
    const [dx, dy] = offsetOf(text)
    const spans = text.querySelectorAll('tspan')
    const lines = spans.length ? [...spans] : [text]
    for (const line of lines) {
      const content = line.textContent!
      const width = estimateTextWidth(content, size) * (bold ? 1.06 : 1)
      const x = num(line, 'x') + dx
      const y = num(line, 'y') + dy
      const x0 = anchor === 'middle' ? x - width / 2 : anchor === 'end' ? x - width : x
      boxes.push({ text: content, x0, x1: x0 + width, y0: y - size * 0.95, y1: y + size * 0.3 })
    }
  }
  return boxes
}

function expectNoCutOrOverlap(parts: FigureParts, id: string) {
  const [, , width, height] = parts.svg.getAttribute('viewBox')!.split(' ').map(Number)
  const boxes = lineBoxes(parts.svg)
  for (const box of boxes) {
    expect(box.x0, `${id}: "${box.text}" starts left of the drawing`).toBeGreaterThanOrEqual(0)
    expect(box.x1, `${id}: "${box.text}" ends right of the drawing`).toBeLessThanOrEqual(width!)
    expect(box.y0, `${id}: "${box.text}" is above the drawing`).toBeGreaterThanOrEqual(0)
    expect(box.y1, `${id}: "${box.text}" is below the drawing`).toBeLessThanOrEqual(height!)
  }
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const [a, b] = [boxes[i]!, boxes[j]!]
      const overlap =
        a.x0 < b.x1 - 0.5 && b.x0 < a.x1 - 0.5 && a.y0 < b.y1 - 0.5 && b.y0 < a.y1 - 0.5
      expect(overlap, `${id}: "${a.text}" overlaps "${b.text}"`).toBe(false)
    }
}

/** a figure needs nothing outside itself and adds nothing a page could collide with */
function expectSelfContained(figure: HTMLElement, raw: string, id: string) {
  expect(raw, id).not.toMatch(
    /<(script|style|iframe|img|image|foreignObject|link|object|embed|use)\b/i,
  )
  expect(raw, id).not.toMatch(/\b(href|src|xlink:href)\s*=|url\(|@import|@font-face|https?:/i)
  for (const el of [figure, ...figure.querySelectorAll('*')])
    for (const attr of el.getAttributeNames())
      expect(
        attr === 'id' || attr === 'class' || attr.startsWith('data-') || attr.startsWith('on'),
        `${id}: <${el.tagName.toLowerCase()} ${attr}>`,
      ).toBe(false)
}

/** the relation each kind draws, checked on the shapes */
function expectShape(parts: FigureParts, request: InfographicRequest, id: string) {
  const { svg } = parts
  const rows = request.rows
  const textY = (label: string) => {
    const hit = lineBoxes(svg).find((box) => squash(label).startsWith(squash(box.text)))
    expect(hit, `${id}: "${label}" drawn`).toBeTruthy()
    return hit!.y0
  }
  const inOrder = (labels: string[]) => {
    const ys = labels.map(textY)
    expect(ys, `${id}: drawn top to bottom in row order`).toEqual([...ys].sort((a, b) => a - b))
  }
  switch (request.kind) {
    case 'bar': {
      const bars = [...svg.querySelectorAll('rect')].slice(request.sample ? 1 : 0)
      expect(bars, id).toHaveLength(rows.length)
      const zero = num(svg.querySelector('line')!, 'x1')
      const widths = bars.map((bar) => num(bar, 'width'))
      const largest = Math.max(...rows.map((r) => Math.abs(r.value!)))
      const longest = Math.max(...widths)
      rows.forEach((r, i) => {
        // length follows the value from one zero baseline, sign included
        expect(widths[i]! / longest, `${id}: bar ${i} length`).toBeCloseTo(
          Math.abs(r.value!) / largest,
          2,
        )
        const x = num(bars[i]!, 'x')
        if (r.value! < 0)
          expect(x + widths[i]!, `${id}: bar ${i} left of zero`).toBeCloseTo(zero, 1)
        else expect(x, `${id}: bar ${i} from zero`).toBeCloseTo(zero, 1)
      })
      inOrder(rows.map((r) => r.label))
      break
    }
    case 'line': {
      // one stroke per run of values: a missing time breaks the line
      const runs = rows
        .map((r) => (r.value === null ? '|' : 'v'))
        .join('')
        .split('|')
        .filter((run) => run.length > 1).length
      const strokes = [...svg.querySelectorAll('path')].filter((p) =>
        p.getAttribute('style')!.includes('fill:none'),
      )
      expect(strokes, id).toHaveLength(runs)
      const dots = [...svg.querySelectorAll('circle')]
      const values = rows.filter((r) => r.value !== null).map((r) => r.value!)
      expect(dots, id).toHaveLength(values.length)
      // higher value, higher point; later time, further right
      const ys = dots.map((dot) => num(dot, 'cy'))
      const xs = dots.map((dot) => num(dot, 'cx'))
      expect(xs, id).toEqual([...xs].sort((a, b) => a - b))
      for (let i = 0; i < values.length; i++)
        for (let j = 0; j < values.length; j++)
          if (values[i]! > values[j]!) expect(ys[i]!, id).toBeLessThan(ys[j]!)
      const gaps = [...svg.querySelectorAll('line')].filter((l) =>
        l.hasAttribute('stroke-dasharray'),
      )
      expect(gaps, `${id}: one dashed mark per missing time`).toHaveLength(
        rows.filter((r) => r.value === null).length,
      )
      break
    }
    case 'donut': {
      const slices = [...svg.querySelectorAll('path')]
      const nonZero = rows.filter((r) => r.value! > 0)
      expect(slices, id).toHaveLength(nonZero.length)
      // each slice's sweep from its end points on the ring
      const total = rows.reduce((sum, r) => sum + r.value!, 0)
      slices.forEach((slice, i) => {
        const d = slice.getAttribute('d')!
        const [, ax, ay] = /^M ([-\d.]+) ([-\d.]+)/.exec(d)!.map(Number)
        const [, bx, by] = / A [-\d.]+ [-\d.]+ 0 [01] 1 ([-\d.]+) ([-\d.]+)/.exec(d)!.map(Number)
        const chord = Math.hypot(bx! - ax!, by! - ay!)
        const sweep = 2 * Math.asin(Math.min(1, chord / (2 * 118)))
        const share = nonZero[i]!.value! / total
        const expected = share > 0.5 ? 2 * Math.PI - 2 * Math.PI * share : 2 * Math.PI * share
        expect(Math.abs(sweep - expected), `${id}: slice ${i} sweep`).toBeLessThan(0.02)
      })
      break
    }
    case 'target': {
      const [goal, actual] = [rows[0]!.value!, rows[1]!.value!]
      const marker = [...svg.querySelectorAll('line')][0]!
      const rects = [...svg.querySelectorAll('rect')]
      const start = num(rects[0]!, 'x')
      const goalLength = num(marker, 'x1') - start
      const reached = num(rects[1]!, 'width')
      const above = actual > goal ? num(rects[2]!, 'width') : 0
      expect((reached + above) / goalLength, `${id}: actual against target`).toBeCloseTo(
        actual / goal,
        2,
      )
      expect(above > 0, `${id}: the part above the target is drawn`).toBe(actual > goal)
      break
    }
    case 'pyramid': {
      const levels = [...svg.querySelectorAll('polygon')]
      expect(levels, id).toHaveLength(rows.length)
      const widthOf = (p: Element) => {
        const xs = p
          .getAttribute('points')!
          .split(' ')
          .map((pt) => Number(pt.split(',')[0]))
        return Math.max(...xs) - Math.min(...xs)
      }
      const widths = levels.map(widthOf)
      expect(widths, `${id}: wider level below`).toEqual([...widths].sort((a, b) => a - b))
      inOrder(rows.map((r) => r.label))
      break
    }
    case 'steps': {
      const numbers = [...svg.querySelectorAll('circle')]
      expect(numbers, id).toHaveLength(rows.length)
      expect(svg.querySelectorAll('path'), `${id}: arrows between steps`).toHaveLength(
        rows.length - 1,
      )
      inOrder(rows.map((r) => r.label))
      break
    }
    case 'cycle': {
      expect(svg.querySelectorAll('circle'), id).toHaveLength(rows.length)
      // one arc and one head per stage: the last stage leads back to the first
      expect(svg.querySelectorAll('path'), id).toHaveLength(rows.length)
      expect(svg.querySelectorAll('polygon'), id).toHaveLength(rows.length)
      break
    }
    case 'radial': {
      const spokes = svg.querySelectorAll('line')
      expect(spokes, `${id}: one spoke per item`).toHaveLength(rows.length - 1)
      const circles = [...svg.querySelectorAll('circle')]
      expect(circles, `${id}: a center and a marker per item`).toHaveLength(rows.length)
      const [center] = circles
      for (const spoke of spokes) {
        const d = Math.hypot(
          num(spoke, 'x1') - num(center!, 'cx'),
          num(spoke, 'y1') - num(center!, 'cy'),
        )
        expect(d, `${id}: spokes leave the center`).toBeCloseTo(num(center!, 'r'), 0)
      }
      break
    }
    case 'timeline': {
      expect(svg.querySelectorAll('circle'), id).toHaveLength(rows.length)
      inOrder(rows.map((r) => r.period))
      break
    }
    case 'compare': {
      const heads = [...svg.querySelectorAll('rect')]
      expect(heads, id).toHaveLength(2)
      const xA = num(heads[0]!, 'x')
      const xB = num(heads[1]!, 'x')
      // each subject's values sit in its own column
      for (const box of lineBoxes(svg)) {
        const r = rows.find(
          (row) => row.value !== null && squash(box.text) === `${row.value}${row.unit}`,
        )
        if (!r) continue
        const column = rows.indexOf(r) % 2 === 0 ? xA : xB
        expect(box.x0, `${id}: "${box.text}" under its subject`).toBeGreaterThanOrEqual(column)
        expect(box.x0, `${id}: "${box.text}" under its subject`).toBeLessThan(
          column + num(heads[0]!, 'width'),
        )
      }
      break
    }
    case 'matrix': {
      const cells = [...svg.querySelectorAll('rect')]
      expect(cells, id).toHaveLength(4)
      // top-left, top-right, bottom-left, bottom-right
      const at = cells.map((c) => [num(c, 'x'), num(c, 'y')])
      expect(at[0]![0]).toBeLessThan(at[1]![0]!)
      expect(at[0]![1]).toBe(at[1]![1])
      expect(at[2]![1]).toBeGreaterThan(at[0]![1]!)
      expect(at[3]![0]).toBe(at[1]![0])
      rows.slice(2).forEach((r, k) => {
        const box = lineBoxes(svg).find((b) => squash(r.label).startsWith(squash(b.text)))!
        const cell = cells[k]!
        expect(
          box.x0 >= num(cell, 'x') && box.x1 <= num(cell, 'x') + num(cell, 'width'),
          `${id}: ${r.label} in its quadrant`,
        ).toBe(true)
        expect(
          box.y0 >= num(cell, 'y') && box.y1 <= num(cell, 'y') + num(cell, 'height'),
          `${id}: ${r.label} in its quadrant`,
        ).toBe(true)
      })
      break
    }
    case 'kpi': {
      const cards = [...svg.querySelectorAll('rect')]
      expect(cards, id).toHaveLength(rows.length)
      break
    }
  }
}

function expectDiagram(parts: FigureParts, raw: string, diagram: DiagramCase, lang: string) {
  const { id, request, expect: wanted } = diagram
  const words = infographicPhrases(lang)
  expect(parts.title, id).toBe(request.title)
  const drawn = squash(parts.drawing.join('\n'))
  for (const text of wanted.drawing)
    expect(drawn, `${id}: drawing shows "${text}"`).toContain(squash(text))
  expect(parts.items, id).toEqual(wanted.items)
  const sources = parts.notes.filter((note) => note.startsWith(`${words.source}: `))
  expect(sources, id).toEqual(wanted.source ? [wanted.source] : [])
  // the example notice, in the drawing and the text, exactly when the data is made up
  const notice = squash(words.sample)
  expect(drawn.includes(notice), `${id}: notice in the drawing`).toBe(request.sample)
  expect(parts.notes.includes(words.sample), `${id}: notice in the text`).toBe(request.sample)
  expect(parts.svg.querySelector('title')!.textContent, id).toBe(
    request.sample ? `${request.title} – ${words.sample}` : request.title,
  )
  // every number the figure states is one of the material's, or computed from them
  const stated = new Set(
    request.rows.flatMap((r) => [r.value, ...numbersIn(`${r.label} ${r.text} ${r.period}`)]),
  )
  for (const n of numbersIn(`${drawnValues(parts, request).join(' ')} ${parts.items.join(' ')}`))
    expect(stated.has(n) || computed(request).has(n), `${id}: ${n} has no ground`).toBe(true)
  expectSelfContained(parts.figure, raw, id)
  expectNoCutOrOverlap(parts, id)
  expectShape(parts, request, id)
}

/** the drawing's texts without a line chart's axis ticks, which are scale, not data */
function drawnValues(parts: FigureParts, request: InfographicRequest): string[] {
  const texts = [...parts.svg.querySelectorAll('text')]
  return texts
    .filter((t) => request.kind !== 'line' || t.getAttribute('text-anchor') !== 'end')
    .map((t) => [...t.childNodes].map((n) => n.textContent).join(' '))
}

function numbersIn(text: string): number[] {
  return [
    ...text.matchAll(
      /(?<![\p{L}\p{N}])-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|(?<![\p{L}\p{N}])-?\d+(?:\.\d+)?/gu,
    ),
  ].map((m) => Number(m[0].replace(/,/g, '')))
}

/** the numbers a kind computes from the rows: totals, shares, rates, the axis and markers */
function computed(request: InfographicRequest): Set<number> {
  const values = request.rows.flatMap((r) => (r.value === null ? [] : [r.value]))
  const out = new Set<number>([0, ...request.rows.map((_, i) => i + 1)])
  const total = values.reduce((a, b) => a + b, 0)
  out.add(Number(total.toFixed(6)))
  for (const v of values) out.add(Math.round((v / total) * 1000) / 10)
  if (request.kind === 'target') {
    const [goal, actual] = values as [number, number]
    out.add(Math.round((actual / goal) * 1000) / 10)
    out.add(Math.abs(actual - goal))
  }
  return out
}

// ── the documents ───────────────────────────────────────────────────────────

const LANG: Record<FixtureDoc, string> = { presentation: 'ko', report: 'ko', dashboard: 'en' }

describe.each(Object.keys(SCENARIOS) as FixtureDoc[])('the %s fixture', (name) => {
  const scenario = SCENARIOS[name]

  it('is what the write path makes of the material, kind by kind', async () => {
    const result = await write(scenario)
    expect(result.writes).toBe(scenario.writes.length)
    expect(result.samplesAsked).toEqual(scenario.samples.length ? [scenario.samples.length] : [])
    expect(result.text).not.toContain(INFOGRAPHIC_MARKER_ATTR)
    expect(result.text).not.toContain('{{viz:')

    const figures = figuresOf(result.text)
    expect(figures).toHaveLength(scenario.diagrams.length)
    const raws = result.text.match(/<figure[\s\S]*?<\/figure>/g)!
    figures.forEach((parts, i) => expectDiagram(parts, raws[i]!, scenario.diagrams[i]!, LANG[name]))

    const file = `${FIXTURES}${name}.html`
    if (UPDATE) writeFileSync(file, result.text)
    expect(result.text, `${name}.html is out of date: UPDATE_INFOGRAPHIC_FIXTURES=1`).toBe(
      readFileSync(file, 'utf8').replace(/\r\n/g, '\n'),
    )
  })
})

describe('the fixtures together', () => {
  it('hold all 12 kinds, two bar charts and one example chart', () => {
    const kinds = Object.values(SCENARIOS).flatMap((s) => s.diagrams.map((d) => d.request.kind))
    expect(new Set(kinds).size).toBe(12)
    expect(kinds.filter((k) => k === 'bar')).toHaveLength(3)
    expect(Object.values(DIAGRAMS).filter((d) => d.request.sample)).toHaveLength(1)
  })

  it('escape the special characters of labels in the markup and show them as typed', () => {
    const presentation = readFileSync(`${FIXTURES}presentation.html`, 'utf8')
    expect(presentation).toContain('기본형 &lt;Basic&gt;')
    expect(presentation).toContain('고급형 &quot;Pro&quot; &amp; Plus')
    expect(presentation).not.toContain('<Basic>')
    const dashboard = readFileSync(`${FIXTURES}dashboard.html`, 'utf8')
    expect(dashboard).toContain('Teacher support &lt;24/7&gt;')
  })

  it('keep the withheld span of the report exactly as it was', () => {
    const report = readFileSync(`${FIXTURES}report.html`, 'utf8')
    expect(report).toContain(REPORT_WITHHELD)
    const shown = figuresOf(report)
      .map((parts) => parts.figure.textContent)
      .join('\n')
    expect(shown).not.toContain('강원')
    expect(shown).not.toContain('7.7')
  })
})

// ── what a refused write leaves behind ───────────────────────────────────────

describe('a refused write on a finished fixture', () => {
  const finished = (name: FixtureDoc) =>
    readFileSync(`${FIXTURES}${name}.html`, 'utf8').replace(/\r\n/g, '\n')

  it.each([
    [
      'a withheld value',
      {
        ...DIAGRAMS['report-bar-region']!.request,
        title: '지역별 증감 (강원 포함)',
        rows: [
          ...DIAGRAMS['report-bar-region']!.request.rows,
          {
            label: '강원',
            text: '',
            value: 7.7,
            unit: '억 원',
            period: '',
            evidence: '강원 7.7억 원',
          },
        ],
      },
      'not found in any material',
    ],
    [
      'a number the material does not state',
      {
        ...DIAGRAMS['report-bar-quarters']!.request,
        rows: DIAGRAMS['report-bar-quarters']!.request.rows.map((r, i) =>
          i === 3 ? { ...r, value: 1600 } : r,
        ),
      },
      'not 1600',
    ],
  ])('%s changes nothing in the report', async (_name, request, message) => {
    const before = finished('report')
    const scenario = SCENARIOS.report
    const messages = conversation(scenario)
    const doc = fakeAccess(before, {
      getInfographicSources: () => conversationInfographicSources([scenario.user], messages, 'en'),
    })
    const core = createHtmlSkillCore(doc.access, { infographics: true })
    core.buildContext()
    const r = await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'str_replace',
            old: '<p>지원은 네 단계로 이루어진다.</p>',
            new: `<p>지원은 네 단계로 이루어진다.</p>\n${infographicMarker(request as InfographicRequest)}`,
          },
        ],
      }),
    )
    expect(r.isError).toBe(true)
    expect(r.output).toContain(message)
    expect(doc.writes).toEqual([])
    expect(sha(doc.text)).toBe(sha(before))
  })

  it('a declined example chart and a malformed marker change nothing in the dashboard', async () => {
    const before = finished('dashboard')
    const scenario = SCENARIOS.dashboard
    const messages = conversation(scenario)
    const doc = fakeAccess(before, {
      getInfographicSources: () => conversationInfographicSources([scenario.user], messages, 'en'),
      confirmSampleInfographics: async () => false,
    })
    const core = createHtmlSkillCore(doc.access, { infographics: true })
    core.buildContext()
    const at = '<h2>Visits by region</h2>'
    const declined = await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'str_replace',
            old: at,
            new: `${at}\n${infographicMarker(DIAGRAMS['dash-sample']!.request)}`,
          },
        ],
      }),
    )
    expect(declined.isError).toBe(true)
    expect(declined.output).toContain('declined')
    const malformed = await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'str_replace',
            old: at,
            new: `${at}\n<template ${INFOGRAPHIC_MARKER_ATTR}='{}'></template>`,
          },
        ],
      }),
    )
    expect(malformed.isError).toBe(true)
    expect(malformed.output).toContain('not in the required form')
    expect(doc.writes).toEqual([])
    expect(sha(doc.text)).toBe(sha(before))
  })
})

describe('editing a reopened fixture', () => {
  it('redraws one of two bar charts; the other figures stay byte for byte, and undo restores the file', async () => {
    const saved = readFileSync(`${FIXTURES}report.html`, 'utf8').replace(/\r\n/g, '\n')
    const scenario = SCENARIOS.report
    const messages = conversation(scenario)
    const doc = fakeAccess(saved, {
      getInfographicSources: () => conversationInfographicSources([scenario.user], messages, 'en'),
    })
    const core = createHtmlSkillCore(doc.access, { infographics: true })
    core.buildContext()
    const figures = doc.access.getMap().elements.filter((e) => e.tag === 'figure')
    const before = figures.map((e) => saved.slice(e.range[0], e.range[1]))
    const quarters = DIAGRAMS['report-bar-quarters']!.request
    const firstHalf: InfographicRequest = {
      ...quarters,
      title: '상반기 신규 가입자',
      rows: quarters.rows.slice(0, 2),
    }
    const r = await core.executeTool(
      call('apply_ops', {
        ops: [{ op: 'replace_element', sid: figures[1]!.sid, html: infographicMarker(firstHalf) }],
      }),
    )
    expect(r.isError, r.output).toBeFalsy()
    expect(doc.writes).toHaveLength(1)
    expect(doc.text).not.toContain(INFOGRAPHIC_MARKER_ATTR)
    before.forEach((figure, i) => {
      if (i === 1) expect(doc.text).not.toContain(figure)
      else expect(doc.text).toContain(figure)
    })
    const redrawn = figuresOf(doc.text)[1]!
    expect(redrawn.title).toBe('상반기 신규 가입자')
    expect(redrawn.items).toEqual(['1분기: 1,200명', '2분기: 1,350명'])
    doc.restore(saved)
    expect(doc.text).toBe(saved)
  })
})
