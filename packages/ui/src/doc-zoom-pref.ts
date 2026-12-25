/**
 * Default document zoom — the magnification every editor starts a document at.
 *
 * Each editor's own zoom control used to start at 100% on every launch, so a
 * reader who needs larger text had to zoom in again each time (feedback
 * 2026-12-10). The shell stores one percentage in app-settings.json
 * (`docDefaultZoom`) and every editor reads it when it opens a document.
 *
 * One number in percent for all editors, not per-editor values: the setting is
 * "how big should documents look to me", which does not change with the file
 * type. Editors clamp it into their own zoom range.
 */

/** `app-settings.json` key; absent means 100 */
export const DOC_ZOOM_SETTING_KEY = 'docDefaultZoom'

/** IPC channel every editor's preload invokes; answered by the shell main process */
export const DOC_ZOOM_GET_CHANNEL = 'app:get-doc-default-zoom'

export const DEFAULT_DOC_ZOOM = 100

/** The choices offered in Settings → General */
export const DOC_ZOOM_PRESETS = [100, 125, 150, 200, 300] as const

/**
 * The stored value as a usable percentage. app-settings.json is a plain file a
 * user can edit, so anything that is not one of the presets falls back to 100
 * rather than opening every document at 1% or 10000%.
 */
export function normalizeDocZoom(value: unknown): number {
  return typeof value === 'number' && (DOC_ZOOM_PRESETS as readonly number[]).includes(value)
    ? value
    : DEFAULT_DOC_ZOOM
}

/** Ask the shell for the default; any failure (older shell, test harness) means 100. */
export async function loadDocDefaultZoom(
  get: (() => Promise<unknown>) | undefined,
): Promise<number> {
  if (!get) return DEFAULT_DOC_ZOOM
  try {
    return normalizeDocZoom(await get())
  } catch {
    return DEFAULT_DOC_ZOOM
  }
}
