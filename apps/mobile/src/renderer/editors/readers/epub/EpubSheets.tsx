// The sheets of the EPUB reading screen: contents, search, reading settings and the outside-link
// confirmation. Each is a design-system Sheet, so Android Back closes the top one first.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Lang, Params } from '@genoffice/i18n'
import { documentFontChoices, fontChoiceStrings } from '../../../assets/fonts/fontChoices'
import type { ReaderSettings } from '@genoffice/mobile-bridge/readers'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import { Sheet } from '../../../components/Sheet'
import type { ToastRequest } from '../../../components/Toast'
import { Button, ChoiceGroup, ListRow, Stepper } from '../../../ds'
import { FontChoices } from '../../../ds/FontChoices'
import type { MobileStringKey } from '../../../i18n/strings'
import { copyText, isOpenableExternalUrl, readerExternalUrlOpener } from '../shared/externalUrl'
import type { ReaderTocEntry } from './book'
import type { EpubSearchState } from './epubReader'
import { FONT_SCALES, LINE_HEIGHTS, READER_LAYOUTS, READER_THEMES } from './epubView'
import { SEARCH_LIMIT, type BookSearchHit } from './search'

export type Translate = (key: MobileStringKey, params?: Params) => string

export function EpubTocSheet({
  open,
  entries,
  currentIndex,
  onPick,
  onClose,
  t,
}: {
  readonly open: boolean
  readonly entries: readonly ReaderTocEntry[]
  readonly currentIndex: number
  readonly onPick: (entry: ReaderTocEntry) => void
  readonly onClose: () => void
  readonly t: Translate
}) {
  return (
    <Sheet
      open={open}
      title={t('readersToc')}
      closeLabel={t('readersClose')}
      onClose={onClose}
      testId="epub-toc-sheet"
    >
      {entries.length === 0 ? (
        <p className="mobile-muted">{t('readersEpubTocEmpty')}</p>
      ) : (
        <ul className="epub-toc-list">
          {entries.map((entry, i) => (
            <li key={i} data-depth={Math.min(entry.depth, 6)}>
              <ListRow
                title={entry.title}
                indent={Math.min(Math.max(entry.depth, 1), 6) - 1}
                current={i === currentIndex}
                disabled={entry.spineIndex === null}
                onPress={() => onPick(entry)}
                testId="epub-toc-entry"
              />
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  )
}

export function EpubSearchSheet({
  open,
  search,
  onQuery,
  onPick,
  chapterName,
  onClose,
  t,
}: {
  readonly open: boolean
  readonly search: EpubSearchState
  readonly onQuery: (query: string) => void
  readonly onPick: (hit: BookSearchHit) => void
  readonly chapterName: (spineIndex: number) => string
  readonly onClose: () => void
  readonly t: Translate
}) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (open) inputRef.current?.focus({ preventScroll: true })
  }, [open])
  const result = search.result
  return (
    <Sheet
      open={open}
      title={t('readersSearch')}
      closeLabel={t('readersClose')}
      onClose={onClose}
      initialDetent="large"
      testId="epub-search-sheet"
    >
      <div className="epub-search">
        <input
          ref={inputRef}
          type="search"
          className="mobile-input"
          value={search.query}
          placeholder={t('readersSearchPlaceholder')}
          aria-label={t('readersSearch')}
          onChange={(e) => onQuery(e.target.value)}
          data-testid="epub-search-input"
        />
        <p className="mobile-muted" aria-live="polite" data-testid="epub-search-status">
          {search.running
            ? t('readersSearching')
            : result
              ? result.hits.length === 0
                ? t('readersSearchNone')
                : result.truncated
                  ? `${t('readersSearchCount', { count: result.hits.length })} · ${t('readersSearchLimited', { limit: SEARCH_LIMIT })}`
                  : t('readersSearchCount', { count: result.hits.length })
              : ''}
        </p>
        {result && result.hits.length > 0 && (
          <ul className="epub-search-list">
            {result.hits.map((hit, i) => (
              <li key={i}>
                <ListRow
                  title={chapterName(hit.spineIndex)}
                  subtitle={
                    <span className="epub-search-snippet">
                      {hit.before}
                      <mark>{hit.match}</mark>
                      {hit.after}
                    </span>
                  }
                  onPress={() => onPick(hit)}
                  testId="epub-search-hit"
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  )
}

const THEME_TEXT: Record<ReaderSettings['theme'], MobileStringKey> = {
  app: 'readersEpubThemeApp',
  light: 'readersEpubThemeLight',
  sepia: 'readersEpubThemeSepia',
  dark: 'readersEpubThemeDark',
}

const LAYOUT_TEXT: Record<ReaderSettings['layout'], MobileStringKey> = {
  paged: 'readersEpubFlowPaged',
  scroll: 'readersEpubFlowScrolled',
}

/** A titled setting: the title is drawn, the control inside carries it as its spoken name. */
function Setting({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="epub-settings-group">
      <h3 className="epub-settings-title" aria-hidden="true">
        {label}
      </h3>
      {children}
    </div>
  )
}

/** "As in the book" beside the PC steps of the line height. */
const BOOK_LINE_HEIGHT = 'book'

export function EpubSettingsSheet({
  open,
  settings,
  lang,
  fixedLayout,
  onChange,
  onClose,
  t,
}: {
  readonly open: boolean
  readonly settings: ReaderSettings
  readonly lang: Lang
  /** pre-paginated: only the background can change */
  readonly fixedLayout: boolean
  readonly onChange: (patch: Partial<ReaderSettings>) => void
  readonly onClose: () => void
  readonly t: Translate
}) {
  const font = fontChoiceStrings(lang)
  // the steps are not evenly apart: the stepper walks their places
  const fontStep = Math.max(
    0,
    FONT_SCALES.findIndex((scale) => scale === settings.fontScale),
  )
  return (
    <Sheet
      open={open}
      title={t('readersSettings')}
      closeLabel={t('readersClose')}
      onClose={onClose}
      testId="epub-settings-sheet"
    >
      <div className="epub-settings">
        {fixedLayout && (
          <p className="mobile-muted" data-testid="epub-fixed-note">
            {t('readersEpubFixedLayoutNote')}
          </p>
        )}
        <Setting label={t('readersEpubFontSize')}>
          <Stepper
            label={t('readersEpubFontSize')}
            value={fontStep}
            min={0}
            max={FONT_SCALES.length - 1}
            disabled={fixedLayout}
            onChange={(step) => onChange({ fontScale: FONT_SCALES[step]! })}
            decreaseLabel={t('readersEpubFontSmaller')}
            increaseLabel={t('readersEpubFontLarger')}
            formatValue={(step) => (
              <span data-testid="epub-font-value">
                {t('readersEpubFontPercent', { percent: Math.round(FONT_SCALES[step]! * 100) })}
              </span>
            )}
            decreaseTestId="epub-font-smaller"
            increaseTestId="epub-font-larger"
          />
        </Setting>
        {!fixedLayout && (
          <Setting label={font.displayFont}>
            <FontChoices
              label={font.displayFont}
              options={[
                { value: '', label: t('readersEpubLineHeightBook') },
                ...documentFontChoices(null),
              ]}
              value={settings.epubFontFamily ?? ''}
              onChange={(value) => onChange({ epubFontFamily: value || null })}
              testId="epub-display-font"
            />
          </Setting>
        )}
        <Setting label={t('readersEpubLineHeight')}>
          <ChoiceGroup
            label={t('readersEpubLineHeight')}
            options={LINE_HEIGHTS.map((value) => ({
              value: value === null ? BOOK_LINE_HEIGHT : String(value),
              label: value === null ? t('readersEpubLineHeightBook') : String(value),
              disabled: fixedLayout,
            }))}
            value={settings.lineHeight === null ? BOOK_LINE_HEIGHT : String(settings.lineHeight)}
            onChange={(value) =>
              onChange({ lineHeight: value === BOOK_LINE_HEIGHT ? null : Number(value) })
            }
            testId="epub-line-height"
          />
        </Setting>
        <Setting label={t('readersEpubTheme')}>
          <ChoiceGroup
            label={t('readersEpubTheme')}
            options={READER_THEMES.map((value) => ({ value, label: t(THEME_TEXT[value]) }))}
            value={settings.theme}
            onChange={(theme) => onChange({ theme })}
            testId="epub-theme"
          />
        </Setting>
        <Setting label={t('readersEpubFlow')}>
          <ChoiceGroup
            label={t('readersEpubFlow')}
            options={READER_LAYOUTS.map((value) => ({
              value,
              label: t(LAYOUT_TEXT[value]),
              disabled: fixedLayout,
            }))}
            value={settings.layout}
            onChange={(layout) => onChange({ layout })}
            testId="epub-layout"
          />
        </Setting>
      </div>
    </Sheet>
  )
}

export function EpubLinkSheet({
  url,
  client,
  showToast,
  onClose,
  t,
}: {
  readonly url: string | null
  readonly client: MobileClient
  readonly showToast: (request: ToastRequest | string) => void
  readonly onClose: () => void
  readonly t: Translate
}) {
  const [openFailed, setOpenFailed] = useState(false)
  useEffect(() => setOpenFailed(false), [url])
  // read at use: the opener is present once track T6 is on this branch
  const opener = readerExternalUrlOpener
  const canOpen = url !== null && opener !== null && !openFailed && isOpenableExternalUrl(url)
  return (
    <Sheet
      open={url !== null}
      title={t('readersLinkOpenTitle')}
      closeLabel={t('readersClose')}
      onClose={onClose}
      testId="epub-link-sheet"
    >
      <div className="epub-link">
        <p className="epub-link-url" data-testid="epub-link-url">
          {url}
        </p>
        <div className="epub-link-actions">
          <Button
            onClick={() => {
              if (url === null) return
              void copyText(url).then((ok) => {
                showToast(t(ok ? 'readersLinkCopied' : 'readersLinkCopyFailed'))
                if (ok) onClose()
              })
            }}
            data-testid="epub-link-copy"
          >
            {t('readersLinkCopy')}
          </Button>
          {canOpen && (
            <Button
              variant="primary"
              onClick={() => {
                // opening refused: keep the sheet and offer the copy only
                opener(client, url).then(onClose, () => setOpenFailed(true))
              }}
              data-testid="epub-link-open"
            >
              {t('readersLinkOpen')}
            </Button>
          )}
        </div>
      </div>
    </Sheet>
  )
}
