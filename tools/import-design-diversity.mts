/**
 * Converts the slides of a Design Diversity pack (`template.pptx`) into PageSpec
 * pages, so the built-in gallery shows the pack's own slides instead of a
 * re-drawing. The pptx is laid out by the app's own renderer and the render
 * tree is mapped to PageSpec elements; nothing is drawn by hand.
 *
 * Usage: npx tsx tools/import-design-diversity.mts <design-diversity checkout> <out dir> [slug...]
 * Writes <out dir>/<slug>.json: { slug, slides: [{ index, spec, dropped }] }.
 *
 * Mapping rules (see docs/tracking/decisions/0199-*.md):
 * - Fonts outside SLIDE_TEMPLATE_FONTS map to the nearest bundled family; a
 *   weight in the family name (SemiBold and heavier) becomes bold.
 * - Text keeps its paragraphs, size, color, weight and alignment. Letter spacing
 *   and soft edges have no PageSpec field and are left out.
 * - Text-free elements that share the same plain fill and stroke are merged into
 *   one path element (z order kept), so a slide fits the 48-element cap.
 * - Thin accent bands on the slide's top or left edge are dropped (house rule:
 *   no accent stripes).
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { openPptx } from '@genoffice/pptx-engine'
import {
  buildRenderSlide,
  type RenderNode,
  type RenderFill,
  type RenderStroke,
  type ShapeRenderNode,
  type RenderTextLayout,
  type GlyphRun,
  type TextLine,
} from '@genoffice/pptx-render'
import type { SlideElement, TableCell } from '@genoffice/pptx-engine'

/** Model text by element id, filled per slide before walking its render tree. */
const modelText = new Map<string, ModelParagraph[]>()
const modelCells = new Map<string, TableCell[][]>()
function indexModel(els: SlideElement[]): void {
  for (const el of els) {
    if (el.type === 'group') indexModel(el.children)
    else if (el.type === 'table') modelCells.set(el.id, el.rows)
    else if ('text' in el && el.text) modelText.set(el.id, el.text.paragraphs as ModelParagraph[])
  }
}

type Json = Record<string, unknown>
interface Cmd {
  op: 'M' | 'L' | 'C' | 'Q' | 'Z'
  points: number[]
}

const W = 1280
const H = 720

const BUNDLED = new Set([
  'Pretendard',
  'Noto Serif KR',
  'Black Han Sans',
  'Do Hyeon',
  'Gowun Dodum',
  'Gowun Batang',
  'Bebas Neue',
  'Space Grotesk',
  'Playfair Display',
  'Archivo Black',
  'Archivo',
  'IBM Plex Mono',
  'Geist Mono',
  'Source Serif 4',
  'Poppins',
  'Pretendard SemiBold',
  'Pretendard Medium',
  'Pretendard Light',
])

/** Pretendard's static weights ship as families of their own. */
const PRETENDARD_WEIGHT: Record<string, string> = {
  Thin: 'Pretendard Light',
  ExtraLight: 'Pretendard Light',
  Light: 'Pretendard Light',
  Medium: 'Pretendard Medium',
  SemiBold: 'Pretendard SemiBold',
}

/** Nearest bundled family for a face the app does not carry. */
const FONT_MAP: Record<string, string> = {
  Geist: 'Pretendard',
  'IBM Plex Sans': 'Pretendard',
  Manrope: 'Pretendard',
  'Plus Jakarta Sans': 'Pretendard',
  'Hanken Grotesk': 'Pretendard',
  'Work Sans': 'Pretendard',
  'Nunito Sans': 'Pretendard',
  Montserrat: 'Pretendard',
  Quicksand: 'Pretendard',
  Arial: 'Pretendard',
  'Cormorant Garamond': 'Playfair Display',
  'Bodoni Moda': 'Playfair Display',
  Newsreader: 'Source Serif 4',
  Spectral: 'Source Serif 4',
  'PT Serif': 'Source Serif 4',
  Georgia: 'Source Serif 4',
  Anton: 'Bebas Neue',
  'Nanum Pen': 'Gowun Dodum',
}

const WEIGHTS = [
  'Thin',
  'ExtraLight',
  'Light',
  'Regular',
  'Medium',
  'SemiBold',
  'Bold',
  'ExtraBold',
  'Black',
]
const HEAVY = new Set(['SemiBold', 'Bold', 'ExtraBold', 'Black'])

/**
 * Size factor for a substituted face whose width differs by more than 5% from the
 * original (measured advance widths of Latin letters and digits), so a line keeps its
 * length. `latinOnly`: Korean in that run comes from a fallback face either way.
 */
const SIZE_FACTOR: Record<string, { factor: number; latinOnly: boolean }> = {
  'Cormorant Garamond': { factor: 0.93, latinOnly: true },
  Anton: { factor: 1.15, latinOnly: true },
  'Nanum Pen': { factor: 0.8, latinOnly: false },
}

