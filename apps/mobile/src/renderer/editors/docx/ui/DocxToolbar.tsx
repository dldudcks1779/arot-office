import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  IconBold,
  IconItalic,
  IconKeyboardHide,
  IconList,
  IconNumberedList,
  IconPlus,
  IconTable,
  IconTextFormat,
  IconUnderline,
} from '../../../components/MobileIcons'
import { Sheet } from '../../../components/Sheet'
import { EditBar, iconPx, type EditBarItem } from '../../../ds'
import { useMobileLocale } from '../../../i18n'
import type { DocxSelectionState, DocxToolbarProps } from '../contract'
import { createDocxCompositionGuard } from './compositionGuard'
import { FormatPanel, InsertPanel, TablePanel } from './DocxToolbarPanels'
import './docxToolbar.css'

type Panel = 'format' | 'insert' | 'table'

const ICON = iconPx('m')

export function DocxToolbar({ handle, pickImage }: DocxToolbarProps) {
  const { t } = useMobileLocale()
  const [selection, setSelection] = useState(() => handle.getSelectionState())
  const [panel, setPanel] = useState<Panel | null>(null)
  const [imageState, setImageState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const [keyboardOpen, setKeyboardOpen] = useState(false)
  const panelId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const composition = useRef<ReturnType<typeof createDocxCompositionGuard> | null>(null)
  const imageRequest = useRef<object | null>(null)
  const close = useCallback(() => setPanel(null), [])

  useLayoutEffect(() => {
    const node = rootRef.current
    if (!node) return
    const doc = node.ownerDocument
    const stage = node.closest<HTMLElement>('.mobile-editor-stage') ?? doc
    const guard = createDocxCompositionGuard(stage)
    composition.current = guard
    setPanel(null)
    setImageState('idle')
    const updateSelection = (next: DocxSelectionState) => {
      setSelection(next)
      if (!next.inTable) setPanel((old) => (old === 'table' ? null : old))
    }
    const unsubscribe = handle.onSelectionChange(updateSelection)
    updateSelection(handle.getSelectionState())
    return () => {
      unsubscribe()
      guard.dispose()
      composition.current = null
      imageRequest.current = null
    }
  }, [handle])

  useLayoutEffect(() => {
    const node = rootRef.current
    const doc = node?.ownerDocument
    const view = doc?.defaultView
    if (!node || !doc || !view) return
    const root = doc.documentElement
    const stage = node.closest('.mobile-editor-stage') ?? doc
    let width = view.innerWidth
    let fullHeight = view.innerHeight
    const read = () => {
      const active = doc.activeElement
      const editing =
        active instanceof HTMLElement && active.isContentEditable && stage.contains(active)
      if (width !== view.innerWidth || !editing) {
        width = view.innerWidth
        fullHeight = view.innerHeight
      }
      fullHeight = Math.max(fullHeight, view.innerHeight)
      // In an Android WebView with adjustResize the bar already moves with the layout.
      const resized = fullHeight - view.innerHeight >= 48
      const inset = Number.parseFloat(root.style.getPropertyValue('--m-kb'))
      setKeyboardOpen(editing && (resized || inset > 0))
    }
    read()
    const observer = new MutationObserver(read)
    observer.observe(root, { attributeFilter: ['style'] })
    view.addEventListener('resize', read)
    doc.addEventListener('focusin', read)
    doc.addEventListener('focusout', read)
    return () => {
      observer.disconnect()
      view.removeEventListener('resize', read)
      doc.removeEventListener('focusin', read)
      doc.removeEventListener('focusout', read)
    }
  }, [])

  const commands = handle.commands
  const run = (action: () => void, allowed?: (state: DocxSelectionState) => boolean) => {
    composition.current?.run(() => {
      if (!allowed || allowed(handle.getSelectionState())) action()
    })
  }
  const insertImage = async () => {
    if (imageRequest.current) return
    const request = {}
    imageRequest.current = request
    setImageState('busy')
    let failed = false
    try {
      const image = await pickImage()
      if (!image || imageRequest.current !== request) return
      await commands.insertImage(image.bytes, image.mime, image.name)
      if (imageRequest.current === request) setPanel((old) => (old === 'insert' ? null : old))
    } catch {
      failed = true
    } finally {
      if (imageRequest.current === request) {
        setImageState(failed ? 'failed' : 'idle')
        imageRequest.current = null
      }
    }
  }
  const hideKeyboard = () => {
    const active = rootRef.current?.ownerDocument.activeElement
    if (active instanceof HTMLElement && active.isContentEditable) active.blur()
  }

  const toggle = (
    id: string,
    label: string,
    icon: ReactNode,
    pressed: boolean,
    action: () => void,
  ): EditBarItem => ({ id, kind: 'toggle', label, icon, pressed, onPress: () => run(action) })
  const opener = (id: Panel, label: string, icon: ReactNode): EditBarItem => ({
    id,
    kind: 'disclosure',
    label,
    icon,
    expanded: panel === id,
    controls: panel === id ? panelId : undefined,
    onPress: () => setPanel((old) => (old === id ? null : id)),
  })
  const items: EditBarItem[] = [
    toggle('bold', t('bold'), <IconBold size={ICON} />, selection.bold, () =>
      commands.toggleBold(),
    ),
    toggle('italic', t('italic'), <IconItalic size={ICON} />, selection.italic, () =>
      commands.toggleItalic(),
    ),
    toggle('underline', t('underline'), <IconUnderline size={ICON} />, selection.underline, () =>
      commands.toggleUnderline(),
    ),
    toggle(
      'bullet-list',
      t('bulletList'),
      <IconList size={ICON} />,
      selection.list === 'bullet',
      () => commands.toggleList('bullet'),
    ),
    toggle(
      'numbered-list',
      t('numberedList'),
      <IconNumberedList size={ICON} />,
      selection.list === 'ordered',
      () => commands.toggleList('ordered'),
    ),
  ]
  if (selection.inTable) {
    items.push(opener('table', t('docxUiTable'), <IconTable size={ICON} />))
  }
  const trailing: EditBarItem[] = [
    opener('insert', t('insertPanel'), <IconPlus size={ICON} />),
    opener('format', t('formatPanel'), <IconTextFormat size={ICON} />),
  ]
  if (keyboardOpen) {
    trailing.push({
      id: 'hide-keyboard',
      label: t('hideKeyboard'),
      icon: <IconKeyboardHide size={ICON} />,
      onPress: hideKeyboard,
    })
  }

  return (
    <div
      ref={rootRef}
      className="docx-toolbar"
      // the bar keeps the text focus itself; this covers the buttons of the sheet
      onPointerDownCapture={(event) => {
        if (event.target instanceof Element && event.target.closest('button'))
          event.preventDefault()
      }}
    >
      <EditBar label={t('docxUiToolbar')} items={items} trailing={trailing} aboveKeyboard />
      <Sheet
        open={panel !== null}
        title={t(
          panel === 'table' ? 'docxUiTable' : panel === 'insert' ? 'insertPanel' : 'formatPanel',
        )}
        onClose={close}
        closeLabel={t('docxUiClose')}
        modal={false}
        initialDetent={panel === 'format' ? 'medium' : 'auto'}
        testId="docx-toolbar-sheet"
      >
        <div id={panelId} className="docx-panel">
          {panel === 'format' && (
            <FormatPanel commands={commands} selection={selection} run={run} />
          )}
          {panel === 'insert' && (
            <InsertPanel
              onTable={(rows, columns) =>
                run(() => {
                  commands.insertTable(rows, columns)
                  close()
                })
              }
              onImage={() => run(() => void insertImage())}
              imageBusy={imageState === 'busy'}
              imageFailed={imageState === 'failed'}
            />
          )}
          {panel === 'table' && (
            <TablePanel
              commands={commands}
              run={(action) => run(action, (state) => state.inTable)}
            />
          )}
        </div>
      </Sheet>
    </div>
  )
}
