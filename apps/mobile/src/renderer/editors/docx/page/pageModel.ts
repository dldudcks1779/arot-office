import {
  readSections,
  readSectionSettings,
  type Block,
  type HfImage,
  type NoteInfo,
  type SectionSettings,
} from '@genoffice/docx-engine'
import { hfFromPart } from '../../../../../../docs/src/renderer/doc-state'
import {
  paraPaginationMeta,
  tableWidowOff,
} from '../../../../../../docs/src/renderer/editor/para-flags'
import { hfReservedHeightPx } from '../../../../../../docs/src/renderer/editor/hf-dom'
import {
  cssFontFamily,
  estimateFootnoteHeight,
  hfHeaderGeom,
  noteLineHeightPx,
  noteRunStyle,
  resolveNoteStyle,
} from '../../../../../../docs/src/renderer/line-metrics'
import {
  canvasContentTopPx,
  pageAt,
  sectionColGeom,
  sectionColumns,
  sectionPageBox,
  tableRowFlags,
  type BlockBox,
  type BlockMetaOf,
  type HfSet,
  type PageNoteItem,
  type PageSlice,
} from '../../../../../../docs/src/renderer/pagination'
import type { DocxParsed } from '../contract'
import { isLocalPicture } from '../editor/extensions'

function localImages(images: HfImage[] | undefined | null) {
  return images?.filter((image) => isLocalPicture(image.dataUrl))
}

function footerAndHeader(parsed: DocxParsed): HfSet {
  const primary = (kind: 'header' | 'footer') => {
    const text = kind === 'header' ? parsed.headerText : parsed.footerText
    const paras = kind === 'header' ? parsed.headerParas : parsed.footerParas
    const pageNumber = kind === 'header' ? parsed.headerHasPageNumber : parsed.footerHasPageNumber
    return text || paras?.length || pageNumber
      ? { text: text ?? '', paras: paras ?? undefined, pageNumber: !!pageNumber }
      : null
  }
  return {
    header: primary('header'),
    footer: primary('footer'),
    headerFirst: hfFromPart(parsed.headerFirst),
    footerFirst: hfFromPart(parsed.footerFirst),
    headerEven: hfFromPart(parsed.headerEven),
    footerEven: hfFromPart(parsed.footerEven),
    titlePg: parsed.titlePg ?? false,
    evenOddHf: parsed.evenAndOddHeaders ?? false,
    images: {
      header: localImages(parsed.headerImages),
      footer: localImages(parsed.footerImages),
      headerFirst: localImages(parsed.headerFirst?.images),
      footerFirst: localImages(parsed.footerFirst?.images),
      headerEven: localImages(parsed.headerEven?.images),
      footerEven: localImages(parsed.footerEven?.images),
    },
  }
}

function footnoteIds(block: Block): string[] {
  const ids: string[] = []
  const runs = (list: NonNullable<Block['runs']>) => {
    for (const run of list) if (run.noteRef?.kind === 'footnote') ids.push(run.noteRef.id)
  }
  const tables = (table: NonNullable<Block['table']>) => {
    for (const row of table.rows)
      for (const cell of row) {
        for (const para of cell.richParas ?? []) runs(para.runs)
        cell.nestedTables?.forEach(tables)
      }
  }
  if (block.runs) runs(block.runs)
  if (block.table) tables(block.table)
  return ids
}

