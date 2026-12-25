// The annotation list sheet (spec 3.7), from [More] while viewing and editing (also on a
// document that cannot be edited). Rows come from annotList.ts: highlights, underlines,
// squiggles, strikeouts, memos and text boxes (ink spec S15, the box's first line),
// saved or pending, anyone's, in page order and top to bottom, a linked highlight + memo
// as one row, nothing of a page marked for deletion.
// Pages are read one at a time while the sheet is open, with a progress line, and the
// reading stops when it closes (no fixed page cap; a later open goes on where it was).
// A tap on a row hands it to `onGo` (the feature closes the sheet, scrolls there and
// marks the place); while editing each row has [Delete] (undo brings it back).
import { useEffect, useMemo, useState } from 'react'
import { EmptyState, IconButton, LinearProgress, iconPx } from '../../../../ds'
import { Sheet } from '../../../../components/Sheet'
import { IconInkTextBox } from '../ink/icons'
import type { EditSnapshot, PdfFeatureContext } from '../../edit/types'
import type { PdfOpenedDocument } from '../../view'
import {
  collectAnnotList,
  createAnnotListLoader,
  type AnnotListPage,
  type AnnotListRow,
} from './annotList'
import { MARKUP_LABEL, SlotGlyph } from './HighlighterPanel'
import { IconAnnotDelete, IconAnnotList, IconAnnotNote } from './icons'

/** How long (ms) the place a row leads to stays marked. Tunable. */
export const ANNOT_LIST_FLASH_MS = 1600

/** Read pages reach the screen at most this often (ms) while the list fills. Tunable. */
const COMMIT_EVERY_MS = 50

export interface AnnotListSheetProps {
  readonly open: boolean
  readonly model: PdfOpenedDocument
  readonly edits: EditSnapshot
  /** Edit mode on an editable document: rows get [Delete]. */
  readonly editing: boolean
  readonly t: PdfFeatureContext['t']
  readonly onGo: (row: AnnotListRow) => void
  readonly onDelete: (row: AnnotListRow) => void
  readonly onClose: () => void
}

/** A document color with some transparency, for a row's kind chip. */
const tint = (c: readonly number[]): string =>
  `rgb(${c.map((v) => Math.round(v * 255)).join(' ')} / 0.3)`

interface Filling {
  readonly done: number
  readonly total: number
}

/** Pages read so far (kept while the sheet is closed) and the reading while it is open. */
function useListPages(open: boolean, model: PdfOpenedDocument, edits: EditSnapshot) {
  const loader = useMemo(() => createAnnotListLoader(model.proxy), [model])
  const [pages, setPages] = useState<ReadonlyMap<number, AnnotListPage>>(() => new Map())
  const [filling, setFilling] = useState<Filling | null>(null)
  // a reloaded document (after a save) is read again from its first page
  const [forModel, setForModel] = useState(model)
  if (forModel !== model) {
    setForModel(model)
    setPages(new Map())
    setFilling(null)
  }
  // the pages to list, in reading order: a page deleted, restored or moved while the
  // sheet is open starts the reading again, which reuses every page already read
  const { order, deleted } = edits
  const wantedKey = useMemo(
    () => (order ?? model.pages.map((_, i) => i)).filter((p) => !deleted.has(p)).join(','),
    [order, deleted, model],
  )

  useEffect(() => {
    if (!open) {
      setFilling(null)
      return
    }
    const wanted = wantedKey === '' ? [] : wantedKey.split(',').map(Number)
    let cancelled = false
    let done = wanted.filter((p) => loader.page(p) !== undefined).length
    const todo = wanted.filter((p) => loader.page(p) === undefined)
    const known = new Map<number, AnnotListPage>()
    for (const p of wanted) {
      const page = loader.page(p)
      if (page) known.set(p, page)
    }
    setPages(known)
    setFilling(todo.length > 0 ? { done, total: wanted.length } : null)
    if (todo.length === 0) return
    void (async () => {
      let batch = new Map<number, AnnotListPage>()
      let last = Date.now()
      const commit = () => {
        const add = batch
        batch = new Map()
        last = Date.now()
        setPages((prev) => new Map([...prev, ...add]))
        setFilling(done < wanted.length ? { done, total: wanted.length } : null)
      }
      for (const p of todo) {
        let page: AnnotListPage
        try {
          page = await loader.load(p)
        } catch {
          // an unreadable page adds no rows of its own
          if (cancelled) return
          done++
          continue
        }
        if (cancelled) return
        batch.set(p, page)
        done++
        if (Date.now() - last >= COMMIT_EVERY_MS) commit()
      }
      if (!cancelled) commit()
    })()
    return () => {
      cancelled = true
    }
  }, [open, loader, wantedKey])

  return { pages, filling }
}

