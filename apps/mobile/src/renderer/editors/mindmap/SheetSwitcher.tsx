import { useRef, useState } from 'react'
import { IconPlus } from '../../components/MobileIcons'
import { Sheet } from '../../components/Sheet'
import { Button, IconButton, StickyActions, iconPx } from '../../ds'
import { useMobileLocale } from '../../i18n'
import type { SheetTab } from '../../../../../mindmap/src/renderer/document/session'

export interface MindmapSheetSwitcherProps {
  readonly tabs: readonly SheetTab[]
  readonly activeKey: string
  readonly editable: boolean
  readonly onSelect: (key: string) => void
  readonly onAdd: () => void
  readonly onRename: (key: string, title: string) => void
  readonly onDelete: (key: string) => void
}

/**
 * 48px horizontal sheet switcher bar with 24px edge padding (protecting Android back gestures).
 * Hidden in view mode when the file has only one sheet; always shown in edit mode with `+`.
 */
export function MindmapSheetSwitcher({
  tabs,
  activeKey,
  editable,
  onSelect,
  onAdd,
  onRename,
  onDelete,
}: MindmapSheetSwitcherProps) {
  const { t } = useMobileLocale()
  const [manageTab, setManageTab] = useState<SheetTab | null>(null)
  const [draftTitle, setDraftTitle] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const composingRef = useRef(false)

  if (!editable && tabs.length < 2) return null

  const openManage = (tab: SheetTab) => {
    composingRef.current = false
    setManageTab(tab)
    setDraftTitle(tab.title)
    setConfirmDelete(false)
  }

  const closeManage = () => {
    composingRef.current = false
    setManageTab(null)
    setConfirmDelete(false)
  }

  const submitRename = () => {
    if (!manageTab) return
    const next = draftTitle.trim()
    if (next && next !== manageTab.title) {
      onRename(manageTab.key, next)
    }
    closeManage()
  }

  const canDelete = tabs.length > 1

  return (
    <>
      <div
        className="mindmap-sheet-bar"
        role="tablist"
        aria-label={t('mindmapSheetTabs')}
        data-testid="mindmap-sheet-bar"
      >
        <div className="mindmap-sheet-tabs">
          {tabs.map((tab, index) => {
            const active = tab.key === activeKey
            const label = tab.title || t('mindmapSheetDefaultName', { n: index + 1 })
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                className="mindmap-sheet-tab"
                data-testid={`mindmap-sheet-tab-${index}`}
                onClick={() => {
                  if (active && editable) openManage(tab)
                  else onSelect(tab.key)
                }}
              >
                <span className="mindmap-sheet-tab-text">{label}</span>
              </button>
            )
          })}
          {editable && (
            <IconButton
              label={t('mindmapSheetAdd')}
              icon={<IconPlus size={iconPx('s')} />}
              onClick={onAdd}
              className="mindmap-sheet-add-btn"
              data-testid="mindmap-sheet-add"
            />
          )}
        </div>
      </div>

      <Sheet
        open={manageTab !== null}
        title={t('mindmapSheetActions')}
        closeLabel={t('cancel')}
        onClose={closeManage}
        initialDetent="auto"
        testId="mindmap-sheet-manage-sheet"
      >
        {manageTab && !confirmDelete && (
          <div className="mindmap-field-sheet">
            <label className="mindmap-field-label" htmlFor="mindmap-sheet-name-input">
              {t('mindmapSheetRename')}
            </label>
            <input
              id="mindmap-sheet-name-input"
              type="text"
              className="mindmap-text-input"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              onCompositionStart={() => {
                composingRef.current = true
              }}
              onCompositionEnd={() => {
                composingRef.current = false
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || composingRef.current || e.nativeEvent.isComposing) return
                e.preventDefault()
                submitRename()
              }}
              data-testid="mindmap-sheet-name-input"
            />
            {!canDelete && <p className="mindmap-field-hint">{t('mindmapLastSheetNote')}</p>}
            <StickyActions>
              <Button
                variant="danger"
                disabled={!canDelete}
                onClick={() => setConfirmDelete(true)}
                data-testid="mindmap-sheet-delete-btn"
              >
                {t('mindmapSheetDelete')}
              </Button>
              <Button
                variant="primary"
                disabled={!draftTitle.trim()}
                onClick={submitRename}
                data-testid="mindmap-sheet-rename-ok"
              >
                {t('mindmapOk')}
              </Button>
            </StickyActions>
          </div>
        )}
        {manageTab && confirmDelete && (
          <div className="mindmap-field-sheet" data-testid="mindmap-sheet-delete-confirm">
            <p className="mindmap-confirm-title">{t('mindmapDeleteSheetTitle')}</p>
            <p className="mindmap-field-hint">
              {t('mindmapDeleteSheetBody', { name: manageTab.title })}
            </p>
            <StickyActions>
              <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  const key = manageTab.key
                  closeManage()
                  onDelete(key)
                }}
                data-testid="mindmap-sheet-delete-confirm-btn"
              >
                {t('mindmapDelete')}
              </Button>
            </StickyActions>
          </div>
        )}
      </Sheet>
    </>
  )
}
