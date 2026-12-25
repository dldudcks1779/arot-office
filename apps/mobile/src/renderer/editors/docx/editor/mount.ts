import './flow.css'
import '../../../assets/fonts/fonts.css'
import JSZip from 'jszip'
import { Editor } from '@tiptap/core'
import { undoDepth, redoDepth } from '@tiptap/pm/history'
import type { Mark } from '@tiptap/pm/model'
import { isInTable } from '@tiptap/pm/tables'
import { createI18n, htmlLang } from '@genoffice/i18n'
import {
  PAGE_MARK,
  SECTION_PAGES_MARK,
  TOTAL_PAGES_MARK,
  readSections,
  type Block,
  type NewImage,
  type NumberingDef,
} from '@genoffice/docx-engine'
import {
  blocksToPmDoc,
  pmDocOptions,
  type PmNode,
} from '../../../../../../docs/src/renderer/editor/convert'
import { activeParaAttrs } from '../../../../../../docs/src/renderer/components/ribbon-tabs'
import {
  effectiveSizeHalfPoints,
  selectedSizeMixed,
} from '../../../../../../docs/src/renderer/editor/text-style-resolve'
import { adoptEmbeddedFonts } from '../../../../../../docs/src/renderer/embedded-fonts'
import {
  docStyleCss,
  docThemeCss,
  docBodyFont,
  docBodyEastAsiaFont,
} from '../../../../../../docs/src/renderer/doc-style-css'
import { cssFontFamily } from '../../../../../../docs/src/renderer/line-metrics'
import { setModuleLang } from '../../../../../../docs/src/renderer/i18n/locale'
import {
  EMPTY_PENDING_NUMBERING,
  type DocState,
  type PendingNumbering,
} from '../../../../../../docs/src/renderer/doc-state'
import {
  allocateListNumId,
  pruneUnreferencedNumbering,
} from '../../../../../../docs/src/renderer/numbering-actions'
import { docxEditorStrings } from '../../../i18n/docx/editor'
import type { DocxParsed, DocxSaveInput, DocxSelectionState, MountDocxEditor } from '../contract'
import { createCommands } from './commands'
import { flowExtensions, isLocalPicture, readOnlyGuard } from './extensions'

const translate = createI18n(docxEditorStrings)
let nextInstance = 0
let fontOwner = 0

interface EditorSaveInput extends DocxSaveInput {
  readonly doc: PmNode
  readonly parsed: DocxParsed
  readonly docxIndex: ReadonlyMap<number, Block>
  readonly media: readonly NewImage[]
  readonly editedAt: string
  readonly numbering: PendingNumbering
}

function textColor(editor: Editor): string | null {
  const { doc, selection, storedMarks } = editor.state
  const colorOf = (
    marks: readonly { type: { name: string }; attrs: Record<string, unknown> }[],
  ) => {
    const value = marks.find((mark) => mark.type.name === 'docTextStyle')?.attrs.color
    return typeof value === 'string' && /^[\da-f]{6}$/i.test(value)
      ? `#${value.toLowerCase()}`
      : null
  }
  if (selection.empty) return colorOf(storedMarks ?? selection.$from.marks())
  let common: string | null | undefined
  let mixed = false
  for (const { $from, $to } of selection.ranges) {
    doc.nodesBetween($from.pos, $to.pos, (node) => {
      if (mixed) return false
      if (!node.isText) return
      const color = colorOf(node.marks)
      if (common === undefined) common = color
      else if (color !== common) mixed = true
    })
  }
  return mixed ? null : (common ?? null)
}