export function AnnotListSheet(props: AnnotListSheetProps) {
  const { open, model, edits, editing, t } = props
  const { pages, filling } = useListPages(open, model, edits)
  const rows = useMemo(() => (open ? collectAnnotList({ edits, pages }) : []), [open, edits, pages])

  const groups: { pageIndex: number; rows: AnnotListRow[] }[] = []
  for (const row of rows) {
    const last = groups.at(-1)
    if (last?.pageIndex === row.pageIndex) last.rows.push(row)
    else groups.push({ pageIndex: row.pageIndex, rows: [row] })
  }

  const kindLabel = (row: AnnotListRow): string =>
    row.kind === 'note'
      ? t('pdfAnnotMemo')
      : row.kind === 'freetext'
        ? t('pdfEditTextBox')
        : t(MARKUP_LABEL[row.kind])

  const chipGlyph = (row: AnnotListRow, memoChip: boolean) => {
    if (memoChip) return <IconAnnotNote size={iconPx('m')} />
    if (row.kind === 'freetext') return <IconInkTextBox size={iconPx('m')} />
    if (row.kind === 'note') return null
    return <SlotGlyph kind={row.kind} color={row.color} sample={t('pdfAnnotSlotSample')} />
  }

  const renderRow = (row: AnnotListRow) => {
    const memoChip = row.kind === 'note' || row.linked
    // a text box shows its first line; a blank one shows its kind
    const main = row.area
      ? t('pdfAnnotListArea')
      : row.kind === 'note'
        ? null
        : row.kind === 'freetext'
          ? (row.text ?? kindLabel(row))
          : row.text
    const meta = [
      row.author ?? null,
      row.linked && row.kind !== 'note' && row.kind !== 'freetext'
        ? t('pdfAnnotListLinked', { kind: t(MARKUP_LABEL[row.kind]) })
        : null,
    ]
      .filter((part): part is string => !!part)
      .join(' · ')
    return (
      <li
        key={row.id}
        className="m-pdf-annot-list-row"
        data-testid="pdf-annot-list-row"
        data-kind={row.kind}
        data-linked={row.linked ? 'true' : undefined}
      >
        <button
          type="button"
          className="m-pdf-annot-list-go"
          onClick={() => props.onGo(row)}
          data-testid="pdf-annot-list-go"
        >
          <span
            className="m-pdf-annot-list-chip"
            style={
              memoChip || row.kind === 'highlight' ? { background: tint(row.color) } : undefined
            }
            aria-hidden="true"
          >
            {chipGlyph(row, memoChip)}
          </span>
          <span className="m-pdf-annot-list-text">
            <span className="mobile-sr-only">{kindLabel(row)}</span>
            {main && <span className="m-pdf-annot-list-marked">{main}</span>}
            {row.noteContents && <span className="m-pdf-annot-list-memo">{row.noteContents}</span>}
            {meta && (
              <span className="m-pdf-annot-list-meta" data-testid="pdf-annot-list-meta">
                {meta}
              </span>
            )}
          </span>
        </button>
        {editing && (
          <IconButton
            label={`${t('pdfAnnotListDelete')}: ${kindLabel(row)}`}
            icon={<IconAnnotDelete size={iconPx('m')} />}
            onClick={() => props.onDelete(row)}
            data-testid="pdf-annot-list-delete"
          />
        )}
      </li>
    )
  }

  return (
    <Sheet
      open={open}
      title={t('pdfAnnotList')}
      closeLabel={t('cancel')}
      onClose={props.onClose}
      testId="pdf-annot-list-sheet"
    >
      <div className="m-pdf-annot-list">
        {filling && (
          <div className="m-pdf-annot-list-filling" data-testid="pdf-annot-list-loading">
            <p className="m-pdf-sheet-note" role="status">
              {t('pdfAnnotListLoading', { done: filling.done, total: filling.total })}
            </p>
            <LinearProgress
              label={t('pdfAnnotList')}
              value={filling.total > 0 ? filling.done / filling.total : undefined}
            />
          </div>
        )}
        {!filling && rows.length === 0 && (
          <EmptyState
            icon={<IconAnnotList size={iconPx('xl')} />}
            title={t('pdfAnnotListEmpty')}
            testId="pdf-annot-list-empty"
          />
        )}
        {groups.map((group) => (
          <section key={group.pageIndex} className="m-pdf-annot-list-group">
            <h3 className="mobile-section-heading" data-testid="pdf-annot-list-page">
              {t('pdfViewPageLabel', { page: group.pageIndex + 1 })}
            </h3>
            <ul className="m-pdf-annot-list-block">{group.rows.map(renderRow)}</ul>
          </section>
        ))}
      </div>
    </Sheet>
  )
}
