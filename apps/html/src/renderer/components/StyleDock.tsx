import type { ReactElement, ReactNode } from 'react'
import { useI18n } from '../i18n/locale'
import { notesText } from '../i18n/strings-notes'
import './slide-panels.css'

/** a column beside the stage for decks: the style panel lives here and the slide never jumps */
export function StyleDock(props: { children?: ReactNode; onClose(): void }): ReactElement {
  const { lang } = useI18n()
  const empty = props.children === undefined || props.children === null || props.children === false
  return (
    <aside className="hx-dock" aria-label={notesText(lang, 'dockTitle')}>
      <div className="hx-dock-head">
        <span className="hx-dock-title">{notesText(lang, 'dockTitle')}</span>
        <button
          type="button"
          className="hx-dock-close"
          aria-label={notesText(lang, 'dockClose')}
          onClick={props.onClose}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="m4 4 8 8M12 4l-8 8"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>
      <div className="hx-dock-body">
        {empty ? <p className="hx-dock-empty">{notesText(lang, 'dockEmpty')}</p> : props.children}
      </div>
    </aside>
  )
}