function selectedFontFamily(
  editor: Editor,
): Pick<DocxSelectionState, 'fontFamily' | 'fontFamilyState'> {
  const { doc, selection, storedMarks } = editor.state
  let current: string | null | undefined
  let mixed = false
  const add = (marks: readonly Mark[]) => {
    const attrs = marks.find((mark) => mark.type.name === 'docTextStyle')?.attrs
    const latin = typeof attrs?.fontAscii === 'string' ? attrs.fontAscii : null
    const eastAsia = attrs?.eaSlotEmpty ? null : (attrs?.eastAsiaFont ?? attrs?.font)
    const eastAsianName = typeof eastAsia === 'string' ? eastAsia : null
    const family = eastAsianName || latin
    if (latin && eastAsianName && latin !== eastAsianName) mixed = true
    if (current === undefined) current = family
    else if (current !== family) mixed = true
  }

  if (selection.empty && selection.$from.parent.isTextblock) {
    add(storedMarks ?? selection.$from.marks())
  } else {
    for (const { $from, $to } of selection.ranges) {
      doc.nodesBetween($from.pos, $to.pos, (node) => {
        if (mixed) return false
        if (node.isText) add(node.marks)
      })
    }
  }

  if (mixed) return { fontFamily: null, fontFamilyState: 'mixed' }
  if (current === undefined) return { fontFamily: null, fontFamilyState: 'unavailable' }
  return { fontFamily: current, fontFamilyState: current ? 'specified' : 'inherited' }
}

function selectionState(
  editor: Editor,
  parsed: DocxParsed,
  selectionRevision: number,
): DocxSelectionState {
  const attrs = activeParaAttrs(editor)
  const align = attrs.align
  const heading = editor.isActive('docHeading') ? editor.getAttributes('docHeading').level : null
  const size = selectedSizeMixed(editor, parsed.styles, parsed.docDefaults)
    ? null
    : (effectiveSizeHalfPoints(editor, parsed.styles, parsed.docDefaults) ?? 20) / 2
  return {
    empty: editor.state.selection.empty,
    bold: editor.isActive('bold'),
    italic: editor.isActive('italic'),
    underline: editor.isActive('underline'),
    strike: editor.isActive('strike'),
    align:
      align === 'left' || align === 'center' || align === 'right' || align === 'justify'
        ? align
        : null,
    list: editor.isActive('docListItem', { kind: 'bullet' })
      ? 'bullet'
      : editor.isActive('docListItem', { kind: 'ordered' })
        ? 'ordered'
        : null,
    heading: typeof heading === 'number' ? heading : null,
    fontSizePt: size,
    ...selectedFontFamily(editor),
    selectionRevision,
    color: textColor(editor),
    inTable: isInTable(editor.state),
    canUndo: editor.isEditable && undoDepth(editor.state) > 0,
    canRedo: editor.isEditable && redoDepth(editor.state) > 0,
  }
}

function appendBand(root: HTMLElement, parsed: DocxParsed, kind: 'header' | 'footer') {
  const paragraphs = kind === 'header' ? parsed.headerParas : parsed.footerParas
  const images = kind === 'header' ? parsed.headerImages : parsed.footerImages
  const text = kind === 'header' ? parsed.headerText : parsed.footerText
  if (!text && !paragraphs?.length && !images?.length) return
  const band = root.ownerDocument.createElement(kind)
  band.className = 'm-docx-readonly-part'
  const displayField = (value: string) =>
    value
      .replaceAll(PAGE_MARK, '\u2026')
      .replaceAll(TOTAL_PAGES_MARK, '\u2026')
      .replaceAll(SECTION_PAGES_MARK, '\u2026')
  if (paragraphs?.length) {
    for (const paragraph of paragraphs) {
      const line = root.ownerDocument.createElement('p')
      line.textContent = displayField(paragraph.runs.map((run) => run.text).join(''))
      band.append(line)
    }
  } else if (text) band.textContent = displayField(text)
  for (const image of images ?? []) {
    if (!isLocalPicture(image.dataUrl)) continue
    const picture = root.ownerDocument.createElement('img')
    picture.src = image.dataUrl
    picture.alt = ''
    if (image.widthPx) picture.width = image.widthPx
    band.append(picture)
  }
  root.append(band)
}

