/* tslint:disable */
/* eslint-disable */

export class WasmOutline {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    polygon(): Float64Array;
    widths(): Float64Array;
}

/**
 * Smooths the stroke being written. Each call returns new `[x, y, t, pressure]` samples.
 */
export class WasmSmoother {
    free(): void;
    [Symbol.dispose](): void;
    begin(x: number, y: number, t: number, pressure: number): Float64Array;
    extend(x: number, y: number, t: number, pressure: number): Float64Array;
    finish(x: number, y: number, t: number, pressure: number): Float64Array;
    constructor(strength_name: string, units_per_px: number);
    predict(): Float64Array;
    /**
     * How many samples given out before the last `finish` replaced.
     */
    replaced(): number;
}

export function wasm_erase_parts(paths_json: string, trail: Float64Array | number[]): string;

export function wasm_hit_targets(targets_json: string, trail: Float64Array | number[]): Uint32Array;

export function wasm_lasso_select(ring_xy: Float64Array | number[], targets_json: string, ratio: number): Uint32Array;

export function wasm_plan_groups(strokes_json: string, options_json: string): string;

/**
 * The recognised shape as JSON, or `null`.
 */
export function wasm_recognize_shape(points_xy: Float64Array | number[], include_line: boolean, unit_scale: number): string;

export function wasm_simplify_indices(points: Float64Array | number[], stride: number, epsilon: number): Uint32Array;

export function wasm_simplify_stroke(points: Float64Array | number[], width: number, tool_name: string, use_pressure: boolean, epsilon: number): Uint32Array;

export function wasm_smooth_stroke(samples: Float64Array | number[], strength_name: string, units_per_px: number): Float64Array;

/**
 * `[x1, y1, x2, y2]`, or empty when the stroke has no length.
 */
export function wasm_straight_line(points_xy: Float64Array | number[]): Float64Array;

export function wasm_stroke_outline(points: Float64Array | number[], width: number, tool_name: string, use_pressure: boolean): WasmOutline;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_wasmoutline_free: (a: number, b: number) => void;
    readonly __wbg_wasmsmoother_free: (a: number, b: number) => void;
    readonly wasm_erase_parts: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly wasm_hit_targets: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly wasm_lasso_select: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly wasm_plan_groups: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly wasm_recognize_shape: (a: number, b: number, c: number, d: number) => [number, number];
    readonly wasm_simplify_indices: (a: number, b: number, c: number, d: number) => [number, number];
    readonly wasm_simplify_stroke: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number, number, number];
    readonly wasm_smooth_stroke: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly wasm_straight_line: (a: number, b: number) => [number, number];
    readonly wasm_stroke_outline: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number];
    readonly wasmoutline_polygon: (a: number) => [number, number];
    readonly wasmoutline_widths: (a: number) => [number, number];
    readonly wasmsmoother_begin: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly wasmsmoother_extend: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly wasmsmoother_finish: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly wasmsmoother_new: (a: number, b: number, c: number) => [number, number, number];
    readonly wasmsmoother_predict: (a: number) => [number, number];
    readonly wasmsmoother_replaced: (a: number) => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