function baseFamily(raw: string | undefined): string {
  let name = (raw ?? '').split(',')[0].replace(/["']/g, '').trim()
  for (const w of WEIGHTS)
    if (name !== 'Archivo Black' && name.endsWith(' ' + w)) name = name.slice(0, -w.length - 1)
  return name
}

function mapFont(raw: string | undefined, bold: boolean): { font: string; bold: boolean } {
  let name = (raw ?? 'Pretendard').split(',')[0].replace(/["']/g, '').trim()
  let heavy = bold
  // "Archivo Black" is its own bundled family; every other weight suffix is a weight.
  if (name !== 'Archivo Black') {
    for (const w of WEIGHTS) {
      if (name.endsWith(' ' + w)) {
        name = name.slice(0, -w.length - 1)
        if (name === 'Pretendard' && PRETENDARD_WEIGHT[w] && !bold)
          return { font: PRETENDARD_WEIGHT[w], bold: false }
        if (HEAVY.has(w)) heavy = true
        break
      }
    }
  }
  const font = BUNDLED.has(name) ? name : (FONT_MAP[name] ?? 'Pretendard')
  return { font, bold: heavy }
}

const r1 = (n: number): number => Math.round(n * 10) / 10
const r2 = (n: number): number => Math.round(n * 100) / 100

function hex(c: string | undefined): string | undefined {
  if (!c) return undefined
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(c.trim())
  if (m) {
    if (m[2]?.toUpperCase() === '00') return undefined
    return (
      '#' + m[1].toUpperCase() + (m[2] && m[2].toUpperCase() !== 'FF' ? m[2].toUpperCase() : '')
    )
  }
  const rgba = /^rgba?\(([^)]+)\)$/.exec(c.trim())
  if (rgba) {
    const [r, g, b, a = '1'] = rgba[1].split(',').map((s) => s.trim())
    const h2 = (v: number) => Math.round(v).toString(16).padStart(2, '0').toUpperCase()
    const alpha = Number(a)
    if (alpha <= 0) return undefined
    return '#' + h2(+r) + h2(+g) + h2(+b) + (alpha < 1 ? h2(alpha * 255) : '')
  }
  return undefined
}

const stopColor = (c: string): string =>
  hex(c) ?? (/^#([0-9a-f]{6})/i.exec(c) ? c.slice(0, 7) + '00' : '#00000000')

function fillOf(f: RenderFill | undefined): unknown {
  if (!f || f.kind === 'none') return undefined
  if (f.kind === 'solid') return hex(f.color)
  if (f.kind === 'pattern') {
    const presets = ['divot', 'ltHorz', 'narHorz', 'smConfetti', 'weave', 'ltUpDiag']
    const preset = presets.includes(f.preset) ? f.preset : 'ltUpDiag'
    return {
      kind: 'pattern',
      preset,
      foreground: hex(f.fg) ?? '#000000',
      background: hex(f.bg) ?? '#FFFFFF',
    }
  }
  if (f.kind === 'gradient') {
    const stops = f.stops.map((s) => ({ offset: r2(s.pos), color: stopColor(s.color) }))
    if (stops.length < 2) return stops[0]?.color
    if (f.radial) {
      const cx = f.center?.x ?? 0.5
      const cy = f.center?.y ?? 0.5
      return {
        kind: 'path',
        path: f.path ?? 'circle',
        focus: { left: r2(cx), top: r2(cy), right: r2(1 - cx), bottom: r2(1 - cy) },
        stops,
      }
    }
    return { kind: 'linear', angleDeg: r1(((f.angleDeg % 360) + 360) % 360), stops }
  }
  return undefined
}

const DASHES = [
  'solid',
  'sysDot',
  'sysDash',
  'dash',
  'dashDot',
  'lgDash',
  'lgDashDot',
  'lgDashDotDot',
]
function strokeOf(s: RenderStroke | undefined): Json | undefined {
  if (!s || s.widthPt <= 0) return undefined
  const color = hex(s.color)
  if (!color && !s.gradient) return undefined
  const out: Json = {
    color: color ?? '#000000',
    widthPt: r2(Math.min(Math.max(s.widthPt, 0.25), 24)),
  }
  if (s.dashPreset && s.dashPreset !== 'solid') {
    out.dash = DASHES.includes(s.dashPreset)
      ? s.dashPreset
      : s.dashPreset.includes('Dot')
        ? 'sysDot'
        : 'dash'
  }
  if (s.gradient && s.gradient.stops.length >= 2) {
    out.gradient = {
      kind: 'linear',
      angleDeg: r1(((s.gradient.angleDeg % 360) + 360) % 360),
      stops: s.gradient.stops.map((x) => ({ offset: r2(x.pos), color: stopColor(x.color) })),
    }
  }
  return out
}

/** SVG path data → PageSpec commands, in the path's own local px. Arcs become cubics. */
function parsePath(d: string): Cmd[] {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? []
  const out: Cmd[] = []
  let i = 0
  let cmd = ''
  let cx = 0
  let cy = 0
  let sx = 0
  let sy = 0
  const num = () => Number(tokens[i++])
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++]
    const rel = cmd === cmd.toLowerCase()
    const C = cmd.toUpperCase()
    const ax = (v: number) => (rel ? cx + v : v)
    const ay = (v: number) => (rel ? cy + v : v)
    if (C === 'Z') {
      out.push({ op: 'Z', points: [] })
      cx = sx
      cy = sy
      continue
    }
    if (C === 'M') {
      cx = ax(num())
      cy = ay(num())
      sx = cx
      sy = cy
      out.push({ op: 'M', points: [cx, cy] })
      cmd = rel ? 'l' : 'L'
    } else if (C === 'L') {
      cx = ax(num())
      cy = ay(num())
      out.push({ op: 'L', points: [cx, cy] })
    } else if (C === 'H') {
      cx = rel ? cx + num() : num()
      out.push({ op: 'L', points: [cx, cy] })
    } else if (C === 'V') {
      cy = rel ? cy + num() : num()
      out.push({ op: 'L', points: [cx, cy] })
    } else if (C === 'C') {
      const p = [ax(num()), ay(num()), ax(num()), ay(num()), ax(num()), ay(num())]
      out.push({ op: 'C', points: p })
      cx = p[4]
      cy = p[5]
    } else if (C === 'Q') {
      const p = [ax(num()), ay(num()), ax(num()), ay(num())]
      out.push({ op: 'Q', points: p })
      cx = p[2]
      cy = p[3]
    } else if (C === 'A') {
      const rx = num()
      const ry = num()
      const rot = num()
      const large = num()
      const sweep = num()
      const x = ax(num())
      const y = ay(num())
      for (const seg of arcToCubics(cx, cy, rx, ry, rot, large, sweep, x, y))
        out.push({ op: 'C', points: seg })
      cx = x
      cy = y
    } else {
      throw new Error(`unsupported path op ${cmd}`)
    }
  }
  return out
}

function arcToCubics(
  x1: number,
  y1: number,
  rx: number,
  ry: number,
  phiDeg: number,
  fa: number,
  fs: number,
  x2: number,
  y2: number,
): number[][] {
  if (rx === 0 || ry === 0) return [[x1, y1, x2, y2, x2, y2]]
  const phi = (phiDeg * Math.PI) / 180
  const cos = Math.cos(phi)
  const sin = Math.sin(phi)
  const dx = (x1 - x2) / 2
  const dy = (y1 - y2) / 2
  const x1p = cos * dx + sin * dy
  const y1p = -sin * dx + cos * dy
  rx = Math.abs(rx)
  ry = Math.abs(ry)
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
  if (lam > 1) {
    rx *= Math.sqrt(lam)
    ry *= Math.sqrt(lam)
  }
  const sign = fa === fs ? -1 : 1
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p
  const coef = sign * Math.sqrt(Math.max(0, num / (rx * rx * y1p * y1p + ry * ry * x1p * x1p)))
  const cxp = (coef * rx * y1p) / ry
  const cyp = (-coef * ry * x1p) / rx
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2
  const ang = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
    return a
  }
  const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry)
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
  if (!fs && dt > 0) dt -= 2 * Math.PI
  if (fs && dt < 0) dt += 2 * Math.PI
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2)))
  const step = dt / n
  const k = (4 / 3) * Math.tan(step / 4)
  const segs: number[][] = []
  let t = t1
  const pt = (a: number) => [
    cx + rx * Math.cos(a) * cos - ry * Math.sin(a) * sin,
    cy + rx * Math.cos(a) * sin + ry * Math.sin(a) * cos,
  ]
  const der = (a: number) => [
    -rx * Math.sin(a) * cos - ry * Math.cos(a) * sin,
    -rx * Math.sin(a) * sin + ry * Math.cos(a) * cos,
  ]
  for (let s = 0; s < n; s++) {
    const a = t
    const b = t + step
    const [p0x, p0y] = pt(a)
    const [p3x, p3y] = pt(b)
    const [d0x, d0y] = der(a)
    const [d3x, d3y] = der(b)
    segs.push([p0x + k * d0x, p0y + k * d0y, p3x - k * d3x, p3y - k * d3y, p3x, p3y])
    t = b
  }
  return segs
}

