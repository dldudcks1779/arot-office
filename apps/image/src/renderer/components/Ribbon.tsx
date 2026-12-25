import { useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import { AiMark, QuickPrintButton, aiSubscriptionText } from '@genoffice/ui'
import { useI18n, type StringKey } from '../i18n/locale'
import { IconButton } from './controls'
import type { IconName } from './icons'

const DRAW_TOOLS = ['text', 'arrow', 'box', 'number', 'pen', 'marker'] as const
export type DrawTool = (typeof DRAW_TOOLS)[number]

export function isDrawTool(tool: Tool | null): tool is DrawTool {
  return (DRAW_TOOLS as readonly (Tool | null)[]).includes(tool)
}

const GROUPS = [
  ['crop', 'turn', 'resize'],
  ['adjust', 'cutout', 'erase'],
  DRAW_TOOLS,
  ['mosaic', 'faces'],
  ['many', 'info'],
] as const

export type Tool = (typeof GROUPS)[number][number]

export const TOOL_LABEL = {
  crop: 'toolCrop',
  turn: 'toolTurn',
  resize: 'toolResize',
  adjust: 'toolAdjust',
  cutout: 'toolCutout',
  erase: 'toolErase',
  text: 'toolText',
  arrow: 'toolArrow',
  box: 'toolBox',
  number: 'toolNumber',
  pen: 'toolPen',
  marker: 'toolMarker',
  mosaic: 'toolMosaic',
  faces: 'toolFaces',
  many: 'toolMany',
  info: 'toolInfo',
} satisfies Record<Tool, StringKey>

/** Whether the names of the tools have no room beside their pictures. */
function useCrowded(): [(element: HTMLDivElement | null) => void, boolean] {
  const [bar, setBar] = useState<HTMLDivElement | null>(null)
  const [crowded, setCrowded] = useState(false)
  /** what the bar takes with the names on it */
  const full = useRef(0)
  useLayoutEffect(() => {
    if (!bar) return
    const look = () => {
      if (!crowded) full.current = bar.scrollWidth
      setCrowded(full.current > bar.clientWidth)
    }
    look()
    const watch = new ResizeObserver(look)
    watch.observe(bar)
    return () => watch.disconnect()
  }, [bar, crowded])
  return [setBar, crowded]
}

export function Ribbon({
  tool,
  ready,
  editable,
  canUndo,
  canRedo,
  status,
  ai,
  onTool,
  onSave,
  onSaveAs,
  onUndo,
  onRedo,
  onCopy,
  onPaste,
  onAskPrint,
  onPrintNow,
  onNotice,
}: {
  tool: Tool | null
  ready: boolean
  /** false while a moving picture is only being watched */
  editable: boolean
  canUndo: boolean
  canRedo: boolean
  status: string
  /** null while AI is turned off in the settings */
  ai: { open: boolean; toggle(): void } | null
  onTool(tool: Tool | null): void
  onSave(): void
  onSaveAs(): void
  onUndo(): void
  onRedo(): void
  onCopy(): void
  /** the picture on the clipboard, in a tab of its own */
  onPaste(): void
  /** opens the print dialog, on the destination picked in the button's menu */
  onAskPrint(destination?: string): void
  /** straight to the printer, without the dialog */
  onPrintNow(printer: string): Promise<void>
  onNotice(text: string): void
}): ReactElement {
  const { lang, t } = useI18n()
  const { layout } = window.imageApi.print
  const [bar, crowded] = useCrowded()
  const quick = (icon: IconName, label: string, kbd: string, on: boolean, run: () => void) => (
    <IconButton icon={icon} label={label} kbd={kbd} disabled={!on} onClick={run} />
  )
  return (
    <header className="im-ribbon">
      <div className="im-quick">
        {quick('save', t('save'), 'Ctrl+S', ready, onSave)}
        <button type="button" className="im-text-btn" disabled={!ready} onClick={onSaveAs}>
          {t('saveAs')}
        </button>
        {quick('undo', t('undo'), 'Ctrl+Z', canUndo, onUndo)}
        {quick('redo', t('redo'), 'Ctrl+Y', canRedo, onRedo)}
        <QuickPrintButton
          lang={lang}
          disabled={!ready}
          listPrinters={layout.listPrinters}
          prefStore={layout}
          onOpenDialog={onAskPrint}
          onQuickPrint={onPrintNow}
          onNoPrinter={onNotice}
        />
        {quick('copy', t('copy'), 'Ctrl+C', ready, onCopy)}
        {quick('paste', t('pasteNew'), 'Ctrl+V', true, onPaste)}
        <span className="im-save-status" aria-live="polite">
          {status}
        </span>
      </div>
      <div ref={bar} className="im-tools" role="toolbar" aria-label={t('appName')}>
        {ai && (
          <div className="im-group">
            <button
              type="button"
              className={`im-tool im-tool-ai labelled${ai.open ? ' active' : ''}`}
              aria-pressed={ai.open}
              onClick={ai.toggle}
            >
              <AiMark size={20} />
              <span>{aiSubscriptionText(lang, 'aiAssistant')}</span>
            </button>
          </div>
        )}
        {GROUPS.map((group) => (
          <div className="im-group" key={group[0]}>
            {group.map((name) => (
              <IconButton
                key={name}
                icon={name}
                label={t(TOOL_LABEL[name])}
                showLabel={!crowded}
                active={tool === name}
                disabled={!ready || (!editable && name !== 'info')}
                onClick={() => onTool(tool === name ? null : name)}
              />
            ))}
          </div>
        ))}
      </div>
    </header>
  )
}