export function docxPageModel(parsed: DocxParsed) {
  const sections = readSections(parsed)
  const section = readSectionSettings(parsed)
  const primary = sections[0]?.settings ?? section
  const sectionFor = (index: number) =>
    sections.find((part) => index <= part.lastBlockIndex)?.settings ?? section
  const columns = sections.some((entry) => sectionColumns(entry) > 1)
  const hf = footerAndHeader(parsed)
  const hfParts = Object.fromEntries(
    Object.entries(parsed.hfParts ?? {}).map(([key, part]) => [
      key,
      { ...part, images: localImages(part.images) },
    ]),
  )
  const canvasTop = canvasContentTopPx(
    sections,
    section,
    hfReservedHeightPx(
      'header',
      hf.header,
      sectionPageBox(primary).contentWidth,
      hf.images?.header,
      hfHeaderGeom(primary),
    ),
  )
  const geometryOf = (index: number) => {
    const owner = sections.find((part) => index <= part.lastBlockIndex)
    const settings = owner?.settings ?? section
    const box = sectionPageBox(settings)
    const col = owner && sectionColumns(owner) > 1 ? sectionColGeom(owner) : undefined
    return {
      box,
      width: col?.colWidthPx ?? box.contentWidth,
      marginLeft: settings.marginLeft / 15,
      marginRight: settings.marginRight / 15,
    }
  }

  const blockByIndex = new Map(
    parsed.blocks.flatMap((block) =>
      block.docxIndex === null ? [] : [[block.docxIndex, block] as const],
    ),
  )
  const defaultStyle = [...parsed.styles.values()].find(
    (style) => style.type === 'paragraph' && style.isDefault,
  )
  const notes = new Map(parsed.footnotes.map((note, i) => [note.id, { note, i }]))
  const noteOf = (
    note: NoteInfo,
    kind: 'footnote' | 'endnote',
    i: number,
    settings: SectionSettings,
  ): PageNoteItem => {
    const width = sectionPageBox(settings).contentWidth
    const style = {
      ...resolveNoteStyle(parsed, note.styleId, note.spacing),
      ...noteRunStyle(note.richParas),
    }
    return {
      id: note.id,
      no: parsed.noteNumbers?.[`${kind}:${note.id}`] ?? i + 1,
      text: note.text,
      richParas: note.richParas,
      ...(note.noRefMark ? { noRefMark: true as const } : {}),
      height: estimateFootnoteHeight(
        note.text,
        width,
        settings.docGrid,
        undefined,
        style,
        note.richParas,
      ),
      lineHeightPx: noteLineHeightPx(settings.docGrid, style),
      fontSizePt: style.sizeHalfPoints ? style.sizeHalfPoints / 2 : 10,
      fontFamily: style.fontFamily ? cssFontFamily(style.fontFamily) : undefined,
    }
  }
  const notesByBlock = new Map<number, PageNoteItem[]>()
  if (notes.size)
    for (const [index, block] of blockByIndex) {
      const entries = footnoteIds(block).flatMap((id) => {
        const found = notes.get(id)
        return found ? [noteOf(found.note, 'footnote', found.i, sectionFor(index))] : []
      })
      if (entries.length) notesByBlock.set(index, entries)
    }
  const blockMetaOf: BlockMetaOf = (index) => {
    const block = blockByIndex.get(index)
    if (!block) return
    const fn = notesByBlock.get(index)
    const footnoteMeta = fn
      ? {
          footnoteExtraPx: fn.reduce((sum, note) => sum + note.height, 0),
          footnoteBands: fn.map((note) => ({ heightPx: note.height })),
        }
      : undefined
    if (block.type === 'table') {
      const xml = block.originalXml ?? ''
      const modern = (parsed.compatibilityMode ?? 0) >= 15
      const cellWidowOff =
        modern &&
        tableWidowOff(
          xml,
          defaultStyle?.display?.widowControl ?? parsed.docDefaults?.widowControl,
          (id) => parsed.styles.get(id)?.display?.widowControl,
        )
      return {
        ...footnoteMeta,
        tableRowFlags: tableRowFlags(
          xml,
          (id) => parsed.styles.get(id)?.display?.keepNext === true,
        ),
        ...(modern ? { modernTableHeaders: true as const } : {}),
        ...(cellWidowOff ? { cellWidowOff: true as const } : {}),
      }
    }
    const style = block.styleId ? parsed.styles.get(block.styleId) : defaultStyle
    const flags = paraPaginationMeta(block.format, style?.display, parsed.docDefaults)
    return flags || footnoteMeta ? { ...flags, ...footnoteMeta } : undefined
  }
  const pageFootnotesOf = (blocks: BlockBox[], slices: PageSlice[]) => {
    const byPage = slices.map((): PageNoteItem[] => [])
    for (const block of blocks) {
      const entries = block.docxIndex === undefined ? undefined : notesByBlock.get(block.docxIndex)
      entries?.forEach((entry, i) => {
        const band = block.noteBands?.length === entries.length ? block.noteBands[i] : undefined
        const y = block.top + (band ? (block.spaceBeforePx ?? 0) + band.offset : 0) + 0.5
        byPage[pageAt(slices, y) - 1]?.push(entry)
      })
    }
    return byPage
  }

  return {
    overview: { primary, geometryOf },
    preview: {
      section,
      sections,
      canvasTop,
      hf,
      hfParts,
      colFlow: null,
      colMode: columns ? ('mixed' as const) : ('none' as const),
      mirrorMargins: parsed.mirrorMargins ?? false,
      watermark: parsed.watermarkText ?? null,
      footnotesBeneathText: parsed.footnoteProps?.pos === 'beneathText',
      blockMetaOf,
      pageFootnotesOf,
      endnoteItems: parsed.endnotes.map((note, i) => noteOf(note, 'endnote', i, section)),
    },
  }
}