/** Commands in absolute page px → a geometry element (box = bounds). */
function pathElement(raw: Cmd[], style: Json): Json | undefined {
  const cmds = fitCommands(raw, 128)
  if (!cmds) return undefined
  const xs: number[] = []
  const ys: number[] = []
  for (const c of cmds)
    for (let i = 0; i < c.points.length; i += 2) {
      xs.push(c.points[i])
      ys.push(c.points[i + 1])
    }
  if (!xs.length) return undefined
  let x0 = Math.min(...xs)
  let y0 = Math.min(...ys)
  let w = Math.max(...xs) - x0
  let h = Math.max(...ys) - y0
  // A straight horizontal or vertical line still needs a non-zero box.
  if (w < 1) {
    x0 -= 0.5
    w = 1
  }
  if (h < 1) {
    y0 -= 0.5
    h = 1
  }
  return {
    type: 'shape',
    shape: 'rect',
    x: r1(x0),
    y: r1(y0),
    w: r1(w),
    h: r1(h),
    ...style,
    geometry: {
      width: r1(w),
      height: r1(h),
      commands: cmds.map((c) => ({
        op: c.op,
        points: c.points.map((v, i) =>
          r1(Math.min(Math.max(i % 2 === 0 ? v - x0 : v - y0, 0), i % 2 === 0 ? w : h)),
        ),
      })),
    },
  }
}

const shift = (cmds: Cmd[], dx: number, dy: number, sx = 1, sy = 1): Cmd[] =>
  cmds.map((c) => ({
    op: c.op,
    points: c.points.map((v, i) => (i % 2 === 0 ? dx + v * sx : dy + v * sy)),
  }))

const rectCmds = (x: number, y: number, w: number, h: number): Cmd[] => [
  { op: 'M', points: [x, y] },
  { op: 'L', points: [x + w, y] },
  { op: 'L', points: [x + w, y + h] },
  { op: 'L', points: [x, y + h] },
  { op: 'Z', points: [] },
]

function polyCmds(points: number[], closed: boolean): Cmd[] {
  const out: Cmd[] = [{ op: 'M', points: [points[0], points[1]] }]
  for (let i = 2; i + 1 < points.length; i += 2)
    out.push({ op: 'L', points: [points[i], points[i + 1]] })
  if (closed) out.push({ op: 'Z', points: [] })
  return out
}

interface ModelRun {
  text: string
  cap?: string
  field?: string
}
interface ModelParagraph {
  runs: ModelRun[]
}

