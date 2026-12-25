/**
 * The stickers, drawn by ourselves so that nobody's rights are in them. Each is a disc that covers
 * the face, 3/4 of the square it is drawn in; ears and petals use the rest.
 */
import type { Box } from '../draw/annotation'

export const STICKERS = ['smile', 'laugh', 'bear', 'cat', 'rabbit', 'flower'] as const
export type Sticker = (typeof STICKERS)[number]

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/** Colours that go into the picture: they do not follow the app's theme. */
const INK = '#3a2a24'
const YELLOW = '#ffd43b'
const BROWN = '#b07d56'
const CREAM = '#f3dcc4'
const ORANGE = '#f6a04d'
const WHITE = '#eceff3'
const PINK = '#f7b2c4'
const PETAL = '#f283a5'

/** Works in a square from -1 to 1, with the middle of the face at 0. The disc has a radius of 0.75. */
function pen(ctx: Context) {
  const path = (draw: () => void) => {
    ctx.beginPath()
    draw()
  }
  return {
    oval(color: string, x: number, y: number, rx: number, ry = rx, turn = 0) {
      ctx.fillStyle = color
      path(() => ctx.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2))
      ctx.fill()
    },
    shape(color: string, points: readonly (readonly [number, number])[]) {
      ctx.fillStyle = ctx.strokeStyle = color
      ctx.lineWidth = 0.08
      path(() => points.forEach(([x, y]) => ctx.lineTo(x, y)))
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    },
    arc(x: number, y: number, r: number, from: number, to: number, width = 0.07) {
      ctx.strokeStyle = INK
      ctx.lineWidth = width
      path(() => ctx.arc(x, y, r, from * Math.PI, to * Math.PI))
      ctx.stroke()
    },
    line(x1: number, y1: number, x2: number, y2: number, width = 0.035) {
      ctx.strokeStyle = INK
      ctx.lineWidth = width
      path(() => {
        ctx.moveTo(x1, y1)
        ctx.lineTo(x2, y2)
      })
      ctx.stroke()
    },
  }
}

type Pen = ReturnType<typeof pen>

const SIDES = [-1, 1] as const

function eyes(p: Pen, y = -0.12): void {
  for (const side of SIDES) p.oval(INK, side * 0.26, y, 0.075, 0.1)
}

/** Nose and the two curves under it. */
function snout(p: Pen, y: number, nose: string): void {
  p.oval(nose, 0, y, 0.09, 0.065)
  for (const side of SIDES) p.arc(side * 0.1, y + 0.1, 0.1, 0.05, 0.95, 0.045)
}

const DRAW: Record<Sticker, (p: Pen) => void> = {
  smile(p) {
    p.oval(YELLOW, 0, 0, 0.75)
    eyes(p)
    p.arc(0, 0.06, 0.4, 0.15, 0.85)
  },
  laugh(p) {
    p.oval(YELLOW, 0, 0, 0.75)
    for (const side of SIDES) p.arc(side * 0.28, -0.1, 0.13, 1.1, 1.9)
    p.oval(INK, 0, 0.24, 0.34, 0.24)
    p.oval(YELLOW, 0, 0.08, 0.4, 0.14)
    p.oval(PETAL, 0, 0.38, 0.18, 0.08)
  },
  bear(p) {
    for (const side of SIDES) {
      p.oval(BROWN, side * 0.56, -0.58, 0.26)
      p.oval(CREAM, side * 0.56, -0.58, 0.14)
    }
    p.oval(BROWN, 0, 0, 0.75)
    p.oval(CREAM, 0, 0.26, 0.32, 0.26)
    eyes(p)
    snout(p, 0.16, INK)
  },
  cat(p) {
    for (const side of SIDES) {
      p.shape(ORANGE, [
        [side * 0.68, -0.28],
        [side * 0.62, -0.9],
        [side * 0.18, -0.68],
      ])
      p.shape(PINK, [
        [side * 0.56, -0.5],
        [side * 0.54, -0.74],
        [side * 0.36, -0.64],
      ])
    }
    p.oval(ORANGE, 0, 0, 0.75)
    eyes(p)
    snout(p, 0.14, PETAL)
    for (const side of SIDES) {
      p.line(side * 0.34, 0.2, side * 0.64, 0.13)
      p.line(side * 0.34, 0.28, side * 0.63, 0.32)
    }
  },
  rabbit(p) {
    for (const side of SIDES) {
      p.oval(WHITE, side * 0.34, -0.66, 0.17, 0.33, side * 0.12)
      p.oval(PINK, side * 0.34, -0.66, 0.08, 0.23, side * 0.12)
    }
    p.oval(WHITE, 0, 0, 0.75)
    eyes(p)
    for (const side of SIDES) p.oval(PINK, side * 0.44, 0.12, 0.11, 0.075)
    snout(p, 0.1, PETAL)
  },
  flower(p) {
    for (let i = 0; i < 8; i++) {
      const turn = (i * Math.PI) / 4
      p.oval(PETAL, Math.cos(turn) * 0.64, Math.sin(turn) * 0.64, 0.34, 0.3, turn)
    }
    p.oval(YELLOW, 0, 0, 0.6)
    eyes(p, -0.1)
    p.arc(0, 0.04, 0.28, 0.15, 0.85)
  },
}

export function drawSticker(ctx: Context, sticker: Sticker, { x, y, width, height }: Box): void {
  ctx.save()
  ctx.translate(x + width / 2, y + height / 2)
  ctx.scale(width / 2, height / 2)
  ctx.lineCap = ctx.lineJoin = 'round'
  DRAW[sticker](pen(ctx))
  ctx.restore()
}
