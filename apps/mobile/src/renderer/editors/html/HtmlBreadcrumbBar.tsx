// Ancestor breadcrumb bar for the selected HTML element in preview edit mode.
// Mirrors the desktop Breadcrumb: lets touch users step up from an inner element (e.g. <h2>)
// to its enclosing container (e.g. <div.card>, <section>) with a single 48px tap.
import { IconClose } from '../../components/MobileIcons'
import { IconButton, iconPx } from '../../ds'
import { useMobileLocale } from '../../i18n'

export interface BreadcrumbItem {
  readonly sid: number
  readonly label: string
}

export interface HtmlBreadcrumbBarProps {
  readonly items: readonly BreadcrumbItem[]
  readonly selectedSid: number
  readonly edge: 'top' | 'bottom'
  readonly onSelect: (sid: number) => void
  readonly onClear: () => void
}

export function HtmlBreadcrumbBar({
  items,
  selectedSid,
  edge,
  onSelect,
  onClear,
}: HtmlBreadcrumbBarProps) {
  const { t } = useMobileLocale()
  if (items.length === 0) return null

  return (
    <nav
      className="web-html-breadcrumb"
      data-edge={edge}
      aria-label={t('webHtmlBreadcrumbLabel')}
      data-testid="web-html-breadcrumb"
    >
      <div className="web-html-breadcrumb-scroll">
        {items.map((item, index) => (
          <span key={item.sid} className="web-html-crumb-wrap">
            {index > 0 && (
              <span className="web-html-crumb-sep" aria-hidden="true">
                ›
              </span>
            )}
            <button
              type="button"
              className="web-html-crumb"
              aria-current={item.sid === selectedSid ? 'true' : undefined}
              onClick={() => onSelect(item.sid)}
              data-testid={`web-html-crumb-${item.sid}`}
            >
              {item.label}
            </button>
          </span>
        ))}
      </div>
      <IconButton
        label={t('webHtmlDeselect')}
        icon={<IconClose size={iconPx('m')} />}
        onClick={onClear}
        data-testid="web-html-deselect"
      />
    </nav>
  )
}
