// The unsaved work of a page painted small, for the page previews (view/thumbs): the same records
// the feature layers draw over the page, in the same order, on one canvas. Each layer keeps the
// look of its page; this file repeats it without handles, targets and drags:
//   form fields and check marks (features/form), text highlights and memo pins (features/annot),
//   handwriting, shapes and moved saved annotations (features/ink/layer), signatures
//   (features/sign), text and text boxes (features/text), links (features/link) and redaction
//   marks (features/redact).
// Not painted: styles inside one line of changed page text, which nobody can tell apart at this
// size.
import type { CSSProperties } from 'react'
import { pdfRectToCss, quadToRect } from '../../../../../../pdf/src/renderer/annotations'
import { cssRgb, type LocalDrawing } from '../../../../../../pdf/src/renderer/DrawLayer'
import {
  textEditPreviewParts,
  textInsertPreviewStyle,
} from '../../../../../../pdf/src/renderer/text-edit-preview'
import { wrapText } from '../../../../../../pdf/src/renderer/text-wrap'
import type {
  SavedEditableAnnot,
  SavedFreeTextRead,
} from '../../../../../../pdf/src/shared/saved-annots'
import { noteRect } from '../features/annot/noteOps'
import {
  choiceLabel,
  pendingFormMarks,
  widgetState,
  type FormWidget,
} from '../features/form/formModel'
import {
  pageInkStrokes,
  paintInkItem,
  pendingInkItems,
  type InkStrokeItem,
} from '../features/ink/layer'
import { draftBoxOf, draftOwner } from '../features/text/draftBox'
import {
  FREETEXT_LINE_HEIGHT,
  FREETEXT_PADDING,
  freeTextBoxesOn,
  freeTextLines,
  freeTextMeasure,
  freeTextViewBox,
  unitRgbToHex,
} from '../features/text/freeTextModel'
import { fontCss, isTextFontId, type TextDraft } from '../features/text/textModel'
import type { PdfPageMarks, PdfThumbPage } from '../view/thumbs/pageMarks'
import type { EditSnapshot, RedactionInput } from './types'

export interface PageMarksInput {
  readonly edits: EditSnapshot
  /** The page's saved annotations as read; undefined while they are not. */
  readonly saved: (pageIndex: number) => readonly SavedEditableAnnot[] | undefined
  /** Form fields the page bitmaps leave to the form layer, by page. */
  readonly widgets?: ReadonlyMap<number, readonly FormWidget[]>
  readonly redactions?: readonly RedactionInput[]
  /** The text box being typed in. */
  readonly draft?: TextDraft
}

type Rect = readonly [number, number, number, number]
type Box = ReturnType<typeof pdfRectToCss>
type Ctx = CanvasRenderingContext2D

/** Thinnest line of the page chrome (borders) in a preview, CSS px. */
const MARK_LINE_PX = 1
const FALLBACK_FONT = 'sans-serif'

