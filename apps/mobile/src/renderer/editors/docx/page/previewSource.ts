import type {} from '../../../../../../docs/src/renderer/env'
import { Editor } from '@tiptap/core'
import type { Lang } from '@genoffice/i18n'
import { blocksToPmDoc, pmDocOptions } from '../../../../../../docs/src/renderer/editor/convert'
import {
  AnchorLineExtension,
  DocTable,
  LineFactorExtension,
  type ListNumberingStorage,
} from '../../../../../../docs/src/renderer/editor/extensions'
import {
  ColumnLayoutExtension,
  setColumnLayout,
} from '../../../../../../docs/src/renderer/editor/column-layout'
import {
  docBodyFont,
  docCjkFactor,
  docHasCjk,
  docLineFactor,
  docStyleCss,
  docThemeCss,
} from '../../../../../../docs/src/renderer/doc-style-css'
import {
  docCharSpacePt,
  docGridPitchPt,
  sectionPageBox,
} from '../../../../../../docs/src/renderer/pagination'
import { setModuleLang } from '../../../../../../docs/src/renderer/i18n/locale'
import { setNoteNumFmts } from '../../../../../../docs/src/renderer/note-format'
import desktopCss from '../../../../../../docs/src/renderer/styles.css?inline'
import type { DocxParsed } from '../contract'
import { flowExtensions, isLocalPicture } from '../editor/extensions'
import { docxPageModel } from './pageModel'
import { scopedStyles } from './scopedStyles'

const extensions = [
  ...flowExtensions.map((extension) => (extension.name === DocTable.name ? DocTable : extension)),
  AnchorLineExtension,
  ColumnLayoutExtension,
  LineFactorExtension,
]
const scope = '.m-docx-page-scope'
const staticCss = new WeakMap<Document, string>()

function cssOf(document: Document, parsed: DocxParsed) {
  let css = staticCss.get(document)
  if (css === undefined) {
    css = scopedStyles(
      document,
      desktopCss.replaceAll(
        "'Microsoft YaHei', sans-serif",
        "'Microsoft YaHei', 'GenOffice Sans KR', sans-serif",
      ),
      scope,
    )
    staticCss.set(document, css)
  }
  return (
    css +
    scopedStyles(
      document,
      [
        docThemeCss(parsed.themeFonts, parsed.themeColors, !!docBodyFont(parsed)),
        docStyleCss(parsed),
      ].join('\n'),
      scope,
    )
  )
}

export function openPreviewSource(root: HTMLElement, parsed: DocxParsed, lang: Lang) {
  const document = root.ownerDocument
  const signal = new AbortController()
  const fonts = new Set<FontFace>()
  const urls = new Map<string, string>()
  let editor: Editor | undefined
  const model = docxPageModel(parsed)
  const source = document.createElement('div')
  source.className = 'editor-scroll m-docx-measure-source'
  source.setAttribute('aria-hidden', 'true')
  const style = document.createElement('style')
  style.textContent = cssOf(document, parsed)
  root.append(style, source)
  const abort = () => signal.signal.throwIfAborted()
  const ready = async () => {
    if (typeof FontFace !== 'undefined')
      await Promise.all(
        (parsed.embeddedFonts ?? []).map(async (data) => {
          try {
            const face = new FontFace(data.family, new Uint8Array(data.data).buffer, {
              weight: data.bold ? '700' : '400',
              style: data.italic ? 'italic' : 'normal',
            })
            await face.load()
            if (signal.signal.aborted) return
            fonts.add(face)
            document.fonts.add(face)
          } catch {
            // Use the installed and mobile fallback faces if an embedded font cannot load.
          }
        }),
      )
    abort()
    setModuleLang(lang)
    setNoteNumFmts({ footnote: parsed.footnoteProps, endnote: parsed.endnoteProps })
    const { preview, overview } = model
    const box = sectionPageBox(overview.primary)
    editor = new Editor({
      element: source,
      content: blocksToPmDoc(parsed.blocks, preview.sections, pmDocOptions(parsed)),
      extensions,
      editable: false,
      injectCSS: false,
      editorProps: { attributes: { class: 'doc-page', spellcheck: 'false' } },
    })
    const numbering = editor.storage.listNumbering as ListNumberingStorage
    numbering.defs = parsed.numbering
    numbering.styles = parsed.styles
    numbering.docDefaults = parsed.docDefaults
    numbering.defaultTabTwips = parsed.defaultTabStopTwips ?? 720
    editor.view.dispatch(editor.state.tr)
    const paper = editor.view.dom
    const factor = docLineFactor(parsed, docHasCjk(parsed))
    const pitch = docGridPitchPt(preview.sections)
    const spacing = docCharSpacePt(preview.sections)
    root.style.setProperty('--doc-line-factor', String(factor))
    root.style.setProperty('--doc-line-factor-cjk', String(docCjkFactor(parsed)))
    root.style.setProperty('--doc-grid-pitch', `${pitch ?? 0.000075}pt`)
    root.style.setProperty('--doc-char-space', `${spacing ?? 0}pt`)
    root.style.setProperty('--doc-content-w', `${box.contentWidth}px`)
    paper.style.width = `${box.width}px`
    paper.style.padding = `${preview.canvasTop}px ${overview.primary.marginRight / 15}px 0 ${overview.primary.marginLeft / 15}px`
    paper.style.minHeight = '0'
    const specs = [...paper.children].flatMap((element, i) => {
      if (!(element instanceof HTMLElement)) return []
      const raw = element.dataset.idx
      const {
        box: owner,
        width,
        marginLeft,
        marginRight,
      } = overview.geometryOf(raw === undefined || raw === '' ? i : Number(raw))
      if (width === box.contentWidth && owner.width === box.width && preview.colMode === 'none')
        return []
      return [
        {
          el: element,
          dx: 0,
          dy: 0,
          widthPx: element.matches('table') ? undefined : width,
          contentWPx: width,
          marginLeftPx: marginLeft,
          marginRightPx: marginRight,
        },
      ]
    })
    if (specs.length) setColumnLayout(editor.view, specs)

    for (const image of paper.querySelectorAll<HTMLImageElement>('img[src]')) {
      const data = image.getAttribute('src')
      if (!isLocalPicture(data) || data.length < 4096) continue
      let url = urls.get(data)
      if (!url) {
        const response = await fetch(data, { signal: signal.signal })
        const blob = await response.blob()
        abort()
        url = URL.createObjectURL(blob)
        urls.set(data, url)
      }
      image.src = url
    }
    await Promise.all(
      [...paper.querySelectorAll<HTMLImageElement>('img[src]')]
        .filter((img) => !img.style.width && !img.width)
        .map((img) => img.decode().catch(() => undefined)),
    )
    await document.fonts.ready
    abort()
    return preview
  }

  let disposed = false
  return {
    ready: ready(),
    dispose() {
      if (disposed) return
      disposed = true
      signal.abort()
      editor?.destroy()
      source.remove()
      style.remove()
      for (const face of fonts) document.fonts.delete(face)
      for (const url of urls.values()) URL.revokeObjectURL(url)
    },
  }
}
