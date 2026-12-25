// The handwriting bar (spec S3, docs/plans/mobile-pdf-ink.md "approved layout"; pictures 01-06,
// changed 2026-12-22).
//
// One bar holds every edit tool; a press switches tools at once (no [Close] in between). On a
// medium window (600px and wider, a tablet held upright too) it is one row under the app bar,
// packed in the middle in groups, with names beside the tool pictures only when there is room. On
// a phone it is the one bottom bar: a base row and, behind [More tools], fold-out rows inside the
// same bar. The tools are drawn as tool pictures that show their color (toolPictures.tsx).
//
// A pen slot pressed again opens its window (tablet: under the bar; phone: over it); [Shapes]
// draws the last shape and, pressed again, opens the shape window; [Zoom writing] turns the zoom
// writing box on and off; the pen menu opens as a window on a tablet and as a sheet on a phone;
// the bar's [⋯] opens the document entries in a sheet. A tool may put a one-line hint by the bar
// (the lasso, while nothing is picked).
//
// Nothing here sits in the pages' flow: the bar is one dock in the stage column (above the pages
// on a tablet, after them on a phone) that keeps its height while tools change, and its windows
// are taken out of the flow, so turning tools on and off and opening windows never moves a page.
// Windows open on a click (never on a pointerup), so the press that opened one cannot close it.
import { ActionList, EditBar, iconPx, type ActionItem, type EditBarItem } from '../../../../ds'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Params } from '@genoffice/i18n'
import { Sheet } from '../../../../components/Sheet'
import type { MobileStringKey } from '../../../../i18n/strings'
import { useBackLayer } from '../../../../shell/backStack'
import type { EditorQuickActionItem } from '../../../../shell/EditorShell'
import type { PdfToolId } from '../../edit/types'
import {
  INK_BAR_NAMES_MIN_PX,
  INK_BAR_TABLET,
  inkPhoneRows,
  inkTabletRoom,
  inkTabletRow,
  type InkBarEntry,
} from './barLayout'
import { IconInkCollapse, IconInkExpand, IconInkMore } from './icons'
import { PenMenu } from './PenMenu'
import { presetLabel, PresetWindow } from './PresetWindow'
import { ShapesWindow } from './ShapesWindow'
import {
  EraserPicture,
  HandHighlighterPicture,
  LassoPicture,
  PenMenuPicture,
  PenPicture,
  ShapesPicture,
  SignPicture,
  TextBoxPicture,
  TextHighlighterPicture,
  ZoomWritingPicture,
} from './toolPictures'
import type { PdfInkState } from './types'
import type { InkStateActions } from './useInkState'

type T = (key: MobileStringKey, params?: Params) => string

/**
 * Which window of the bar is open: the chosen slot's, the shape choice, the pen menu, the tool's
 * own, or [⋯].
 */
export type InkWindow = 'preset' | 'shapes' | 'menu' | 'tool' | 'more' | null

const TOOL_LABELS: Readonly<Record<Exclude<PdfToolId, 'pen'>, MobileStringKey>> = {
  handHighlighter: 'pdfInkToolHandHighlighter',
  highlighter: 'pdfInkToolTextHighlighter',
  eraser: 'pdfInkToolEraser',
  lasso: 'pdfInkToolLasso',
  textbox: 'pdfInkToolTextBox',
  sign: 'pdfInkToolSign',
}

/** The picture of a bar tool; the two highlighters show the color they write with. */
function toolPicture(tool: Exclude<PdfToolId, 'pen'>, ink: PdfInkState): ReactNode {
  switch (tool) {
    case 'handHighlighter':
      return <HandHighlighterPicture color={ink.handHighlighter.color} />
    case 'highlighter':
      return <TextHighlighterPicture color={ink.textHighlighter.color} />
    case 'eraser':
      return <EraserPicture />
    case 'lasso':
      return <LassoPicture />
    case 'textbox':
      return <TextBoxPicture />
    case 'sign':
      return <SignPicture />
  }
}

