/**
 * The drawing and the text description of each infographic kind. Every
 * coordinate and every shown number is computed here from the verified rows;
 * nothing is taken from the model's prose.
 */
import {
  isPercentUnit,
  progressToTarget,
  sharesOfTotal,
  splitCompareText,
  type InfographicKind,
  type InfographicRequest,
  type InfographicRow,
} from '@genoffice/pipelines/infographics'
import { roundLike, type ValueFormatter } from './format'
import type { InfographicPhrases } from './phrases'
import {
  blockHeight,
  circle,
  COLOR,
  FIGURE_WIDTH,
  line,
  numberMarker,
  PAD,
  path,
  polygon,
  px,
  rect,
  SplitNeeded,
  textBlock,
  type Fitter,
} from './svg'

export interface DescriptionItem {
  text: string
  /** Rows the item states, for source marks. */
  rows: number[]
}

export interface Description {
  ordered: boolean
  /** A line before the list, such as the series name or the shared period. */
  head?: string
  items: DescriptionItem[]
  /** Lines after the list: totals and reading notes. */
  notes: string[]
}

export interface Drawing {
  body: string
  height: number
  description: Description
}

export interface KindContext {
  request: InfographicRequest
  f: Fitter
  fmt: ValueFormatter
  words: InfographicPhrases
}

const W = FIGURE_WIDTH
const INNER = W - 2 * PAD
const TAU = Math.PI * 2

const label = (i: number) => `the label of rows[${i}]`
const textOf = (i: number) => `the text of rows[${i}]`
const periodOf = (i: number) => `the period of rows[${i}]`
const valueOf = (i: number) => `the value of rows[${i}]`

function labelAndText(name: string, text: string): string {
  if (!text) return name
  return name ? `${name} — ${text}` : text
}

function withPeriod(text: string, period: string): string {
  return period ? `${text} (${period})` : text
}

function valueText(ctx: KindContext, row: InfographicRow): string {
  return row.value === null ? '' : ctx.fmt.value(row.value, row.unit)
}

function item(text: string, ...rows: number[]): DescriptionItem {
  return { text, rows }
}

const muted = (size: number) => ({ size, muted: true })

/** An arrow head as a stroked path: two strokes meeting at the tip, pointing along (dx, dy). */
function arrowHead(x: number, y: number, dx: number, dy: number, size = 7): string {
  const length = Math.hypot(dx, dy) || 1
  const ux = dx / length
  const uy = dy / length
  const bx = x - ux * size
  const by = y - uy * size
  const nx = -uy * size * 0.65
  const ny = ux * size * 0.65
  return `M ${px(bx + nx)} ${px(by + ny)} L ${px(x)} ${px(y)} L ${px(bx - nx)} ${px(by - ny)}`
}

function arrow(x1: number, y1: number, x2: number, y2: number): string {
  return path(
    `M ${px(x1)} ${px(y1)} L ${px(x2)} ${px(y2)} ${arrowHead(x2, y2, x2 - x1, y2 - y1)}`,
    `fill:none;stroke:${COLOR.primary}`,
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round"',
  )
}

// ---------------------------------------------------------------- kpi

function kpi(ctx: KindContext): Drawing {
  const n = ctx.request.rows.length
  const preferred = n <= 3 ? n : n === 4 ? 2 : 3
  for (let columns = preferred; ; columns--) {
    try {
      return kpiGrid(ctx, columns)
    } catch (error) {
      if (!(error instanceof SplitNeeded) || columns === 1) throw error
    }
  }
}

function kpiGrid(ctx: KindContext, columns: number): Drawing {
  const { rows } = ctx.request
  const gap = 14
  const cardW = (INNER - (columns - 1) * gap) / columns
  const inner = cardW - 32
  const cards = rows.map((row, i) => {
    const value = ctx.f.fit(valueText(ctx, row), inner, 24, 2, valueOf(i), true)
    const name = ctx.f.fit(row.label, inner, 14, 3, label(i), true)
    const period = ctx.f.fit(row.period, inner, 13, 2, periodOf(i))
    const text = ctx.f.fit(row.text, inner, 13, 4, textOf(i))
    const height =
      32 +
      blockHeight(value, 24) +
      6 +
      blockHeight(name, 14) +
      (period.length ? 4 + blockHeight(period, 13) : 0) +
      (text.length ? 4 + blockHeight(text, 13) : 0)
    return { value, name, period, text, height }
  })
  const cardH = Math.max(...cards.map((card) => card.height))
  const gridRows = Math.ceil(rows.length / columns)
  const parts: string[] = []
  cards.forEach((card, i) => {
    const x = PAD + (i % columns) * (cardW + gap)
    const y = Math.floor(i / columns) * (cardH + gap)
    parts.push(
      rect(
        x,
        y,
        cardW,
        cardH,
        `fill:${COLOR.surface};stroke:${COLOR.primary}`,
        'rx="10" stroke-width="1.5"',
      ),
    )
    let top = y + 16
    parts.push(textBlock(card.value, x + 16, top, { size: 24, bold: true, color: COLOR.primary }))
    top += blockHeight(card.value, 24) + 6
    parts.push(textBlock(card.name, x + 16, top, { size: 14, bold: true }))
    top += blockHeight(card.name, 14)
    if (card.period.length) {
      top += 4
      parts.push(textBlock(card.period, x + 16, top, muted(13)))
      top += blockHeight(card.period, 13)
    }
    if (card.text.length) parts.push(textBlock(card.text, x + 16, top + 4, { size: 13 }))
  })
  return {
    body: parts.join(''),
    height: gridRows * cardH + (gridRows - 1) * gap,
    description: {
      ordered: false,
      items: rows.map((row, i) =>
        item(
          `${row.label}: ${withPeriod(valueText(ctx, row), row.period)}${row.text ? ` — ${row.text}` : ''}`,
          i,
        ),
      ),
      notes: [],
    },
  }
}

