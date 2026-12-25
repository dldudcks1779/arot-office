import type { UniverRuntime } from './univer-state'

/// Every zoom entry point (Ctrl+wheel, the status-bar slider, the +/- buttons)
/// goes through the one function the grid installs here, so all of them keep
/// working while a cell is being edited (worksheet.zoom() is refused there).
const gridZoom = new WeakMap<UniverRuntime, (zoom: number) => void>()

export function installSheetZoom(runtime: UniverRuntime, apply: (zoom: number) => void): void {
  gridZoom.set(runtime, apply)
}

/// A host that installed nothing (the phone) zooms through the worksheet.
export function zoomSheet(
  runtime: UniverRuntime,
  worksheet: { zoom(ratio: number): unknown },
  zoom: number,
): void {
  const apply = gridZoom.get(runtime)
  if (apply) apply(zoom)
  else worksheet.zoom(zoom)
}