function runStyle(g: GlyphRun, text = g.text): Json {
  const raw = g.srcFontFamily ?? g.fontFamily
  const { font, bold } = mapFont(raw, g.bold)
  const adjust = SIZE_FACTOR[baseFamily(raw)]
  const scale = adjust && !(adjust.latinOnly && /[가-힣]/.test(text)) ? adjust.factor : 1
  const run: Json = {
    sizePt: r1(((g.fontSizePx * 72) / 96) * scale),
    color: hex(g.color) ?? '#000000',
    font,
    ...(bold ? { bold: true } : {}),
    ...(g.italic ? { italic: true } : {}),
    ...(g.letterSpacingPx && Math.abs(g.letterSpacingPx) >= 0.05
      ? { letterSpacingPt: r2((g.letterSpacingPx * 72) / 96) }
      : {}),
  }
  if (g.gradient && g.gradient.stops.length >= 2) {
    run.gradient = {
      kind: 'linear',
      angleDeg: r1(((g.gradient.angleDeg % 360) + 360) % 360),
      stops: g.gradient.stops.map((x) => ({ offset: r2(x.pos), color: stopColor(x.color) })),
    }
  }
  return run
}

const sameStyle = (a: Json, b: Json): boolean =>
  a.font === b.font &&
  a.sizePt === b.sizePt &&
  a.color === b.color &&
  !!a.bold === !!b.bold &&
  !!a.italic === !!b.italic &&
  a.letterSpacingPt === b.letterSpacingPt &&
  !a.gradient &&
  !b.gradient

/**
 * Paragraphs from the model's own text (exact characters, spaces and breaks) styled
 * by the laid-out glyphs (resolved font, size and color). A soft break starts a new
 * paragraph with the same alignment.
 */
function textParagraphs(t: RenderTextLayout, model: ModelParagraph[] | undefined): Json[] {
  // Group the laid-out lines by model paragraph.
  const groups: { lines: TextLine[] }[] = []
  for (const line of t.lines) {
    if (line.paraStart || !groups.length) groups.push({ lines: [] })
    groups[groups.length - 1].lines.push(line)
  }
  const paras: Json[] = []
  for (const [pi, group] of groups.entries()) {
    const glyphs = group.lines.flatMap((l) => l.runs).filter((g) => !g.isBullet && !g.image)
    const align = group.lines[0]?.align
    const base = (): Json => ({
      runs: [] as Json[],
      ...(align && align !== 'left' ? { align } : {}),
    })
    let cur = base()
    const push = (run: Json) => {
      const runs = cur.runs as Json[]
      const last = runs[runs.length - 1]
      if (last && sameStyle(last, run)) last.text = String(last.text) + String(run.text)
      else runs.push(run)
    }
    const mp = model?.[pi]
    let fallback = glyphs[0] ? runStyle(glyphs[0]) : undefined
    if (mp && mp.runs.length) {
      for (const [ri, mr] of mp.runs.entries()) {
        const own = glyphs.filter((g) => g.srcRunIdx === ri)
        const style = own[0] ? runStyle(own[0], mr.text) : fallback
        if (own[0]) fallback = style
        if (mr.text === '\n') {
          paras.push(cur)
          cur = base()
          continue
        }
        let text = mr.field ? own.map((g) => g.text).join('') : mr.text
        if (mr.cap === 'all') text = text.toUpperCase()
        if (!text || !style) continue
        push({ text, ...style })
      }
    } else {
      for (const g of glyphs) push({ text: g.text, ...runStyle(g) })
    }
    // Keep the line pitch the layout produced (font px against 1.2em single spacing).
    const first = group.lines[0]
    const size = Math.max(0, ...(first?.runs ?? []).map((g) => g.fontSizePx))
    if (first && size > 0) {
      const pct = Math.round((first.height / (size * 1.2)) * 100)
      if (pct < 90 || pct > 112) cur.lineSpacingPct = Math.min(Math.max(pct, 60), 300)
    }
    paras.push(cur)
  }
  // Leading and trailing empty paragraphs carry no design; inner ones keep the spacing.
  while (paras.length && !(paras[0].runs as Json[]).some((r) => String(r.text).trim()))
    paras.shift()
  while (
    paras.length &&
    !(paras[paras.length - 1].runs as Json[]).some((r) => String(r.text).trim())
  )
    paras.pop()
  for (const p of paras)
    if (!(p.runs as Json[]).length) (p.runs as Json[]).push({ text: ' ', sizePt: 6 })
  return paras
}

interface Out {
  els: Json[]
  background?: unknown
  dropped: string[]
}

function textBox(
  node: { box: { x: number; y: number; w: number; h: number } },
  t: RenderTextLayout,
  ox: number,
  oy: number,
  model: ModelParagraph[] | undefined,
): Json | undefined {
  const paragraphs = textParagraphs(t, model)
  if (!paragraphs.length) return undefined
  const x = ox + node.box.x + t.insets.l
  const y = oy + node.box.y + t.insets.t
  const w = Math.max(4, node.box.w - t.insets.l - t.insets.r)
  const h = Math.max(4, node.box.h - t.insets.t - t.insets.b)
  return {
    type: 'text',
    x: r1(x),
    y: r1(y),
    w: r1(w),
    h: r1(h),
    ...(t.anchor !== 'top' ? { valign: t.anchor } : {}),
    paragraphs,
  }
}

const SHAPE_NAMES = new Set([
  'rect',
  'ellipse',
  'triangle',
  'rightArrow',
  'leftArrow',
  'upArrow',
  'downArrow',
  'chevron',
  'diamond',
  'parallelogram',
  'trapezoid',
  'hexagon',
  'pentagon',
  'star5',
])

