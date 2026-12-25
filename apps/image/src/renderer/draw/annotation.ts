/**
 * Text, arrows, boxes and numbers drawn over the photo. Each is one layer: the page draws it into a bitmap,
 * and keeps what it drew in the layer's `meta` so it can be changed until the file is saved.
 * Points are in picture pixels.
 */
import type { ImageCommand, ImageLayer } from '@genoffice/image-engine'
import type { Drawn } from '../engine/protocol'

export interface Point {
  x: number
  y: number
}

export interface TextNote {
  kind: 'text'
  at: Point
  text: string
  size: number
  color: string
  bold: boolean
  /** a filled plate behind the words; null for none */
  plate: string | null
}

export interface LineNote {
  kind: 'arrow' | 'box'
  /** tail and head of an arrow, or two opposite corners of a box */
  from: Point
  to: Point
  color: string
  width: number
}

/** A number in a filled circle, to point out steps one after the other. */
export interface NumberNote {
  kind: 'number'
  /** the middle of the circle */
  at: Point
  value: number
  /** letter height */
  size: number
  color: string
}

export type Note = TextNote | LineNote | NumberNote

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** Document text, so a font every system has for Latin and Korean; not the app's own font. */
const FONT_STACK =
  "'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans CJK KR', 'Segoe UI', sans-serif"
export const LINE_HEIGHT = 1.3
/** The circle around a number, in letter heights. */
const CIRCLE = 1.5

export function fontOf(note: Pick<TextNote, 'size' | 'bold'>): string {
  return `${note.bold ? 700 : 400} ${note.size}px ${FONT_STACK}`
}

export function textPadding(size: number): number {
  return Math.round(size * 0.25)
}

type Measure = (line: string, font: string) => number

let ruler: OffscreenCanvasRenderingContext2D | null = null

const measureText: Measure = (line, font) => {
  ruler ??= new OffscreenCanvas(1, 1).getContext('2d')!
  ruler.font = font
  return ruler.measureText(line).width
}

/** The whole pixels the note covers. */
export function boundsOf(note: Note, measure: Measure = measureText): Box {
  if (note.kind === 'text') {
    const lines = note.text.split('\n')
    const pad = textPadding(note.size)
    const widest = Math.max(...lines.map((line) => measure(line, fontOf(note))))
    return {
      x: Math.round(note.at.x),
      y: Math.round(note.at.y),
      width: Math.max(1, Math.ceil(widest) + pad * 2),
      height: Math.ceil(lines.length * note.size * LINE_HEIGHT) + pad * 2,
    }
  }
  if (note.kind === 'number') {
    const across = Math.ceil(note.size * CIRCLE)
    const corner = (v: number) => Math.round(v - across / 2)
    return { x: corner(note.at.x), y: corner(note.at.y), width: across, height: across }
  }
  const reach = note.kind === 'arrow' ? headLength(note) : note.width / 2
  const x = Math.floor(Math.min(note.from.x, note.to.x) - reach)
  const y = Math.floor(Math.min(note.from.y, note.to.y) - reach)
  return {
    x,
    y,
    width: Math.max(1, Math.ceil(Math.max(note.from.x, note.to.x) + reach) - x),
    height: Math.max(1, Math.ceil(Math.max(note.from.y, note.to.y) + reach) - y),
  }
}

/** The head grows with the line and never outgrows the arrow. */
function headLength(note: LineNote): number {
  const length = Math.hypot(note.to.x - note.from.x, note.to.y - note.from.y)
  return Math.min(note.width * 4, Math.max(length, note.width))
}

export function movedBy(note: Note, dx: number, dy: number): Note {
  const by = (p: Point): Point => ({ x: p.x + dx, y: p.y + dy })
  return 'at' in note
    ? { ...note, at: by(note.at) }
    : { ...note, from: by(note.from), to: by(note.to) }
}

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/** Draws in picture coordinates: the caller has set the transform. */
export function drawNote(ctx: Context, note: Note): void {
  ctx.save()
  if (note.kind === 'text') drawText(ctx, note)
  else if (note.kind === 'number') drawNumber(ctx, note)
  else if (note.kind === 'box') {
    ctx.strokeStyle = note.color
    ctx.lineWidth = note.width
    ctx.lineJoin = 'miter'
    const { x: x1, y: y1 } = note.from
    ctx.strokeRect(x1, y1, note.to.x - x1, note.to.y - y1)
  } else drawArrow(ctx, note)
  ctx.restore()
}

function drawText(ctx: Context, note: TextNote): void {
  const box = boundsOf(note)
  if (note.plate) {
    ctx.fillStyle = note.plate
    ctx.fillRect(box.x, box.y, box.width, box.height)
  }
  const pad = textPadding(note.size)
  ctx.font = fontOf(note)
  ctx.fillStyle = note.color
  // where a text field puts its baseline, so the words do not jump when the typing ends
  const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = ctx.measureText('')
  const lineHeight = note.size * LINE_HEIGHT
  const baseline = (lineHeight - up - down) / 2 + up
  note.text.split('\n').forEach((line, i) => {
    ctx.fillText(line, box.x + pad, box.y + pad + i * lineHeight + baseline)
  })
}

