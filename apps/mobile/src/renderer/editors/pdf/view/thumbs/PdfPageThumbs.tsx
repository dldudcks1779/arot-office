// The pages as small pictures, a press goes there: docked beside the document on wide windows
// (the shell's start panel) and in a bottom sheet on narrow ones. One list for both, in the
// viewer's own page order. It never changes the document; [Organize pages] does.
import './pageThumbs.css'
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import type { Params } from '@genoffice/i18n'
import { Sheet } from '../../../../components/Sheet'
import { PageThumbList } from '../../../../ds'
import type { MobileStringKey } from '../../../../i18n/strings'
import { subscribePagePresses, writingOnPages } from '../pagePresses'
import type { PdfPageNote } from './pageMarks'
import { attachSecondHand } from './secondHand'
import { createThumbDrawer, type ThumbDrawer, type ThumbSource } from './thumbDrawer'

export interface PdfPageThumbsProps {
  readonly source: ThumbSource
  /** Original index of each shown page, top to bottom. */
  readonly order: readonly number[]
  /** Place of the page on screen in `order`. */
  readonly current: number
  readonly notes?: ReadonlyMap<number, PdfPageNote>
  readonly t: (key: MobileStringKey, params?: Params) => string
  /** The page's original index. */
  readonly onPick: (pageIndex: number) => void
}

const Thumb = memo(function Thumb({
  drawer,
  pageIndex,
  number,
}: {
  readonly drawer: ThumbDrawer
  readonly pageIndex: number
  readonly number: number
}) {
  const ref = useRef<HTMLSpanElement | null>(null)
  useEffect(() => drawer.mount(pageIndex, ref.current!), [drawer, pageIndex])
  return (
    // the page number stands there until the picture is drawn
    <span ref={ref} className="m-pdf-thumb" data-page={pageIndex} data-number={number} />
  )
})

/** The list itself; `scroller` finds the element around it that scrolls. */
const PdfPageThumbList = memo(function PdfPageThumbList({
  source,
  order,
  current,
  notes,
  t,
  onPick,
  scroller,
}: PdfPageThumbsProps & { readonly scroller: string }) {
  const [drawer] = useState(createThumbDrawer)
  useEffect(() => drawer.setSource(source), [drawer, source])
  useEffect(() => drawer.start(), [drawer])

  const renderThumb = useCallback(
    (at: number) => <Thumb drawer={drawer} pageIndex={order[at]!} number={at + 1} />,
    [drawer, order],
  )
  const pick = useCallback((at: number) => onPick(order[at]!), [onPick, order])
  // the spoken name is the text on the cell, so voice control finds what a person reads there
  const name = (at: number) => t('homePageThumbCount', { n: at + 1 })
  return (
    <PageThumbList
      count={order.length}
      current={current}
      onPick={pick}
      cellKey={(at) => order[at]!}
      renderThumb={renderThumb}
      caption={name}
      cellLabel={name}
      note={(at) => notes?.get(order[at]!)?.text}
      dimmed={(at) => notes?.get(order[at]!)?.deleted ?? false}
      label={t('homePageThumbnails')}
      scroller={scroller}
      testId="pdf-page-thumbs"
    />
  )
})

/** The docked panel's content (wide windows). */
export function PdfPageThumbPanel({
  onPick,
  penDown,
  ...list
}: PdfPageThumbsProps & { readonly penDown?: () => boolean }) {
  /** Something was being written during the press: the hand beside the pen picks nothing. */
  const resting = useRef(false)
  const penDownRef = useRef(penDown)
  penDownRef.current = penDown
  const panelRef = useRef<HTMLDivElement | null>(null)
  useEffect(
    () =>
      attachSecondHand(
        panelRef.current!,
        () => resting.current || writingOnPages(penDownRef.current),
      ),
    [],
  )
  // the palm can land before the pen and lift after it
  useEffect(
    () =>
      subscribePagePresses(() => {
        if (writingOnPages(penDownRef.current)) resting.current = true
      }),
    [],
  )
  const pick = useCallback(
    (pageIndex: number) => {
      if (!resting.current && !writingOnPages(penDownRef.current)) onPick(pageIndex)
    },
    [onPick],
  )
  return (
    <div
      ref={panelRef}
      className="m-pdf-page-panel"
      data-testid="pdf-page-panel"
      onPointerDownCapture={() => {
        resting.current = writingOnPages(penDown)
      }}
      // a press without a pointer (the keyboard, a screen reader) is always meant
      onClickCapture={(e) => {
        if (e.detail === 0) resting.current = false
      }}
    >
      <PdfPageThumbList {...list} onPick={pick} scroller=".m-pdf-page-panel" />
    </div>
  )
}

/** The same list in a sheet (narrow windows); a press closes it and goes there. */
export function PdfPageThumbSheet({
  open,
  onClose,
  onPick,
  ...list
}: PdfPageThumbsProps & { readonly open: boolean; readonly onClose: () => void }) {
  const pick = useCallback(
    (pageIndex: number) => {
      onClose()
      onPick(pageIndex)
    },
    [onClose, onPick],
  )
  const { t } = list
  return (
    <Sheet
      open={open}
      title={t('homePageThumbnails')}
      closeLabel={t('cancel')}
      onClose={onClose}
      testId="pdf-page-thumb-sheet"
    >
      <PdfPageThumbList {...list} onPick={pick} scroller=".mobile-sheet-body" />
    </Sheet>
  )
}
