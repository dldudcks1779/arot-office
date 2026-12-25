/**
 * Turns the model's commands into the engine's. The model measures in pixels of the copy it was
 * shown, names notes instead of layers, and leaves out what has a sensible default.
 * A refusal is written for the model: what was wrong and what to send instead.
 */
import type { ImageCommand, ImageInfo, ImageRect } from '@genoffice/image-engine'
import {
  boundsOf,
  MOST_NUMBER,
  nextNumber,
  noteEdit,
  noteOfLayer,
  type Note,
  type Point,
} from '../draw/annotation'
import { firstMarkerStyle, firstStyle } from '../draw/note-style'
import { MARKER_OPACITY, strokeCommand } from '../draw/stroke'
import type { Size } from '../draw/viewport'
import type { Drawn } from '../engine/protocol'
import type { Scale } from './look'

export class CommandRefusal extends Error {}

export interface TranslatedEdit {
  /** one for each of the model's commands, in the same order */
  commands: ImageCommand[]
  drawn: Drawn[]
  /** the model's pixels after the edit */
  scale: Scale
}

type Fields = Record<string, unknown>

const COLOR = /^#[0-9a-f]{6}$/i

export function translate(input: unknown, info: ImageInfo, scale: Scale): TranslatedEdit {
  if (!Array.isArray(input) || input.length === 0) {
    throw new CommandRefusal('commands must be a list with at least one command')
  }
  const run = new Translation(info, scale)
  input.forEach((command, i) => {
    try {
      run.add(command as Fields)
    } catch (err) {
      if (err instanceof CommandRefusal)
        throw new CommandRefusal(`commands[${i}]: ${err.message}`, { cause: err })
      throw err
    }
  })
  return { commands: run.commands, drawn: run.drawn, scale: run.scale }
}

class Translation {
  readonly commands: ImageCommand[] = []
  readonly drawn: Drawn[] = []
  /** as the commands so far leave the picture; null when only the engine knows */
  private size: Size | null
  /** the places in `info` no longer hold */
  private moved = false
  private nextNumber: number

  constructor(
    private readonly info: ImageInfo,
    public scale: Scale,
  ) {
    this.size = { width: info.width, height: info.height }
    this.nextNumber = nextNumber(info.layers)
  }

  add(c: Fields): void {
    const op = c?.op
    switch (op) {
      case 'crop': {
        const region = this.region(c)
        this.push({ op, ...region })
        this.reshape(region)
        return
      }
      case 'rotate': {
        const degrees = number(c, 'degrees')
        if (degrees % 90 !== 0) {
          throw new CommandRefusal('degrees must be 90, 180 or 270; use straighten for a tilt')
        }
        this.push({ op, degrees })
        const { width, height } = this.known()
        if (degrees % 180 !== 0) {
          this.reshape({ width: height, height: width })
          this.scale = { x: this.scale.y, y: this.scale.x }
        } else this.moved = true
        return
      }
      case 'straighten':
        this.push({ op, degrees: number(c, 'degrees') })
        this.size = null
        this.moved = true
        return
      case 'flip': {
        if (c.axis !== 'horizontal' && c.axis !== 'vertical') {
          throw new CommandRefusal('axis must be horizontal or vertical')
        }
        this.push({ op, axis: c.axis })
        this.moved = true
        return
      }
      case 'resize':
        this.resize(c)
        return
      case 'mosaic': {
        const region = this.region(c)
        const given = optional(c, 'blockSize')
        // at ten blocks a face is still the person it was; at six it is not
        const blockSize =
          given !== undefined ? this.length(given) : Math.max(8, longest(region) / 6)
        this.push({ op, region, blockSize: Math.max(1, Math.round(blockSize)) })
        return
      }
      case 'blur': {
        const region = c.region === undefined ? undefined : this.region(c)
        const given = optional(c, 'radius')
        if (given === undefined && !region) throw new CommandRefusal('radius is missing')
        const radius = given !== undefined ? this.length(given) : longest(region!) / 12
        this.push({ op, radius, ...(region && { region }) })
        return
      }
      case 'brightnessContrast':
        this.paint(c, {
          op,
          brightness: optional(c, 'brightness'),
          contrast: optional(c, 'contrast'),
        })
        return
      case 'hueSaturation':
        this.paint(c, {
          op,
          hue: optional(c, 'hue'),
          saturation: optional(c, 'saturation'),
          lightness: optional(c, 'lightness'),
        })
        return
      case 'temperature':
      case 'sharpen':
        this.paint(c, { op, amount: number(c, 'amount') })
        return
      case 'gamma':
        this.paint(c, { op, value: number(c, 'value') })
        return
      case 'autoLevels':
      case 'grayscale':
      case 'sepia':
      case 'invert':
        this.paint(c, { op })
        return
      case 'removeBackground': {
        const tolerance = optional(c, 'tolerance')
        this.push({ op, ...(tolerance !== undefined && { tolerance }) })
        return
      }
      case 'erase':
        this.push({ op, region: this.region(c) })
        return
      case 'highlight': {
        const { x, y, width, height } = this.region(c)
        // one line through the middle, as wide as the region is across
        const wide = Math.min(width, height)
        const [left, top] = [x + wide / 2, y + wide / 2]
        this.push(
          strokeCommand({
            points: [
              { x: left, y: top },
              { x: left + width - wide, y: top + height - wide },
            ],
            width: wide,
            color:
              c.color === undefined
                ? firstMarkerStyle({ width, height }).color
                : colorOf(c.color, 'color'),
            opacity: MARKER_OPACITY,
          }),
        )
        return
      }
      case 'number':
      case 'text':
      case 'arrow':
      case 'box':
        this.draw(this.withFields(this.blank(op), c, true))
        return
      case 'changeNote': {
        const layer = this.noteLayer(c)
        if (this.moved) {
          throw new CommandRefusal('change notes before the commands that change the shape')
        }
        const note = noteOfLayer(layer)
        if (!note) {
          throw new CommandRefusal(
            `note ${layer.id} became plain pixels; delete it and draw a new one`,
          )
        }
        this.draw(this.withFields(note, c, false), layer.id)
        return
      }
      case 'deleteNote':
        this.push({ op: 'deleteLayer', layer: this.noteLayer(c).id })
        return
      default:
        throw new CommandRefusal(`there is no op ${JSON.stringify(op)}`)
    }
  }