export interface InkBarProps {
  readonly t: T
  /** 'top': a tablet row under the app bar; 'bottom': the phone's bottom bar. */
  readonly layout: 'top' | 'bottom'
  /** Names beside the tool icons (a wide tablet row), as far as a panel beside it leaves the room. */
  readonly showNames: boolean
  /** The window width, CSS px: a phone bar puts in each row only what fits. */
  readonly width: number
  readonly activeTool: PdfToolId | null
  readonly ink: PdfInkState
  readonly actions: InkStateActions
  /** The window of the tool that is on, when its feature has one. */
  readonly toolPanel: ReactNode | null
  /** The document entries of the bar's [⋯]. */
  readonly moreItems: readonly EditorQuickActionItem[]
  /** A one-line hint of the tool that is on, shown by the bar while no window is open. */
  readonly toolHint?: string | null
  /** Turns a tool on, or every tool off (the frame tells the feature). */
  onTool(tool: PdfToolId | null): void
}

export function InkBar(props: InkBarProps) {
  const { t, layout, width, activeTool, ink, actions, toolPanel, onTool } = props
  const [open, setOpen] = useState<InkWindow>(null)
  const [expanded, setExpanded] = useState(false)
  const dockRef = useRef<HTMLDivElement | null>(null)
  const phone = layout === 'bottom'
  // the page previews or the AI panel can take a good part of a wide window from the row
  const [rowWidth, setRowWidth] = useState(0)
  /** What its tools have of it, without the safe areas and [⋯]. */
  const [toolRoom, setToolRoom] = useState(0)
  useLayoutEffect(() => {
    const dock = dockRef.current
    if (!dock || typeof ResizeObserver === 'undefined') return
    const measure = () => {
      setRowWidth(dock.clientWidth)
      setToolRoom(dock.querySelector('.ds-edit-bar-scroll')?.clientWidth ?? 0)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(dock)
    measure()
    return () => observer.disconnect()
  }, [layout])
  const showNames = props.showNames && (rowWidth || width) >= INK_BAR_NAMES_MIN_PX
  // the pen menu and [⋯] are sheets on a phone ([⋯] on a tablet too); the rest float by the bar
  const inlineOpen =
    open === 'preset' || open === 'shapes' || open === 'tool' || (open === 'menu' && !phone)
  // [Shapes] is on while the pen draws a shape instead of strokes
  const shapesOn = activeTool === 'pen' && ink.shape !== null

  // a tool changed by anyone (a feature turning itself off) closes the window of the old one
  const lastTool = useRef(activeTool)
  useEffect(() => {
    if (lastTool.current === activeTool) return
    lastTool.current = activeTool
    setOpen((prev) => (prev === 'preset' || prev === 'shapes' || prev === 'tool' ? null : prev))
  }, [activeTool])
  // a drawn shape turns [Shapes] off (the pen writes strokes again): its window goes too
  useEffect(() => {
    if (!shapesOn) setOpen((prev) => (prev === 'shapes' ? null : prev))
  }, [shapesOn])
  // a tool window without content (its feature has none now) is not left open
  useEffect(() => {
    if (open === 'tool' && toolPanel === null) setOpen(null)
  }, [open, toolPanel])

  // Back closes a window (a tool on holds no history entry of its own: a save reloads the
  // document and turns the tools off without moving the history)
  useBackLayer(inlineOpen, () => setOpen(null))

  // a press anywhere outside the bar and its windows closes a window; the bar decides for itself
  useEffect(() => {
    if (!inlineOpen) return
    const outside = (e: PointerEvent) => {
      const dock = dockRef.current
      if (dock && e.target instanceof Node && dock.contains(e.target)) return
      setOpen(null)
    }
    window.addEventListener('pointerdown', outside, true)
    return () => window.removeEventListener('pointerdown', outside, true)
  }, [inlineOpen])

  const toggle = (which: Exclude<InkWindow, null>) =>
    setOpen((prev) => (prev === which ? null : which))
  const fold = () => setExpanded(false)

  // The chosen tool pressed again opens its window; pressed once more (window open) it closes
  // the window and turns the tool off, so the pages take finger taps again. A press outside or
  // Back closes the window only.
  const pressPreset = (index: number) => {
    if (activeTool === 'pen' && ink.presetIndex === index) {
      if (ink.shape !== null) {
        // the slot brings the pen back from a shape
        ink.setShape(null)
        setOpen(null)
      } else if (open === 'preset') {
        setOpen(null)
        onTool(null)
      } else {
        setOpen('preset')
      }
      return
    }
    actions.choosePreset(index)
    ink.setShape(null)
    setOpen(null)
    fold()
    onTool('pen')
  }

  // [Shapes] draws the last shape; pressed again it opens the shape window, once more it turns
  // the pen off like any tool
  const pressShapes = () => {
    if (shapesOn) {
      if (open !== 'shapes') setOpen('shapes')
      else {
        setOpen(null)
        ink.setShape(null)
        onTool(null)
      }
      return
    }
    ink.setShape(ink.lastShape)
    setOpen(null)
    fold()
    onTool('pen')
  }

  const pressZoom = () => {
    setOpen(null)
    fold()
    ink.setZoomWriting(!ink.zoomWriting)
  }

  const pressTool = (tool: Exclude<PdfToolId, 'pen'>) => {
    if (activeTool === tool) {
      if (toolPanel !== null && open !== 'tool') setOpen('tool')
      else {
        setOpen(null)
        onTool(null)
      }
      return
    }
    setOpen(null)
    fold()
    onTool(tool)
  }

  const itemOf = (entry: InkBarEntry): EditBarItem => {
    switch (entry.kind) {
      case 'separator':
        return { id: 'sep', kind: 'separator' }
      case 'preset': {
        const preset = ink.presets[entry.index]!
        const on = activeTool === 'pen' && !shapesOn && ink.presetIndex === entry.index
        return {
          id: `preset-${entry.index}`,
          kind: 'toggle',
          pressed: on,
          label: presetLabel(t, entry.index, preset),
          icon: (
            // the pen in the slot's color; its width (PDF points) at the lower end
            <span className="m-pdf-ink-slot" aria-hidden="true">
              <PenPicture kind={preset.kind} color={preset.color} />
              <span className="m-pdf-ink-slot-width">{preset.width}</span>
            </span>
          ),
          onPress: () => pressPreset(entry.index),
          testId: `pdf-ink-preset-${entry.index}`,
        }
      }
      case 'penMenu':
        return {
          id: 'penMenu',
          kind: 'disclosure',
          expanded: open === 'menu',
          label: t('pdfInkPenMenu'),
          icon: <PenMenuPicture />,
          onPress: () => {
            if (phone) fold()
            toggle('menu')
          },
          testId: 'pdf-ink-pen-menu',
        }
      case 'tool':
        return {
          id: entry.tool,
          kind: 'toggle',
          pressed: activeTool === entry.tool,
          label: t(TOOL_LABELS[entry.tool]),
          icon: toolPicture(entry.tool, ink),
          showLabel: showNames,
          onPress: () => pressTool(entry.tool),
          testId: `pdf-tool-${entry.tool}`,
        }
      case 'shapes':
        return {
          id: 'shapes',
          kind: 'toggle',
          pressed: shapesOn,
          label: t('pdfInkShapes'),
          icon: <ShapesPicture shape={ink.shape ?? ink.lastShape} />,
          showLabel: showNames,
          onPress: pressShapes,
          testId: 'pdf-ink-shapes',
        }
      case 'zoom':
        return {
          id: 'zoom',
          kind: 'toggle',
          pressed: ink.zoomWriting,
          label: t('pdfInkToolZoomWriting'),
          icon: <ZoomWritingPicture />,
          showLabel: showNames,
          onPress: pressZoom,
          testId: 'pdf-ink-zoom',
        }
      case 'more':
        return {
          id: 'more',
          kind: 'disclosure',
          expanded: open === 'more',
          label: t('pdfInkMore'),
          icon: <IconInkMore size={iconPx('m')} />,
          onPress: () => {
            fold()
            toggle('more')
          },
          testId: 'pdf-ink-more',
        }
    }
  }
  // separators need stable keys: number them by place
  const itemsOf = (entries: readonly InkBarEntry[], prefix: string): EditBarItem[] =>
    entries.map((entry, i) =>
      entry.kind === 'separator' ? { id: `${prefix}-sep-${i}`, kind: 'separator' } : itemOf(entry),
    )

  const index = ink.presetIndex
  const phoneRows = inkPhoneRows(width)
  const windows = (
    <>
      {open === 'preset' && (
        <PresetWindow
          t={t}
          index={index}
          preset={ink.presets[index]!}
          onChange={(preset) => actions.changePreset(index, preset)}
        />
      )}
      {open === 'shapes' && ink.shape !== null && (
        <ShapesWindow
          t={t}
          shape={ink.shape}
          onShape={(shape) => {
            ink.setShape(shape)
            setOpen(null)
          }}
        />
      )}
      {open === 'tool' && toolPanel !== null && (
        <div className="m-pdf-ink-window" data-testid="pdf-ink-tool-window">
          {toolPanel}
        </div>
      )}
      {open === 'menu' && !phone && (
        <div
          className="m-pdf-ink-window m-pdf-ink-menu-window"
          role="group"
          aria-label={t('pdfInkPenMenu')}
          data-testid="pdf-ink-pen-menu-window"
        >
          <div className="m-pdf-ink-window-head">
            <span className="m-pdf-ink-window-title">{t('pdfInkPenMenu')}</span>
            <span className="m-pdf-ink-window-hint">{t('pdfInkPenMenuHint')}</span>
          </div>
          {menuBody(2)}
        </div>
      )}
      {open === null && props.toolHint && (
        <div className="m-pdf-ink-hint" role="status" data-testid="pdf-ink-hint">
          {props.toolHint}
        </div>
      )}
    </>
  )

  function menuBody(columns: 1 | 2) {
    return (
      <PenMenu
        t={t}
        columns={columns}
        settings={ink.settings}
        fingerDraws={ink.penPrefs.fingerDraws}
        fingerTapUndo={ink.fingerTapUndo}
        onSetting={actions.setSetting}
        onFingerDraws={actions.setFingerDraws}
        onFingerTapUndo={actions.setFingerTapUndo}
      />
    )
  }

  const tablet = inkTabletRow(toolRoom || inkTabletRoom(rowWidth || width), (entry) =>
    entry.kind === 'tool'
      ? activeTool === entry.tool
      : entry.kind === 'shapes'
        ? shapesOn
        : ink.zoomWriting,
  )
  const foldedTools: EditorQuickActionItem[] = phone
    ? []
    : tablet.folded.flatMap((entry) => {
        const item = itemOf(entry)
        return 'onPress' in item ? [item] : []
      })
  const moreRows: ActionItem[] = [...foldedTools, ...props.moreItems].map((item) => ({
    id: item.id,
    label: item.label,
    icon: item.icon ?? <IconInkMore size={iconPx('m')} />,
    disabled: item.disabled,
    testId: `pdf-ink-more-${item.id}`,
    onSelect: () => {
      setOpen(null)
      item.onPress()
    },
  }))

  const sheets = (
    <>
      {phone && (
        <Sheet
          open={open === 'menu'}
          title={t('pdfInkPenMenu')}
          closeLabel={t('cancel')}
          onClose={() => setOpen(null)}
          testId="pdf-ink-pen-menu-sheet"
        >
          {menuBody(1)}
        </Sheet>
      )}
      <Sheet
        open={open === 'more'}
        title={t('pdfInkMore')}
        closeLabel={t('cancel')}
        onClose={() => setOpen(null)}
        testId="pdf-ink-more-sheet"
      >
        <ActionList items={moreRows} testId="pdf-ink-more-list" />
      </Sheet>
    </>
  )

  // the sheets stay out of the dock: its stacking context would hold them under the app bar
  if (!phone) {
    return (
      <>
        <div className="m-pdf-ink-dock" data-layout="top" ref={dockRef} data-testid="pdf-ink-dock">
          <EditBar
            label={t('pdfInkBar')}
            edge="top"
            items={itemsOf(tablet.items, 'main')}
            trailing={itemsOf(INK_BAR_TABLET.trailing, 'end')}
            testId="pdf-ink-bar"
          />
          {windows}
        </div>
        {sheets}
      </>
    )
  }
  return (
    <>
      <div className="m-pdf-ink-dock" data-layout="bottom" ref={dockRef} data-testid="pdf-ink-dock">
        {windows}
        {expanded &&
          phoneRows.extraRows.map((row, r) => (
            <div key={r} className="m-pdf-ink-extra-row">
              <EditBar
                label={t('pdfInkMoreTools')}
                items={itemsOf(row, `extra${r}`)}
                testId={r === 0 ? 'pdf-ink-extra-row' : `pdf-ink-extra-row-${r}`}
              />
            </div>
          ))}
        <EditBar
          label={t('pdfInkBar')}
          items={itemsOf(phoneRows.base, 'base')}
          trailing={[
            {
              id: 'expand',
              kind: 'disclosure',
              expanded,
              label: expanded ? t('pdfInkFold') : t('pdfInkMoreTools'),
              icon: expanded ? (
                <IconInkCollapse size={iconPx('m')} />
              ) : (
                <IconInkExpand size={iconPx('m')} />
              ),
              onPress: () => setExpanded((on) => !on),
              testId: 'pdf-ink-expand',
            },
          ]}
          testId="pdf-ink-bar"
        />
      </div>
      {sheets}
    </>
  )
}