export function createPageMarks(input: PageMarksInput): PdfPageMarks {
  const drawnByDraft = input.draft && draftOwner(input.draft)
  let byPage: Map<number, unknown[]> | null = null
  const none: readonly unknown[] = []

  /** Every record of every page once, in painting order; made when the first page asks. */
  const collect = (): Map<number, unknown[]> => {
    const pages = new Map<number, unknown[]>()
    const add = (pageIndex: number, ...records: unknown[]) => {
      const list = pages.get(pageIndex)
      if (list) list.push(...records)
      else pages.set(pageIndex, [...records])
    }
    const { edits, widgets, redactions } = input
    for (const [pageIndex, fields] of widgets ?? []) {
      for (const field of fields) add(pageIndex, field, edits.formEdits.get(field.fieldName))
    }
    for (const mark of edits.imageEdits) add(mark.input.pageIndex, mark)
    for (const markup of edits.markups) add(markup.pageIndex, markup)
    // a moved annotation is painted from what the file says of it
    for (const move of edits.annotMoves ?? []) {
      add(move.annot.pageIndex, move, input.saved(move.annot.pageIndex))
    }
    for (const drawing of edits.drawings) add(drawing.input.pageIndex, drawing)
    for (const edit of edits.textEdits) add(edit.input.pageIndex, edit)
    for (const insert of edits.textInserts) add(insert.input.pageIndex, insert)
    if (input.draft) add(input.draft.pageIndex, input.draft)
    for (const mark of redactions ?? []) add(mark.pageIndex, mark)
    return pages
  }

  return {
    on: (pageIndex) => (byPage ??= collect()).get(pageIndex) ?? none,
    paintAdded(ctx, page, added) {
      const { drawings, annotMoves } = input.edits
      const here = drawings.filter((d) => d.input.pageIndex === page.pageIndex)
      // shapes, signatures, memos and moved annotations lie over the pens or among them
      if (here.some((d) => d.input.kind !== 'ink')) return false
      if ((annotMoves ?? []).some((m) => m.annot.pageIndex === page.pageIndex)) return false
      const pens = new Set<unknown>(
        here.filter(({ input: d }) => d.kind === 'ink' && d.tool !== 'highlighter'),
      )
      if (!added.every((record) => pens.has(record))) return false
      for (const d of added as readonly LocalDrawing[])
        for (const item of pendingInkItems(d)) paintInkItem(ctx, page, item)
      return true
    },
    paint(ctx, page, again) {
      const { edits, widgets, redactions } = input
      const { pageIndex, geom, scale } = page
      const here = <T extends { readonly input: { readonly pageIndex: number } }>(
        list: readonly T[],
      ) => list.filter((record) => record.input.pageIndex === pageIndex)
      const boxOf = (rect: Rect): Box => pdfRectToCss(geom, rect, scale)
      const picture = (base64: string, rect: Rect) => {
        const image = pictureOf(base64, again)
        const box = boxOf(rect)
        if (image) ctx.drawImage(image, box.left, box.top, box.width, box.height)
      }

      for (const field of widgets?.get(pageIndex) ?? []) {
        paintField(ctx, field, boxOf(field.rect), edits)
      }
      for (const mark of pendingFormMarks(here(edits.imageEdits))) picture(mark.image, mark.rect)
      for (const markup of edits.markups) {
        if (markup.pageIndex !== pageIndex) continue
        for (const quad of markup.quads) {
          paintMarkup(ctx, markup.type, markup.color, boxOf(quadToRect(quad)))
        }
      }

      const drawings = here(edits.drawings)
      const moved = (edits.annotMoves ?? []).some((m) => m.annot.pageIndex === pageIndex)
      const saved = moved ? input.saved(pageIndex) : undefined
      paintStrokes(
        ctx,
        page,
        pageInkStrokes({
          pageIndex,
          drawings,
          saved,
          annotDeletes: edits.annotDeletes,
          annotMoves: edits.annotMoves,
        }),
      )
      for (const { input: d } of drawings) {
        if (d.kind === 'image') picture(d.image, d.rect)
        // a reply sits in the memo it answers
        else if (d.kind === 'note' && !d.replyToSaved && d.replyToLocalId === undefined) {
          const box = boxOf(noteRect(d.at))
          ctx.fillStyle = cssRgb(d.color)
          ctx.fillRect(box.left, box.top, box.width, box.height)
        }
      }

      for (const edit of here(edits.textEdits)) {
        if (edit.scanLayer || edit.id === drawnByDraft) continue
        const { style, coverStyle } = textEditPreviewParts(edit, geom, scale)
        for (const cover of [coverStyle, style]) {
          if (!cover) continue
          ctx.fillStyle = edit.paper ?? 'white'
          ctx.fillRect(px(cover.left), px(cover.top), px(cover.width), px(cover.height))
        }
        const lines = edit.input.newText.split('\n')
        const font = fontCss(edit.input.newFont)
        paintText(ctx, lines, font ? { ...style, fontFamily: font } : style, {
          middle: lines.length === 1,
        })
      }
      for (const insert of here(edits.textInserts)) {
        if (insert.input.invisible || insert.id === drawnByDraft) continue
        const style = textInsertPreviewStyle(insert, geom, scale)
        paintText(ctx, insert.input.text.split('\n'), {
          ...style,
          fontFamily: fontCss(insert.input.font) ?? style.fontFamily,
          width: 0,
        })
      }
      const savedBoxes = (saved ?? []).filter((a): a is SavedFreeTextRead => a.type === 'freetext')
      for (const item of freeTextBoxesOn(pageIndex, { ...edits, drawings }, savedBoxes)) {
        // a saved box nobody moved is in the bitmap
        if (item.source.kind === 'saved' && !item.drawnByLayer) continue
        if (item.key === drawnByDraft) continue
        const box = freeTextViewBox(item.rect, geom)
        const k = scale * (geom.userUnit ?? 1)
        const { font, bold, fontSize, color } = item.style
        const face = isTextFontId(font) ? font : 'arial'
        const pad = FREETEXT_PADDING * k
        paintText(
          ctx,
          freeTextLines(item.text, box.widthPt, freeTextMeasure(face, bold, fontSize)),
          {
            left: box.x * scale + pad,
            top: box.y * scale + pad,
            fontSize: fontSize * k,
            lineHeight: `${fontSize * FREETEXT_LINE_HEIGHT * k}px`,
            fontFamily: fontCss(face),
            fontWeight: bold ? 700 : 400,
            color: unitRgbToHex(color),
          },
        )
      }

      if (input.draft?.pageIndex === pageIndex) paintDraft(ctx, input.draft, page)

      for (const { input: d } of drawings) {
        if (d.kind !== 'link') continue
        const box = boxOf(d.rect)
        ctx.strokeStyle = token('--m-accent')
        ctx.lineWidth = MARK_LINE_PX
        ctx.setLineDash([2, 2])
        ctx.strokeRect(box.left, box.top, box.width, box.height)
        ctx.setLineDash([])
      }
      for (const mark of redactions ?? []) {
        if (mark.pageIndex !== pageIndex) continue
        const box = boxOf(mark.rect)
        const danger = token('--danger')
        ctx.save()
        ctx.globalAlpha = 0.3
        ctx.fillStyle = danger
        ctx.fillRect(box.left, box.top, box.width, box.height)
        ctx.restore()
        ctx.strokeStyle = danger
        ctx.lineWidth = MARK_LINE_PX
        ctx.strokeRect(box.left, box.top, box.width, box.height)
      }
    },
  }
}

