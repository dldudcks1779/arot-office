/** Calibrated measurement state and the label the file's Line annotation carries. */

export interface MeasureScale {
  /** how many PDF points one real-world unit spans */
  unitsPerPt: number
  unit: string
}

/** `235 pt` at 100 pt/m → `2.35 m`, always two decimals like measuring tools do */
export function formatLength(pts: number, scale: MeasureScale): string {
  const value = pts / scale.unitsPerPt
  return `${value.toFixed(2)} ${scale.unit}`
}

/**
 * The scale a line `pts` long was labelled with: the file keeps only the label. It is as exact
 * as the label's decimals. Null when the label is no number and unit, or shows 0.
 */
export function scaleOfLabel(label: string, pts: number): MeasureScale | null {
  const m = /^(\d+(?:\.\d+)?) (\S.*)$/.exec(label)
  const value = Number(m?.[1])
  if (!m || !(value > 0) || !(pts > 0)) return null
  return { unitsPerPt: pts / value, unit: m[2]! }
}

/** Validate a calibration entry: `value` is the real-world length the user
 *  says the drawn reference line (`drawnPts` PDF points) spans, so the line
 *  itself is the ruler — points per unit is its length over that entry. */
export function parseCalibration(
  value: string,
  unit: string,
  drawnPts: number,
): MeasureScale | null {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0 || unit.trim() === '' || unit.length > 12) return null
  if (!Number.isFinite(drawnPts) || drawnPts <= 0) return null
  return { unitsPerPt: drawnPts / parsed, unit: unit.trim() }
}
