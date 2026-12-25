/** Which picture files the editor opens, and which of them it can write. */
import type { ImageFormat, SaveFormat } from '@genoffice/image-engine'

const FORMAT_OF_EXT: Readonly<Record<string, ImageFormat>> = {
  png: 'png',
  jpg: 'jpeg',
  jpeg: 'jpeg',
  jfif: 'jpeg',
  webp: 'webp',
  gif: 'gif',
  bmp: 'bmp',
}

export const IMAGE_EXTS: readonly string[] = Object.keys(FORMAT_OF_EXT)

export const SAVE_EXT: Readonly<Record<SaveFormat, string>> = {
  png: 'png',
  jpeg: 'jpg',
  webp: 'webp',
}

/** Pictures that belong to the diagram and whiteboard editors carry a double extension. */
const OTHER_EDITOR_RE = /\.(drawio|excalidraw)\.png$/i

export function formatOfPath(path: string): ImageFormat | null {
  if (OTHER_EDITOR_RE.test(path)) return null
  const ext = /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase()
  return (ext && FORMAT_OF_EXT[ext]) || null
}

export function saveFormatOfPath(path: string): SaveFormat | null {
  const format = formatOfPath(path)
  return format === 'png' || format === 'jpeg' || format === 'webp' ? format : null
}

/** What the bytes are, whatever the file is called. */
export function sniffFormat(bytes: Uint8Array): ImageFormat | null {
  const ascii = (from: number, text: string) =>
    [...text].every((c, i) => bytes[from + i] === c.charCodeAt(0))
  if (bytes[0] === 0x89 && ascii(1, 'PNG')) return 'png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg'
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'webp'
  if (ascii(0, 'GIF8')) return 'gif'
  if (ascii(0, 'BM')) return 'bmp'
  return null
}

export function baseNameOf(path: string): string {
  return (path.split(/[\\/]/).pop() ?? '').replace(/\.[^.]+$/, '')
}

/** The path with an extension that says `format`. */
export function withFormatExt(path: string, format: SaveFormat): string {
  return saveFormatOfPath(path) === format ? path : `${path}.${SAVE_EXT[format]}`
}