function appendNotes(root: HTMLElement, parsed: DocxParsed) {
  const notes = [
    ...parsed.footnotes.map((note) => ({ note, kind: 'footnote' })),
    ...parsed.endnotes.map((note) => ({ note, kind: 'endnote' })),
  ]
  if (!notes.length) return
  const section = root.ownerDocument.createElement('aside')
  section.className = 'm-docx-readonly-part'
  for (const { note, kind } of notes) {
    const line = root.ownerDocument.createElement('p')
    const number = parsed.noteNumbers?.[`${kind}:${note.id}`] ?? note.id
    line.textContent = note.noRefMark ? note.text : `${number}. ${note.text}`
    section.append(line)
  }
  root.append(section)
}

async function defaultThemeHangulFont(parsed: DocxParsed, bytes: Uint8Array) {
  const theme = parsed.themeFonts
  if (
    !parsed.docDefaults?.eaThemeSlot ||
    docBodyEastAsiaFont(parsed) ||
    (!theme?.minorScripts?.Hang && !theme?.majorScripts?.Hang)
  ) {
    return
  }

  // The parsed defaults retain the presence of a theme slot, but lose its major/minor name.
  const zip = await JSZip.loadAsync(bytes)
  const text = await zip.file('word/styles.xml')?.async('string')
  if (!text) return
  const xml = new DOMParser().parseFromString(text, 'application/xml')
  const slot = xml
    .querySelector('docDefaults > rPrDefault > rPr > rFonts')
    ?.getAttributeNS(xml.documentElement.namespaceURI, 'eastAsiaTheme')
  if (slot === 'majorEastAsia') return theme.majorScripts?.Hang
  if (slot === 'minorEastAsia') return theme.minorScripts?.Hang
}

