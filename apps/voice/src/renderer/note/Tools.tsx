/** The second row of the window: what can be done with a note. */
import { useState, type ReactElement, type ReactNode } from 'react'
import { Button, IconButton } from '../components/controls'
import { Icon, type IconName } from '../components/icons'
import { Menu, type MenuItem } from '../components/Menu'
import { useI18n } from '../i18n/locale'

export function Tool({
  icon,
  on,
  disabled,
  kbd,
  tip,
  children,
  onClick,
}: {
  icon: IconName
  /** whether what it opens is open; absent for one that opens nothing */
  on?: boolean
  disabled?: boolean
  kbd?: string
  tip?: string
  children: ReactNode
  onClick(): void
}): ReactElement {
  return (
    <button
      type="button"
      className={`vn-tool${on ? ' on' : ''}${icon === 'ai' ? ' ai' : ''}`}
      aria-pressed={on}
      disabled={disabled}
      data-tip={tip ?? (kbd ? children?.toString() : undefined)}
      data-tip-kbd={kbd}
      onClick={onClick}
    >
      <Icon name={icon} />
      {children}
    </button>
  )
}

export function Tools({
  children,
  menu,
  onMake,
}: {
  children: ReactNode
  menu: readonly MenuItem[]
  onMake(): void
}): ReactElement {
  const { t } = useI18n()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  return (
    <div className="vn-tools" role="toolbar" aria-label={t('home')}>
      {children}
      <span className="vn-grow" />
      <IconButton
        icon="more"
        label={t('noteMenu')}
        popup
        onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}
      />
      <Button kind="primary" icon="doc" onClick={onMake}>
        {t('makeDocument')}
      </Button>
      {anchor && (
        <Menu anchor={anchor} title={t('noteMenu')} items={menu} onClose={() => setAnchor(null)} />
      )}
    </div>
  )
}