// ---------------------------------------------------------------- steps

function steps(ctx: KindContext): Drawing {
  const { rows } = ctx.request
  const markerR = 17
  const cx = PAD + markerR
  const contentX = PAD + 2 * markerR + 16
  const contentW = W - PAD - contentX
  const gap = 26
  const blocks = rows.map((row, i) => {
    const name = ctx.f.fit(row.label, contentW, 15, 3, label(i), true)
    const text = ctx.f.fit(row.text, contentW, 13, 6, textOf(i))
    const contentH = blockHeight(name, 15) + (text.length ? 4 + blockHeight(text, 13) : 0)
    return { name, text, contentH, height: Math.max(2 * markerR, contentH) }
  })
  const parts: string[] = []
  let y = 0
  blocks.forEach((block, i) => {
    const cy = y + markerR
    parts.push(numberMarker(i + 1, cx, cy, markerR, 15))
    const top = y + Math.max(0, (2 * markerR - block.contentH) / 2)
    parts.push(textBlock(block.name, contentX, top, { size: 15, bold: true }))
    parts.push(textBlock(block.text, contentX, top + blockHeight(block.name, 15) + 4, { size: 13 }))
    const next = y + block.height + gap
    if (i < blocks.length - 1) parts.push(arrow(cx, y + 2 * markerR + 4, cx, next - 4))
    y = next
  })
  return {
    body: parts.join(''),
    height: y - gap,
    description: {
      ordered: true,
      items: rows.map((row, i) => item(labelAndText(row.label, row.text), i)),
      notes: [],
    },
  }
}

// ---------------------------------------------------------------- compare

function compare(ctx: KindContext): Drawing {
  const { rows } = ctx.request
  const criterionW = 150
  const gap = 12
  const columnW = (INNER - criterionW - 2 * gap) / 2
  const xA = PAD + criterionW + gap
  const xB = xA + columnW + gap
  const subjects = [rows[0]!.label, rows[1]!.label]
  const heads = subjects.map((name, i) => ctx.f.fit(name, columnW - 20, 15, 2, label(i), true))
  const headH = Math.max(...heads.map((lines) => blockHeight(lines, 15))) + 20
  const parts: string[] = []
  ;[xA, xB].forEach((x, i) => {
    parts.push(
      rect(
        x,
        0,
        columnW,
        headH,
        `fill:${i === 0 ? COLOR.primary : COLOR.accent}`,
        'rx="8" fill-opacity="0.14"',
      ),
    )
    parts.push(textBlock(heads[i]!, x + 10, 10, { size: 15, bold: true }))
  })
  const items: DescriptionItem[] = []
  let y = headH + 6
  for (let pair = 0; pair + 1 < rows.length; pair += 2) {
    const sides = [pair, pair + 1].map((index) => {
      const row = rows[index]!
      const split = splitCompareText(row.text)
      const value = valueText(ctx, row)
      return {
        index,
        criterion: split?.criterion ?? '',
        value: ctx.f.fit(value, columnW - 20, 14, 2, valueOf(index), true),
        description: ctx.f.fit(
          withPeriod(split?.description ?? row.text, row.period),
          columnW - 20,
          14,
          6,
          textOf(index),
        ),
        summary: withPeriod(
          [value, split?.description ?? ''].filter(Boolean).join(', '),
          row.period,
        ),
      }
    })
    const criterion = ctx.f.fit(sides[0]!.criterion, criterionW - 8, 14, 3, textOf(pair), true)
    const sideH = sides.map(
      (side) =>
        blockHeight(side.value, 14) +
        (side.value.length && side.description.length ? 2 : 0) +
        blockHeight(side.description, 14),
    )
    const rowH = Math.max(blockHeight(criterion, 14), ...sideH) + 20
    parts.push(
      line(PAD, y, W - PAD, y, `stroke:${COLOR.text}`, 'stroke-opacity="0.25" stroke-width="1"'),
    )
    parts.push(textBlock(criterion, PAD, y + 10, { size: 14, bold: true }))
    sides.forEach((side, i) => {
      const x = (i === 0 ? xA : xB) + 10
      parts.push(textBlock(side.value, x, y + 10, { size: 14, bold: true, color: COLOR.primary }))
      const top = y + 10 + blockHeight(side.value, 14) + (side.value.length ? 2 : 0)
      parts.push(textBlock(side.description, x, top, { size: 14 }))
    })
    items.push(
      item(
        `${sides[0]!.criterion} — ${subjects[0]}: ${sides[0]!.summary}; ${subjects[1]}: ${sides[1]!.summary}`,
        pair,
        pair + 1,
      ),
    )
    y += rowH
  }
  return { body: parts.join(''), height: y, description: { ordered: false, items, notes: [] } }
}