export const mountDocxEditor: MountDocxEditor = async (options) => {
  const { parsed, container, theme, lang } = options
  const id = ++nextInstance
  fontOwner = id
  const [, hangulFont] = await Promise.all([
    adoptEmbeddedFonts(parsed.embeddedFonts),
    defaultThemeHangulFont(parsed, options.originalBytes).catch(() => undefined),
  ])

  const host = container.ownerDocument
  const win = host.defaultView!
  const t = (key: keyof typeof docxEditorStrings.zh) => translate(lang, key)
  setModuleLang(lang)
  const root = host.createElement('div')
  root.className = 'm-docx-flow-editor'
  root.dataset.docxFlow = String(id)
  root.dataset.docxTheme = theme
  root.dataset.docxEditing = String(options.editable)
  const bodyFont = docBodyFont(parsed)
  if (hangulFont) {
    root.style.setProperty(
      '--doc-east-asian-font',
      `'${CSS.escape(hangulFont)}',${cssFontFamily(bodyFont ?? 'Calibri')}`,
    )
  }
  const scope = `[data-docx-flow="${id}"]`
  const styles = host.createElement('style')
  styles.textContent = [
    docThemeCss(parsed.themeFonts, parsed.themeColors, !!bodyFont),
    docStyleCss(parsed),
  ]
    .join('\n')
    .replaceAll('.doc-page', `${scope} .doc-page`)
  const body = host.createElement('div')
  root.append(styles)
  appendBand(root, parsed, 'header')
  root.append(body)
  appendNotes(root, parsed)
  appendBand(root, parsed, 'footer')
  container.append(root)

  let editable = options.editable
  let editor: Editor
  try {
    editor = new Editor({
      element: body,
      editable,
      extensions: [...flowExtensions, readOnlyGuard(() => editable)],
      content: blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed)),
      editorProps: {
        attributes: {
          class: 'doc-page',
          lang: htmlLang(lang),
          role: 'textbox',
          'aria-label': t('docxEditorBody'),
          'aria-multiline': 'true',
          'aria-readonly': String(!editable),
          spellcheck: 'false',
          tabindex: '0',
        },
      },
    })
  } catch (error) {
    root.remove()
    if (fontOwner === id) void adoptEmbeddedFonts(undefined)
    throw error
  }
  const listStorage = editor.storage.listNumbering as {
    defs: Map<string, NumberingDef>
    styles: DocxParsed['styles']
    docDefaults: DocxParsed['docDefaults']
    defaultTabTwips: number
  }
  listStorage.defs = parsed.numbering
  listStorage.styles = parsed.styles
  listStorage.docDefaults = parsed.docDefaults
  listStorage.defaultTabTwips = parsed.defaultTabStopTwips ?? 720
  editor.view.dispatch(editor.state.tr)

  const originalState: DocState = { parsed, filePath: null, fileName: '', hash: '', format: 'docx' }
  const index = new Map<number, Block>()
  for (const block of parsed.blocks) {
    if (block.docxIndex !== null) index.set(block.docxIndex, block)
  }
  const numIdFloorRef = { current: 0 }
  let pendingNumbering = EMPTY_PENDING_NUMBERING
  const numberList = (kind: 'bullet' | 'ordered') => {
    const at = editor.state.selection.$from.index(0)
    const current = editor.state.doc
    const candidate = [at - 1, at, at + 1]
      .filter((i) => i >= 0 && i < current.childCount)
      .map((i) => current.child(i))
      .find(
        (node) => node.type.name === 'docListItem' && node.attrs.kind === kind && node.attrs.numId,
      )
    if (candidate) return String(candidate.attrs.numId)
    return allocateListNumId(
      {
        editor,
        doc: originalState,
        pendingNumbering,
        setPendingNumbering: (update) => {
          pendingNumbering = update(pendingNumbering)
        },
        numIdFloorRef,
        setStatus: () => {},
      },
      kind,
    )
  }

  const selectionListeners = new Set<(state: DocxSelectionState) => void>()
  const changeListeners = new Set<() => void>()
  let saved = editor.state.doc
  let observed = saved
  let observedSelection = editor.state.selection
  let selectionRevision = 0
  let submitted: typeof saved | null = null
  let state = selectionState(editor, parsed, selectionRevision)
  let notifiedState: DocxSelectionState | null = state
  let editedAt = new Date().toISOString()
  let composing = false
  let pendingChange = false
  let frame = 0
  let scrollCaret = false
  let composingFrame = 0
  const imeActive = () => !editor.isDestroyed && (composing || editor.view.composing)
  const canEdit = () => editable && !editor.isDestroyed && !imeActive()

  const revealCaret = () => {
    if (!editor.isFocused || imeActive()) return
    const box = root.getBoundingClientRect()
    const viewport = win.visualViewport
    const keyboardHeight =
      Number.parseFloat(win.getComputedStyle(root).getPropertyValue('--m-kb')) || 0
    const bottom = Math.min(
      box.bottom,
      viewport ? viewport.height + viewport.offsetTop : win.innerHeight,
      win.innerHeight - keyboardHeight,
    )
    if (bottom <= box.top) return
    const caret = editor.view.coordsAtPos(editor.state.selection.head)
    if (caret.bottom > bottom - 16) root.scrollTop += caret.bottom - bottom + 16
    else if (caret.top < box.top + 16) root.scrollTop -= box.top + 16 - caret.top
  }
  const publish = () => {
    frame = 0
    if (editor.isDestroyed || imeActive()) return
    if (pendingChange) {
      pendingChange = false
      for (const listener of changeListeners) listener()
    }
    if (!editor.isDestroyed && selectionListeners.size) {
      const next = selectionState(editor, parsed, selectionRevision)
      state = next
      if (
        (Object.keys(next) as (keyof DocxSelectionState)[]).some(
          (key) => notifiedState?.[key] !== next[key],
        )
      ) {
        notifiedState = next
        for (const listener of selectionListeners) listener(next)
      }
    }
    if (!editor.isDestroyed && scrollCaret) {
      scrollCaret = false
      revealCaret()
    }
  }
  const schedulePublish = () => {
    if (!frame && !imeActive() && !editor.isDestroyed) frame = win.requestAnimationFrame(publish)
  }
  const changed = () => {
    const { doc: current, selection } = editor.state
    if (current !== observed || !observedSelection.eq(selection)) {
      selectionRevision++
      observedSelection = selection
    }
    if (current !== observed) {
      observed = current
      editedAt = new Date().toISOString()
      if (imeActive() || pendingChange) pendingChange = true
      else for (const listener of changeListeners) listener()
    }
    schedulePublish()
  }
  const onCompositionStart = () => {
    composing = true
    win.cancelAnimationFrame(composingFrame)
    composingFrame = 0
  }
  const onCompositionEnd = () => {
    composing = false
    const finish = () => {
      if (editor.isDestroyed) return
      if (!composing && editor.view.composing) {
        composingFrame = win.requestAnimationFrame(finish)
      } else {
        composingFrame = 0
        schedulePublish()
      }
    }
    composingFrame = win.requestAnimationFrame(finish)
  }
  const onResize = () => {
    scrollCaret = true
    schedulePublish()
  }
  // A tap on the blank paper below the text puts the caret at the end of the document.
  // Taps on the text itself stay with ProseMirror.
  const onBlankTap = (event: MouseEvent) => {
    if (event.target !== root || !canEdit()) return
    if (event.clientY < editor.view.dom.getBoundingClientRect().bottom) return
    scrollCaret = true
    editor.commands.focus('end')
  }
  editor.on('transaction', changed)
  root.addEventListener('compositionstart', onCompositionStart, true)
  root.addEventListener('compositionend', onCompositionEnd, true)
  root.addEventListener('click', onBlankTap)
  win.visualViewport?.addEventListener('resize', onResize)
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onResize)
  observer?.observe(root)

  return {
    commands: createCommands(
      editor,
      parsed,
      canEdit,
      () => !editor.isDestroyed && !imeActive(),
      numberList,
      () => new Error(t('docxEditorImageInvalid')),
    ),
    getSelectionState() {
      if (!editor.isDestroyed && !imeActive())
        state = selectionState(editor, parsed, selectionRevision)
      return state
    },
    onSelectionChange(listener) {
      selectionListeners.add(listener)
      return () => {
        selectionListeners.delete(listener)
      }
    },
    onChange(listener) {
      changeListeners.add(listener)
      return () => {
        changeListeners.delete(listener)
      }
    },
    setEditable(next) {
      if (editable === next || editor.isDestroyed) return
      editable = next
      root.dataset.docxEditing = String(next)
      editor.setEditable(next, false)
      editor.view.dom.setAttribute('aria-readonly', String(!next))
      // a toolbar that came back while the paper was read-only holds that state, not the one
      // last told: undo stayed off after editing again although its history was there
      notifiedState = null
      schedulePublish()
    },
    isDirty: () => !editor.state.doc.eq(saved),
    getSaveInput(): EditorSaveInput {
      submitted = editor.state.doc
      const media: NewImage[] = []
      submitted.descendants((node) => {
        if (node.attrs.genImage) media.push(node.attrs.genImage as NewImage)
      })
      const doc = submitted.toJSON() as PmNode
      return {
        doc,
        parsed,
        docxIndex: index,
        media,
        editedAt,
        numbering: pruneUnreferencedNumbering(pendingNumbering, doc),
      }
    },
    markSaved() {
      saved = submitted ?? editor.state.doc
      submitted = null
    },
    destroy() {
      if (editor.isDestroyed) return
      observer?.disconnect()
      win.cancelAnimationFrame(frame)
      win.cancelAnimationFrame(composingFrame)
      win.visualViewport?.removeEventListener('resize', onResize)
      root.removeEventListener('compositionstart', onCompositionStart, true)
      root.removeEventListener('compositionend', onCompositionEnd, true)
      root.removeEventListener('click', onBlankTap)
      editor.off('transaction', changed)
      selectionListeners.clear()
      changeListeners.clear()
      editor.destroy()
      root.remove()
      if (fontOwner === id) void adoptEmbeddedFonts(undefined)
    },
  }
}
