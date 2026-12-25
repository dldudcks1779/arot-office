import { useEffect } from 'react'
import type { Lang } from '@genoffice/i18n'
import { IconClose } from '@genoffice/ui/icons'
import { htmlTemplatesText, practicalTemplateLabel } from '../i18n/strings-templates'
import {
  PRACTICAL_HTML_TEMPLATES,
  type PracticalHtmlTemplateId,
} from '../templates/practical-templates'

export interface BlankTemplatesOverlayProps {
  lang: Lang
  onApplyTemplate: (id: PracticalHtmlTemplateId) => void
  onDismiss: () => void
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

/**
 * Dismissible starter template picker shown over an empty HTML canvas.
 * Closes on the header X button, clicking outside the card, or pressing Escape.
 */
export function BlankTemplatesOverlay({
  lang,
  onApplyTemplate,
  onDismiss,
}: BlankTemplatesOverlayProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      if (isEditableElement(event.target)) return
      event.preventDefault()
      onDismiss()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onDismiss])

  const closeLabel = htmlTemplatesText(lang, 'templatesClose')

  return (
    <div
      className="html-blank-templates"
      data-testid="html-blank-templates"
      onClick={(event) => {
        if (event.target === event.currentTarget) onDismiss()
      }}
    >
      <div className="html-blank-templates-panel">
        <div className="html-blank-templates-head">
          <div className="html-blank-templates-heading">
            <h2 className="html-blank-templates-title">
              {htmlTemplatesText(lang, 'templatesTitle')}
            </h2>
            <p className="html-blank-templates-subtitle">
              {htmlTemplatesText(lang, 'templatesSubtitle')}
            </p>
          </div>
          <button
            type="button"
            className="html-blank-templates-close"
            data-testid="html-blank-templates-close"
            title={closeLabel}
            aria-label={closeLabel}
            onClick={onDismiss}
          >
            <IconClose size={14} />
          </button>
        </div>
        <div className="html-blank-templates-grid">
          {PRACTICAL_HTML_TEMPLATES.map((tpl) => {
            const label = practicalTemplateLabel(lang, tpl.id)
            return (
              <button
                key={tpl.id}
                type="button"
                className="html-blank-template-card"
                data-template-id={tpl.id}
                onClick={() => onApplyTemplate(tpl.id)}
              >
                <span className="html-blank-template-card-title">{label.title}</span>
                <span className="html-blank-template-card-summary">{label.summary}</span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
