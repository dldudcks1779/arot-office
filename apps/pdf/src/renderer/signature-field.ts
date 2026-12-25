import type { DrawingInput } from '../shared/ipc'
import type { SignatureData } from './SignatureDialog'
import type { FormWidget } from './form-catalog'
import { geomDispSize, viewToPdf, type PageGeom } from '../shared/page-geom'

/** Fit an existing visual-signature payload into an AcroForm /Sig widget rectangle. */
export function signatureDrawingForField(
  sig: SignatureData,
  target: FormWidget,
  color: [number, number, number],
): DrawingInput {
  const [x1, y1, x2, y2] = target.rect
  const fieldW = Math.abs(x2 - x1)
  const fieldH = Math.abs(y2 - y1)
  const inset = Math.min(fieldW, fieldH) * 0.08
  const availW = Math.max(1, fieldW - inset * 2)
  const availH = Math.max(1, fieldH - inset * 2)
  const k = Math.min(availW / Math.max(sig.width, 1), availH / Math.max(sig.height, 1))
  const width = sig.width * k
  const height = sig.height * k
  const left = Math.min(x1, x2) + (fieldW - width) / 2
  const bottom = Math.min(y1, y2) + (fieldH - height) / 2

  if (sig.kind === 'image') {
    return {
      kind: 'image',
      pageIndex: target.pageIndex,
      image: sig.image,
      rect: [left, bottom, left + width, bottom + height],
      formFieldName: target.fieldName,
    }
  }

  const top = bottom + height
  return {
    kind: 'ink',
    pageIndex: target.pageIndex,
    color,
    width: 1.6,
    formFieldName: target.fieldName,
    paths: sig.paths.map((path) => {
      const out: number[] = []
      // walk whole pairs only: a trailing odd or non-finite value would emit NaN
      for (let index = 0; index + 1 < path.length; index += 2) {
        const x = path[index]!
        const y = path[index + 1]!
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue
        out.push(left + x * k, top - y * k)
      }
      return out
    }),
  }
}

/**
 * A visual signature placed off the signature fields, centered on a click (view coords, scale 1)
 * and `k` times its own size. Points map view→PDF one by one so it stays upright on rotated
 * pages. A hand signature saved as ink carries the signature mark (spec S13), so the eraser and
 * the lasso leave it alone.
 */
export function signatureDrawingAt(
  sig: SignatureData,
  at: { pageIndex: number; vx: number; vy: number; k: number },
  geom: PageGeom,
  color: [number, number, number],
): DrawingInput {
  const { pageIndex, k } = at
  const disp = geomDispSize(geom)
  const targetW = sig.width * k
  const targetH = sig.height * k
  const left = Math.min(Math.max(at.vx - targetW / 2, 0), Math.max(disp.width - targetW, 0))
  const top = Math.min(Math.max(at.vy - targetH / 2, 0), Math.max(disp.height - targetH, 0))
  if (sig.kind === 'image') {
    const [ax, ay] = viewToPdf(geom, left, top)
    const [bx, by] = viewToPdf(geom, left + targetW, top + targetH)
    return {
      kind: 'image',
      pageIndex,
      image: sig.image,
      rect: [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)],
    }
  }
  return {
    kind: 'ink',
    pageIndex,
    color,
    width: 1.6,
    paths: sig.paths.map((p) => {
      const out: number[] = []
      // walk whole pairs only: a trailing odd or non-finite value would emit NaN
      for (let i = 0; i + 1 < p.length; i += 2) {
        const x = p[i]!
        const y = p[i + 1]!
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue
        out.push(...viewToPdf(geom, left + x * k, top + y * k))
      }
      return out
    }),
    signature: true,
  }
}
