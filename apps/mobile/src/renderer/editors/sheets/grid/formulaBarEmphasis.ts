import {
  DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY,
  ICommandService,
  IUniverInstanceService,
  UniverInstanceType,
  type DocumentDataModel,
  type IDocumentStyle,
  type Injector,
  type ITextStyle,
} from '@univerjs/core'
import { DocSkeletonManagerService, RichTextEditingMutation } from '@univerjs/docs'
import { IRenderManagerService } from '@univerjs/engine-render'
import { FormulaEditorController, IEditorBridgeService } from '@univerjs/sheets-ui'
import type { MobileGrid } from './mobileGrid'

/** On the grid host while a cell is edited; grid.css enlarges and outlines the formula bar. */
export const FORMULA_BAR_EMPHASIS_ATTR = 'data-formula-bar-emphasis'

const FALLBACK_BODY_PX = 16
const POINTS_PER_PX = 0.75

/**
 * The body text token (`--m-text-body`) in points, the unit of Univer's `fs`.
 * Measured on a probe so rem and the user's text scale resolve.
 */
export function bodyTextPoints(host: HTMLElement): number {
  const probe = document.createElement('span')
  probe.style.fontSize = 'var(--m-text-body)'
  probe.style.position = 'absolute'
  probe.style.visibility = 'hidden'
  host.appendChild(probe)
  const px = Number.parseFloat(window.getComputedStyle(probe).fontSize)
  probe.remove()
  return (Number.isFinite(px) && px > 0 ? px : FALLBACK_BODY_PX) * POINTS_PER_PX
}

function tryGet<T>(injector: Injector, token: Parameters<Injector['get']>[0]): T | null {
  try {
    return injector.get(token) as T
  } catch {
    return null
  }
}

/**
 * While a cell is edited: marks the grid host (height and outline come from
 * grid.css) and shows the formula bar editor document's text at the body
 * size. The formula bar is a Univer document drawn on a canvas, so CSS cannot
 * size its text; its document style's default text size (`textStyle.fs`, the
 * same knob Univer's editor `canvasStyle.fontSize` turns) does. That style is
 * the document's page setup only: it is not in the body, so it never reaches
 * the cell's text or saved formatting. The sheets editor sync swaps in its own
 * style object on formula bar edits, so the size is put back after each one,
 * and every style object touched gets its old text style back on dispose.
 */
export function emphasizeFormulaBar(grid: MobileGrid): { dispose(): void } {
  const host = grid.element
  host.setAttribute(FORMULA_BAR_EMPHASIS_ATTR, '')
  const fs = bodyTextPoints(host)
  const injector = grid.runtime.univer.__getInjector()
  const instances = tryGet<IUniverInstanceService>(injector, IUniverInstanceService)
  const touched = new Map<IDocumentStyle, ITextStyle | undefined>()

  const formulaDoc = (): DocumentDataModel | null => {
    try {
      return (
        instances?.getUnit<DocumentDataModel>(
          DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY,
          UniverInstanceType.UNIVER_DOC,
        ) ?? null
      )
    } catch {
      return null
    }
  }

  const relayout = (doc: DocumentDataModel) => {
    try {
      const render = tryGet<IRenderManagerService>(injector, IRenderManagerService)?.getRenderById(
        DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY,
      )
      if (render) {
        const skeletons = render.with(DocSkeletonManagerService)
        const viewModel = skeletons.getViewModel()
        const skeleton = skeletons.getSkeleton()
        viewModel.reset(doc)
        skeleton.calculate()
        render.mainComponent?.makeDirty()
      }
      // Fits the scene height to the new line height.
      tryGet<FormulaEditorController>(injector, FormulaEditorController)?.autoScroll()
    } catch {
      // No rendered formula bar (tests, or before it mounts): the style still applies when it draws.
    }
  }

  const apply = () => {
    const doc = formulaDoc()
    if (!doc) return
    const snapshot = doc.getSnapshot()
    const style = (snapshot.documentStyle ??= {} as IDocumentStyle)
    if (style.textStyle?.fs === fs) return
    if (!touched.has(style)) touched.set(style, style.textStyle)
    style.textStyle = { ...style.textStyle, fs }
    relayout(doc)
  }

  let onEdit: { dispose(): void } | null = null
  try {
    onEdit =
      tryGet<ICommandService>(injector, ICommandService)?.onCommandExecuted((command) => {
        if (command.id !== RichTextEditingMutation.id) return
        const params = command.params as { unitId?: string } | undefined
        if (params?.unitId === DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY) apply()
      }) ?? null
  } catch {
    onEdit = null
  }
  let onCellState: { unsubscribe(): void } | null = null
  try {
    onCellState =
      tryGet<IEditorBridgeService>(injector, IEditorBridgeService)?.currentEditCellState$.subscribe(
        () => apply(),
      ) ?? null
  } catch {
    onCellState = null
  }
  apply()

  return {
    dispose() {
      onEdit?.dispose()
      onCellState?.unsubscribe()
      host.removeAttribute(FORMULA_BAR_EMPHASIS_ATTR)
      for (const [style, original] of touched) {
        if (original === undefined) delete style.textStyle
        else style.textStyle = original
      }
      const restored = touched.size > 0
      touched.clear()
      const doc = formulaDoc()
      if (restored && doc) relayout(doc)
    },
  }
}