// ---------------------------------------------------------------- timeline

function timeline(ctx: KindContext): Drawing {
  const { rows } = ctx.request
  const periodW = 120
  const axisX = PAD + periodW + 14
  const contentX = axisX + 18
  const contentW = W - PAD - contentX
  const gap = 20
  const events = rows.map((row, i) => {
    const period = ctx.f.fit(row.period, periodW, 14, 2, periodOf(i), true)
    const name = ctx.f.fit(row.label, contentW, 14, 2, label(i), true)
    const text = ctx.f.fit(row.text, contentW, 14, 5, textOf(i))
    const contentH = blockHeight(name, 14) + (name.length ? 4 : 0) + blockHeight(text, 14)
    return { period, name, text, height: Math.max(blockHeight(period, 14), contentH) }
  })
  const dots: number[] = []
  const texts: string[] = []
  let y = 0
  events.forEach((event) => {
    dots.push(y + 9)
    texts.push(textBlock(event.period, axisX - 14, y, { size: 14, bold: true, anchor: 'end' }))
    texts.push(textBlock(event.name, contentX, y, { size: 14, bold: true }))
    const top = y + blockHeight(event.name, 14) + (event.name.length ? 4 : 0)
    texts.push(textBlock(event.text, contentX, top, { size: 14 }))
    y += event.height + gap
  })
  const parts = [
    line(
      axisX,
      dots[0]!,
      axisX,
      dots[dots.length - 1]!,
      `stroke:${COLOR.primary}`,
      'stroke-width="2"',
    ),
    ...dots.map((cy) =>
      circle(axisX, cy, 6, `fill:${COLOR.primary};stroke:${COLOR.bg}`, 'stroke-width="2"'),
    ),
    ...texts,
  ]
  return {
    body: parts.join(''),
    height: y - gap,
    description: {
      ordered: false,
      items: rows.map((row, i) => item(`${row.period}: ${labelAndText(row.label, row.text)}`, i)),
      notes: [],
    },
  }
}

// ---------------------------------------------------------------- pyramid

function pyramid(ctx: KindContext): Drawing {
  const { rows } = ctx.request
  const pyramidW = 260
  const apex = PAD + pyramidW / 2
  const labelX = PAD + pyramidW + 28
  const labelW = W - PAD - labelX
  const levels = rows.map((row, i) => {
    const name = ctx.f.fit(row.label, labelW, 15, 2, label(i), true)
    const text = ctx.f.fit(row.text, labelW, 13, 4, textOf(i))
    return {
      name,
      text,
      height: blockHeight(name, 15) + (text.length ? 4 + blockHeight(text, 13) : 0),
    }
  })
  const bandH = Math.max(52, ...levels.map((level) => level.height + 12))
  const total = bandH * rows.length
  const half = (y: number) => (pyramidW / 2) * (y / total)
  const parts: string[] = []
  const texts: string[] = []
  levels.forEach((level, i) => {
    const top = i * bandH
    const bottom = top + bandH
    const opacity = rows.length > 1 ? 0.9 - (0.55 * i) / (rows.length - 1) : 0.9
    parts.push(
      polygon(
        [
          [apex - half(top), top],
          [apex + half(top), top],
          [apex + half(bottom), bottom],
          [apex - half(bottom), bottom],
        ],
        `fill:${COLOR.primary};stroke:${COLOR.bg}`,
        `fill-opacity="${px(opacity)}" stroke-width="3" stroke-linejoin="round"`,
      ),
    )
    const middle = top + bandH / 2
    texts.push(
      line(
        apex + half(middle) + 6,
        middle,
        labelX - 8,
        middle,
        `stroke:${COLOR.text}`,
        'stroke-opacity="0.4" stroke-width="1"',
      ),
    )
    const textTop = middle - level.height / 2
    texts.push(textBlock(level.name, labelX, textTop, { size: 15, bold: true }))
    texts.push(
      textBlock(level.text, labelX, textTop + blockHeight(level.name, 15) + 4, { size: 13 }),
    )
  })
  const note = ctx.f.fit(ctx.words.pyramidNote, INNER, 13, 3, 'the pyramid note')
  texts.push(textBlock(note, PAD, total + 14, muted(13)))
  return {
    body: parts.join('') + texts.join(''),
    height: total + 14 + blockHeight(note, 13),
    description: {
      ordered: true,
      items: rows.map((row, i) => item(labelAndText(row.label, row.text), i)),
      notes: [ctx.words.pyramidNote],
    },
  }
}

// ---------------------------------------------------------------- cycle and radial

