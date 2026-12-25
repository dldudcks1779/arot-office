import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { useI18n } from '../i18n/locale'

export interface SourcePaneHandle {
  /** caret (or selection start) offset and current textarea value */
  cursorInfo(): { offset: number; text: string } | null
}

interface Props {
  /** the exact file text: frontmatter block plus body, as a save would write it */
  value: string
  onChange: (value: string) => void
  /** fired on both focus edges so the caller can flush and re-sync */
  onFocusChange: () => void
}

/** Raw Markdown surface: a bare textarea (native undo, no highlighting) over the exact file text. */
export const SourcePane = forwardRef<SourcePaneHandle, Props>(function SourcePane(
  { value, onChange, onFocusChange },
  ref,
) {
  const { t } = useI18n()
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    textareaRef.current?.focus()
  }, [])

  useImperativeHandle(ref, () => ({
    cursorInfo: () =>
      textareaRef.current
        ? { offset: textareaRef.current.selectionStart, text: textareaRef.current.value }
        : null,
  }))

  return (
    <div className="source-pane">
      <div className="source-head">
        <span className="source-title">{t('sourceView')}</span>
        <span className="source-hint">{t('sourceViewHint')}</span>
      </div>
      <textarea
        ref={textareaRef}
        className="source-textarea"
        value={value}
        spellCheck={false}
        wrap="off"
        onFocus={onFocusChange}
        onBlur={onFocusChange}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
})
