// The handwriting bar's device memory (spec S3, S16 7): pen slots, the chosen slot, the pen menu
// switches and the last writing tool. All of it stays in this device's localStorage and never goes
// into a document or over the network. The finger switches keep their own keys in penInput.ts.
import { DRAW_COLORS } from '../../../../../../../pdf/src/renderer/DrawLayer'
import { DRAW_WIDTHS, type Rgb } from '../draw/drawGeometry'
import type { InkPenKind, InkPreset, InkSettings, InkShape, InkSmoothing, InkToolId } from './types'

/** localStorage key of the pen slots and the chosen slot. */
export const INK_PRESETS_KEY = 'ieum-mobile-pdf-ink-presets'
/** localStorage key of the pen menu switches, the last writing tool and the last shape. */
export const INK_SETTINGS_KEY = 'ieum-mobile-pdf-ink-settings'

/** How many pen slots the bar shows (spec S19: 4, tunable). */
export const INK_PRESET_COUNT = 4

export const INK_PEN_KINDS: readonly InkPenKind[] = ['fountain', 'ballpoint']

/** Color names of the pen slot window, in its order (PC `DRAW_COLORS` names). */
export const INK_COLOR_NAMES = ['black', 'blue', 'red', 'green', 'yellow'] as const
export type InkColorName = (typeof INK_COLOR_NAMES)[number]

/** A pen color by name (document color: the PC drawing palette). */
export function inkColor(name: InkColorName): Rgb {
  const entry = DRAW_COLORS.find((c) => c.name === name)!
  return [...entry.rgb]
}

/** The name of a palette color, or null for any other color. */
export function inkColorName(color: readonly number[]): InkColorName | null {
  for (const name of INK_COLOR_NAMES) {
    const rgb = inkColor(name)
    if (rgb.every((v, i) => Math.abs(v - (color[i] ?? -1)) < 1e-6)) return name
  }
  return null
}

/** The four widths of the slot window (PDF points), thin to heavy. */
export const INK_WIDTHS: readonly number[] = DRAW_WIDTHS

/** First values: fountain black, fountain blue, ballpoint red, ballpoint black, all medium. */
export const DEFAULT_INK_PRESETS: readonly InkPreset[] = [
  { kind: 'fountain', color: inkColor('black'), width: 2 },
  { kind: 'fountain', color: inkColor('blue'), width: 2 },
  { kind: 'ballpoint', color: inkColor('red'), width: 2 },
  { kind: 'ballpoint', color: inkColor('black'), width: 2 },
]

export const INK_SMOOTHINGS: readonly InkSmoothing[] = ['low', 'medium', 'high']

/** First values of the pen menu switches (spec S3). */
export const DEFAULT_INK_SETTINGS: InkSettings = {
  shapeSnap: true,
  handHighlighterStraight: false,
  smoothing: 'medium',
}

/** The shapes of [Shapes], in its window's order. */
export const INK_SHAPES: readonly InkShape[] = ['rect', 'ellipse', 'line', 'arrow']
export const DEFAULT_LAST_INK_SHAPE: InkShape = 'rect'

const INK_TOOLS: readonly InkToolId[] = ['pen', 'handHighlighter', 'highlighter', 'eraser', 'lasso']
export const DEFAULT_LAST_INK_TOOL: InkToolId = 'pen'

type PrefsStorage = Pick<Storage, 'getItem' | 'setItem'>

function deviceStorage(): PrefsStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

function readJson(storage: PrefsStorage | null, key: string): Record<string, unknown> | null {
  try {
    const raw = storage?.getItem(key)
    if (!raw) return null
    const value: unknown = JSON.parse(raw)
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

function writeJson(storage: PrefsStorage | null, key: string, value: unknown): void {
  try {
    storage?.setItem(key, JSON.stringify(value))
  } catch {
    // not remembered: the next start uses the first values
  }
}

const copyPreset = (p: InkPreset): InkPreset => ({
  kind: p.kind,
  color: [...p.color],
  width: p.width,
})

function readPreset(value: unknown): InkPreset | null {
  if (!value || typeof value !== 'object') return null
  const r = value as Record<string, unknown>
  if (!INK_PEN_KINDS.includes(r.kind as InkPenKind)) return null
  const color = r.color
  if (
    !Array.isArray(color) ||
    color.length !== 3 ||
    !color.every((v) => typeof v === 'number' && v >= 0 && v <= 1)
  ) {
    return null
  }
  if (typeof r.width !== 'number' || !INK_WIDTHS.includes(r.width)) return null
  return { kind: r.kind as InkPenKind, color: [color[0], color[1], color[2]], width: r.width }
}

export interface InkPresetMemory {
  readonly presets: readonly InkPreset[]
  readonly selected: number
}

/** The remembered slots; a slot that cannot be read takes its first value. */
export function loadInkPresets(storage: PrefsStorage | null = deviceStorage()): InkPresetMemory {
  const record = readJson(storage, INK_PRESETS_KEY)
  const stored = Array.isArray(record?.presets) ? (record.presets as unknown[]) : []
  const presets = DEFAULT_INK_PRESETS.map((first, i) => readPreset(stored[i]) ?? copyPreset(first))
  const selected = record?.selected
  return {
    presets,
    selected:
      typeof selected === 'number' &&
      Number.isInteger(selected) &&
      selected >= 0 &&
      selected < presets.length
        ? selected
        : 0,
  }
}

export function saveInkPresets(
  memory: InkPresetMemory,
  storage: PrefsStorage | null = deviceStorage(),
): void {
  writeJson(storage, INK_PRESETS_KEY, {
    presets: memory.presets.map((p) => ({ kind: p.kind, color: [...p.color], width: p.width })),
    selected: memory.selected,
  })
}

export interface InkSettingsMemory {
  readonly settings: InkSettings
  readonly lastTool: InkToolId
  /** The last shape of [Shapes] (left out: the first one, rect). */
  readonly lastShape?: InkShape
}

export function loadInkSettings(storage: PrefsStorage | null = deviceStorage()): InkSettingsMemory {
  const r = readJson(storage, INK_SETTINGS_KEY)
  return {
    settings: {
      shapeSnap: typeof r?.shapeSnap === 'boolean' ? r.shapeSnap : DEFAULT_INK_SETTINGS.shapeSnap,
      handHighlighterStraight:
        typeof r?.handHighlighterStraight === 'boolean'
          ? r.handHighlighterStraight
          : DEFAULT_INK_SETTINGS.handHighlighterStraight,
      smoothing: INK_SMOOTHINGS.includes(r?.smoothing as InkSmoothing)
        ? (r!.smoothing as InkSmoothing)
        : DEFAULT_INK_SETTINGS.smoothing,
    },
    lastTool: INK_TOOLS.includes(r?.lastTool as InkToolId)
      ? (r!.lastTool as InkToolId)
      : DEFAULT_LAST_INK_TOOL,
    lastShape: INK_SHAPES.includes(r?.lastShape as InkShape)
      ? (r!.lastShape as InkShape)
      : DEFAULT_LAST_INK_SHAPE,
  }
}

export function saveInkSettings(
  memory: InkSettingsMemory,
  storage: PrefsStorage | null = deviceStorage(),
): void {
  writeJson(storage, INK_SETTINGS_KEY, {
    ...memory.settings,
    lastTool: memory.lastTool,
    lastShape: memory.lastShape,
  })
}

/** Whether a bar tool is a writing tool (remembered as the last tool). */
export const isInkToolId = (tool: string | null): tool is InkToolId =>
  tool !== null && (INK_TOOLS as readonly string[]).includes(tool)