function ring(ctx: KindContext, kind: 'cycle' | 'radial'): Drawing {
  const { rows } = ctx.request
  const radial = kind === 'radial'
  const offset = radial ? 1 : 0
  const nodes = rows.slice(offset)
  const nodeR = 16

  let centerR = 0
  let centerLines: string[] = []
  if (radial) {
    for (const radius of [58, 72, 88]) {
      try {
        const lines = ctx.f.fit(rows[0]!.label, radius * 1.55, 14, 3, label(0), true)
        if (blockHeight(lines, 14) <= radius * 1.45) {
          centerR = radius
          centerLines = lines
          break
        }
      } catch (error) {
        if (!(error instanceof SplitNeeded)) throw error
      }
    }
    if (!centerR) throw new SplitNeeded(`${label(0)} does not fit in the center circle`)
  }

  const minRadius = radial ? centerR + nodeR + 44 : 92
  const radius = Math.max(minRadius, (nodes.length * (2 * nodeR + 30)) / TAU)
  const size = 2 * (radius + nodeR) + 8
  const sideW = INNER - size - 24
  const beside = sideW >= 240
  const legendX = beside ? PAD + size + 24 : PAD
  const legendW = beside ? sideW : INNER
  const cx = beside ? PAD + size / 2 : W / 2
  const cy = size / 2
  const step = TAU / nodes.length
  const at = (angle: number, r: number): [number, number] => [
    cx + r * Math.sin(angle),
    cy - r * Math.cos(angle),
  ]

  const parts: string[] = []
  if (radial) {
    nodes.forEach((_, i) => {
      const angle = i * step
      const [x1, y1] = at(angle, centerR)
      const [x2, y2] = at(angle, radius - nodeR)
      parts.push(
        line(x1, y1, x2, y2, `stroke:${COLOR.primary}`, 'stroke-width="2" stroke-opacity="0.6"'),
      )
    })
    parts.push(
      circle(cx, cy, centerR, `fill:${COLOR.surface};stroke:${COLOR.primary}`, 'stroke-width="2"'),
    )
    parts.push(
      textBlock(centerLines, cx, cy - blockHeight(centerLines, 14) / 2, {
        size: 14,
        bold: true,
        anchor: 'middle',
      }),
    )
  } else {
    const gapAngle = (nodeR + 6) / radius
    nodes.forEach((_, i) => {
      const start = i * step + gapAngle
      const end = (i + 1) * step - gapAngle
      const [x1, y1] = at(start, radius)
      const [x2, y2] = at(end, radius)
      parts.push(
        path(
          `M ${px(x1)} ${px(y1)} A ${px(radius)} ${px(radius)} 0 ${end - start > Math.PI ? 1 : 0} 1 ${px(x2)} ${px(y2)}`,
          `fill:none;stroke:${COLOR.primary}`,
          'stroke-width="2"',
        ),
      )
      // Head along the tangent at the end of the arc.
      const tx = Math.cos(end)
      const ty = Math.sin(end)
      const nx = -ty * 5
      const ny = tx * 5
      parts.push(
        polygon(
          [
            [x2 + tx * 4, y2 + ty * 4],
            [x2 - tx * 6 + nx, y2 - ty * 6 + ny],
            [x2 - tx * 6 - nx, y2 - ty * 6 - ny],
          ],
          `fill:${COLOR.primary}`,
        ),
      )
    })
  }
  nodes.forEach((_, i) => {
    const [x, y] = at(i * step, radius)
    parts.push(numberMarker(i + 1, x, y, nodeR, 14))
  })

  const legend: string[] = []
  let ly = beside ? 4 : size + 16
  const entry = (marker: string, row: InfographicRow, index: number) => {
    const name = ctx.f.fit(row.label, legendW - 28, 14, 3, label(index), true)
    const text = ctx.f.fit(row.text, legendW - 28, 13, 4, textOf(index))
    if (marker)
      legend.push(textBlock([marker], legendX, ly, { size: 14, bold: true, color: COLOR.primary }))
    legend.push(textBlock(name, legendX + 28, ly, { size: 14, bold: true }))
    const top = ly + blockHeight(name, 14)
    legend.push(textBlock(text, legendX + 28, top + 2, { size: 13 }))
    ly = top + (text.length ? 2 + blockHeight(text, 13) : 0) + 10
  }
  if (radial && rows[0]!.text) entry('', rows[0]!, 0)
  nodes.forEach((row, i) => entry(String(i + 1), row, i + offset))
  const notes: string[] = []
  if (!radial) {
    const back = `↻ ${ctx.words.cycleBack} (${nodes.length} → 1)`
    const lines = ctx.f.fit(back, legendW, 13, 2, 'the cycle note')
    legend.push(textBlock(lines, legendX, ly, muted(13)))
    ly += blockHeight(lines, 13)
    notes.push(back)
  }
  const items = rows.map((row, i) =>
    item(
      radial && i === 0
        ? `◎ ${labelAndText(row.label, row.text)}`
        : labelAndText(row.label, row.text),
      i,
    ),
  )
  return {
    body: parts.join('') + legend.join(''),
    height: beside ? Math.max(size, ly) : ly,
    description: { ordered: !radial, items, notes },
  }
}

// ---------------------------------------------------------------- matrix

