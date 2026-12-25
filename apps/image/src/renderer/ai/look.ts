/**
 * What the model sees: a shrunk copy of the picture, without the file's camera data, and the same
 * things in words. It answers in pixels of that copy.
 */
import type { AgentImage } from '@genoffice/agent-core'
import type { ImageInfo } from '@genoffice/image-engine'
import { noteOfLayer } from '../draw/annotation'
import { packed } from '../draw/pack'
import type { Size } from '../draw/viewport'
import type { ImageAiHost } from './host'

/**
 * Providers shrink larger pictures on their own without saying so, and then the model's numbers
 * would no longer be pixels of what was sent. These bounds stay below that.
 */
const LONGEST_SIDE = 1568
const MOST_PIXELS = 1_150_000
const JPEG_QUALITY = 0.85

/** How many picture pixels one pixel of the model's copy stands for, across and down. */
export interface Scale {
  x: number
  y: number
}

export interface Look {
  image: AgentImage
  scale: Scale
}

export function shownSize({ width, height }: Size): Size {
  const shrink = Math.min(
    1,
    LONGEST_SIDE / Math.max(width, height),
    Math.sqrt(MOST_PIXELS / (width * height)),
  )
  return {
    width: Math.max(1, Math.floor(width * shrink)),
    height: Math.max(1, Math.floor(height * shrink)),
  }
}

export function scaleOf(picture: Size, shown: Size): Scale {
  return { x: picture.width / shown.width, y: picture.height / shown.height }
}

export async function takeLook(host: ImageAiHost): Promise<Look> {
  const { info } = host.view()!
  const size = shownSize(info)
  const bitmap = await host.shrunk(size.width, size.height)
  return { image: await encoded(bitmap), scale: scaleOf(info, size) }
}

export async function encoded(bitmap: ImageBitmap): Promise<AgentImage> {
  const { bytes, mime } = await packed(bitmap, JPEG_QUALITY)
  return { base64: base64Of(bytes), mime }
}

function base64Of(bytes: Uint8Array): string {
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += 0x8000) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)))
  }
  return btoa(parts.join(''))
}

/** The picture in words: its size in the model's pixels and the notes lying on it. */
export function describe(info: ImageInfo, scale: Scale, selected: number | null): string {
  const across = (x: number) => Math.round(x / scale.x)
  const down = (y: number) => Math.round(y / scale.y)
  const lines = [
    `size: ${across(info.width)} x ${down(info.height)} (all positions and lengths are in these pixels)`,
    `real size: ${info.width} x ${info.height}`,
  ]
  const notes = info.layers.slice(1).map((layer) => {
    const note = noteOfLayer(layer)
    const place = `at x ${across(layer.x)}, y ${down(layer.y)}, ${across(layer.width)} x ${down(layer.height)}`
    const what = !note
      ? `pixels ${place}; can only be deleted`
      : note.kind === 'text'
        ? `text ${JSON.stringify(note.text)} ${place}, size ${across(note.size)}, color ${note.color}${note.plate ? `, background ${note.plate}` : ''}${note.bold ? ', bold' : ''}`
        : note.kind === 'number'
          ? `number ${note.value}, middle at x ${across(note.at.x)}, y ${down(note.at.y)}, size ${across(note.size)}, color ${note.color}`
          : note.kind === 'arrow'
            ? `arrow from x ${across(note.from.x)}, y ${down(note.from.y)} to x ${across(note.to.x)}, y ${down(note.to.y)}, color ${note.color}`
            : `box ${place}, color ${note.color}`
    return `- note ${layer.id}${layer.id === selected ? ' (selected by the user)' : ''}: ${what}`
  })
  return [...lines, ...(notes.length > 0 ? ['notes on it, lowest first:', ...notes] : [])].join(
    '\n',
  )
}
