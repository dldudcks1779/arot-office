/**
 * Pictures from the image model. It only makes a few shapes, at about 1.5 megapixels, and redraws
 * everything it is sent. So it gets as small a frame as holds the part to change, and only that
 * part goes back into the photo, with soft edges.
 */
import type { AgentImage } from '@genoffice/agent-core'
import type { ImageCommand, ImageInfo, ImageRect } from '@genoffice/image-engine'
import type { Size } from '../draw/viewport'
import type { Drawn } from '../engine/protocol'
import type { ImageAiHost } from './host'
import { encoded } from './look'

const RATIOS = { '1:1': 1, '3:2': 3 / 2, '2:3': 2 / 3 } as const
export type Ratio = keyof typeof RATIOS

const SENT_SIDE = 1536
/** how far the new pixels fade into the old ones, as a share of the changed part */
const FADE = 0.12

export interface Frame {
  area: ImageRect
  ratio: Ratio
}

/** The smallest frame of a shape the model makes that holds the region and its fading edge. */
export function frameFor(region: ImageRect, picture: Size): Frame {
  const wanted = grown(region, picture)
  const fitting = (Object.keys(RATIOS) as Ratio[])
    .map((ratio) => ({ ratio, ...smallest(wanted, RATIOS[ratio]) }))
    .filter(({ width, height }) => width <= picture.width && height <= picture.height)
    .sort((a, b) => a.width * a.height - b.width * b.height)[0]
  if (!fitting) return wholeFrame(picture)
  const { ratio, width, height } = fitting
  const start = (from: number, length: number, frame: number, limit: number) =>
    Math.round(Math.max(0, Math.min(from + (length - frame) / 2, limit - frame)))
  return {
    ratio,
    area: {
      x: start(wanted.x, wanted.width, width, picture.width),
      y: start(wanted.y, wanted.height, height, picture.height),
      width,
      height,
    },
  }
}

export function wholeFrame(picture: Size): Frame {
  const off = (ratio: Ratio) => Math.abs(Math.log(picture.width / picture.height / RATIOS[ratio]))
  const ratio = (Object.keys(RATIOS) as Ratio[]).sort((a, b) => off(a) - off(b))[0]!
  return { ratio, area: { x: 0, y: 0, width: picture.width, height: picture.height } }
}

function smallest({ width, height }: Size, ratio: number): Size {
  return width / height > ratio
    ? { width, height: Math.ceil(width / ratio) }
    : { width: Math.ceil(height * ratio), height }
}

function grown({ x, y, width, height }: ImageRect, picture: Size): ImageRect {
  const fade = Math.ceil(Math.max(width, height) * FADE)
  const left = Math.max(0, x - fade)
  const top = Math.max(0, y - fade)
  return {
    x: left,
    y: top,
    width: Math.min(picture.width, x + width + fade) - left,
    height: Math.min(picture.height, y + height + fade) - top,
  }
}

/** The framed part of the photo as it is now, without the notes lying on it. */
export async function photoOf(host: ImageAiHost, { area }: Frame): Promise<AgentImage> {
  const { info } = host.view()!
  const hideNotes = info.layers
    .slice(1)
    .map(({ id }): ImageCommand => ({ op: 'updateLayer', layer: id, visible: false }))
  const longest = Math.max(info.width, info.height)
  const shrink = Math.min(1, SENT_SIDE / Math.max(area.width, area.height))
  const commands: ImageCommand[] = [...hideNotes, { op: 'crop', ...area }]
  return encoded(await host.preview(commands, Math.ceil(longest * shrink)))
}

/** What the image model is told besides the request, so that the result can be put back. */
export function instructionFor(prompt: string, region: ImageRect | null, { area }: Frame): string {
  if (!region) return prompt
  const percent = (part: number, whole: number) => Math.round((part / whole) * 100)
  const across = `${percent(region.x - area.x, area.width)}% to ${percent(region.x + region.width - area.x, area.width)}%`
  const down = `${percent(region.y - area.y, area.height)}% to ${percent(region.y + region.height - area.y, area.height)}%`
  return [
    prompt,
    '',
    `Edit the attached picture only in the area from ${across} of its width and ${down} of its height.`,
    'It is a part of a larger photo and will be put back there: keep the framing, the perspective, the light and everything outside that area exactly as they are.',
  ].join('\n')
}

export interface Placement {
  commands: ImageCommand[]
  drawn: Drawn[]
}

/** Puts the new picture where the frame was cut out: only the region of it, or all of it. */
export function placeResult(
  result: ImageBitmap,
  region: ImageRect | null,
  { area }: Frame,
  info: ImageInfo,
): Placement {
  const part = region ? grown(region, info) : area
  const canvas = new OffscreenCanvas(part.width, part.height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  const scale = Math.max(area.width / result.width, area.height / result.height)
  const [width, height] = [result.width * scale, result.height * scale]
  ctx.drawImage(
    result,
    area.x + (area.width - width) / 2 - part.x,
    area.y + (area.height - height) / 2 - part.y,
    width,
    height,
  )
  if (region) fadeEdges(ctx, region, part, info)
  const { data } = ctx.getImageData(0, 0, part.width, part.height)
  const drawn = [{ width: part.width, height: part.height, data }]
  return region
    ? { drawn, commands: [{ op: 'stamp', resource: 0, x: part.x, y: part.y }] }
    : {
        drawn,
        commands: [{ op: 'updateLayer', layer: info.layers[0]!.id, resource: 0, x: 0, y: 0 }],
      }
}

/** Solid over the region, gone at the edge of `part`; the rim of the picture itself stays solid. */
function fadeEdges(
  ctx: OffscreenCanvasRenderingContext2D,
  region: ImageRect,
  part: ImageRect,
  picture: Size,
): void {
  const ramp = (
    gradient: CanvasGradient,
    [from, to]: [number, number],
    [start, length]: [number, number],
    limit: number,
  ) => {
    const solid = 'rgb(0 0 0 / 100%)'
    const gone = 'rgb(0 0 0 / 0%)'
    gradient.addColorStop(0, start === 0 ? solid : gone)
    gradient.addColorStop((from - start) / length, solid)
    gradient.addColorStop((to - start) / length, solid)
    gradient.addColorStop(1, start + length === limit ? solid : gone)
    ctx.globalCompositeOperation = 'destination-in'
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, part.width, part.height)
  }
  ramp(
    ctx.createLinearGradient(0, 0, part.width, 0),
    [region.x, region.x + region.width],
    [part.x, part.width],
    picture.width,
  )
  ramp(
    ctx.createLinearGradient(0, 0, 0, part.height),
    [region.y, region.y + region.height],
    [part.y, part.height],
    picture.height,
  )
}
