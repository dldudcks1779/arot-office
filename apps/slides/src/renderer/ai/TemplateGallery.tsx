import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import {
  listSlideTemplates,
  SLIDE_TEMPLATE_PREVIEW_ROLES,
  SLIDE_TEMPLATE_USE_CASES,
  type SlideTemplate,
  type SlideTemplatePreviewRole,
  type SlideTemplateUseCase,
} from '@genoffice/pipelines/slides/templates'
import type { RenderSlide } from '@genoffice/pptx-render'
import type { TemplateCoverLang, TemplateSelectionKind } from '../../shared/ipc'
import { SlideThumb } from '../SlideThumb'
import { useModalDialog } from '../components/modal-dialog'
import { syncPrivateFonts } from '../doc-fonts'
import { useI18n, type StringKey } from '../i18n/locale'
import { templateDescription } from '../i18n/ai/template-descriptions'
import { loadTemplatePreview, templateCoverLang } from './template-cover'
import { slidesAiFontRoles, type SlidesAiFontRoles } from '@genoffice/ui/slides-ai-fonts'
import { useTemplateSelection, type TemplateSelectionState } from './template-selection-state'

const NO_IMAGES = new Map<string, HTMLImageElement>()
const FILTER_KEYS: Record<SlideTemplateUseCase, StringKey> = {
  report: 'aiTplFilterReport',
  lesson: 'aiTplFilterLesson',
  intro: 'aiTplFilterIntro',
  data: 'aiTplFilterData',
}
const SCHEME_KEYS: Record<SlideTemplate['scheme'], StringKey> = {
  light: 'aiTplSchemeLight',
  dark: 'aiTplSchemeDark',
  mixed: 'aiTplSchemeMixed',
}

interface SavedStyleEntry {
  name: string
  topic: string
  createdAt: string
}

type Choice = { kind: TemplateSelectionKind; key: string }
type GalleryFilter = SlideTemplateUseCase | 'all'
type Candidate =
  | { kind: 'builtin'; key: string; name: string; description: string; template: SlideTemplate }
  | { kind: 'saved'; key: string; name: string; entry: SavedStyleEntry }

function matchesChoice(a: Choice | null | undefined, b: Choice | null | undefined): boolean {
  return a?.kind === b?.kind && a?.key === b?.key
}

function choiceKey(choice: Choice): string {
  return choice.kind + ':' + choice.key
}

function useSavedStyles(): SavedStyleEntry[] | null {
  const [saved, setSaved] = useState<SavedStyleEntry[] | null>(null)
  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const list = await window.slidesApi.listStyleTemplates()
        if (!live) return
        setSaved(
          (Array.isArray(list) ? list : [])
            .filter((s) => s && typeof s.name === 'string' && s.name)
            .map((s) => ({
              name: s.name,
              topic: String(s.topic ?? ''),
              createdAt: String(s.createdAt ?? ''),
            })),
        )
      } catch {
        if (live) setSaved([])
      }
    })()
    return () => {
      live = false
    }
  }, [])
  return saved
}

function useBoxWidth(ref: RefObject<HTMLSpanElement | null>): number {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const measure = () => setWidth(element.clientWidth)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return width
}

function useVisibleCover(ref: RefObject<HTMLDivElement | null>, lazy: boolean): boolean {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!lazy || !element || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setVisible(!!entry?.isIntersecting))
    observer.observe(element)
    return () => observer.disconnect()
  }, [lazy, ref])
  return !lazy || visible
}

function usePreview(
  id: string,
  lang: TemplateCoverLang,
  role: SlideTemplatePreviewRole,
  active: boolean,
) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{
    id: string
    lang: TemplateCoverLang
    role: SlideTemplatePreviewRole
    attempt: number
    slide: RenderSlide | null
  } | null>(null)
  useEffect(() => {
    if (!active) return
    let live = true
    void loadTemplatePreview(id, lang, role).then((slide) => {
      if (!live) return
      setResult({ id, lang, role, attempt, slide })
      if (slide) void syncPrivateFonts()
    })
    return () => {
      live = false
    }
  }, [active, attempt, id, lang, role])
  const current =
    active &&
    result?.id === id &&
    result.lang === lang &&
    result.role === role &&
    result.attempt === attempt
      ? result
      : null
  return {
    slide: current?.slide ?? null,
    failed: current !== null && current.slide === null,
    retry: () => setAttempt((value) => value + 1),
  }
}

