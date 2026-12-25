import { useEffect, type RefObject } from 'react'
import { IconClose, IconFitWidth } from '../../components/MobileIcons'
import { IconMindmapChevronLeft, IconMindmapChevronRight } from '../../components/icons/mindmap'
import { IconButton, iconPx } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { useBackLayer } from '../../shell/backStack'
import { useEditorKeys } from '../../shell/EditorLayer'

export interface MindmapPresentChromeProps {
  readonly open: boolean
  readonly visible: boolean
  readonly overlayRef: RefObject<HTMLDivElement | null>
  readonly sheetIndex: number
  readonly sheetCount: number
  readonly onPrevSheet: () => void
  readonly onNextSheet: () => void
  readonly onFit: () => void
  readonly onClose: () => void
}

/**
 * Minimal overlay controls for fullscreen presentation mode: top-right close button and
 * bottom-center sheet navigation + zoom-fit dock. Handles Android Back and Esc/F5/PageUp/PageDown
 * hardware keys while letting pan, pinch zoom, and branch fold/unfold work on the map.
 */
export function MindmapPresentChrome({
  open,
  visible,
  overlayRef,
  sheetIndex,
  sheetCount,
  onPrevSheet,
  onNextSheet,
  onFit,
  onClose,
}: MindmapPresentChromeProps) {
  const { t } = useMobileLocale()
  const keysAreMine = useEditorKeys(overlayRef)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (!keysAreMine()) return
      if (e.key === 'Escape' || e.key === 'F5') {
        e.preventDefault()
        onClose()
      } else if (e.key === 'PageUp') {
        e.preventDefault()
        onPrevSheet()
      } else if (e.key === 'PageDown') {
        e.preventDefault()
        onNextSheet()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, keysAreMine, onClose, onPrevSheet, onNextSheet])

  if (!open) return null

  return (
    <div
      className="mindmap-present-chrome"
      data-hidden={visible ? undefined : 'true'}
      data-testid="mindmap-present-chrome"
    >
      <IconButton
        className="mindmap-present-close"
        label={t('mindmapPresentClose')}
        icon={<IconClose size={iconPx('m')} />}
        onClick={onClose}
        data-testid="mindmap-present-close"
      />
      <div className="mindmap-present-dock" data-testid="mindmap-present-dock">
        {sheetCount > 1 && (
          <>
            <IconButton
              label={t('mindmapPrevSheet')}
              icon={<IconMindmapChevronLeft size={iconPx('m')} />}
              disabled={sheetIndex <= 0}
              onClick={onPrevSheet}
              data-testid="mindmap-present-prev"
            />
            <span className="mindmap-present-sheet-label" data-testid="mindmap-present-counter">
              {t('mindmapPresentSheetOf', { current: sheetIndex + 1, total: sheetCount })}
            </span>
            <IconButton
              label={t('mindmapNextSheet')}
              icon={<IconMindmapChevronRight size={iconPx('m')} />}
              disabled={sheetIndex >= sheetCount - 1}
              onClick={onNextSheet}
              data-testid="mindmap-present-next"
            />
          </>
        )}
        <IconButton
          label={t('mindmapZoomFit')}
          icon={<IconFitWidth size={iconPx('m')} />}
          onClick={onFit}
          data-testid="mindmap-present-fit"
        />
      </div>
    </div>
  )
}
