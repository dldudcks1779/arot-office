// The ink tool modules, in the fixed order their hooks run, and their merge. The draw feature
// (features/draw/useDrawFeature.tsx) hosts them: it calls `useInkToolModules` on every render
// and joins the result into its own feature chrome. A module task fills only its own file.
import { Fragment, type ReactNode } from 'react'
import type { EditorQuickActionItem } from '../../../../../shell/EditorShell'
import type { PdfFeatureContext, PdfFeaturePage, PdfToolId } from '../../../edit/types'
import type { InkLegacyDraw, InkToolChrome, InkToolModule } from '../types'
import { eraserModule } from './eraser'
import { handHighlighterModule } from './handHighlighter'
import { lassoModule } from './lasso'
import { pageToolsModule } from './pageTools'
import { penWritingModule } from './penWriting'
import { textBoxLinkModule } from './textBoxLink'
import { zoomWritingModule } from './zoomWriting'

/** Every module; overlays and stage extras stack in this order (later on top). */
export const INK_TOOL_MODULES: readonly InkToolModule[] = [
  penWritingModule,
  handHighlighterModule,
  eraserModule,
  lassoModule,
  zoomWritingModule,
  pageToolsModule,
  textBoxLinkModule,
]

/** The modules joined: what the draw feature adds on their behalf. */
export interface InkToolsChrome {
  /** The draw layer's tool and style while a module still uses it; null otherwise. */
  readonly legacyDraw: InkLegacyDraw | null
  readonly renderPageOverlay: ((page: PdfFeaturePage) => ReactNode) | undefined
  readonly stageExtras: ReactNode
  readonly toolPanel: ReactNode | undefined
  /** The hint of the module whose tool is on. */
  readonly toolHint: string | undefined
  readonly moreItems: readonly EditorQuickActionItem[]
  readonly blocksTextSelection: boolean
  readonly hideDefaultEditToolbar: boolean
  /** Tells the module of `tool` that it was turned on or off from the bar. */
  onToolPress(active: boolean, tool: PdfToolId): void
}

/**
 * Calls every module's hook in the same order (React hook rules; the module list never changes
 * for the life of the app) and joins what they return.
 */
export function useInkToolModules(
  ctx: PdfFeatureContext,
  modules: readonly InkToolModule[] = INK_TOOL_MODULES,
): InkToolsChrome {
  const chromes: { readonly module: InkToolModule; readonly chrome: InkToolChrome }[] = []
  for (const module of modules) chromes.push({ module, chrome: module.useTool(ctx) })

  const overlays = chromes.filter(({ chrome }) => chrome.renderPageOverlay)
  const activeTool = ctx.activeTool
  return {
    legacyDraw: chromes.find(({ chrome }) => chrome.legacyDraw)?.chrome.legacyDraw ?? null,
    renderPageOverlay:
      overlays.length > 0
        ? (page) => (
            <>
              {overlays.map(({ module, chrome }) => (
                <Fragment key={module.id}>{chrome.renderPageOverlay!(page)}</Fragment>
              ))}
            </>
          )
        : undefined,
    stageExtras: (
      <>
        {chromes.map(({ module, chrome }) =>
          chrome.stageExtras ? <Fragment key={module.id}>{chrome.stageExtras}</Fragment> : null,
        )}
      </>
    ),
    toolPanel:
      activeTool === null
        ? undefined
        : chromes.find(({ module, chrome }) => module.tool === activeTool && chrome.toolPanel)
            ?.chrome.toolPanel,
    toolHint:
      activeTool === null
        ? undefined
        : chromes.find(({ module, chrome }) => module.tool === activeTool && chrome.toolHint)
            ?.chrome.toolHint,
    moreItems: chromes.flatMap(({ chrome }) => chrome.moreItems ?? []),
    blocksTextSelection: chromes.some(({ chrome }) => chrome.blocksTextSelection),
    hideDefaultEditToolbar: chromes.some(({ chrome }) => chrome.hideDefaultEditToolbar),
    onToolPress: (active, tool) => {
      for (const { module, chrome } of chromes) {
        if (module.tool === tool) chrome.onToolPress?.(active)
      }
    },
  }
}
