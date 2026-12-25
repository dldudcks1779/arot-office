import { useEffect, useState, type ReactElement } from 'react'
import {
  AiMark,
  aiPanelInitiallyOpen,
  aiSubscriptionText,
  effectiveAiPanelOpen,
  onAiRailClick,
  rememberAiPanelOpen,
  useSplitPaneRole,
} from '@genoffice/ui'
import '@genoffice/ui/ai-model-picker.css'
import '@genoffice/ui/ai-queue-strip.css'
import '@genoffice/ui/ai-usage.css'
import '@genoffice/ui/ai-panel-prefs.css'
import './ai-panel.css'
import '@genoffice/ui/ai-panel.css'
import { useI18n } from '../i18n/locale'
import { AiPanel } from './AiPanel'
import type { ImageAiHost } from './host'

const OPEN_KEY = 'imageapp.showAi'

export interface AiDockState {
  open: boolean
  toggle(): void
}

/** Whether the panel is open, for the dock and for the button in the ribbon. */
export function useAiDock(): AiDockState {
  const [wished, setWished] = useState(() => aiPanelInitiallyOpen(OPEN_KEY))
  useEffect(() => rememberAiPanelOpen(OPEN_KEY, wished), [wished])
  const { role, requestFocus } = useSplitPaneRole()
  const open = effectiveAiPanelOpen(wished, role)
  return {
    open,
    toggle: () => (open ? setWished(false) : onAiRailClick(role, wished, setWished, requestFocus)),
  }
}

export function AiDock({
  dock: { open, toggle },
  host,
  filePath,
}: {
  dock: AiDockState
  host: ImageAiHost
  filePath: string | null
}): ReactElement {
  const { lang, t } = useI18n()
  return (
    <div className={`ai-dock${open ? '' : ' collapsed'}`} data-ai-open={open}>
      {!open && (
        <button
          type="button"
          className="ai-rail ai-entry"
          data-tip={t('aiOpenAssistant')}
          aria-label={aiSubscriptionText(lang, 'aiAssistant')}
          onClick={toggle}
        >
          <AiMark size={18} />
        </button>
      )}
      <AiPanel host={host} filePath={filePath} onCollapse={toggle} />
    </div>
  )
}
