/** The places to cover in a photo: found by the engine or drawn by hand, and how they are covered. */
import type { Face, ImageCommand } from '@genoffice/image-engine'
import type { Box, Point } from '../draw/annotation'
import type { Size } from '../draw/viewport'
import type { Drawn } from '../engine/protocol'
import { drawSticker, STICKERS, type Sticker } from './stickers'

export interface FaceMark {
  id: number
  /** what gets covered, in whole picture pixels */
  box: Box
  /** false: it may well be something else, so the user should look */
  sure: boolean
  covered: boolean
}

export type Cover =
  { kind: 'mosaic' } | { kind: 'blur' } | { kind: 'sticker'; sticker: StickerPick }
/** `mixed` gives each face another one */
export type StickerPick = Sticker | 'mixed'

/** Under this score about every second find was a button, a medal or a hand. */
const SURE = 0.7
/** Blocks along the longer side. At ten a face is still the person it was; at six it is not. */
const BLOCKS = 6

export function wholeBox(box: Box, picture: Size): Box {
  const x = Math.max(0, Math.floor(box.x))
  const y = Math.max(0, Math.floor(box.y))
  return {
    x,
    y,
    width: Math.min(picture.width, Math.ceil(box.x + box.width)) - x,
    height: Math.min(picture.height, Math.ceil(box.y + box.height)) - y,
  }
}

/** A find reaches from brow to chin; hair, ears and jaw give a person away too. */
export function marksOf(faces: readonly Face[], picture: Size): FaceMark[] {
  return faces
    .map(({ x, y, width, height, score }) => ({
      sure: score >= SURE,
      box: wholeBox(
        {
          x: x - width * 0.18,
          y: y - height * 0.22,
          width: width * 1.36,
          height: height * 1.34,
        },
        picture,
      ),
    }))
    .filter(({ box }) => box.width > 0 && box.height > 0)
    .sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)
    .map((mark, i) => ({ ...mark, id: i + 1, covered: true }))
}

export function withMark(marks: readonly FaceMark[], box: Box, picture: Size): FaceMark[] {
  const id = Math.max(0, ...marks.map((mark) => mark.id)) + 1
  return [...marks, { id, box: wholeBox(box, picture), sure: true, covered: true }]
}

export function toggled(marks: readonly FaceMark[], id: number): FaceMark[] {
  return marks.map((mark) => (mark.id === id ? { ...mark, covered: !mark.covered } : mark))
}

export function allCovered(marks: readonly FaceMark[], covered: boolean): FaceMark[] {
  return marks.map((mark) => ({ ...mark, covered }))
}

/** The smallest mark under the point: a child in front of an adult is the one that is meant. */
export function markAt(marks: readonly FaceMark[], { x, y }: Point): FaceMark | undefined {
  return marks
    .filter(
      ({ box }) => x >= box.x && y >= box.y && x < box.x + box.width && y < box.y + box.height,
    )
    .sort((a, b) => a.box.width * a.box.height - b.box.width * b.box.height)[0]
}

/** Coarse enough that nobody can be made out, also in a face that fills the photo. */
export function blockOf({ width, height }: Box): number {
  return Math.max(2, Math.ceil(Math.max(width, height) / BLOCKS))
}

export function stickerOf(pick: StickerPick, mark: FaceMark): Sticker {
  return pick === 'mixed' ? STICKERS[mark.id % STICKERS.length] : pick
}

/** The square a sticker is drawn in. Its disc, 3/4 of the square, covers the whole mark but the corners. */
export function stickerBox({ x, y, width, height }: Box): Box {
  const side = Math.ceil((Math.max(width, height) * 1.12) / 0.75)
  return {
    x: Math.round(x + width / 2 - side / 2),
    y: Math.round(y + height / 2 - side / 2),
    width: side,
    height: side,
  }
}

function stickerPixels(sticker: Sticker, side: number): Drawn {
  const ctx = new OffscreenCanvas(side, side).getContext('2d')!
  drawSticker(ctx, sticker, { x: 0, y: 0, width: side, height: side })
  return { width: side, height: side, data: ctx.getImageData(0, 0, side, side).data }
}

/** One undo step that covers the marks for good: nothing of the faces is left in the pixels. */
export function coverEdit(
  marks: readonly FaceMark[],
  cover: Cover,
): { commands: ImageCommand[]; drawn: Drawn[] } {
  const commands: ImageCommand[] = []
  const drawn: Drawn[] = []
  for (const mark of marks) {
    if (!mark.covered) continue
    const blockSize = blockOf(mark.box)
    if (cover.kind === 'sticker') {
      const { x, y, width } = stickerBox(mark.box)
      commands.push({ op: 'stamp', resource: drawn.length, x, y })
      drawn.push(stickerPixels(stickerOf(cover.sticker, mark), width))
      continue
    }
    commands.push({ op: 'mosaic', blockSize, region: mark.box })
    // blur alone can be undone by arithmetic, so it only softens what the blocks have left
    if (cover.kind === 'blur') {
      commands.push({ op: 'blur', radius: Math.min(500, blockSize * 0.8), region: mark.box })
    }
  }
  return { commands, drawn }
}
