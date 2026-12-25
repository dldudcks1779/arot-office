/**
 * Where the AI panel meets the editor: the dock at the right end of the
 * editing frame (the rail while it is collapsed) and its open state.
 */
import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import {
  AiMark,
  aiPanelInitiallyOpen,
  applyAiPanelPrefs,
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
import type { VideoAiHost } from './video-skill'

/** Remembers whether the panel was open, like the other editors (`<app>.showAi`). */
const OPEN_KEY = 'videoapp.showAi'

export interface VideoAiDockProps {
  host: VideoAiHost
  /** the project's folder; null while it opens */
  projectPath: string | null
}

/**
 * The panel at the right end of the editor, or its rail while collapsed; the
 * panel stays mounted either way, so a run and its chat survive.
 */
export function VideoAiDock({ host, projectPath }: VideoAiDockProps): ReactElement {
  const { t } = useI18n()
  const { role, requestFocus } = useSplitPaneRole()
  const [wanted, setWanted] = useState(() => aiPanelInitiallyOpen(OPEN_KEY))
  useEffect(() => rememberAiPanelOpen(OPEN_KEY, wanted), [wanted])
  // the shell's AI panel preferences (text size): read once, then followed
  useEffect(() => {
    void window.videoApi
      .getAiPanelPrefs()
      .then(applyAiPanelPrefs)
      .catch(() => {})
    return window.videoApi.onAiPanelPrefsChanged(applyAiPanelPrefs)
  }, [])
  const open = effectiveAiPanelOpen(wanted, role)
  return (
    <div className={`ai-dock${open ? '' : ' collapsed'}`} data-ai-open={open}>
      {!open && (
        <button
          type="button"
          className="ai-rail"
          data-tip={t('aiOpenAssistant')}
          aria-label={t('aiOpenAssistant')}
          onClick={() => onAiRailClick(role, wanted, setWanted, requestFocus)}
        >
          <AiMark size={18} />
        </button>
      )}
      <AiPanel host={host} filePath={projectPath} onCollapse={() => setWanted(false)} />
    </div>
  )
}