function matrix(ctx: KindContext): Drawing {
  const { rows } = ctx.request
  const [horizontal, vertical] = [rows[0]!, rows[1]!]
  const axisW = 118
  const x0 = PAD + axisW
  const x1 = W - PAD
  const cellW = (x1 - x0) / 2
  const cells = rows.slice(2, 6).map((row, k) => {
    const i = k + 2
    const name = ctx.f.fit(row.label, cellW - 24, 15, 3, label(i), true)
    const text = ctx.f.fit(row.text, cellW - 24, 13, 6, textOf(i))
    return {
      name,
      text,
      height: blockHeight(name, 15) + (text.length ? 4 + blockHeight(text, 13) : 0),
    }
  })
  const top = ctx.f.fit(vertical.text, axisW - 24, 13, 4, textOf(1), true)
  const bottom = ctx.f.fit(vertical.label, axisW - 24, 13, 4, label(1), true)
  const cellH = Math.max(
    110,
    ...cells.map((cell) => cell.height + 24),
    (blockHeight(top, 13) + blockHeight(bottom, 13) + 24) / 2,
  )
  const gridH = 2 * cellH
  const parts: string[] = []
  cells.forEach((cell, k) => {
    const x = x0 + (k % 2) * cellW
    const y = Math.floor(k / 2) * cellH
    parts.push(
      rect(
        x,
        y,
        cellW,
        cellH,
        `fill:${COLOR.surface};stroke:${COLOR.text}`,
        'stroke-opacity="0.35" stroke-width="1"',
      ),
    )
    parts.push(textBlock(cell.name, x + 12, y + 12, { size: 15, bold: true }))
    parts.push(textBlock(cell.text, x + 12, y + 16 + blockHeight(cell.name, 15), { size: 13 }))
  })
  const axisX = x0 - 10
  parts.push(arrow(axisX, gridH, axisX, 2))
  parts.push(textBlock(top, axisX - 8, 2, { size: 13, bold: true, anchor: 'end' }))
  parts.push(
    textBlock(bottom, axisX - 8, gridH - blockHeight(bottom, 13), {
      size: 13,
      bold: true,
      anchor: 'end',
    }),
  )
  const axisY = gridH + 12
  parts.push(arrow(x0, axisY, x1 - 2, axisY))
  const left = ctx.f.fit(horizontal.label, cellW - 12, 13, 3, label(0), true)
  const right = ctx.f.fit(horizontal.text, cellW - 12, 13, 3, textOf(0), true)
  parts.push(textBlock(left, x0, axisY + 8, { size: 13, bold: true }))
  parts.push(textBlock(right, x1, axisY + 8, { size: 13, bold: true, anchor: 'end' }))
  const corners = ['↖', '↗', '↙', '↘']
  return {
    body: parts.join(''),
    height: axisY + 8 + Math.max(blockHeight(left, 13), blockHeight(right, 13)),
    description: {
      ordered: false,
      items: [
        item(`← ${horizontal.label} / ${horizontal.text} →`, 0),
        item(`↓ ${vertical.label} / ${vertical.text} ↑`, 1),
        ...rows
          .slice(2, 6)
          .map((row, k) => item(`${corners[k]} ${labelAndText(row.label, row.text)}`, k + 2)),
      ],
      notes: [],
    },
  }
}

// ---------------------------------------------------------------- bar

function bar(ctx: KindContext): Drawing {
  const { rows } = ctx.request
  const values = rows.map((row) => row.value!)
  const labels = rows.map((row) => valueText(ctx, row))
  const labelW = 200
  const plotLeft = PAD + labelW + 12
  const plotRight = W - PAD
  const valueW = labels.map((text) => ctx.f.width(text, 13, true) + 8)
  const rightRoom = Math.max(0, ...valueW.filter((_, i) => values[i]! >= 0))
  const leftRoom = Math.max(0, ...valueW.filter((_, i) => values[i]! < 0))
  const plotW = plotRight - plotLeft - leftRoom - rightRoom
  if (plotW < 120) throw new SplitNeeded('the value labels leave no room for the bars')
  const lo = Math.min(0, ...values)
  const hi = Math.max(0, ...values)
  const span = hi - lo || 1
  const xOf = (value: number) =>
    Math.round((plotLeft + leftRoom + ((value - lo) / span) * plotW) * 100) / 100
  const zero = xOf(0)

  const period = rows[0]!.period
  const head = period ? ctx.f.fit(period, INNER, 13, 2, periodOf(0)) : []
  const headH = head.length ? blockHeight(head, 13) + 8 : 0
  const barH = 24
  const bars: string[] = []
  const texts: string[] = [textBlock(head, PAD, 0, muted(13))]
  let y = headH
  rows.forEach((row, i) => {
    const name = ctx.f.fit(row.label, labelW, 14, 3, label(i))
    const rowH = Math.max(blockHeight(name, 14), barH)
    const barTop = y + (rowH - barH) / 2
    const value = values[i]!
    const from = Math.min(zero, xOf(value))
    const to = Math.max(zero, xOf(value))
    bars.push(
      rect(
        from,
        barTop,
        Math.round((to - from) * 100) / 100,
        barH,
        `fill:${value < 0 ? COLOR.accent : COLOR.primary}`,
      ),
    )
    texts.push(textBlock(name, PAD, y + (rowH - blockHeight(name, 14)) / 2, { size: 14 }))
    const textTop = barTop + (barH - 13 * 1.3) / 2
    texts.push(
      value < 0
        ? textBlock([labels[i]!], from - 6, textTop, { size: 13, bold: true, anchor: 'end' })
        : textBlock([labels[i]!], to + 6, textTop, { size: 13, bold: true }),
    )
    y += rowH + 12
  })
  const bottom = y - 12 + 6
  const baseline = line(zero, headH - 4, zero, bottom, `stroke:${COLOR.text}`, 'stroke-width="1.5"')
  texts.push(
    textBlock([ctx.fmt.number(0)], zero, bottom + 2, { size: 13, anchor: 'middle', muted: true }),
  )
  return {
    body: baseline + bars.join('') + texts.join(''),
    height: bottom + 2 + 13 * 1.3,
    description: {
      ordered: false,
      items: rows.map((row, i) => item(`${row.label}: ${withPeriod(labels[i]!, row.period)}`, i)),
      notes: [],
    },
  }
}

