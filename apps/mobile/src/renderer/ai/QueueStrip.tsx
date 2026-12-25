import { Button, IconButton, iconPx } from '../ds'
import { useEffect, useRef, useState } from 'react'
import { IconChevronDown, IconClose, IconEdit } from '../components/MobileIcons'
import { IconAiMoveDown, IconAiMoveUp, IconAiResume } from '../components/icons/ai'
import { useMobileLocale } from '../i18n'
import './aiPanelParts.css'

export interface QueueStripItem {
  readonly id: string
  readonly text: string
}

export interface QueueStripProps {
  readonly items: readonly QueueStripItem[]
  /** the queue is held (a Stop, or a message not sent because of hidden content) */
  readonly paused: boolean
  readonly onResume: () => void
  readonly onClear: () => void
  readonly onUpdate: (id: string, text: string) => void
  readonly onMove: (id: string, toIndex: number) => void
  readonly onRemove: (id: string) => void
}

/**
 * The messages waiting above the composer (PC's useChatRunQueue rules, drawn
 * for touch): a count row that folds the list, and per message buttons to
 * edit, move one place up or down, and take it out. While the queue is held a
 * [resume] button lets it go on.
 */
export function QueueStrip({
  items,
  paused,
  onResume,
  onClear,
  onUpdate,
  onMove,
  onRemove,
}: QueueStripProps) {
  const { t } = useMobileLocale()
  const [open, setOpen] = useState(true)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const editRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (editingId) editRef.current?.focus()
  }, [editingId])

  if (items.length === 0) return null

  const commit = () => {
    if (!editingId) return
    if (draft.trim()) onUpdate(editingId, draft)
    setEditingId(null)
  }

  return (
    <div
      className="mobile-ai-queue"
      data-testid="ai-queue-strip"
      data-paused={paused ? 'true' : undefined}
    >
      <div className="mobile-ai-queue-head">
        <button
          type="button"
          className="mobile-ai-queue-toggle"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <span className="mobile-ai-queue-chevron" data-open={open ? 'true' : undefined}>
            <IconChevronDown size={iconPx('s')} />
          </span>
          <span data-testid="ai-queue-count">{t('aiQueueCount', { count: items.length })}</span>
          {paused && <span className="mobile-ai-queue-paused">{t('aiQueuePaused')}</span>}
        </button>
        {paused && (
          <Button
            variant="secondary"
            data-testid="ai-queue-resume"
            onClick={onResume}
            icon={<IconAiResume size={iconPx('s')} />}
          >
            {t('aiQueueResume')}
          </Button>
        )}
        <Button variant="ghost" data-testid="ai-queue-clear" onClick={onClear}>
          {t('aiQueueClear')}
        </Button>
      </div>
      {open && (
        <ol className="mobile-ai-queue-list">
          {items.map((item, index) => (
            <li key={item.id} className="mobile-ai-queue-item" data-testid="ai-queue-item">
              {editingId === item.id ? (
                <form
                  className="mobile-ai-queue-edit"
                  onSubmit={(e) => {
                    e.preventDefault()
                    commit()
                  }}
                >
                  <input
                    ref={editRef}
                    className="mobile-ai-queue-input"
                    value={draft}
                    aria-label={t('aiQueueEdit')}
                    onChange={(e) => setDraft(e.target.value)}
                  />
                  <Button type="submit" variant="primary">
                    {t('aiQueueEditDone')}
                  </Button>
                </form>
              ) : (
                <>
                  <span className="mobile-ai-queue-text" dir="auto">
                    {item.text}
                  </span>
                  <span className="mobile-ai-queue-actions">
                    <IconButton
                      label={t('aiQueueEdit')}
                      title={t('aiQueueEdit')}
                      data-action="edit"
                      onClick={() => {
                        setDraft(item.text)
                        setEditingId(item.id)
                      }}
                      icon={<IconEdit size={iconPx('m')} />}
                    />
                    <IconButton
                      label={t('aiQueueMoveUp')}
                      title={t('aiQueueMoveUp')}
                      data-action="up"
                      disabled={index === 0}
                      onClick={() => onMove(item.id, index - 1)}
                      icon={<IconAiMoveUp size={iconPx('m')} />}
                    />
                    <IconButton
                      label={t('aiQueueMoveDown')}
                      title={t('aiQueueMoveDown')}
                      data-action="down"
                      disabled={index === items.length - 1}
                      onClick={() => onMove(item.id, index + 1)}
                      icon={<IconAiMoveDown size={iconPx('m')} />}
                    />
                    <IconButton
                      label={t('aiQueueRemove')}
                      title={t('aiQueueRemove')}
                      data-action="remove"
                      onClick={() => onRemove(item.id)}
                      icon={<IconClose size={iconPx('m')} />}
                    />
                  </span>
                </>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