function PreviewArtwork({
  slide,
  label,
  failed,
  large = false,
}: {
  slide: RenderSlide | null
  label: string
  failed: boolean
  large?: boolean
}) {
  const { t } = useI18n()
  const boxRef = useRef<HTMLSpanElement>(null)
  const width = useBoxWidth(boxRef)
  return (
    <span
      ref={boxRef}
      className={large ? 'ai-tpl-cover ai-tpl-cover-large' : 'ai-tpl-cover'}
      role="img"
      aria-label={label}
      data-preview-state={failed ? 'error' : slide ? 'ready' : 'loading'}
    >
      {slide && width > 0 && <SlideThumb slide={slide} images={NO_IMAGES} width={width} />}
      {failed && <span className="ai-tpl-preview-message">{t('aiTplPreviewFailed')}</span>}
    </span>
  )
}

function BuiltinCard({
  template,
  description,
  selected,
  coverLang,
  onPreview,
  lazy = true,
}: {
  template: SlideTemplate
  description: string
  selected: boolean
  coverLang: TemplateCoverLang
  onPreview: () => void
  lazy?: boolean
}) {
  const { t } = useI18n()
  const uid = useId()
  const ref = useRef<HTMLDivElement>(null)
  const visible = useVisibleCover(ref, lazy)
  const preview = usePreview(template.id, coverLang, 'cover', visible)
  return (
    <div className="ai-tpl-card-wrap" ref={ref}>
      <button
        type="button"
        className="ai-tpl-card"
        data-template-id={template.id}
        aria-pressed={selected}
        aria-labelledby={uid + '-name'}
        aria-describedby={uid + '-desc ' + uid + '-scheme'}
        onClick={(event) => {
          event.currentTarget.focus()
          onPreview()
        }}
      >
        <PreviewArtwork
          slide={preview.slide}
          label={t('aiTplPreviewAlt', { name: template.name })}
          failed={preview.failed}
        />
        <span className="ai-tpl-card-name" id={uid + '-name'}>
          {template.name}
        </span>
        <span className="ai-tpl-card-desc" id={uid + '-desc'}>
          {description}
        </span>
        <span className="ai-tpl-card-scheme" id={uid + '-scheme'}>
          {t(SCHEME_KEYS[template.scheme])}
        </span>
      </button>
      {preview.failed && (
        <button type="button" className="ai-tpl-preview-retry" onClick={preview.retry}>
          {t('aiTplRetry')}
        </button>
      )}
    </div>
  )
}

function savedDate(entry: SavedStyleEntry, dateLocale: string): string {
  const date = new Date(entry.createdAt)
  return entry.createdAt && !Number.isNaN(date.getTime()) ? date.toLocaleDateString(dateLocale) : ''
}

function SavedCard({
  entry,
  selected,
  onPreview,
}: {
  entry: SavedStyleEntry
  selected: boolean
  onPreview: () => void
}) {
  const { t, dateLocale } = useI18n()
  const id = useId()
  const date = savedDate(entry, dateLocale)
  return (
    <button
      type="button"
      className="ai-tpl-card ai-tpl-card-saved"
      aria-pressed={selected}
      aria-labelledby={id}
      aria-describedby={date ? id + '-date' : undefined}
      onClick={onPreview}
    >
      <span className="ai-tpl-card-name" id={id}>
        {entry.name}
      </span>
      {date && (
        <span className="ai-tpl-card-date" id={id + '-date'}>
          {t('aiTplSavedOn', { date })}
        </span>
      )}
    </button>
  )
}

