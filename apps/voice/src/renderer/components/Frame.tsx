/** What every screen of voice notes has around it: the quick buttons, the tab, and the status line. */
import type { ReactElement, ReactNode } from 'react'
import { useI18n } from '../i18n/locale'
import { IconButton } from './controls'

const NOTHING = () => {}

export interface QuickButtons {
  onSave?: () => void
  onUndo?: () => void
  onRedo?: () => void
  autoSave?: { on: boolean; set(on: boolean): void }
}

export function Frame({
  quick = {},
  status,
  children,
}: {
  /** What is left out is shown, and cannot be used now. */
  quick?: QuickButtons
  status: readonly [string, string]
  children: ReactNode
}): ReactElement {
  const { t } = useI18n()
  const { onSave, onUndo, onRedo, autoSave } = quick
  return (
    <div className="vn-app">
      <header className="vn-quick">
        <IconButton
          icon="save"
          label={t('save')}
          kbd="Ctrl+S"
          disabled={!onSave}
          onClick={onSave ?? NOTHING}
        />
        <IconButton
          icon="undo"
          label={t('undo')}
          kbd="Ctrl+Z"
          disabled={!onUndo}
          onClick={onUndo ?? NOTHING}
        />
        <IconButton
          icon="redo"
          label={t('redo')}
          kbd="Ctrl+Y"
          disabled={!onRedo}
          onClick={onRedo ?? NOTHING}
        />
        {autoSave && (
          <label className="vn-auto">
            <input
              type="checkbox"
              checked={autoSave.on}
              onChange={(event) => autoSave.set(event.target.checked)}
            />
            {t('autoSave')}
          </label>
        )}
        <span className="vn-rule" />
        <span className="vn-tab">{t('tabHome')}</span>
      </header>
      {children}
      <footer className="vn-status">
        <span role="status">{status[0]}</span>
        <span>{status[1]}</span>
      </footer>
    </div>
  )
}