  private push(command: ImageCommand): void {
    this.commands.push(command)
  }

  private paint(c: Fields, command: ImageCommand): void {
    const region = c.region === undefined ? undefined : this.region(c)
    this.push({ ...command, ...(region && { region }) } as ImageCommand)
  }

  private known(): Size {
    if (this.size) return this.size
    throw new CommandRefusal(
      'the size after straighten is not known yet; send this in a call of its own',
    )
  }

  private reshape({ width, height }: Size): void {
    this.size = { width, height }
    this.moved = true
  }

  private length(value: number): number {
    return (value * (this.scale.x + this.scale.y)) / 2
  }

  private point(value: unknown, name: string): Point {
    return pointOf(value, name, this.scale)
  }

  private region(c: Fields): ImageRect {
    return regionOf(c.region, this.known(), this.scale)
  }

  /** The only lengths in real pixels: the user says them. */
  private resize(c: Fields): void {
    const old = this.known()
    const percent = optional(c, 'percent')
    let width = optional(c, 'width')
    let height = optional(c, 'height')
    if (percent !== undefined) {
      width = (old.width * percent) / 100
      height = (old.height * percent) / 100
    }
    if (width === undefined && height === undefined) {
      throw new CommandRefusal('give width, height or percent')
    }
    width ??= (height! * old.width) / old.height
    height ??= (width * old.height) / old.width
    const size = {
      width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(height)),
    }
    this.push({ op: 'resize', ...size })
    this.scale = {
      x: (this.scale.x * size.width) / old.width,
      y: (this.scale.y * size.height) / old.height,
    }
    this.reshape(size)
  }

  private noteLayer(c: Fields): ImageInfo['layers'][number] {
    const layer = this.info.layers.slice(1).find((l) => l.id === c.note)
    if (!layer) throw new CommandRefusal(`there is no note ${JSON.stringify(c.note)}`)
    return layer
  }

  private blank(kind: Note['kind']): Note {
    const { color, bold, plate, size, width } = firstStyle(this.known())
    const at = { x: 0, y: 0 }
    if (kind === 'number') return { kind, at, value: this.nextNumber, size, color }
    return kind === 'text'
      ? { kind, at, text: '', size, color, bold, plate }
      : { kind, from: at, to: at, color, width }
  }

  private withFields(old: Note, c: Fields, fresh: boolean): Note {
    const color = c.color === undefined ? old.color : colorOf(c.color, 'color')
    if (old.kind === 'number') {
      const [value, size] = [optional(c, 'value') ?? old.value, optional(c, 'size')]
      if (!Number.isInteger(value) || value < 1 || value > MOST_NUMBER) {
        throw new CommandRefusal(`value must be a whole number from 1 to ${MOST_NUMBER}`)
      }
      this.nextNumber = Math.min(MOST_NUMBER, Math.max(this.nextNumber, value + 1))
      return {
        ...old,
        value,
        color,
        size: size === undefined ? old.size : Math.max(1, Math.round(this.length(size))),
        at: c.at === undefined && !fresh ? old.at : this.point(c.at, 'at'),
      }
    }
    if (old.kind !== 'text') {
      const lineWidth = optional(c, 'lineWidth')
      const ends = this.ends(old.kind, c, fresh)
      const width = lineWidth === undefined ? old.width : Math.max(1, this.length(lineWidth))
      return { ...old, ...ends, color, width }
    }
    const size = optional(c, 'size')
    const text = c.text === undefined && !fresh ? old.text : c.text
    if (typeof text !== 'string' || !text.trim()) throw new CommandRefusal('text is missing')
    const note = {
      ...old,
      text,
      color,
      size: size === undefined ? old.size : Math.max(1, Math.round(this.length(size))),
      bold: typeof c.bold === 'boolean' ? c.bold : old.bold,
      plate:
        c.background === undefined
          ? old.plate
          : c.background === null || c.background === 'none'
            ? null
            : colorOf(c.background, 'background'),
    }
    return c.at === undefined && !fresh
      ? this.placed(note, old.at)
      : this.placed(note, this.point(c.at, 'at'), c.align)
  }

  private ends(kind: 'arrow' | 'box', c: Fields, fresh: boolean): { from?: Point; to?: Point } {
    if (kind === 'arrow') {
      return {
        ...((fresh || c.from !== undefined) && { from: this.point(c.from, 'from') }),
        ...((fresh || c.to !== undefined) && { to: this.point(c.to, 'to') }),
      }
    }
    if (!fresh && c.region === undefined) return {}
    const { x, y, width, height } = this.region(c)
    return { from: { x, y }, to: { x: x + width, y: y + height } }
  }

  /** The model cannot measure words: text too wide or too far out is made to fit the picture. */
  private placed(note: Extract<Note, { kind: 'text' }>, at: Point, align?: unknown): Note {
    const picture = this.known()
    const size = Math.floor(note.size * Math.min(1, picture.width / boundsOf(note).width))
    const fitted = { ...note, size: Math.max(1, size) }
    const box = boundsOf(fitted)
    const left =
      align === 'center' ? at.x - box.width / 2 : align === 'right' ? at.x - box.width : at.x
    const within = (value: number, most: number) => Math.round(Math.max(0, Math.min(value, most)))
    return {
      ...fitted,
      at: {
        x: within(left, picture.width - box.width),
        y: within(at.y, picture.height - box.height),
      },
    }
  }

  private draw(note: Note, layer?: number): void {
    const { commands, drawn } = noteEdit(note, layer)
    for (const command of commands) {
      this.push({ ...command, resource: this.drawn.length } as ImageCommand)
    }
    this.drawn.push(...drawn)
  }
}