function shapeNode(n: ShapeRenderNode, ox: number, oy: number, out: Out): void {
  const b = n.box
  const x = ox + b.x
  const y = oy + b.y
  const fill = fillOf(n.fill)
  const stroke = strokeOf(n.stroke)
  const style: Json = {}
  if (fill !== undefined) style.fill = fill
  if (stroke) style.stroke = stroke
  const effects: Json = {}
  if (n.glow && hex(n.glow.color))
    effects.glow = { color: hex(n.glow.color), radiusPx: r1(Math.min(n.glow.blurPx, 128)) }
  if (n.shadow && !n.shadow.inner && hex(n.shadow.color)) {
    effects.outerShadow = {
      color: hex(n.shadow.color),
      blurPx: r1(Math.min(n.shadow.blurPx, 128)),
      distancePx: r1(
        Math.min(n.shadow.distPx ?? Math.hypot(n.shadow.offsetX, n.shadow.offsetY), 128),
      ),
      angleDeg: r1(
        n.shadow.dirDeg ?? (Math.atan2(n.shadow.offsetY, n.shadow.offsetX) * 180) / Math.PI,
      ),
    }
  }
  if (Object.keys(effects).length) style.effects = effects
  const transform: Json = {}
  if (b.rotationDeg) transform.rotationDeg = r1(b.rotationDeg)
  if (b.flipH) transform.flipH = true
  if (b.flipV) transform.flipV = true

  const visible = fill !== undefined || stroke !== undefined
  if (visible) {
    let el: Json | undefined
    if (n.line) {
      const pts = n.line.points
      let cmds: Cmd[]
      if (n.line.bezier?.length) {
        cmds = [{ op: 'M', points: [pts[0], pts[1]] }]
        for (let i = 0; i + 5 < n.line.bezier.length; i += 6) {
          const s = n.line.bezier.slice(i, i + 6).map((v, j) => v + (j % 2 === 0 ? pts[0] : pts[1]))
          cmds.push({ op: 'C', points: s })
        }
      } else cmds = polyCmds(pts, false)
      el = pathElement(shift(cmds, x, y), {
        stroke: stroke ?? { color: '#000000', widthPt: 1 },
        ...(style.effects ? { effects: style.effects } : {}),
      })
    } else if (n.fillPathData || n.strokePathData) {
      // Arc-style presets: the filled part and the stroked outline are different paths
      // (an arc's sector fills, only its curve is stroked).
      const both = n.pathData ? ' ' + n.pathData : ''
      if (fill !== undefined && (n.fillPathData || n.pathData)) {
        const f = localPath(
          parsePath((n.fillPathData ?? '') + both),
          b,
          { fill, ...(style.effects ? { effects: style.effects } : {}) },
          transform,
          x,
          y,
        )
        if (f) out.els.push(f)
      }
      if (stroke && (n.strokePathData || n.pathData)) {
        el = localPath(parsePath((n.strokePathData ?? '') + both), b, { stroke }, transform, x, y)
      }
    } else if (n.pathData || n.polygonPoints || (n.cornerRadiusPx && n.cornerRadiusPx > 0)) {
      let cmds: Cmd[]
      if (n.pathData) cmds = parsePath(n.pathData)
      else if (n.polygonPoints) cmds = polyCmds(n.polygonPoints, true)
      else cmds = roundRectCmds(b.w, b.h, n.cornerRadiusPx!)
      el = localPath(cmds, b, style, transform, x, y)
    } else {
      const name = n.presetGeometry && SHAPE_NAMES.has(n.presetGeometry) ? n.presetGeometry : 'rect'
      if (n.presetGeometry && !SHAPE_NAMES.has(n.presetGeometry) && n.presetGeometry !== 'rect')
        out.dropped.push(`preset ${n.presetGeometry} drawn as rect`)
      el = {
        type: 'shape',
        shape: name,
        x: r1(x),
        y: r1(y),
        w: r1(Math.max(b.w, 1)),
        h: r1(Math.max(b.h, 1)),
        ...style,
        ...transform,
      }
    }
    if (n.softEdgePx) out.dropped.push('soft edge')
    if (el) out.els.push(el)
  }
  if (n.text) {
    const t = textBox(n, n.text, ox, oy, modelText.get(n.sourceId))
    if (t && (b.rotationDeg || n.text.vert === 'vert' || n.text.vert === 'vert270')) {
      // PageSpec text boxes do not rotate; a shape does, and carries text over a clear fill.
      const turn =
        (b.rotationDeg ?? 0) + (n.text.vert === 'vert' ? 90 : n.text.vert === 'vert270' ? 270 : 0)
      const cx = ox + b.x + b.w / 2
      const cy = oy + b.y + b.h / 2
      const swap = n.text.vert === 'vert' || n.text.vert === 'vert270'
      const w = swap ? b.h : b.w
      const h = swap ? b.w : b.h
      out.els.push({
        type: 'shape',
        shape: 'rect',
        fill: '#FFFFFF00',
        x: r1(cx - w / 2),
        y: r1(cy - h / 2),
        w: r1(w),
        h: r1(h),
        rotationDeg: r1(((turn % 360) + 360) % 360),
        ...(t.valign ? { valign: t.valign } : {}),
        paragraphs: t.paragraphs,
      })
    } else if (t) out.els.push(t)
  }
}

/** A path in the element's own box (rotation keeps its center), simplified to the command cap. */
function localPath(
  cmds: Cmd[],
  b: { w: number; h: number },
  style: Json,
  transform: Json,
  x: number,
  y: number,
): Json | undefined {
  const w = Math.max(b.w, 1)
  const h = Math.max(b.h, 1)
  const fitted = fitCommands(cmds, 128)
  if (!fitted) return undefined
  return {
    type: 'shape',
    shape: 'rect',
    x: r1(x),
    y: r1(y),
    w: r1(w),
    h: r1(h),
    ...style,
    ...transform,
    geometry: {
      width: r1(w),
      height: r1(h),
      commands: fitted.map((c) => ({
        op: c.op,
        points: c.points.map((v, i) => r1(Math.min(Math.max(v, 0), i % 2 === 0 ? w : h))),
      })),
    },
  }
}