function drawNumber(ctx: Context, note: NumberNote): void {
  const box = boundsOf(note)
  const radius = box.width / 2
  const [x, y] = [box.x + radius, box.y + radius]
  ctx.fillStyle = note.color
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
  ctx.fill()
  const digits = String(note.value)
  // three digits still fit into the circle
  ctx.font = fontOf({ size: note.size * [1, 0.9, 0.7][digits.length - 1], bold: true })
  ctx.fillStyle = isLight(note.color) ? '#000000' : '#ffffff'
  ctx.textAlign = 'center'
  const { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = ctx.measureText(digits)
  ctx.fillText(digits, x, y + (up - down) / 2)
}

/** Black letters read better than white ones on it. */
function isLight(color: string): boolean {
  const value = parseInt(color.slice(1), 16)
  return 0.3 * (value >> 16) + 0.59 * ((value >> 8) & 255) + 0.11 * (value & 255) > 160
}

function drawArrow(ctx: Context, note: LineNote): void {
  const { from, to, width } = note
  const angle = Math.atan2(to.y - from.y, to.x - from.x)
  const head = headLength(note)
  const corner = (turn: number): Point => ({
    x: to.x - head * Math.cos(angle + turn),
    y: to.y - head * Math.sin(angle + turn),
  })
  const [left, right] = [corner(Math.PI / 7), corner(-Math.PI / 7)]
  ctx.fillStyle = ctx.strokeStyle = note.color
  ctx.lineWidth = width
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(from.x, from.y)
  // the line ends inside the head, or its round end would blunt the tip
  ctx.lineTo((left.x + right.x) / 2, (left.y + right.y) / 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(to.x, to.y)
  ctx.lineTo(left.x, left.y)
  ctx.lineTo(right.x, right.y)
  ctx.closePath()
  ctx.fill()
}

/** Kept relative to the layer, so cropping (which only moves the layer) does not spoil it. */
export function noteToMeta(note: Note, box: Box): string {
  return JSON.stringify(movedBy(note, -box.x, -box.y))
}

const isPoint = (v: unknown): v is Point =>
  typeof (v as Point | null)?.x === 'number' && typeof (v as Point).y === 'number'

/** null for the photo, and for a layer turned or resized since it was drawn. */
export function noteOfLayer(layer: ImageLayer): Note | null {
  if (!layer.meta) return null
  const note = JSON.parse(layer.meta) as Note
  const known = 'at' in note ? isPoint(note.at) : isPoint(note.from) && isPoint(note.to)
  return known ? movedBy(note, layer.x, layer.y) : null
}

function render(note: Note, box: Box): Drawn {
  const canvas = new OffscreenCanvas(box.width, box.height)
  const ctx = canvas.getContext('2d')!
  ctx.translate(-box.x, -box.y)
  drawNote(ctx, note)
  const { data } = ctx.getImageData(0, 0, box.width, box.height)
  return { width: box.width, height: box.height, data }
}

export interface LayerEdit {
  commands: ImageCommand[]
  drawn: Drawn[]
}

/** Puts the note on top, or in place of `layer`. */
export function noteEdit(note: Note, layer?: number): LayerEdit {
  const box = boundsOf(note)
  const placed = { resource: 0, x: box.x, y: box.y, meta: noteToMeta(note, box) }
  return {
    commands: [
      layer === undefined
        ? { op: 'addLayer', name: note.kind, ...placed }
        : { op: 'updateLayer', layer, ...placed },
    ],
    drawn: [render(note, box)],
  }
}

export const MOST_NUMBER = 999

/** What the next number shows: one more than the highest in the picture. */
export function nextNumber(layers: readonly ImageLayer[]): number {
  const values = layers.map((layer) => {
    const note = noteOfLayer(layer)
    return note?.kind === 'number' ? note.value : 0
  })
  return Math.min(MOST_NUMBER, Math.max(0, ...values) + 1)
}

/** The topmost note under the point. */
export function noteAt(layers: readonly ImageLayer[], point: Point, slack: number): number | null {
  for (const layer of [...layers].reverse()) {
    if (!layer.visible) continue
    const note = noteOfLayer(layer)
    if (note && touches(note, layer, point, slack)) return layer.id
  }
  return null
}

function touches(note: Note, box: Box, p: Point, slack: number): boolean {
  const inside =
    p.x >= box.x - slack &&
    p.y >= box.y - slack &&
    p.x <= box.x + box.width + slack &&
    p.y <= box.y + box.height + slack
  if (!inside || 'at' in note) return inside
  const reach = note.width / 2 + slack
  if (note.kind === 'arrow') return distanceToLine(p, note.from, note.to) <= reach
  const { from, to } = note
  const corners = [from, { x: to.x, y: from.y }, to, { x: from.x, y: to.y }]
  return corners.some((c, i) => distanceToLine(p, c, corners[(i + 1) % 4]) <= reach)
}

function distanceToLine(p: Point, a: Point, b: Point): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y]
  const along = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)
  const t = Math.min(1, Math.max(0, along))
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)
}