function roleKey(template: SlideTemplate, role: SlideTemplatePreviewRole): StringKey {
  if (role === 'cover') return 'aiTplRoleCover'
  if (role === 'body') return 'aiTplRoleBody'
  return (template.analysisKind ?? template.sampleAnalysis?.kind) === 'diagram'
    ? 'aiTplRoleDiagram'
    : 'aiTplRoleTable'
}

function BuiltinDetails({
  candidate,
  coverLang,
}: {
  candidate: Extract<Candidate, { kind: 'builtin' }>
  coverLang: TemplateCoverLang
}) {
  const { t } = useI18n()
  const [role, setRole] = useState<SlideTemplatePreviewRole>('cover')
  const template = candidate.template
  const previews = {
    cover: usePreview(template.id, coverLang, 'cover', true),
    body: usePreview(template.id, coverLang, 'body', true),
    analysis: usePreview(template.id, coverLang, 'analysis', true),
  }
  const active = previews[role]
  return (
    <>
      <h3>{candidate.name}</h3>
      <p>{candidate.description}</p>
      <div className="ai-tpl-active-preview" data-preview-role={role}>
        <PreviewArtwork
          slide={active.slide}
          label={t('aiTplSampleAlt', { name: template.name, role: t(roleKey(template, role)) })}
          failed={active.failed}
          large
        />
        {active.failed && (
          <button type="button" className="ai-tpl-preview-retry" onClick={active.retry}>
            {t('aiTplRetry')}
          </button>
        )}
      </div>
      <div className="ai-tpl-role-strip" role="group" aria-label={t('aiTplSamples')}>
        {SLIDE_TEMPLATE_PREVIEW_ROLES.map((item) => {
          const preview = previews[item]
          const label = t(roleKey(template, item))
          return (
            <div className="ai-tpl-card-wrap" key={item}>
              <button
                type="button"
                className="ai-tpl-card ai-tpl-role-card"
                aria-label={label}
                aria-pressed={role === item}
                data-template-role={item}
                onClick={() => setRole(item)}
              >
                <PreviewArtwork
                  slide={preview.slide}
                  label={t('aiTplSampleAlt', { name: template.name, role: label })}
                  failed={preview.failed}
                />
                <span className="ai-tpl-card-name">{label}</span>
              </button>
            </div>
          )
        })}
      </div>
    </>
  )
}

function SavedDetails({ entry }: { entry: SavedStyleEntry }) {
  const { t, dateLocale } = useI18n()
  const date = savedDate(entry, dateLocale)
  return (
    <>
      <h3>{entry.name}</h3>
      {entry.topic && <p>{entry.topic}</p>}
      {date && <p>{t('aiTplSavedOn', { date })}</p>}
      <p className="ai-tpl-empty">{t('aiTplSavedNoPreview')}</p>
    </>
  )
}

/**
 * The fonts a deck generated without a template gets (Settings › General, decision
 * 0115), read when the gallery shows and again when the window comes back, since the
 * setting is changed on the Home tab. Null until read, or where the main process does
 * not answer (a standalone app without the handler).
 */
