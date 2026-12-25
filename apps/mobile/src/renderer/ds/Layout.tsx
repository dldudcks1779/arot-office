import type { ReactNode } from 'react'

export interface ScreenHeaderProps {
  readonly title: ReactNode
  /** One line under the title. */
  readonly description?: ReactNode
  /** Buttons at the right end. */
  readonly actions?: ReactNode
  readonly testId?: string
}

/** Head of a home tab screen (recent, folders, tools, settings): rule 4.4. */
export function ScreenHeader({ title, description, actions, testId }: ScreenHeaderProps) {
  return (
    <header className="ds-screen-header" data-testid={testId}>
      <div className="ds-screen-header-text">
        <h1 className="ds-screen-title">{title}</h1>
        {description && <p className="mobile-muted">{description}</p>}
      </div>
      {actions && <div className="ds-screen-actions">{actions}</div>}
    </header>
  )
}

export interface EmptyStateProps {
  /** An <Icon size="xl"> or picture; drawn on a round backing. */
  readonly icon: ReactNode
  readonly title: ReactNode
  readonly body?: ReactNode
  /** The one main button. */
  readonly action?: ReactNode
  /** At most one secondary button. */
  readonly secondaryAction?: ReactNode
  /** Inside a sheet: no dashed frame. */
  readonly plain?: boolean
  readonly testId?: string
}

/** The one empty-state shape (rule 4.6). */
export function EmptyState({
  icon,
  title,
  body,
  action,
  secondaryAction,
  plain = false,
  testId,
}: EmptyStateProps) {
  return (
    <div
      className={plain ? 'mobile-empty-state ds-empty-plain' : 'mobile-empty-state'}
      data-testid={testId}
    >
      <span className="mobile-empty-icon" aria-hidden="true">
        {icon}
      </span>
      <h2 className="ds-empty-title">{title}</h2>
      {body && <p className="mobile-muted">{body}</p>}
      {(action || secondaryAction) && (
        <div className="ds-empty-actions">
          {action}
          {secondaryAction}
        </div>
      )}
    </div>
  )
}

/** Main buttons fixed at the bottom of a step screen, above the keyboard and safe area (rule 4.7). */
export function StickyActions({
  children,
  testId,
}: {
  readonly children: ReactNode
  readonly testId?: string
}) {
  return (
    <div className="ds-sticky-actions" data-testid={testId}>
      {children}
    </div>
  )
}

export interface InlineNoticeProps {
  /** Why (for example "Read only"). */
  readonly message: ReactNode
  /** The way out (for example a "Edit a copy" button). */
  readonly action?: ReactNode
  readonly tone?: 'info' | 'warning'
  readonly testId?: string
}

/** Notice over the document: reason plus the button that resolves it (5.12). */
export function InlineNotice({ message, action, tone = 'info', testId }: InlineNoticeProps) {
  return (
    <div className={`ds-inline-notice ds-inline-notice-${tone}`} role="status" data-testid={testId}>
      <span className="ds-inline-notice-text">{message}</span>
      {action}
    </div>
  )
}
