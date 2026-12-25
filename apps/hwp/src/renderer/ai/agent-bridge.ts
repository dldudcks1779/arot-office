// Modified for arot-office from IeumOffice / GenOffice (Apache-2.0).
import type { RhwpEditor } from '@rhwp/editor'
import { AGENT_PLUGIN_ID } from '../../../studio-plugin/agent-plugin.mjs'
import type { AgentPluginSurface } from '../../../studio-plugin/agent-plugin.mjs'

/**
 * The app's plugin inside the editor (studio-plugin/agent-plugin.mjs), as the
 * AI panel calls it: the same methods, each one a message to the editor frame.
 */
export type AgentBridge = {
  [K in keyof AgentPluginSurface]: (
    ...args: Parameters<AgentPluginSurface[K]>
  ) => Promise<Awaited<ReturnType<AgentPluginSurface[K]>>>
}

/** The part of the editor the bridge needs. */
export type AgentBridgeEditor = Pick<RhwpEditor, 'plugins'>

const METHODS = [
  'foreignChanges',
  'readText',
  'listPictures',
  'readPicture',
  'documentProfile',
  'findText',
  'replaceText',
  'replaceAllText',
  'insertParagraphs',
  'deleteParagraph',
  'insertTable',
  'insertPicture',
  'formatText',
  'replaceFont',
  'formatParagraph',
  'listTables',
  'checkLayout',
  'cutCells',
  'readTable',
  'formCellDigests',
  'fillCells',
  'checkBoxes',
  'addTableLines',
  'removeTableLines',
  'deleteTable',
  'installFileMenu',
  'installEasyWords',
  'removeEasyWords',
  'showCharCount',
  'watchMissingFonts',
  'reveal',
  'selection',
  'replaceSelection',
  'formatSelection',
  'listFields',
  'fillField',
  'listTocRanges',
  'detectLegacyToc',
  'insertToc',
  'refreshToc',
  'listIndexMarks',
  'addIndexMark',
  'addIndexMarksAll',
  'removeIndexMark',
  'buildIndexBlock',
  'refreshIndexBlock',
  'listNotes',
  'insertNote',
  'editNote',
  'deleteNote',
  'noteSettings',
  'setNoteSettings',
  'pageSetup',
  'setPageSetup',
  'formatting',
  'paragraphLooks',
  'formatLook',
  'measureTabs',
  'savePreview',
  'clearMarks',
  'listStyles',
  'readStyle',
  'createStyle',
  'editStyle',
  'printPages',
  'printPageSizes',
  'printFontsReady',
  'documentRevision',
  'documentDigest',
  'notifySavedAtRevision',
  'previewPage',
  'pageTarget',
  'formatCells',
  'styleParagraphs',
  'insertTitleBox',
  'documentFonts',
  'pageCount',
  'documentShape',
  'pageLayout',
  'inspectPageFit',
  'fitPages',
  'snapshotForm',
  'formReviewIdentity',
  'formReviewBaseline',
  'reviewForm',
  'revealFormReview',
  'applyFormRepair',
  'checkFormGuard',
  'setColumns',
  'insertBreak',
  'setPageBorder',
  'insertEquations',
  'listEquations',
  'editEquation',
  'resizePicture',
  'deletePicture',
  'replacePicture',
  'movePicture',
  'setPageNumber',
  'setHeaderFooter',
  'mergeCells',
  'splitCell',
  'undo',
  'listMemos',
  'memoSelection',
  'insertMemo',
  'setMemo',
  'removeMemo',
  'showMemoAnchors',
  'selectMemo',
  'setMemoLock',
  'installWorkpaneMenu',
  'installBibliographyMenu',
  'installTocIndexMenu',
  'checkStaleItems',
  'refreshAllStale',
  'exportSubmissionCopy',
  'savedCopiesAgree',
  'checkedHwpx',
  'getCitationStyle',
  'setCitationStyle',
  'listCitationMarks',
  'findPatternCitations',
  'insertCitation',
  'switchCitationStyle',
  'insertBibliographyBlock',
  'refreshBibliographyBlock',
  'detectUnmarkedBibliography',
  'detectBibliographyManualEdits',
  'highlightBibliographyRange',
  'rewriteCitationKeys',
  'auditCitations',
  'findMatches',
  'findMatchDetails',
  'replaceFindMatches',
  'revealFindMatch',
  'readOutline',
  'setDocOutlineMap',
  'caretPosition',
  'caretPage',
  'changeOutlineLevel',
  'moveOutlineSection',
  'runMacro',
  'validateMacro',
  'startMacroRecording',
  'stopMacroRecording',
  'getMacroRecordingState',
  'installMacroMenu',
  'syncMacroSlots',
  'reserveMenuSpace',
] as const satisfies readonly (keyof AgentPluginSurface)[]

export function createAgentBridge(getEditor: () => AgentBridgeEditor | null): AgentBridge {
  // the plugin is loaded on first use, once per editor
  let loaded: { editor: AgentBridgeEditor; ready: Promise<unknown> } | null = null

  const invoke = async (method: string, args: unknown[]): Promise<unknown> => {
    const editor = getEditor()
    if (!editor) throw new Error('the editor is not ready')
    if (loaded?.editor !== editor) {
      const entry = { editor, ready: editor.plugins.load(AGENT_PLUGIN_ID) }
      loaded = entry
      // a failed load is tried again by the next call
      entry.ready.catch(() => {
        if (loaded === entry) loaded = null
      })
    }
    await loaded.ready
    return editor.plugins.invoke(AGENT_PLUGIN_ID, method, args)
  }

  const bridge: Record<string, (...args: unknown[]) => Promise<unknown>> = {}
  for (const method of METHODS) bridge[method] = (...args) => invoke(method, args)
  return bridge as AgentBridge
}
