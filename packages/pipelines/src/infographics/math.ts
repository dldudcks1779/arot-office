/**
 * Shares and achievement rates, computed from confirmed values rather than
 * taken from the model, with the rounded figure kept apart from the exact
 * one. Any output (an HTML figure, a PPTX shape) uses the same numbers.
 */

/**
 * Decimal places of a number as JavaScript writes it, at most 20; a number
 * written with an exponent (1e-7) counts the places it stands for.
 */
export function decimalsOf(value: number): number {
  const written = String(Math.abs(value))
  const [mantissa = '', exponent] = written.split('e')
  const fraction = mantissa.split('.')[1]?.length ?? 0
  const shift = exponent ? -Number(exponent) : 0
  return Math.max(0, Math.min(20, fraction + shift))
}

export interface SharePart {
  value: number
  /** Exact fraction of the total, 0 to 1. */
  ratio: number
  /** Exact percent of the total. */
  percent: number
  /** `percent` rounded half away from zero; the parts are not forced to add up to 100. */
  roundedPercent: number
}

export interface ShareBreakdown {
  total: number
  parts: SharePart[]
  /** Sum of the rounded percents, which may differ from 100. */
  roundedTotal: number
}

export interface TargetProgress {
  target: number
  actual: number
  /** Exact actual / target. */
  ratio: number
  percent: number
  roundedPercent: number
  exceeded: boolean
  /** The part above the target, 0 when not exceeded. */
  excess: number
  /** The part still missing, 0 when reached. */
  shortfall: number
}

function validDecimals(decimals: number): boolean {
  return Number.isInteger(decimals) && decimals >= 0 && decimals <= 10
}

/**
 * Rounds half away from zero. The tiny nudge makes decimal halves that binary
 * floats store just below (1.005) round up as written.
 */
export function roundHalfAway(value: number, decimals: number): number {
  const factor = 10 ** decimals
  const magnitude = Math.round(Math.abs(value) * factor * (1 + Number.EPSILON)) / factor
  const rounded = value < 0 ? -magnitude : magnitude
  return rounded === 0 ? 0 : rounded
}

/** Shares of a whole; null unless every part is finite and non-negative and the total is positive. */
export function sharesOfTotal(values: readonly number[], decimals = 1): ShareBreakdown | null {
  if (!validDecimals(decimals) || values.length === 0) return null
  if (values.some((value) => !Number.isFinite(value) || value < 0)) return null
  const total = values.reduce((sum, value) => sum + value, 0)
  if (!(total > 0) || !Number.isFinite(total)) return null
  const parts = values.map((value) => {
    const ratio = value / total
    const percent = ratio * 100
    return { value, ratio, percent, roundedPercent: roundHalfAway(percent, decimals) }
  })
  const roundedTotal = roundHalfAway(
    parts.reduce((sum, part) => sum + part.roundedPercent, 0),
    decimals,
  )
  return { total, parts, roundedTotal }
}

/** Progress toward a target; null unless the target is positive and the actual non-negative. */
export function progressToTarget(
  target: number,
  actual: number,
  decimals = 1,
): TargetProgress | null {
  if (!validDecimals(decimals)) return null
  if (!Number.isFinite(target) || !Number.isFinite(actual) || !(target > 0) || actual < 0)
    return null
  const ratio = actual / target
  const percent = ratio * 100
  return {
    target,
    actual,
    ratio,
    percent,
    roundedPercent: roundHalfAway(percent, decimals),
    exceeded: actual > target,
    excess: Math.max(0, actual - target),
    shortfall: Math.max(0, target - actual),
  }
}
