/**
 * Building a Hangul document from a hangeul-gosu JSON spec (the built-in skill's
 * `tools/build.py`), run by the main process with the bundled Python.
 *
 * The editor sends the spec as JSON text, a map of picture ids to files the app
 * chose (never paths the AI wrote) and a token it can cancel the run with. A
 * spec names a picture only as the object `{"image": "<id>"}` with an id from
 * that map; every other path-like string in the spec is refused.
 *
 * No Electron or Node import: the renderer, the editor's main side and the
 * shell's runner share these shapes.
 */

/** Picture file types a build takes (by extension); the runner refuses any other */
export const GOSU_PICTURE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp'] as const

/** Whether a file name or path has one of those extensions (case ignored) */
export function isGosuPictureName(name: string): boolean {
  const dot = name.lastIndexOf('.')
  if (dot < 0) return false
  const ext = name.slice(dot).toLowerCase()
  return (GOSU_PICTURE_EXTENSIONS as readonly string[]).includes(ext)
}

export interface GosuBuildRequest {
  /** the run's own name, unique within the tab while it runs; `gosuCancel(token)` ends it */
  token: string
  /** the hangeul-gosu spec as JSON text (docs/spec.md of the skill) */
  spec: string
  /** picture id → absolute path of a file the app picked; only ids the spec uses are read */
  images?: Record<string, string>
}

/** The check counts of `--check`: "고칠 것" and "살펴볼 것" */
export interface GosuCheckCounts {
  must_fix: number
  to_review: number
}

export interface GosuBuildSuccess {
  ok: true
  /** the built .hwpx */
  bytes: Uint8Array
  /** page count; null when neither the renderer nor the estimate gave one */
  pages: number | null
  /** where `pages` came from: the app's page renderer or the skill's estimate */
  pages_from: 'renderer' | 'estimate' | null
  /** whether the renderer filled the pages and tidied tail lines */
  fitted: boolean
  /** the check's counts; null when the check's output could not be read */
  check: GosuCheckCounts | null
  /** notes for people (mostly Korean, from the skill) */
  messages: string[]
}

/**
 * Why a build gave no document:
 * - `unavailable`   the bundled Python is missing or failed its self-check, or this window has no runner
 * - `invalid-request` the request itself is malformed (token, spec or images of the wrong type)
 * - `invalid-spec`  the spec is not JSON, or not an object
 * - `rejected-paths` the spec holds paths, `$data` file reads or a preset given as a path (`keys` lists where)
 * - `unknown-image` the spec names a picture id the request did not supply (`keys` lists where)
 * - `bad-image`     a supplied picture file is not an absolute path to a readable picture file
 * - `cancelled`     the run was cancelled (by token, tab close or app quit)
 * - `build-failed`  the skill could not build the document (its reasons are in `messages`)
 * - `failed`        the app could not prepare or run the build
 */
export type GosuBuildFailureReason =
  | 'unavailable'
  | 'invalid-request'
  | 'invalid-spec'
  | 'rejected-paths'
  | 'unknown-image'
  | 'bad-image'
  | 'cancelled'
  | 'build-failed'
  | 'failed'

export interface GosuBuildFailure {
  ok: false
  reason: GosuBuildFailureReason
  messages: string[]
  /** spec locations behind `rejected-paths` / `unknown-image`, e.g. `blocks[3][1].scene` */
  keys?: string[]
}

export type GosuBuildResult = GosuBuildSuccess | GosuBuildFailure

const MAX_TOKEN_CHARS = 200

/** Checks the shape of a request that came over IPC; returns it typed, or why it is refused. */
export function parseGosuBuildRequest(
  raw: unknown,
): { ok: true; request: GosuBuildRequest } | { ok: false; message: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, message: 'the request must be an object' }
  }
  const { token, spec, images } = raw as Record<string, unknown>
  if (typeof token !== 'string' || !token || token.length > MAX_TOKEN_CHARS) {
    return { ok: false, message: `token must be a string of 1 to ${MAX_TOKEN_CHARS} characters` }
  }
  if (typeof spec !== 'string') return { ok: false, message: 'spec must be JSON text' }
  const map: Record<string, string> = {}
  if (images !== undefined && images !== null) {
    if (typeof images !== 'object' || Array.isArray(images)) {
      return { ok: false, message: 'images must map picture ids to file paths' }
    }
    for (const [id, path] of Object.entries(images as Record<string, unknown>)) {
      if (!id || typeof path !== 'string' || !path) {
        return { ok: false, message: `images["${id}"] must be a file path` }
      }
      map[id] = path
    }
  }
  return { ok: true, request: { token, spec, images: map } }
}