function useDefaultFonts(lang: string): SlidesAiFontRoles | null | undefined {
  const [roles, setRoles] = useState<SlidesAiFontRoles | null | undefined>(undefined)
  useEffect(() => {
    let alive = true
    const read = () => {
      void Promise.resolve(window.slidesApi.getAiDefaultFonts?.(lang))
        .then((fonts) => {
          if (alive) setRoles(fonts ? slidesAiFontRoles(fonts) : undefined)
        })
        .catch(() => undefined)
    }
    read()
    const onVisible = () => {
      if (document.visibilityState === 'visible') read()
    }
    window.addEventListener('focus', read)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      window.removeEventListener('focus', read)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [lang])
  return roles
}

/** One line under the cards: which fonts the next deck gets, and a way to change them. */
function DefaultFontsRow({ templateChosen }: { templateChosen: boolean }) {
  const { t, lang } = useI18n()
  const roles = useDefaultFonts(lang)
  if (roles === undefined) return null
  const line = templateChosen
    ? t('aiTplFontsTemplate')
    : roles === null
      ? t('aiTplFontsAuto')
      : roles.title === roles.body
        ? t('aiTplFontsOne', { font: roles.body })
        : t('aiTplFontsTwo', { title: roles.title, body: roles.body })
  const canChange = typeof window.slidesApi.openFontSettings === 'function'
  return (
    <div className="ai-tpl-fonts-row" data-testid="ai-tpl-default-fonts">
      <span className="ai-tpl-fonts-text">{line}</span>
      {canChange && (
        <button
          type="button"
          className="ai-tpl-foot-btn"
          onClick={() => void window.slidesApi.openFontSettings?.().catch(() => undefined)}
        >
          {t('aiTplFontsChange')}
        </button>
      )}
    </div>
  )
}

function containsQuery(text: string, query: string): boolean {
  return text.normalize('NFKC').toLowerCase().includes(query)
}

function resultsFor(
  candidates: readonly Candidate[],
  search: string,
  filter: GalleryFilter,
): Candidate[] {
  const query = search.trim().normalize('NFKC').toLowerCase()
  return candidates.filter((candidate) => {
    if (
      filter !== 'all' &&
      (candidate.kind !== 'builtin' || !candidate.template.useCases?.includes(filter))
    ) {
      return false
    }
    return (
      containsQuery(candidate.name, query) ||
      (candidate.kind === 'builtin' && containsQuery(candidate.description, query))
    )
  })
}

export interface TemplateGalleryProps {
  state: TemplateSelectionState
  initialTemplateId?: string
  selectionReady?: boolean
  onPicked?: (changed: boolean) => void
  onDismiss?: () => void
}

export function TemplateGallery({
  state,
  initialTemplateId,
  selectionReady = true,
  onPicked,
  onDismiss,
}: TemplateGalleryProps) {
  const { t, lang, dateLocale } = useI18n()
  const selection = useTemplateSelection(state)
  const saved = useSavedStyles()
  const close = () => {
    if (!busyRef.current) onDismiss?.()
  }
  const { titleId, dialogProps } = useModalDialog(close)
  const coverLang = templateCoverLang(lang)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<GalleryFilter>('all')
  const [choice, setChoice] = useState<Choice | null | undefined>(() =>
    initialTemplateId ? { kind: 'builtin', key: initialTemplateId } : undefined,
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  const busyRef = useRef(false)
  const live = useRef(false)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])

  const dialogRef = dialogProps.ref
  useEffect(() => {
    const onTab = (event: KeyboardEvent) => {
      const dialog = dialogRef.current
      if (event.key !== 'Tab' || !dialog) return
      if (saving) {
        event.preventDefault()
        return
      }
      const controls = dialog.querySelectorAll<HTMLElement>(':is(button, input):not(:disabled)')
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (!dialog.contains(document.activeElement)) {
        event.preventDefault()
        ;(event.shiftKey ? last : first)?.focus()
      } else if (event.shiftKey && document.activeElement === first && last) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last && first) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onTab, true)
    return () => window.removeEventListener('keydown', onTab, true)
  }, [dialogRef, saving])

  const candidates: Candidate[] = [
    ...listSlideTemplates().map((template) => ({
      kind: 'builtin' as const,
      key: template.id,
      name: template.name,
      description: templateDescription(template, lang, t),
      template,
    })),
    ...(saved ?? []).map((entry) => ({
      kind: 'saved' as const,
      key: entry.name,
      name: entry.name,
      entry,
    })),
  ]
  const results = resultsFor(candidates, query, filter)
  const wanted = choice === undefined ? selection : choice
  const waitingForSaved = wanted?.kind === 'saved' && saved === null
  const waitingForChoice = waitingForSaved || (!selectionReady && choice === undefined)
  const selected = waitingForChoice
    ? undefined
    : (results.find((entry) => matchesChoice(entry, wanted)) ?? results[0])
  const builtinResults = results.filter((entry) => entry.kind === 'builtin')
  const savedResults = results.filter((entry) => entry.kind === 'saved')

  const changeSearch = (search: string, nextFilter: GalleryFilter) => {
    setQuery(search)
    setFilter(nextFilter)
    const next = resultsFor(candidates, search, nextFilter)
    const nextChoice = next.find((entry) => matchesChoice(entry, selected)) ?? next[0]
    setChoice(nextChoice ? { kind: nextChoice.kind, key: nextChoice.key } : null)
    setError(false)
  }

  const pick = (candidate: Candidate) => {
    setChoice({ kind: candidate.kind, key: candidate.key })
    setError(false)
  }

  const apply = async () => {
    if (!selectionReady || !selected || busyRef.current) return
    const { kind, key } = selected
    const changed = !matchesChoice(state.current(), selected)
    busyRef.current = true
    setSaving(true)
    setError(false)
    let applied = false
    try {
      applied = matchesChoice(await state.select(kind, key), selected)
    } catch {
      /* keep the current document selection and allow a retry */
    } finally {
      busyRef.current = false
    }
    if (!live.current) return
    setSaving(false)
    if (applied) onPicked?.(changed)
    else setError(true)
  }

  return (
    <div className="modal-backdrop ai-tpl-backdrop" onClick={close}>
      <div
        {...dialogProps}
        className="ai-tpl-dialog"
        data-slide-template-gallery
        aria-busy={saving || !selectionReady || waitingForSaved || undefined}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') event.stopPropagation()
        }}
      >
        <header className="ai-tpl-dialog-header">
          <h2 id={titleId}>{t('aiTplGalleryTitle')}</h2>
          <button
            type="button"
            className="ai-tpl-dialog-close"
            aria-label={t('aiTplCloseGallery')}
            onClick={close}
            disabled={saving}
          >
            <span aria-hidden="true">×</span>
          </button>
        </header>
        <div className="ai-tpl-dialog-content" inert={saving}>
          <div className="ai-tpl-list-pane">
            <div className="ai-tpl-search-bar">
              <input
                data-template-search
                autoFocus
                type="search"
                aria-label={t('aiTplSearch')}
                placeholder={t('aiTplSearch')}
                value={query}
                onChange={(event) => changeSearch(event.currentTarget.value, filter)}
              />
              <div className="ai-tpl-filters" role="group" aria-label={t('aiTplFilterPurpose')}>
                <button
                  type="button"
                  aria-pressed={filter === 'all'}
                  data-template-filter="all"
                  onClick={() => changeSearch(query, 'all')}
                >
                  {t('aiTplFilterAll')}
                </button>
                {SLIDE_TEMPLATE_USE_CASES.map((purpose) => (
                  <button
                    type="button"
                    key={purpose}
                    data-template-filter={purpose}
                    aria-pressed={filter === purpose}
                    onClick={() => changeSearch(query, purpose)}
                  >
                    {t(FILTER_KEYS[purpose])}
                  </button>
                ))}
              </div>
              <p className="ai-tpl-result-count" role="status">
                {t('aiTplResults', {
                  count: new Intl.NumberFormat(dateLocale).format(results.length),
                })}
              </p>
            </div>
            <div className="ai-tpl-result-list">
              {builtinResults.length > 0 && (
                <div
                  className="ai-tpl-group ai-tpl-group-builtin"
                  role="group"
                  aria-label={t('aiTplSectionBuiltin')}
                >
                  <div className="ai-tpl-grid">
                    {builtinResults.map((entry) => (
                      <BuiltinCard
                        key={entry.key}
                        template={entry.template}
                        description={entry.description}
                        selected={matchesChoice(selected, entry)}
                        coverLang={coverLang}
                        onPreview={() => pick(entry)}
                      />
                    ))}
                  </div>
                </div>
              )}
              {savedResults.length > 0 && (
                <div
                  className="ai-tpl-group ai-tpl-group-saved"
                  role="group"
                  aria-label={t('aiTplSectionSaved')}
                >
                  <h3 className="ai-tpl-group-title">{t('aiTplSectionSaved')}</h3>
                  <div className="ai-tpl-saved-list">
                    {savedResults.map((entry) => (
                      <SavedCard
                        key={entry.key}
                        entry={entry.entry}
                        selected={matchesChoice(selected, entry)}
                        onPreview={() => pick(entry)}
                      />
                    ))}
                  </div>
                </div>
              )}
              {results.length === 0 && (
                <div className="ai-tpl-empty">
                  <p>{t('aiTplNoResults')}</p>
                  <button
                    type="button"
                    className="ai-tpl-foot-btn"
                    onClick={() => changeSearch('', 'all')}
                  >
                    {t('aiTplClearSearch')}
                  </button>
                </div>
              )}
            </div>
          </div>
          <div
            className="ai-tpl-detail"
            data-preview-template={selected?.key}
            data-preview-kind={selected?.kind}
          >
            {selected?.kind === 'builtin' && (
              <BuiltinDetails
                key={choiceKey(selected)}
                candidate={selected}
                coverLang={coverLang}
              />
            )}
            {selected?.kind === 'saved' && (
              <SavedDetails key={choiceKey(selected)} entry={selected.entry} />
            )}
          </div>
        </div>
        <footer className="ai-tpl-dialog-footer">
          <div className="ai-tpl-foot">
            <DefaultFontsRow templateChosen={selection !== null} />
            <p className="ai-tpl-foot-note">{t('aiTplFontsNotice')}</p>
            <button
              className="ai-tpl-foot-btn"
              type="button"
              onClick={() =>
                void window.slidesApi.openTemplateFontsFolder?.().catch(() => undefined)
              }
            >
              {t('aiTplOpenFonts')}
            </button>
          </div>
          <div className="ai-tpl-dialog-action">
            {error && <span role="alert">{t('aiTplApplyError')}</span>}
            <button
              type="button"
              className="ai-tpl-apply"
              data-template-apply
              disabled={!selectionReady || !selected || saving}
              onClick={() => void apply()}
            >
              {saving ? t('aiTplApplying') : t('aiTplApply')}
            </button>
          </div>
        </footer>
      </div>
    </div>
  )
}

