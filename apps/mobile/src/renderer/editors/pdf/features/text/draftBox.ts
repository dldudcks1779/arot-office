// Where the text box being typed in stands on its page and how its text looks: the page's own
// input (TextPageLayer.tsx) and the page previews (edit/pageMarks.ts) both draw it from here.
import type { CSSProperties } from 'react'
import {
  pdfRectToCss,
  pdfToView,
  type PageGeom,
} from '../../../../../../../pdf/src/renderer/annotations'
import { unionCover } from '../../../../../../../pdf/src/renderer/text-edit-preview'
import {
  FREETEXT_LINE_HEIGHT,
  FREETEXT_PADDING,
  freeTextFrameOf,
  type FreeTextDraft,
  type FreeTextFrame,
} from './freeTextModel'
import { fontCss, type TextDraft } from './textModel'

export interface DraftPage {
  readonly geom: PageGeom
  readonly scale: number
  /** Page width, CSS px. */
  readonly width: number
}

export interface DraftBoxView {
  readonly box: CSSProperties
  /** Paper over what the draft replaces, when the page still shows it. */
  readonly cover: CSSProperties | null
  /** Lines break at the box's width. */
  readonly wraps: boolean
  /** An annotation text box's frame. */
  readonly frame: FreeTextFrame | null
}

export function draftBoxOf(draft: TextDraft, page: DraftPage): DraftBoxView {
  const { geom, scale } = page
  if (draft.kind === 'freetext') {
    const frame = freeTextFrameOf(draft, geom)
    // a saved box the bitmap still draws is hidden under the input while it is typed in
    const target = draft.target
    const covered = target && target.source.kind === 'saved' && !target.drawnByLayer
    return {
      box: freeTextDraftStyle(draft, frame, page),
      cover: covered ? pdfRectToCss(geom, target.rect, scale) : null,
      wraps: frame.wraps,
      frame,
    }
  }
  if (draft.kind === 'insert') {
    const [vx, vy] = pdfToView(geom, draft.origin[0], draft.origin[1])
    const left = vx * scale
    const lineH = draft.fontSize * 1.2 * scale
    return {
      box: {
        left,
        top: (vy - draft.fontSize) * scale,
        width: Math.max(page.width - left - 2, 40),
        minHeight: lineH,
        fontSize: draft.fontSize * scale * 0.92,
        lineHeight: `${lineH}px`,
        fontFamily: fontCss(draft.font),
        fontWeight: draft.bold ? 700 : 400,
        color: draft.color,
      },
      cover: null,
      wraps: false,
      frame: null,
    }
  }
  const r = pdfRectToCss(geom, draft.rect, scale)
  const size = draft.size ?? draft.fontSize
  const lineH = draft.block
    ? draft.block.lineHeight * (size / draft.fontSize) * scale
    : size * 1.2 * scale
  return {
    // A block editor locks to the block width plus the PC's 8px headroom (App.tsx
    // editorWidth), so its soft wrap shows the block's own lines as it opens and
    // previews the reflow the commit makes
    box: {
      left: r.left,
      top: r.top,
      width: draft.block ? r.width + 8 : Math.max(r.width, page.width - r.left - 2),
      minHeight: Math.max(r.height, lineH),
      fontSize: size * scale * 0.92,
      lineHeight: `${lineH}px`,
      ...(draft.font ? { fontFamily: fontCss(draft.font) } : {}),
      ...(draft.bold ? { fontWeight: 700 } : {}),
      ...(draft.color || draft.seedInk ? { color: draft.color ?? draft.seedInk } : {}),
      ...(draft.block && draft.block.align !== 'left' ? { textAlign: draft.block.align } : {}),
    },
    cover: pdfRectToCss(geom, unionCover(draft.rect, draft.cover), scale),
    wraps: draft.block !== undefined,
    frame: null,
  }
}

/** Where the box being typed in sits and how its text looks: the save's padding and lines. */
function freeTextDraftStyle(
  d: FreeTextDraft,
  frame: FreeTextFrame,
  { geom, scale }: DraftPage,
): CSSProperties {
  const k = scale * (geom.userUnit ?? 1)
  return {
    left: frame.x * scale,
    top: frame.y * scale,
    width: frame.widthPt * k,
    minHeight: frame.h * scale,
    boxSizing: 'border-box',
    padding: FREETEXT_PADDING * k,
    fontSize: d.fontSize * k,
    lineHeight: `${d.fontSize * FREETEXT_LINE_HEIGHT * k}px`,
    fontFamily: fontCss(d.font),
    fontWeight: d.bold ? 700 : 400,
    color: d.color,
  }
}

/** The pending record the draft stands for: it is not drawn beside it. */
export const draftOwner = (draft: TextDraft): string | undefined =>
  draft.kind === 'insert'
    ? draft.insertId
    : draft.kind === 'edit'
      ? draft.editId
      : draft.target?.key