/**
 * Keeps a path within `max` commands. Longer paths (hand-drawn strokes carry thousands
 * of tiny segments) are flattened and simplified (Ramer-Douglas-Peucker) with a growing
 * tolerance until they fit.
 */
function fitCommands(cmds: Cmd[], max: number): Cmd[] | undefined {
  if (cmds.length <= max) return cmds
  // Flatten into subpaths of points.
  const subs: { pts: number[][]; closed: boolean }[] = []
  let cur: { pts: number[][]; closed: boolean } | undefined
  let px = 0
  let py = 0
  for (const c of cmds) {
    if (c.op === 'M') {
      cur = { pts: [[c.points[0], c.points[1]]], closed: false }
      subs.push(cur)
      ;[px, py] = c.points
    } else if (c.op === 'Z') {
      if (cur) cur.closed = true
    } else if (cur) {
      if (c.op === 'L') cur.pts.push([c.points[0], c.points[1]])
      else {
        const p = c.points
        for (let k = 1; k <= 6; k++) {
          const t = k / 6
          const u = 1 - t
          if (c.op === 'C')
            cur.pts.push([
              u * u * u * px + 3 * u * u * t * p[0] + 3 * u * t * t * p[2] + t * t * t * p[4],
              u * u * u * py + 3 * u * u * t * p[1] + 3 * u * t * t * p[3] + t * t * t * p[5],
            ])
          else
            cur.pts.push([
              u * u * px + 2 * u * t * p[0] + t * t * p[2],
              u * u * py + 2 * u * t * p[1] + t * t * p[3],
            ])
        }
      }
      const last = cur.pts[cur.pts.length - 1]
      ;[px, py] = last
    }
  }
  for (let tol = 0.5; tol < 64; tol *= 1.5) {
    const out: Cmd[] = []
    for (const sp of subs) {
      const pts = rdp(sp.pts, tol)
      if (pts.length < 2) continue
      out.push({ op: 'M', points: pts[0] })
      for (const q of pts.slice(1)) out.push({ op: 'L', points: q })
      if (sp.closed) out.push({ op: 'Z', points: [] })
    }
    if (out.length <= max) return out
  }
  return undefined
}

function rdp(pts: number[][], tol: number): number[][] {
  if (pts.length < 3) return pts
  const [ax, ay] = pts[0]
  const [bx, by] = pts[pts.length - 1]
  const len = Math.hypot(bx - ax, by - ay) || 1
  let worst = 0
  let at = 0
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / len
    if (d > worst) {
      worst = d
      at = i
    }
  }
  if (worst <= tol) return [pts[0], pts[pts.length - 1]]
  return [...rdp(pts.slice(0, at + 1), tol).slice(0, -1), ...rdp(pts.slice(at), tol)]
}

function roundRectCmds(w: number, h: number, r: number): Cmd[] {
  r = Math.min(r, w / 2, h / 2)
  const k = r * 0.5523
  return [
    { op: 'M', points: [r, 0] },
    { op: 'L', points: [w - r, 0] },
    { op: 'C', points: [w - r + k, 0, w, r - k, w, r] },
    { op: 'L', points: [w, h - r] },
    { op: 'C', points: [w, h - r + k, w - r + k, h, w - r, h] },
    { op: 'L', points: [r, h] },
    { op: 'C', points: [r - k, h, 0, h - r + k, 0, h - r] },
    { op: 'L', points: [0, r] },
    { op: 'C', points: [0, r - k, r - k, 0, r, 0] },
    { op: 'Z', points: [] },
  ]
}