// ---- where a built document goes ------------------------------------------

/**
 * What the editor asks for a built document: `blank` puts it into this tab,
 * which the editor found empty and never saved; `own-result` puts it over the
 * earlier result of this conversation in this tab, which the person has not
 * edited or saved since; null opens it elsewhere: over `replaceTab` (an
 * earlier result this tab opened, when it is still untouched) or in a new tab.
 */
export interface BuiltPlaceRequest {
  /** the built .hwpx */
  bytes: Uint8Array
  /** the file name it is offered under on its first save; empty: the untitled name */
  name: string
  current: 'blank' | 'own-result' | null
  /** the tab (webContents id) of this conversation's earlier result elsewhere */
  replaceTab: number | null
}

/**
 * Where it went: `current` (the editor loads the bytes it sent, then reports
 * the load under `commit`), `replaced` (the earlier result's tab now shows
 * it) or `new-tab`; `tab` names the tab for a later rebuild.
 */
export type BuiltPlaceResult =
  | { ok: true; mode: 'current'; name: string; commit: string }
  | { ok: true; mode: 'replaced' | 'new-tab'; tab: number; name: string }
  | { ok: false; error: string }

/**
 * What a tab that shows an earlier result is sent to show the new one. The
 * tab itself decides: it loads the new one only while the person has not
 * edited the earlier one, and answers `requestId` with whether it did.
 */
export interface BuiltReplacement {
  requestId: string
  bytes: Uint8Array
  name: string
}

const MAX_BUILT_NAME_CHARS = 80
/** characters no file name takes on Windows, plus control characters */
// eslint-disable-next-line no-control-regex
const NOT_IN_FILE_NAMES = /[\\/:*?"<>|\u0000-\u001f]/g

/**
 * The file name a built document is offered under: the AI's name without
 * folders, characters no file name takes or an extension, cut to a length,
 * with `.hwpx`; the fallback when nothing is left.
 */
export function builtDocumentName(raw: unknown, fallback: string): string {
  const given = typeof raw === 'string' ? raw : ''
  const base = given
    .replace(NOT_IN_FILE_NAMES, ' ')
    .replace(/\.hwpx?$/i, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, MAX_BUILT_NAME_CHARS)
    .trim()
  return `${base || fallback}.hwpx`
}

/** Whether a request to place a built document has the right shape */
export function parseBuiltPlaceRequest(
  raw: unknown,
): { ok: true; request: BuiltPlaceRequest } | { ok: false; message: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, message: 'the request must be an object' }
  }
  const { bytes, name, current, replaceTab } = raw as Record<string, unknown>
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
    return { ok: false, message: 'bytes must be the built document' }
  }
  if (typeof name !== 'string') return { ok: false, message: 'name must be a file name' }
  if (current !== null && current !== 'blank' && current !== 'own-result') {
    return { ok: false, message: 'current must be "blank", "own-result" or null' }
  }
  if (replaceTab !== null && (typeof replaceTab !== 'number' || !Number.isInteger(replaceTab))) {
    return { ok: false, message: 'replaceTab must be a tab id or null' }
  }
  return {
    ok: true,
    request: { bytes, name, current, replaceTab },
  }
}

/** What the main process knows of a tab, for deciding where a result goes */
export interface BuiltTabState {
  /** the tab is a live Hangul editor */
  alive: boolean
  /** it has a file of its own (it was opened from one or saved) */
  saved: boolean
  /** it holds edits not saved */
  dirty: boolean
}

/**
 * Where a result goes, by the main process's own view of the tabs: into the
 * asking tab only when it has no file and, for `blank`, no edits (for
 * `own-result`, only when the result there came from this flow); over the
 * earlier result's tab only when that tab came from this tab's builds and is
 * still alive and without a file (a built result counts as unsaved from the
 * start, so whether the person edited it is the tab's own answer to the
 * replacement); else a new tab.
 */
export function builtPlacement(
  request: Pick<BuiltPlaceRequest, 'current' | 'replaceTab'>,
  sender: BuiltTabState & { holdsOwnResult: boolean },
  earlier: (Omit<BuiltTabState, 'dirty'> & { openedBySender: boolean }) | null,
): 'current' | 'replace' | 'new-tab' {
  if (request.current === 'blank' && sender.alive && !sender.saved && !sender.dirty) {
    return 'current'
  }
  if (request.current === 'own-result' && sender.holdsOwnResult && !sender.saved) {
    return 'current'
  }
  if (
    request.replaceTab !== null &&
    earlier &&
    earlier.openedBySender &&
    earlier.alive &&
    !earlier.saved
  ) {
    return 'replace'
  }
  return 'new-tab'
}
