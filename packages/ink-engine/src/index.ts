/**
 * Handwriting calculations for the PDF editors, in a renderer or a worker. Only standard Web APIs.
 *
 * Call `initInkEngine()` once before anything else; it is safe to call again. Tests in Node
 * load the engine with `ensureInkEngineSync()` from `@genoffice/ink-engine/node` instead.
 * Point lists are flat arrays: `[x, y, t, pressure, …]` for samples, `[x, y, pressure, …]`
 * for outlines, `[x, y, …]` for shapes and loops, `[x, y, radius, …]` for eraser trails.
 */
import init, {
  initSync,
  WasmSmoother,
  wasm_erase_parts,
  wasm_hit_targets,
  wasm_lasso_select,
  wasm_plan_groups,
  wasm_recognize_shape,
  wasm_simplify_indices,
  wasm_simplify_stroke,
  wasm_smooth_stroke,
  wasm_straight_line,
  wasm_stroke_outline,
} from '../pkg/ink_engine.js'
import type { InitInput, SyncInitInput } from '../pkg/ink_engine.js'
import {
  DEFAULT_GROUP_OPTIONS,
  DEFAULT_LASSO_RATIO,
  InkEngineError,
  type GroupOptions,
  type GroupStroke,
  type InkPath,
  type InkTarget,
  type InkTool,
  type RecognizedShape,
  type ShapeOptions,
  type SmoothingStrength,
  type StrokeOutline,
} from './types'

export * from './types'
export type { InitInput, SyncInitInput }

type Points = ArrayLike<number>

let ready = false
let loading: Promise<void> | null = null

/** Loads the engine. Without an argument the bundler serves `pkg/ink_engine_bg.wasm`. */
export function initInkEngine(moduleOrPath?: InitInput | Promise<InitInput>): Promise<void> {
  if (ready) return Promise.resolve()
  loading ??= (moduleOrPath === undefined ? init() : init({ module_or_path: moduleOrPath })).then(
    () => {
      ready = true
    },
    (error: unknown) => {
      loading = null
      throw error
    },
  )
  return loading
}

/** Loads the engine from WASM bytes or a compiled module. Does nothing once loaded. */
export function initInkEngineSync(module: SyncInitInput): void {
  if (ready) return
  initSync({ module })
  ready = true
}

export function isInkEngineReady(): boolean {
  return ready
}

/** The engine throws its errors as JSON text. Anything else (a trap) means the module is unusable. */
function guarded<T>(call: () => T): T {
  try {
    return call()
  } catch (thrown) {
    if (typeof thrown !== 'string') throw thrown
    const { code, message } = JSON.parse(thrown) as { code: string; message: string }
    throw new InkEngineError(code, message)
  }
}

function floats(points: Points): Float64Array {
  return points instanceof Float64Array ? points : Float64Array.from(points)
}

/** The end of a stroke; `replaced` samples given out last make way for `samples`. */
export interface StrokeEnd {
  replaced: number
  samples: Float64Array
}

/**
 * Smooths the stroke being written. `begin` and `extend` return the new smoothed samples
 * `[x, y, t, pressure, …]`; `finish` brings the line to the pen-up point, which also changes
 * its last samples (see `StrokeEnd`). `predict` returns where the pen is heading, for the screen
 * only. Lengths are CSS pixels unless `unitsPerPx` says otherwise; `t` is milliseconds.
 * Call `dispose` when done with the smoother (not after every stroke).
 */
export class InkSmoother {
  private readonly inner: WasmSmoother

  constructor(
    strength: SmoothingStrength = 'medium',
    { unitsPerPx = 1 }: { unitsPerPx?: number } = {},
  ) {
    this.inner = guarded(() => new WasmSmoother(strength, unitsPerPx))
  }

  begin(x: number, y: number, t: number, pressure: number): Float64Array {
    return this.inner.begin(x, y, t, pressure)
  }

  extend(x: number, y: number, t: number, pressure: number): Float64Array {
    return this.inner.extend(x, y, t, pressure)
  }

  finish(x: number, y: number, t: number, pressure: number): StrokeEnd {
    const samples = this.inner.finish(x, y, t, pressure)
    return { replaced: this.inner.replaced(), samples }
  }

  predict(): Float64Array {
    return this.inner.predict()
  }

  dispose(): void {
    this.inner.free()
  }
}