function walk(nodes: RenderNode[], ox: number, oy: number, out: Out): void {
  for (const n of nodes) {
    if (n.type === 'group') walk(n.children, ox + n.box.x, oy + n.box.y, out)
    else if (n.type === 'shape' || n.type === 'text') shapeNode(n as ShapeRenderNode, ox, oy, out)
    else if (n.type === 'table') {
      const tx = ox + n.box.x
      const ty = oy + n.box.y
      for (const c of n.cells) {
        const f = fillOf(c.fill)
        if (f !== undefined)
          out.els.push({
            type: 'shape',
            shape: 'rect',
            x: r1(tx + c.x),
            y: r1(ty + c.y),
            w: r1(c.w),
            h: r1(c.h),
            fill: f,
          })
      }
      for (const c of n.cells) {
        const bd = c.borders ?? {}
        const sides: [RenderStroke | undefined, number, number, number, number][] = [
          [bd.t, c.x, c.y, c.x + c.w, c.y],
          [bd.b, c.x, c.y + c.h, c.x + c.w, c.y + c.h],
          [bd.l, c.x, c.y, c.x, c.y + c.h],
          [bd.r, c.x + c.w, c.y, c.x + c.w, c.y + c.h],
        ]
        for (const [s, x1, y1, x2, y2] of sides) {
          const st = strokeOf(s)
          if (!st) continue
          const el = pathElement(
            [
              { op: 'M', points: [tx + x1, ty + y1] },
              { op: 'L', points: [tx + x2, ty + y2] },
            ],
            { stroke: st },
          )
          if (el) out.els.push(el)
        }
      }
      for (const c of n.cells) {
        if (!c.text) continue
        const t = textBox(
          { box: { x: c.x, y: c.y, w: c.w, h: c.h } },
          c.text,
          tx,
          ty,
          modelCells.get(n.sourceId)?.[c.row]?.[c.col]?.text?.paragraphs as
            ModelParagraph[] | undefined,
        )
        if (t) out.els.push(t)
      }
    } else if (n.type === 'chart') {
      const cx = ox + n.box.x
      const cy = oy + n.box.y
      const bg = fillOf(n.bgFill)
      if (bg !== undefined)
        out.els.push({
          type: 'shape',
          shape: 'rect',
          x: r1(cx),
          y: r1(cy),
          w: r1(n.box.w),
          h: r1(n.box.h),
          fill: bg,
        })
      if (n.plotRect) {
        const pf = fillOf(n.plotRect.fill)
        if (pf !== undefined)
          out.els.push({
            type: 'shape',
            shape: 'rect',
            x: r1(cx + n.plotRect.x),
            y: r1(cy + n.plotRect.y),
            w: r1(n.plotRect.w),
            h: r1(n.plotRect.h),
            fill: pf,
          })
      }
      for (const g of [...n.gridLines, ...n.axisLines]) {
        const st: Json = {
          color: hex(g.color) ?? '#000000',
          widthPt: r2(Math.max(0.25, ((g.widthPx ?? 1) * 72) / 96)),
        }
        if ('dash' in g && g.dash?.length) st.dash = 'dash'
        const el = pathElement(
          [
            { op: 'M', points: [cx + g.x1, cy + g.y1] },
            { op: 'L', points: [cx + g.x2, cy + g.y2] },
          ],
          { stroke: st },
        )
        if (el) out.els.push(el)
      }
      for (const bar of n.bars) {
        const f = fillOf(bar.fill) ?? hex(bar.color)
        if (f !== undefined && bar.w > 0 && bar.h > 0)
          out.els.push({
            type: 'shape',
            shape: 'rect',
            x: r1(cx + bar.x),
            y: r1(cy + bar.y),
            w: r1(bar.w),
            h: r1(bar.h),
            fill: f,
          })
      }
      for (const p of n.polylines) {
        const cmds = shift(polyCmds(p.points, !!p.closed), cx, cy)
        const st: Json = {
          color: hex(p.color) ?? '#000000',
          widthPt: r2(Math.max(0.25, (p.widthPx * 72) / 96)),
        }
        if (p.dash?.length) st.dash = 'dash'
        const el = pathElement(cmds, {
          stroke: st,
          ...(p.fill && hex(p.fill) ? { fill: hex(p.fill) } : {}),
        })
        if (el) out.els.push(el)
      }
      for (const m of n.markers) {
        const c = hex(m.color)
        if (c)
          out.els.push({
            type: 'shape',
            shape: 'ellipse',
            x: r1(cx + m.x - m.r),
            y: r1(cy + m.y - m.r),
            w: r1(m.r * 2),
            h: r1(m.r * 2),
            fill: c,
          })
      }
      for (const wd of n.wedges ?? []) {
        if (wd.noFill) continue
        const c = hex(wd.color)
        if (!c) continue
        const rad = (d: number) => (d * Math.PI) / 180
        const a0 = rad(wd.startDeg)
        const a1 = rad(wd.startDeg + wd.sweepDeg)
        const P = (r: number, a: number) => [
          cx + wd.cx + r * Math.cos(a),
          cy + wd.cy + r * Math.sin(a),
        ]
        const large = Math.abs(wd.sweepDeg) > 180 ? 1 : 0
        const [ox0, oy0] = P(wd.outerR, a0)
        const [ox1, oy1] = P(wd.outerR, a1)
        let d = `M${ox0},${oy0} A${wd.outerR},${wd.outerR} 0 ${large} 1 ${ox1},${oy1}`
        if (wd.innerR > 0) {
          const [ix1, iy1] = P(wd.innerR, a1)
          const [ix0, iy0] = P(wd.innerR, a0)
          d += ` L${ix1},${iy1} A${wd.innerR},${wd.innerR} 0 ${large} 0 ${ix0},${iy0} Z`
        } else d += ` L${cx + wd.cx},${cy + wd.cy} Z`
        const st =
          wd.stroke && hex(wd.stroke)
            ? {
                stroke: {
                  color: hex(wd.stroke),
                  widthPt: r2(Math.max(0.25, ((wd.strokeWidthPx ?? 1) * 72) / 96)),
                },
              }
            : {}
        const el = pathElement(parsePath(d), { fill: c, ...st })
        if (el) out.els.push(el)
      }
      for (const l of n.labels) {
        if (!l.text.trim()) continue
        const sizePt = r1((l.fontSizePx * 72) / 96)
        const { font, bold } = mapFont(l.fontFamily, !!l.bold)
        const wPx = l.w ?? Math.max(l.text.length * l.fontSizePx * 0.62, l.fontSizePx)
        out.els.push({
          type: 'text',
          x: r1(cx + l.x),
          y: r1(cy + l.y),
          w: r1(wPx + 4),
          h: r1(l.fontSizePx * 1.3),
          paragraphs: [
            {
              runs: [
                {
                  text: l.text,
                  sizePt,
                  color: hex(l.color) ?? '#000000',
                  font,
                  ...(bold ? { bold: true } : {}),
                },
              ],
            },
          ],
        })
      }
    } else if (n.type === 'picture') out.dropped.push('picture')
    else out.dropped.push(`node ${n.type}`)
  }
}

/** A plain style key for merging: only solid fills/strokes without effects or transforms merge. */
function mergeKey(el: Json): string | undefined {
  if (el.type !== 'shape' || el.paragraphs || el.effects || el.rotationDeg || el.flipH || el.flipV)
    return undefined
  if (el.fill !== undefined && typeof el.fill !== 'string') return undefined
  const st = el.stroke as Json | undefined
  if (st?.gradient) return undefined
  if (el.shape !== 'rect' && el.shape !== 'ellipse') return undefined
  return JSON.stringify([el.fill ?? null, st ?? null])
}

