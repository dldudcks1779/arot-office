/* tslint:disable */
/* eslint-disable */

/**
 * A finished file and the size of the picture in it.
 */
export class WasmFile {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    bytes: Uint8Array;
    height: number;
    width: number;
}

/**
 * Pixels copied out of the module, so a later growth of its memory cannot detach them.
 */
export class WasmPicture {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    readonly height: number;
    readonly rgba: Uint8ClampedArray;
    readonly width: number;
}

export class WasmSession {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    add_resource(width: number, height: number, rgba: Uint8Array | number[]): number;
    apply(label: string, list: string): void;
    composite(): WasmPicture;
    encode(format: string, quality: number, keep_metadata: boolean): Uint8Array;
    encode_within(format: string, max_bytes: number, keep_metadata: boolean): WasmFile;
    /**
     * The faces in the picture as it stands.
     */
    faces(): string;
    static from_rgba(width: number, height: number, rgba: Uint8Array | number[]): WasmSession;
    go_to(position: number): void;
    info(): string;
    static open(bytes: Uint8Array | number[]): WasmSession;
    preview(list: string, max_side: number): WasmPicture;
    redo(): boolean;
    set_cache_bytes(bytes: number): void;
    source(): string;
    undo(): boolean;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_get_wasmfile_bytes: (a: number) => any;
    readonly __wbg_get_wasmfile_height: (a: number) => number;
    readonly __wbg_get_wasmfile_width: (a: number) => number;
    readonly __wbg_set_wasmfile_bytes: (a: number, b: any) => void;
    readonly __wbg_set_wasmfile_height: (a: number, b: number) => void;
    readonly __wbg_set_wasmfile_width: (a: number, b: number) => void;
    readonly __wbg_wasmfile_free: (a: number, b: number) => void;
    readonly __wbg_wasmpicture_free: (a: number, b: number) => void;
    readonly __wbg_wasmsession_free: (a: number, b: number) => void;
    readonly wasmpicture_height: (a: number) => number;
    readonly wasmpicture_rgba: (a: number) => any;
    readonly wasmpicture_width: (a: number) => number;
    readonly wasmsession_add_resource: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly wasmsession_apply: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly wasmsession_composite: (a: number) => [number, number, number];
    readonly wasmsession_encode: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly wasmsession_encode_within: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly wasmsession_faces: (a: number) => [number, number, number, number];
    readonly wasmsession_from_rgba: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly wasmsession_go_to: (a: number, b: number) => [number, number];
    readonly wasmsession_info: (a: number) => [number, number];
    readonly wasmsession_open: (a: number, b: number) => [number, number, number];
    readonly wasmsession_preview: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly wasmsession_redo: (a: number) => [number, number, number];
    readonly wasmsession_set_cache_bytes: (a: number, b: number) => void;
    readonly wasmsession_source: (a: number) => [number, number];
    readonly wasmsession_undo: (a: number) => [number, number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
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