const px = (value: CSSProperties['left']): number =>
  typeof value === 'number' ? value : parseFloat(value ?? '') || 0

/** A theme color for a canvas, which cannot read CSS variables itself. */
const token = (name: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || 'currentcolor'

/** The text box being typed in, laid out as its input is on the page at 100%. */
function paintDraft(ctx: Ctx, draft: TextDraft, { geom, scale, width }: PdfThumbPage) {
  const { box, cover, wraps, frame } = draftBoxOf(draft, { geom, scale: 1, width: width / scale })
  ctx.save()
  ctx.scale(scale, scale)
  if (cover) {
    ctx.fillStyle = 'white'
    ctx.fillRect(px(cover.left), px(cover.top), px(cover.width), px(cover.height))
  }
  const size = px(box.fontSize)
  const family = box.fontFamily ?? FALLBACK_FONT
  const lines =
    draft.kind === 'freetext'
      ? freeTextLines(
          draft.value,
          frame!.widthPt,
          freeTextMeasure(draft.font, draft.bold, draft.fontSize),
        )
      : draft.value
          .split('\n')
          .flatMap((line) =>
            wraps ? wrapText(line, px(box.width), size, family, draft.bold ? 'bold' : '') : [line],
          )
  const pad = px(box.padding as CSSProperties['left'])
  paintText(ctx, lines, { ...box, left: px(box.left) + pad, top: px(box.top) + pad })
  ctx.restore()
}

/** Highlighters lie under the pens, as on the page (InkPageCanvas.tsx); the bitmap has the rest. */
function paintStrokes(ctx: Ctx, page: PdfThumbPage, items: readonly InkStrokeItem[]) {
  const shown = items.filter((item) => item.painter !== 'page')
  const order = [
    shown.filter((item) => item.tool === 'highlighter'),
    shown.filter((item) => item.tool !== 'highlighter' && item.painter === 'canvas'),
    shown.filter((item) => item.painter === 'svg'),
  ].flat()
  for (const item of order) {
    // a measuring line's text keeps a readable size, which would cover a preview
    paintInkItem(ctx, page, item.label === undefined ? item : { ...item, label: undefined })
  }
}

function paintMarkup(ctx: Ctx, type: string, color: Parameters<typeof cssRgb>[0], box: Box) {
  ctx.save()
  if (type === 'highlight') {
    ctx.globalCompositeOperation = 'multiply'
    ctx.globalAlpha = 0.4
    ctx.fillStyle = cssRgb(color)
    ctx.fillRect(box.left, box.top, box.width, box.height)
  } else {
    const y = box.top + box.height * (type === 'strikeout' ? 0.5 : 1)
    ctx.beginPath()
    ctx.moveTo(box.left, y)
    ctx.lineTo(box.left + box.width, y)
    ctx.strokeStyle = cssRgb(color)
    ctx.lineWidth = MARK_LINE_PX
    ctx.stroke()
  }
  ctx.restore()
}

function paintField(ctx: Ctx, field: FormWidget, box: Box, edits: EditSnapshot) {
  const { value, checked } = widgetState(field, edits.formEdits)
  // the field's ink on white paper, as the form layer has it (form.css)
  const ink = 'black'
  if (field.kind === 'signature') return
  if (field.kind === 'checkbox' || field.kind === 'radio') {
    if (!checked) return
    const middle = [box.left + box.width / 2, box.top + box.height / 2] as const
    ctx.beginPath()
    if (field.kind === 'radio') {
      ctx.arc(...middle, Math.min(box.width, box.height) / 4, 0, Math.PI * 2)
      ctx.fillStyle = ink
      ctx.fill()
      return
    }
    ctx.moveTo(box.left + box.width * 0.2, middle[1])
    ctx.lineTo(box.left + box.width * 0.42, box.top + box.height * 0.75)
    ctx.lineTo(box.left + box.width * 0.82, box.top + box.height * 0.25)
    ctx.strokeStyle = ink
    ctx.lineWidth = MARK_LINE_PX
    ctx.stroke()
    return
  }
  if (!value) return
  const text =
    field.kind === 'choice'
      ? choiceLabel(field, value)
      : field.password
        ? '•'.repeat(value.length)
        : value
  const lines = field.multiLine ? text.split('\n') : [text]
  const fontSize = field.multiLine ? box.height / Math.max(lines.length, 4) : box.height * 0.6
  ctx.save()
  ctx.beginPath()
  ctx.rect(box.left, box.top, box.width, box.height)
  ctx.clip()
  paintText(
    ctx,
    lines,
    {
      left: box.left,
      top: box.top,
      width: box.width,
      height: box.height,
      fontSize,
      color: ink,
      textAlign: field.textAlignment,
    },
    { middle: !field.multiLine },
  )
  ctx.restore()
}

/**
 * Lines of text placed by the page layers' own styles: `left`, `top`, `width`, `fontSize`,
 * `lineHeight`, the face, the color and `textAlign`. `middle`: one line in the middle of `height`.
 */
function paintText(
  ctx: Ctx,
  lines: readonly string[],
  style: CSSProperties,
  { middle = false } = {},
) {
  const size = px(style.fontSize)
  if (!(size > 0)) return
  const lineHeight =
    typeof style.lineHeight === 'number'
      ? style.lineHeight * size
      : px(style.lineHeight) || size * FREETEXT_LINE_HEIGHT
  const align =
    style.textAlign === 'center' || style.textAlign === 'right' ? style.textAlign : 'left'
  const width = px(style.width)
  const x = px(style.left) + (align === 'center' ? width / 2 : align === 'right' ? width : 0)
  ctx.font = [
    style.fontStyle === 'italic' ? 'italic' : '',
    style.fontWeight ?? '',
    `${size}px`,
    style.fontFamily ?? FALLBACK_FONT,
  ]
    .filter((part) => part !== '')
    .join(' ')
  ctx.textAlign = align
  ctx.textBaseline = 'middle'
  ctx.fillStyle = style.color ?? 'black'
  const top = px(style.top)
  lines.forEach((line, i) => {
    const y = middle ? top + px(style.height) / 2 : top + (i + 0.5) * lineHeight
    if (line !== '') ctx.fillText(line, x, y)
  })
}

// ── pictures ────────────────────────────────────────────────────────────────

/** Decoded pictures (signatures, check marks) of the last pages drawn, oldest first. */
const PICTURES_KEPT = 12
const pictures = new Map<string, HTMLImageElement>()

/** The picture when it is decoded; else it is on its way and `ready` is called once. */
function pictureOf(base64: string, ready: () => void): HTMLImageElement | null {
  let image = pictures.get(base64)
  if (image) pictures.delete(base64)
  else {
    image = new Image()
    image.src = `data:image/png;base64,${base64}`
    if (pictures.size >= PICTURES_KEPT) pictures.delete(pictures.keys().next().value!)
  }
  pictures.set(base64, image)
  if (image.complete && image.naturalWidth > 0) return image
  image.addEventListener('load', ready, { once: true })
  return null
}