const START_TEMPLATE_IDS = [
  'research-talk',
  'coral',
  'design-diversity-ppt-glassmorphism',
  'design-diversity-ppt-data-infographic-heavy',
]
const START_TEMPLATES = listSlideTemplates().filter((template) =>
  START_TEMPLATE_IDS.includes(template.id),
)

export function TemplateStartGallery({
  state,
  onBrowse,
}: {
  state: TemplateSelectionState
  onBrowse: (initialTemplateId?: string) => void
}) {
  const { t, lang } = useI18n()
  const selected = useTemplateSelection(state)
  return (
    <section className="ai-tpl-gallery ai-tpl-gallery-start" aria-label={t('aiTplGalleryTitle')}>
      <div className="ai-tpl-start-header">
        <div className="ai-tpl-gallery-title">{t('aiTplGalleryTitle')}</div>
        <button
          className="ai-tpl-foot-btn"
          data-template-browse
          type="button"
          onClick={(event) => {
            event.currentTarget.focus()
            onBrowse()
          }}
        >
          {t('aiTplBrowseAll')}
        </button>
      </div>
      <div
        className="ai-tpl-group ai-tpl-group-builtin"
        role="group"
        aria-label={t('aiTplSectionBuiltin')}
      >
        <div className="ai-tpl-grid">
          {START_TEMPLATES.map((template) => (
            <BuiltinCard
              key={template.id}
              template={template}
              description={templateDescription(template, lang, t)}
              selected={matchesChoice(selected, { kind: 'builtin', key: template.id })}
              coverLang={templateCoverLang(lang)}
              lazy={false}
              onPreview={() => onBrowse(template.id)}
            />
          ))}
        </div>
      </div>
    </section>
  )
}
