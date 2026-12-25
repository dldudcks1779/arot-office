/** Giving many photos another size, format or weight. */
import type { SaveFormat } from '@genoffice/image-engine'
import type { Size } from '../draw/viewport'
import type { SaveChoice } from '../engine/protocol'
import { ownFormat, type Photo, type PhotoWork } from './photo-list'

export type NewSize =
  { kind: 'keep' } | { kind: 'longest'; pixels: number } | { kind: 'percent'; percent: number }

export interface Conversion extends Omit<SaveChoice, 'format'> {
  size: NewSize
  format: SaveFormat | 'own'
}

/** A photo that is already small enough is not blown up to the length asked for. */
export function sizeAfter({ width, height }: Size, size: NewSize): Size {
  const scale =
    size.kind === 'longest'
      ? Math.min(1, size.pixels / Math.max(width, height))
      : size.kind === 'percent'
        ? size.percent / 100
        : 1
  const side = (v: number) => Math.max(1, Math.round(v * scale))
  return { width: side(width), height: side(height) }
}

/** What to do with one photo; null when it stays as it is. */
export function conversionOf(
  photo: Photo,
  { size, format, ...rest }: Conversion,
): PhotoWork | null {
  const target = format === 'own' ? ownFormat(photo.source!) : format
  const { width, height } = sizeAfter(photo, size)
  const sameSize = width === photo.width && height === photo.height
  const sameFormat = target === photo.source!.format
  if (sameSize && sameFormat && rest.keepMetadata && rest.maxBytes === null) return null
  return {
    commands: sameSize ? [] : [{ op: 'resize', width, height }],
    drawn: [],
    choice: { ...rest, format: target },
  }
}
