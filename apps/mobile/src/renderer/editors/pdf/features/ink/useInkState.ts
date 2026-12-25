// The handwriting state of one document's edit frame: the pen slots and the pen menu, read from
// and written to the device (prefs.ts, penInput.ts), the colors the bar's tool pictures show (the
// hand highlighter's style, the text highlighter's slot), plus the one pen/finger router every
// page layer shares. The frame calls this once and hands `state` to every feature as `ctx.ink`.
import { useCallback, useMemo, useState } from 'react'
import { loadPenSlots, loadSelectedPenSlot } from '../annot/prefs'
import {
  loadHandHighlighter,
  saveHandHighlighter,
  type HandHighlighterStyle,
} from './handHighlighterPrefs'
import {
  createPenInputRouter,
  loadFingerTapEnabled,
  loadPenPrefs,
  saveFingerTapEnabled,
  savePenPrefs,
  type PenInputRouter,
  type PenPrefs,
} from '../../../shared/penInput'
import {
  DEFAULT_LAST_INK_SHAPE,
  loadInkPresets,
  loadInkSettings,
  saveInkPresets,
  saveInkSettings,
  type InkPresetMemory,
  type InkSettingsMemory,
} from './prefs'
import type {
  InkPreset,
  InkSettings,
  InkShape,
  InkTextHighlighterLook,
  InkToolId,
  PdfInkState,
} from './types'

/** The text highlighter's chosen slot as remembered on the device (what the bar shows first). */
function loadTextHighlighterLook(): InkTextHighlighterLook {
  const slots = loadPenSlots()
  const slot = slots[loadSelectedPenSlot()] ?? slots[0]!
  return { kind: slot.kind, color: [...slot.color] }
}

const sameLook = (a: InkTextHighlighterLook, b: InkTextHighlighterLook) =>
  a.kind === b.kind && a.color.every((v, i) => Math.abs(v - b.color[i]!) < 1e-6)

/** What the bar may change (features only read `state`). */
export interface InkStateActions {
  choosePreset(index: number): void
  changePreset(index: number, preset: InkPreset): void
  setSetting<K extends keyof InkSettings>(key: K, value: InkSettings[K]): void
  setFingerDraws(on: boolean): void
  setFingerTapUndo(on: boolean): void
  rememberTool(tool: InkToolId): void
}

export interface InkStateHandle {
  readonly state: PdfInkState
  readonly actions: InkStateActions
}

export function useInkState(): InkStateHandle {
  const [presetMemory, setPresetMemory] = useState<InkPresetMemory>(loadInkPresets)
  const [settingsMemory, setSettingsMemory] = useState<InkSettingsMemory>(loadInkSettings)
  const [fingerTapUndo, setFingerTapUndoState] = useState(() => loadFingerTapEnabled())
  const [penPrefs, setPenPrefs] = useState<PenPrefs>(() => loadPenPrefs())
  const [router] = useState<PenInputRouter>(() =>
    createPenInputRouter({
      initial: penPrefs,
      onChange: (next) => {
        savePenPrefs(next)
        setPenPrefs(next)
      },
    }),
  )
  const [shape, setShapeState] = useState<InkShape | null>(null)
  const [zoomWriting, setZoomWriting] = useState(false)
  const [handHighlighter, setHandHighlighterState] =
    useState<HandHighlighterStyle>(loadHandHighlighter)
  const [textHighlighter, setTextHighlighter] =
    useState<InkTextHighlighterLook>(loadTextHighlighterLook)

  const setShape = useCallback((next: InkShape | null) => {
    setShapeState(next)
    if (next === null) return
    setSettingsMemory((prev) => {
      if (prev.lastShape === next) return prev
      const memory = { ...prev, lastShape: next }
      saveInkSettings(memory)
      return memory
    })
  }, [])
  const setHandHighlighter = useCallback((style: HandHighlighterStyle) => {
    setHandHighlighterState(style)
    saveHandHighlighter(style)
  }, [])
  const showTextHighlighter = useCallback(
    (look: InkTextHighlighterLook) =>
      setTextHighlighter((prev) => (sameLook(prev, look) ? prev : look)),
    [],
  )

  const actions = useMemo<InkStateActions>(
    () => ({
      choosePreset: (index) =>
        setPresetMemory((prev) => {
          if (prev.selected === index) return prev
          const next = { ...prev, selected: index }
          saveInkPresets(next)
          return next
        }),
      changePreset: (index, preset) =>
        setPresetMemory((prev) => {
          const next = {
            ...prev,
            presets: prev.presets.map((p, i) => (i === index ? preset : p)),
          }
          saveInkPresets(next)
          return next
        }),
      setSetting: (key, value) =>
        setSettingsMemory((prev) => {
          const next = { ...prev, settings: { ...prev.settings, [key]: value } }
          saveInkSettings(next)
          return next
        }),
      setFingerDraws: (on) => router.setFingerDraws(on),
      setFingerTapUndo: (on) => {
        saveFingerTapEnabled(on)
        setFingerTapUndoState(on)
      },
      rememberTool: (tool) =>
        setSettingsMemory((prev) => {
          if (prev.lastTool === tool) return prev
          const next = { ...prev, lastTool: tool }
          saveInkSettings(next)
          return next
        }),
    }),
    [router],
  )
  const state = useMemo<PdfInkState>(
    () => ({
      presets: presetMemory.presets,
      presetIndex: presetMemory.selected,
      preset: presetMemory.presets[presetMemory.selected]!,
      shape,
      lastShape: settingsMemory.lastShape ?? DEFAULT_LAST_INK_SHAPE,
      settings: settingsMemory.settings,
      penPrefs,
      fingerTapUndo,
      lastTool: settingsMemory.lastTool,
      zoomWriting,
      handHighlighter,
      textHighlighter,
      router,
      setShape,
      setZoomWriting,
      setHandHighlighter,
      showTextHighlighter,
    }),
    [
      presetMemory,
      settingsMemory,
      penPrefs,
      fingerTapUndo,
      shape,
      zoomWriting,
      handHighlighter,
      textHighlighter,
      router,
      setShape,
      setHandHighlighter,
      showTextHighlighter,
    ],
  )
  return { state, actions }
}