/** Smooths a whole recorded stroke of samples `[x, y, t, pressure, …]` at once. */
export function smoothStroke(
  samples: Points,
  strength: SmoothingStrength = 'medium',
  unitsPerPx = 1,
): Float64Array {
  return guarded(() => wasm_smooth_stroke(floats(samples), strength, unitsPerPx))
}

/**
 * The filled outline of a stroke `[x, y, pressure, …]` and the width at each point. Pressure
 * counts only for the fountain pen with `usePressure` (input that reports pressure).
 */
export function strokeOutline(
  points: Points,
  { width, tool, usePressure = true }: { width: number; tool: InkTool; usePressure?: boolean },
): StrokeOutline {
  const outline = guarded(() => wasm_stroke_outline(floats(points), width, tool, usePressure))
  try {
    return { polygon: outline.polygon(), widths: outline.widths() }
  } finally {
    outline.free()
  }
}

/**
 * Indices of the points to keep (the ends always), reading `[x, y]` from each `stride` numbers.
 * Position only: for a pen stroke that is outlined after, use `simplifyStroke`.
 */
export function simplifyIndices(points: Points, stride: number, epsilon: number): Uint32Array {
  return wasm_simplify_indices(floats(points), stride, epsilon)
}

/** Points closer than this to the drawn line are dropped: 0.12 of a point is not seen. */
const STROKE_EPSILON = 0.12

/**
 * The points `[x, y, pressure, …]` of a finished pen stroke worth saving. The line keeps its
 * course (within `epsilon`) and, for a pen that follows pressure, its width: `strokeOutline`
 * of the result looks like that of the whole stroke. Give both the same width, tool and
 * `usePressure`.
 */
export function simplifyStroke(
  points: Points,
  {
    width,
    tool,
    usePressure = true,
    epsilon = STROKE_EPSILON,
  }: { width: number; tool: InkTool; usePressure?: boolean; epsilon?: number },
): number[] {
  const flat = floats(points)
  const out: number[] = []
  for (const k of guarded(() => wasm_simplify_stroke(flat, width, tool, usePressure, epsilon)))
    out.push(flat[k * 3], flat[k * 3 + 1], flat[k * 3 + 2])
  return out
}

/** The clean shape a hand-drawn stroke `[x, y, …]` resembles, or null to leave it as drawn. */
export function recognizeShape(
  points: Points,
  { includeLine = true, unitScale = 1 }: ShapeOptions = {},
): RecognizedShape | null {
  return JSON.parse(wasm_recognize_shape(floats(points), includeLine, unitScale))
}

/** The straight line `[x1, y1, x2, y2]` that best follows a stroke `[x, y, …]`, start to end. */
export function straightLine(points: Points): [number, number, number, number] | null {
  const line = wasm_straight_line(floats(points))
  return line.length === 4 ? [line[0], line[1], line[2], line[3]] : null
}

/** Indices of the targets the eraser trail `[x, y, radius, …]` touches. */
export function hitTargets(targets: readonly InkTarget[], trail: Points): number[] {
  return Array.from(guarded(() => wasm_hit_targets(JSON.stringify(targets), floats(trail))))
}

/**
 * What a partial eraser leaves of each stroke: null when the trail misses it, otherwise the
 * remaining pieces (empty when wiped out), with widths when the stroke had them.
 */
export function eraseParts(paths: readonly InkPath[], trail: Points): (InkPath[] | null)[] {
  return JSON.parse(guarded(() => wasm_erase_parts(JSON.stringify(paths), floats(trail))))
}

/** Indices of the targets with at least `ratio` of themselves inside the loop `[x, y, …]`. */
export function lassoSelect(
  loop: Points,
  targets: readonly InkTarget[],
  ratio = DEFAULT_LASSO_RATIO,
): number[] {
  return Array.from(guarded(() => wasm_lasso_select(floats(loop), JSON.stringify(targets), ratio)))
}

/** Which strokes share one ink annotation: groups of indices, in writing order. */
export function planGroups(
  strokes: readonly GroupStroke[],
  options: Partial<GroupOptions> = {},
): number[][] {
  const merged = { ...DEFAULT_GROUP_OPTIONS, ...options }
  return JSON.parse(
    guarded(() => wasm_plan_groups(JSON.stringify(strokes), JSON.stringify(merged))),
  )
}