function cmdsOf(el: Json): Cmd[] {
  const x = el.x as number
  const y = el.y as number
  const w = el.w as number
  const h = el.h as number
  const g = el.geometry as { width: number; height: number; commands: Cmd[] } | undefined
  if (g) return shift(g.commands, x, y, w / g.width, h / g.height)
  if (el.shape === 'ellipse')
    return shift(roundRectCmds(w, h, Math.min(w, h) / 2), x, y).map((c) => c)
  return rectCmds(x, y, w, h)
}

/** Merge runs of consecutive same-style plain shapes into one path element. */
function compact(els: Json[]): Json[] {
  const out: Json[] = []
  for (const el of els) {
    const key = mergeKey(el)
    const prev = out[out.length - 1]
    if (key && el.shape === 'ellipse' && Math.abs((el.w as number) - (el.h as number)) > 0.5) {
      out.push(el)
      continue
    }
    if (key && prev && prev.__key === key) {
      const cmds = [...(prev.__cmds as Cmd[]), ...cmdsOf(el)]
      if (cmds.length <= 128) {
        prev.__cmds = cmds
        prev.__n = (prev.__n as number) + 1
        continue
      }
    }
    out.push(key ? { ...el, __key: key, __cmds: cmdsOf(el), __n: 1 } : el)
  }
  return out.map((el) => {
    if (!el.__key) return el
    const { __key, __cmds, __n, ...rest } = el
    if (__n === 1) return rest
    const style: Json = {}
    if (rest.fill !== undefined) style.fill = rest.fill
    if (rest.stroke) style.stroke = rest.stroke
    return pathElement(__cmds as Cmd[], style)!
  })
}

/** House rule: no thin accent band hugging the slide's top or left edge. */
function isEdgeBand(el: Json): boolean {
  if (el.type !== 'shape' || el.paragraphs) return false
  const x = el.x as number
  const y = el.y as number
  const w = el.w as number
  const h = el.h as number
  const topBand = y <= 2 && h <= 16 && w >= W * 0.3
  const leftBand = x <= 2 && w <= 16 && h >= H * 0.3
  return topBand || leftBand
}

/** Drops elements entirely off the slide. */
function onSlide(el: Json): boolean {
  const x = el.x as number
  const y = el.y as number
  return x + (el.w as number) > 0 && y + (el.h as number) > 0 && x < W && y < H
}

/**
 * A bare <c:delete/> (or val="true") hides a chart axis per the schema default, but the
 * engine only reads val="1" today; the pack's charts use the bare form. Rewrite it in
 * the copy that is converted so hidden axes stay hidden.
 */
async function normalizeCharts(bytes: Uint8Array): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes)
  for (const name of Object.keys(zip.files)) {
    if (!/^ppt\/charts\/chart\d+\.xml$/.test(name)) continue
    const xml = await zip.file(name)!.async('string')
    const fixed = xml
      .replace(/<c:delete\s*\/>/g, '<c:delete val="1"/>')
      .replace(/<c:delete val="true"\s*\/>/g, '<c:delete val="1"/>')
    if (fixed !== xml) zip.file(name, fixed)
  }
  return zip.generateAsync({ type: 'uint8array' })
}

export async function convertPack(
  file: string,
): Promise<{ index: number; spec: Json; dropped: string[] }[]> {
  const opened = await openPptx(await normalizeCharts(readFileSync(file)))
  const slides = []
  for (const [i, s] of opened.deck.slides.entries()) {
    modelText.clear()
    modelCells.clear()
    indexModel(s.elements)
    const r = buildRenderSlide(s, opened.deck.size, { fitWidthPx: W, slideNo: i + 1 })
    const out: Out = { els: [], dropped: [] }
    walk(r.nodes, 0, 0, out)
    let els = out.els.filter(onSlide)
    const bands = els.filter(isEdgeBand)
    if (bands.length) out.dropped.push(`${bands.length} edge band(s)`)
    els = compact(els.filter((e) => !isEdgeBand(e)))
    // A full-slide plain rect at the bottom becomes the background.
    let background = fillOf(r.background)
    const first = els[0]
    if (
      first &&
      first.type === 'shape' &&
      !first.geometry &&
      first.shape === 'rect' &&
      (first.x as number) <= 1 &&
      (first.y as number) <= 1 &&
      (first.w as number) >= W - 2 &&
      (first.h as number) >= H - 2 &&
      !first.stroke
    ) {
      background = first.fill
      els = els.slice(1)
    }
    slides.push({
      index: i + 1,
      spec: { ...(background !== undefined ? { background } : {}), elements: els },
      dropped: out.dropped,
    })
  }
  return slides
}

if (process.argv[1]?.split('\\').join('/').endsWith('tools/import-design-diversity.mts')) {
  const [root, outDir, ...only] = process.argv.slice(2)
  if (!root || !outDir) {
    console.error(
      'usage: npx tsx tools/import-design-diversity.mts <design-diversity checkout> <out dir> [slug...]',
    )
    process.exit(2)
  }
  mkdirSync(outDir, { recursive: true })
  const packs = readdirSync(join(root, 'design-packs')).filter(
    (d) => d.startsWith('ppt-') && existsSync(join(root, 'design-packs', d, 'template.pptx')),
  )
  for (const slug of packs) {
    if (only.length && !only.includes(slug)) continue
    try {
      const slides = await convertPack(join(root, 'design-packs', slug, 'template.pptx'))
      writeFileSync(join(outDir, slug + '.json'), JSON.stringify({ slug, slides }))
      console.log(slug, slides.map((s) => (s.spec.elements as unknown[]).length).join(' '))
    } catch (e) {
      console.error(slug, 'FAILED', (e as Error).message)
    }
  }
}
