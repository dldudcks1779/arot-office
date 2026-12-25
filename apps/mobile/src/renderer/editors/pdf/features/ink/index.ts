// The handwriting bar and the ink tool modules (spec S3). The edit frame renders `InkBar` with
// the state of `useInkState`; the draw feature hosts the modules through `useInkToolModules`.
// Not a feature slot of its own: edit/features.ts is unchanged.
import './ink.css'

export { InkBar, type InkBarProps, type InkWindow } from './InkBar'
export { useInkState, type InkStateActions, type InkStateHandle } from './useInkState'
export { INK_TOOL_MODULES, useInkToolModules, type InkToolsChrome } from './tools'
export { PEN_FIRST_HINT_KEY } from './tools/penWriting'
export {
  DEFAULT_INK_PRESETS,
  DEFAULT_INK_SETTINGS,
  INK_PRESET_COUNT,
  INK_PRESETS_KEY,
  INK_SETTINGS_KEY,
  isInkToolId,
  loadInkPresets,
  loadInkSettings,
  saveInkPresets,
  saveInkSettings,
} from './prefs'
export {
  INK_BAR_NAMES_MIN_PX,
  INK_BAR_PHONE_BASE,
  INK_BAR_PHONE_EXTRA,
  INK_BAR_GEOMETRY,
  INK_BAR_TABLET,
  inkPhoneRows,
  inkRowCapacity,
  type InkBarEntry,
  type InkPhoneRows,
} from './barLayout'
export type * from './types'
