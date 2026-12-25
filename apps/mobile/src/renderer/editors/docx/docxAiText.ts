/**
 * The text of a Word document for the read-only AI: body paragraphs and table text in document
 * order, as the reading view shows it. Tracked deletions, hidden (vanish) text, comments, notes,
 * headers/footers, text boxes and pictures are left out. Two sources: the parsed model the reader
 * view draws (`docxParsedText`) and the flow editor's document (`docxEditorText`) once it holds
 * unsaved edits. Word has no hidden-content marks the AI must respect, so nothing is redacted here.
 */
import type { Run, TableModel } from '@genoffice/docx-engine'
import type { ReadOnlyDocReader, ReadOnlyDocUnit } from '../../ai/readOnlyDocSkill'
import type { DocxParsed } from './contract'

/** Characters of one readable part of a Word document. */
export const DOCX_AI_UNIT_CHARS = 20000

const CELL_SEPARATOR = ' | '
// private-use markers the engine keeps in run text (the reading view strips them too)
const MARKERS = /[-]/g

function runText(runs: readonly Run[] | undefined): string {
  let text = ''
  for (const run of runs ?? []) {
    if (run.vanish || run.del || run.noteRef) continue
    text += run.text.replace(MARKERS, '')
  }
  return text
}

function tableLines(model: TableModel, out: string[]): void {
  for (const row of model.rows) {
    const cells: string[] = []
    const nested: TableModel[] = []
    for (const cell of row) {
      if (cell.vMerge === 'continue' || cell.hMerge === 'continue') continue
      if (cell.cellRevision?.kind === 'del') continue
      const paras = cell.richParas
        ? cell.richParas.map((para) => runText(para.runs))
        : cell.paras.map((para) => para.replace(MARKERS, ''))
      cells.push(
        paras
          .map((para) => para.trim())
          .filter(Boolean)
          .join(' '),
      )
      if (cell.nestedTables) nested.push(...cell.nestedTables)
    }
    if (cells.some(Boolean)) out.push(cells.join(CELL_SEPARATOR))
    for (const inner of nested) tableLines(inner, out)
  }
}

/** Text of the parsed document, as the reading view shows it. */
export function docxParsedText(parsed: DocxParsed): string {
  const lines: string[] = []
  for (const block of parsed.blocks) {
    if (block.hidden || block.invisibleMarker) continue
    if (block.table) {
      tableLines(block.table, lines)
      continue
    }
    if (block.type === 'image' || block.imageDataUrl) continue
    if (block.fieldDisplay?.kind === 'pageBreak') continue
    if (block.runs?.length) {
      lines.push(runText(block.runs))
      continue
    }
    lines.push(
      block.fieldDisplay?.left ??
        block.formulaDisplay?.tokens.join('') ??
        block.chartDisplay?.title ??
        block.previewText ??
        '',
    )
  }
  return tidy(lines)
}

/** A ProseMirror document as JSON (the flow editor's `getSaveInput().doc`). */
export interface DocxEditorJson {
  readonly type: string
  readonly text?: string
  readonly attrs?: Readonly<Record<string, unknown>>
  readonly marks?: readonly {
    readonly type: string
    readonly attrs?: Readonly<Record<string, unknown>>
  }[]
  readonly content?: readonly DocxEditorJson[]
}

const SKIPPED_NODES = new Set(['docInlineImage', 'docCellBoxes', 'docNoteRef'])
const TABLE_CELLS = new Set(['docTableCell', 'docTableHeader', 'tableCell', 'tableHeader'])

function hiddenText(node: DocxEditorJson): boolean {
  return (node.marks ?? []).some(
    (mark) => mark.type === 'del' || (mark.type === 'docTextStyle' && mark.attrs?.vanish === true),
  )
}

function inlineText(node: DocxEditorJson): string {
  if (node.type === 'text') return hiddenText(node) ? '' : (node.text ?? '').replace(MARKERS, '')
  if (node.type === 'hardBreak') return '\n'
  if (SKIPPED_NODES.has(node.type)) return ''
  return (node.content ?? []).map(inlineText).join('')
}

function isTextBlock(node: DocxEditorJson): boolean {
  return (node.content ?? []).some((child) => child.type === 'text' || child.type === 'hardBreak')
}

function blockLines(node: DocxEditorJson, out: string[]): void {
  if (SKIPPED_NODES.has(node.type)) return
  if (node.type === 'docNestedTable') {
    const model = node.attrs?.model as TableModel | null | undefined
    if (model?.rows) tableLines(model, out)
    return
  }
  if (node.type === 'docProtected') {
    if (node.attrs?.blockType === 'image') return
    const field = node.attrs?.fieldDisplay as { left?: string } | null | undefined
    const text = field?.left ?? (node.attrs?.previewText as string | undefined) ?? ''
    if (text) out.push(text)
    return
  }
  if (node.type === 'docTableRow' || node.type === 'tableRow') {
    const nested: string[] = []
    const cells = (node.content ?? [])
      .filter((cell) => TABLE_CELLS.has(cell.type))
      .map((cell) => {
        const parts: string[] = []
        for (const child of cell.content ?? []) {
          if (child.type === 'docNestedTable') blockLines(child, nested)
          else blockLines(child, parts)
        }
        return parts
          .map((part) => part.trim())
          .filter(Boolean)
          .join(' ')
      })
    if (cells.some(Boolean)) out.push(cells.join(CELL_SEPARATOR))
    out.push(...nested)
    return
  }
  if (node.type !== 'doc' && (isTextBlock(node) || !node.content?.length)) {
    out.push(inlineText(node))
    return
  }
  for (const child of node.content ?? []) blockLines(child, out)
}

/** Text of the flow editor's document (with its unsaved edits). */
export function docxEditorText(doc: DocxEditorJson): string {
  const lines: string[] = []
  blockLines(doc, lines)
  return tidy(lines)
}

function tidy(lines: readonly string[]): string {
  return lines
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Cuts the text into parts of at most `size` characters, at a line end where one is near. */
export function splitDocxText(text: string, size = DOCX_AI_UNIT_CHARS): string[] {
  const parts: string[] = []
  let rest = text
  while (rest.length > size) {
    const cut = rest.lastIndexOf('\n', size)
    if (cut > size / 2) {
      parts.push(rest.slice(0, cut))
      rest = rest.slice(cut + 1)
    } else {
      parts.push(rest.slice(0, size))
      rest = rest.slice(size)
    }
  }
  if (rest.trim()) parts.push(rest)
  return parts
}

function partTitle(part: string): string {
  const first =
    part
      .split('\n')
      .find((line) => line.trim())
      ?.trim() ?? ''
  return first.length > 60 ? `${first.slice(0, 60)}…` : first
}

/** The reader the read-only AI skill gets; `text()` is asked again on every use. */
export function createDocxAiReader(text: () => string): ReadOnlyDocReader {
  let last: { source: string; parts: string[]; units: ReadOnlyDocUnit[] } | null = null
  const current = () => {
    const source = text()
    if (last?.source !== source) {
      const parts = splitDocxText(source)
      last = {
        source,
        parts,
        units: parts.map((part, i) => ({ index: i + 1, title: partTitle(part) })),
      }
    }
    return last
  }
  return {
    kindLabel: 'Word document',
    unitNoun: 'part',
    context: () => current().source,
    units: () => current().units,
    readUnit(index) {
      const part = current().parts[index - 1]
      if (part === undefined) throw new Error(`There is no part ${index}.`)
      return part
    },
    hasText: () => current().source.trim() !== '',
  }
}