// ---------------------------------------------------------------- line

function niceTicks(lo: number, hi: number): number[] {
  const top = hi === lo ? lo + 1 : hi
  const raw = (top - lo) / 4
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const normalized = raw / magnitude
  const step = (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) * magnitude
  const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9))
  const first = Math.floor(lo / step + 1e-9)
  const last = Math.ceil(top / step - 1e-9)
  const ticks: number[] = []
  for (let k = first; k <= last; k++) {
    const tick = Number((k * step).toFixed(decimals))
    ticks.push(tick === 0 ? 0 : tick)
  }
  return ticks
}

function lineChart(ctx: KindContext): Drawing {
  const { rows } = ctx.request
  const numeric = rows.filter((row) => row.value !== null)
  const unit = numeric[0]?.unit ?? ''
  const series = rows[0]!.label
  const headText = [series, unit ? `(${unit})` : ''].filter(Boolean).join(' ')
  const head = ctx.f.fit(headText, INNER, 14, 2, label(0), true)
  const headH = head.length ? blockHeight(head, 14) + 8 : 0
  const values = numeric.map((row) => row.value!)
  const ticks = niceTicks(Math.min(0, ...values), Math.max(0, ...values))
  const tickLo = ticks[0]!
  const tickHi = ticks[ticks.length - 1]!
  const tickTexts = ticks.map((tick) => ctx.fmt.number(tick))
  const axisW = Math.max(...tickTexts.map((text) => ctx.f.width(text, 13))) + 10
  const plotLeft = PAD + axisW
  const plotRight = W - PAD
  const plotTop = headH + 22
  const plotH = 200
  const plotBottom = plotTop + plotH
  const n = rows.length
  const columnW = (plotRight - plotLeft) / n
  const xOf = (i: number) => plotLeft + (i + 0.5) * columnW
  const yOf = (value: number) => plotBottom - ((value - tickLo) / (tickHi - tickLo)) * plotH

  const grid: string[] = []
  ticks.forEach((tick, k) => {
    const y = yOf(tick)
    grid.push(
      line(
        plotLeft,
        y,
        plotRight,
        y,
        `stroke:${COLOR.text}`,
        tick === 0
          ? 'stroke-opacity="0.7" stroke-width="1.5"'
          : 'stroke-opacity="0.15" stroke-width="1"',
      ),
    )
    grid.push(
      textBlock([tickTexts[k]!], plotLeft - 6, y - 13 * 0.62, {
        size: 13,
        anchor: 'end',
        muted: true,
      }),
    )
  })

  // One stroke per run of consecutive values: a missing time breaks the line.
  const segments: string[] = []
  let run: string[] = []
  const flush = () => {
    if (run.length > 1)
      segments.push(
        path(
          run.join(' '),
          `fill:none;stroke:${COLOR.primary}`,
          'stroke-width="2.5" stroke-linejoin="round"',
        ),
      )
    run = []
  }
  rows.forEach((row, i) => {
    if (row.value === null) return flush()
    run.push(`${run.length ? 'L' : 'M'} ${px(xOf(i))} ${px(yOf(row.value))}`)
  })
  flush()

  const valueTexts = rows.map((row) => (row.value === null ? '' : ctx.fmt.number(row.value)))
  const showValues = valueTexts.every((text) => ctx.f.width(text, 13, true) <= columnW - 4)
  const marks: string[] = []
  rows.forEach((row, i) => {
    const x = xOf(i)
    if (row.value === null) {
      marks.push(
        line(
          x,
          plotTop,
          x,
          plotBottom,
          `stroke:${COLOR.text}`,
          'stroke-opacity="0.45" stroke-dasharray="4 4"',
        ),
      )
      return
    }
    const y = yOf(row.value)
    marks.push(circle(x, y, 4, `fill:${COLOR.primary};stroke:${COLOR.bg}`, 'stroke-width="1.5"'))
    if (showValues)
      marks.push(
        textBlock([valueTexts[i]!], x, row.value < 0 ? y + 6 : y - 8 - 13 * 0.95, {
          size: 13,
          bold: true,
          anchor: 'middle',
        }),
      )
  })

  // Every period when they fit, otherwise every k-th; the description lists them all.
  let every = 1
  let periods: (string[] | null)[] = []
  for (; every <= n; every++) {
    try {
      periods = rows.map((row, i) =>
        i % every === 0 ? ctx.f.fit(row.period, every * columnW - 4, 13, 2, periodOf(i)) : null,
      )
      break
    } catch (error) {
      if (!(error instanceof SplitNeeded) || every === n) throw error
    }
  }
  const missing = ctx.f.width(ctx.words.noData, 13) <= every * columnW - 4
  let labelH = 0
  periods.forEach((lines, i) => {
    if (!lines) return
    marks.push(textBlock(lines, xOf(i), plotBottom + 8, { size: 13, anchor: 'middle' }))
    let height = blockHeight(lines, 13)
    if (rows[i]!.value === null && missing) {
      marks.push(
        textBlock([ctx.words.noData], xOf(i), plotBottom + 8 + height, {
          ...muted(13),
          anchor: 'middle',
        }),
      )
      height += blockHeight([ctx.words.noData], 13)
    }
    labelH = Math.max(labelH, height)
  })

  return {
    body:
      textBlock(head, PAD, 0, { size: 14, bold: true }) +
      grid.join('') +
      segments.join('') +
      marks.join(''),
    height: plotBottom + 8 + labelH,
    description: {
      ordered: false,
      head: headText || undefined,
      items: rows.map((row, i) =>
        item(`${row.period}: ${row.value === null ? ctx.words.noData : valueText(ctx, row)}`, i),
      ),
      notes: [],
    },
  }
}

