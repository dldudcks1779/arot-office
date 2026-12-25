// The small bar a phone shows after the AI changed the document: the panel makes way, and the
// person goes through the changes one by one on the document itself.
import { aiChangesLabels, type AiChangeLine } from '@genoffice/ui'
import { IconChevronLeft, IconChevronRight } from '../components/MobileIcons'
import { Sheet } from '../components/Sheet'
import { Button, IconButton, iconPx } from '../ds'
import { useMobileLocale } from '../i18n'
import './AiChangeReview.css'

export interface AiChangeReviewProps {
  /** how much was changed, in the app's language */
  readonly summary: string
  /** the changes that can be shown, and the one shown now */
  readonly lines: readonly AiChangeLine[]
  readonly index: number
  readonly onMove: (index: number) => void
  readonly onUndo?: () => void
  readonly onOpenChat: () => void
  readonly onDone: () => void
}

function lineText(line: AiChangeLine): string {
  if (line.kind === 'insert') return `+ ${[line.glyph, line.to].filter(Boolean).join(' ')}`
  if (line.kind === 'delete') return `− ${line.from ?? ''}`
  return `${line.from ?? ''} → ${line.to ?? ''}`
}

export function AiChangeReview({
  summary,
  lines,
  index,
  onMove,
  onUndo,
  onOpenChat,
  onDone,
}: AiChangeReviewProps) {
  const { t, lang } = useMobileLocale()
  const line = lines[index]
  return (
    <Sheet
      open
      title={summary}
      closeLabel={t('aiReviewDone')}
      onClose={onDone}
      modal={false}
      initialDetent="auto"
      headerHidden
      testId="ai-change-review"
    >
      <div className="mobile-ai-review">
        <div className="mobile-ai-review-text" role="status">
          <strong>{summary}</strong>
          {line && (
            <span className="mobile-ai-review-line" dir="auto">
              {`${index + 1}/${lines.length} · ${lineText(line)}`}
            </span>
          )}
        </div>
        <div className="mobile-ai-review-actions">
          {lines.length > 1 && (
            <>
              <IconButton
                label={t('aiReviewPrev')}
                icon={<IconChevronLeft size={iconPx('m')} />}
                disabled={index === 0}
                onClick={() => onMove(index - 1)}
                data-testid="ai-review-prev"
              />
              <IconButton
                label={t('aiReviewNext')}
                icon={<IconChevronRight size={iconPx('m')} />}
                disabled={index === lines.length - 1}
                onClick={() => onMove(index + 1)}
                data-testid="ai-review-next"
              />
            </>
          )}
          {onUndo && (
            <Button variant="ghost" onClick={onUndo} data-testid="ai-review-undo">
              {aiChangesLabels(lang).revert}
            </Button>
          )}
          <span className="mobile-ai-review-space" />
          <Button variant="ghost" onClick={onOpenChat} data-testid="ai-review-chat">
            {t('aiReviewShowChat')}
          </Button>
          <Button variant="primary" onClick={onDone} data-testid="ai-review-done">
            {t('aiReviewDone')}
          </Button>
        </div>
      </div>
    </Sheet>
  )
}