/** In whole picture pixels, without what sticks out. */
export function regionOf(value: unknown, picture: Size, scale: Scale): ImageRect {
  if (!isFields(value)) throw new CommandRefusal('region must be {x, y, width, height}')
  const { x, y } = pointOf(value, 'region', scale)
  const right = x + number(value, 'width') * scale.x
  const bottom = y + number(value, 'height') * scale.y
  const left = Math.max(0, Math.round(x))
  const top = Math.max(0, Math.round(y))
  const region = {
    x: left,
    y: top,
    width: Math.min(picture.width, Math.round(right)) - left,
    height: Math.min(picture.height, Math.round(bottom)) - top,
  }
  if (region.width < 1 || region.height < 1) {
    const across = Math.round(picture.width / scale.x)
    const down = Math.round(picture.height / scale.y)
    throw new CommandRefusal(
      `the region is empty or outside the picture, which is ${across} x ${down} now`,
    )
  }
  return region
}

function pointOf(value: unknown, name: string, scale: Scale): Point {
  if (!isFields(value)) throw new CommandRefusal(`${name} must be {x, y}`)
  return { x: number(value, 'x') * scale.x, y: number(value, 'y') * scale.y }
}

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null
}

function longest({ width, height }: Size): number {
  return Math.max(width, height)
}

function optional(c: Fields, name: string): number | undefined {
  const value = c[name]
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new CommandRefusal(`${name} must be a number`)
  }
  return value
}

function number(c: Fields, name: string): number {
  const value = optional(c, name)
  if (value === undefined) throw new CommandRefusal(`${name} is missing`)
  return value
}

function colorOf(value: unknown, name: string): string {
  if (typeof value === 'string' && COLOR.test(value)) return value.toLowerCase()
  throw new CommandRefusal(`${name} must be written like #ffcc00`)
}