// ---------------------------------------------------------------- donut

function slicePath(
  cx: number,
  cy: number,
  outer: number,
  inner: number,
  a0: number,
  a1: number,
): string {
  const at = (angle: number, r: number) =>
    `${px(cx + r * Math.sin(angle))} ${px(cy - r * Math.cos(angle))}`
  if (a1 - a0 >= TAU - 1e-9) {
    const ring = (r: number, sweep: 0 | 1) =>
      `M ${at(0, r)} A ${px(r)} ${px(r)} 0 1 ${sweep} ${at(Math.PI, r)} A ${px(r)} ${px(r)} 0 1 ${sweep} ${at(0, r)} Z`
    return `${ring(outer, 1)} ${ring(inner, 0)}`
  }
  const large = a1 - a0 > Math.PI ? 1 : 0
  return [
    `M ${at(a0, outer)}`,
    `A ${px(outer)} ${px(outer)} 0 ${large} 1 ${at(a1, outer)}`,
    `L ${at(a1, inner)}`,
    `A ${px(inner)} ${px(inner)} 0 ${large} 0 ${at(a0, inner)}`,
    'Z',
  ].join(' ')
}

function donut(ctx: KindContext): Drawing {
  const { rows } = ctx.request
  const values = rows.map((row) => row.value!)
  const shares = sharesOfTotal(values)
  if (!shares) throw new Error('A donut needs non-negative parts with a positive total.')
  const unit = rows[0]!.unit
  const percentUnit = isPercentUnit(unit)
  const outer = 118
  const inner = 72
  // Room for the number of a thin slice, drawn just outside the ring.
  const margin = 28
  const cx = PAD + outer + margin
  const cy = outer + margin
  const parts: string[] = []
  const markers: string[] = []
  let angle = 0
  shares.parts.forEach((part, i) => {
    const sweep = part.ratio * TAU
    if (sweep > 0) {
      const tier = [1, 0.7, 0.45, 0.25][Math.floor(i / 2) % 4]!
      parts.push(
        path(
          slicePath(cx, cy, outer, inner, angle, angle + sweep),
          `fill:${i % 2 === 0 ? COLOR.primary : COLOR.accent};stroke:${COLOR.bg}`,
          `fill-opacity="${tier}" fill-rule="evenodd" stroke-width="2"`,
        ),
      )
      const middle = angle + sweep / 2
      const ringR = (outer + inner) / 2
      const r = sweep * ringR >= 28 ? ringR : outer + 16
      markers.push(
        numberMarker(i + 1, cx + r * Math.sin(middle), cy - r * Math.cos(middle), 11, 13),
      )
    }
    angle += sweep
  })
  const total = roundLike(shares.total, values)
  if (!percentUnit) {
    const totalLines = ctx.f.fit(
      ctx.fmt.value(total, unit),
      2 * inner - 24,
      16,
      2,
      'the total',
      true,
    )
    const blockH = blockHeight([ctx.words.total], 13) + blockHeight(totalLines, 16)
    const top = cy - blockH / 2
    markers.push(textBlock([ctx.words.total], cx, top, { ...muted(13), anchor: 'middle' }))
    markers.push(
      textBlock(totalLines, cx, top + blockHeight([ctx.words.total], 13), {
        size: 16,
        bold: true,
        anchor: 'middle',
      }),
    )
  }

  const legendX = cx + outer + margin + 8
  const legendW = W - PAD - legendX
  const legend: string[] = []
  let ly = 4
  const period = rows[0]!.period
  const head = ctx.f.fit(period, legendW, 13, 2, periodOf(0))
  if (head.length) {
    legend.push(textBlock(head, legendX, ly, muted(13)))
    ly += blockHeight(head, 13) + 8
  }
  const items: DescriptionItem[] = []
  rows.forEach((row, i) => {
    const share = shares.parts[i]!
    const amount = valueText(ctx, row)
    const shown = percentUnit ? amount : `${amount} (${ctx.fmt.percent(share)})`
    const name = ctx.f.fit(row.label, legendW - 30, 14, 2, label(i), true)
    const valueLines = ctx.f.fit(shown, legendW - 30, 13, 2, valueOf(i))
    const blockH = blockHeight(name, 14) + blockHeight(valueLines, 13)
    legend.push(numberMarker(i + 1, legendX + 10, ly + 10, 10, 13))
    legend.push(textBlock(name, legendX + 30, ly, { size: 14, bold: true }))
    legend.push(textBlock(valueLines, legendX + 30, ly + blockHeight(name, 14), { size: 13 }))
    ly += Math.max(blockH, 22) + 8
    items.push(item(`${row.label}: ${shown}`, i))
  })
  const notes: string[] = []
  if (!percentUnit) {
    const note = ctx.f.fit(ctx.words.shareNote, legendW, 13, 3, 'the share note')
    legend.push(textBlock(note, legendX, ly, muted(13)))
    ly += blockHeight(note, 13)
    notes.push(`${ctx.words.total}: ${ctx.fmt.value(total, unit)}`, ctx.words.shareNote)
  }
  return {
    body: parts.join('') + markers.join('') + legend.join(''),
    height: Math.max(2 * cy, ly),
    description: { ordered: false, head: period || undefined, items, notes },
  }
}

// ---------------------------------------------------------------- target

function target(ctx: KindContext): Drawing {
  const { rows } = ctx.request
  const [goal, actual] = [rows[0]!, rows[1]!]
  const progress = progressToTarget(goal.value!, actual.value!)
  if (!progress)
    throw new Error('A target diagram needs a positive target and a non-negative actual.')
  const unit = goal.unit
  const rate = `${ctx.words.achieved}: ${ctx.fmt.percent(progress)}`
  const excess = roundLike(progress.excess, [goal.value!, actual.value!])
  const shortfall = roundLike(progress.shortfall, [goal.value!, actual.value!])
  const gapText = progress.exceeded
    ? `${ctx.words.above}: +${ctx.fmt.value(excess, unit)}`
    : shortfall > 0
      ? `${ctx.words.below}: ${ctx.fmt.value(shortfall, unit)}`
      : ''

  const rateLines = ctx.f.fit(rate, INNER, 22, 2, 'the achievement line', true)
  const barTop = blockHeight(rateLines, 22) + 18
  const barH = 30
  const max = Math.max(progress.target, progress.actual)
  const xOf = (value: number) => Math.round((PAD + (value / max) * INNER) * 100) / 100
  const markerX = xOf(progress.target)
  const reached = xOf(Math.min(progress.actual, progress.target))
  const parts: string[] = [
    textBlock(rateLines, PAD, 0, { size: 22, bold: true, color: COLOR.primary }),
    line(
      markerX,
      barTop - 8,
      markerX,
      barTop + barH + 8,
      `stroke:${COLOR.text}`,
      'stroke-width="2.5"',
    ),
    rect(
      PAD,
      barTop,
      markerX - PAD,
      barH,
      `fill:${COLOR.surface};stroke:${COLOR.text}`,
      'stroke-opacity="0.55" stroke-dasharray="5 4" stroke-width="1"',
    ),
    rect(PAD, barTop, reached - PAD, barH, `fill:${COLOR.primary}`),
  ]
  if (progress.exceeded)
    parts.push(
      rect(
        markerX,
        barTop,
        xOf(progress.actual) - markerX,
        barH,
        `fill:${COLOR.accent};stroke:${COLOR.accent}`,
        'fill-opacity="0.55" stroke-width="1.5"',
      ),
    )

  const legend: { swatch: string; text: string; index: number[] }[] = [
    {
      swatch: 'target',
      text: `${goal.label}: ${withPeriod(ctx.fmt.value(goal.value!, unit), goal.period)}`,
      index: [0],
    },
    {
      swatch: 'actual',
      text: `${actual.label}: ${withPeriod(ctx.fmt.value(actual.value!, unit), actual.period)}`,
      index: [1],
    },
  ]
  if (gapText)
    legend.push({ swatch: progress.exceeded ? 'above' : 'below', text: gapText, index: [] })
  let y = barTop + barH + 22
  legend.forEach((entry, k) => {
    const lines = ctx.f.fit(entry.text, INNER - 28, 14, 2, k < 2 ? label(k) : 'the gap line')
    const mid = y + 9
    if (entry.swatch === 'target')
      parts.push(
        line(PAD + 9, mid - 9, PAD + 9, mid + 9, `stroke:${COLOR.text}`, 'stroke-width="2.5"'),
      )
    else if (entry.swatch === 'actual')
      parts.push(rect(PAD, mid - 7, 18, 14, `fill:${COLOR.primary}`))
    else if (entry.swatch === 'above')
      parts.push(
        rect(
          PAD,
          mid - 7,
          18,
          14,
          `fill:${COLOR.accent};stroke:${COLOR.accent}`,
          'fill-opacity="0.55"',
        ),
      )
    else
      parts.push(
        rect(
          PAD,
          mid - 7,
          18,
          14,
          `fill:${COLOR.surface};stroke:${COLOR.text}`,
          'stroke-opacity="0.55" stroke-dasharray="3 2"',
        ),
      )
    parts.push(textBlock(lines, PAD + 28, y, { size: 14 }))
    y += blockHeight(lines, 14) + 6
  })
  return {
    body: parts.join(''),
    height: y - 6,
    description: {
      ordered: false,
      items: [
        ...legend.slice(0, 2).map((entry) => item(entry.text, ...entry.index)),
        item(rate),
        ...(gapText ? [item(gapText)] : []),
      ],
      notes: [],
    },
  }
}

export const KIND_DRAWERS: Record<InfographicKind, (ctx: KindContext) => Drawing> = {
  kpi,
  steps,
  compare,
  timeline,
  pyramid,
  cycle: (ctx) => ring(ctx, 'cycle'),
  radial: (ctx) => ring(ctx, 'radial'),
  matrix,
  bar,
  line: lineChart,
  donut,
  target,
}
