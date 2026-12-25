import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
  type UIEvent,
} from 'react'
import {
  deviceDocsAccess,
  listFolders,
  type DeviceDocsAccess,
  type LinkedFolder,
} from '@genoffice/mobile-bridge/home'
import {
  openSearchedDoc,
  type DocumentJumpTarget,
  type HighlightRange,
  type SearchDocResult,
  type SearchScope,
  type SearchSentenceHit,
} from '@genoffice/mobile-bridge/search'
import type { MobileDocFormat } from '@genoffice/mobile-bridge/transport'
import {
  DocTypeIcon,
  IconBack,
  IconChevronRight,
  IconClose,
  SvgIcon,
  type IconProps,
} from '../components/MobileIcons'
import { Button, Chip, EmptyState, IconButton, Spinner, iconPx } from '../ds'
import { homeActErrorKeyOf } from '../home/actions'
import type { HomeHost } from '../home/homeHost'
import { useMobileLocale } from '../i18n'
import { useBackLayer } from '../shell/backStack'
import { useViewportLayout } from '../shell/useViewportLayout'
import { SkippedDocsSheet } from './SkippedDocsSheet'
import {
  addDocSearchTerms,
  applyDocSearchPreset,
  cancelStaleDocSearchesOnAttach,
  closeDocSearch,
  deleteDocSearchPreset,
  effectiveSearchTerms,
  getDocSearchSnapshot,
  loadDocSearchPresets,
  loadMoreHitsForDoc,
  removeDocSearchTerm,
  runDocSearch,
  saveCurrentDocSearchPreset,
  setDocSearchInputDraft,
  setDocSearchOptions,
  setDocSearchScope,
  setDocSearchScrollTop,
  setDocSearchSelectedDoc,
  stopDocSearch,
  subscribeDocSearch,
} from './searchStore'
import './docSearch.css'

export function IconDocSearch(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <circle cx="11" cy="11" r="7" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </SvgIcon>
  )
}

function IconSliders(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <line x1="4" y1="6" x2="20" y2="6" />
      <line x1="4" y1="12" x2="20" y2="12" />
      <line x1="4" y1="18" x2="20" y2="18" />
      <circle cx="9" cy="6" r="2" />
      <circle cx="15" cy="12" r="2" />
      <circle cx="11" cy="18" r="2" />
    </SvgIcon>
  )
}

const FORMAT_GROUPS: ReadonlyArray<{
  readonly id: string
  readonly label: string
  readonly formats: readonly MobileDocFormat[]
}> = [
  { id: 'hwp', label: 'HWP', formats: ['hwp', 'hwpx'] },
  { id: 'pdf', label: 'PDF', formats: ['pdf'] },
  { id: 'docx', label: 'DOCX', formats: ['docx'] },
  { id: 'sheets', label: 'XLSX', formats: ['xlsx', 'xlsm', 'xls', 'csv'] },
  { id: 'pptx', label: 'PPTX', formats: ['pptx'] },
  { id: 'text', label: 'MD/TXT', formats: ['md', 'txt'] },
  { id: 'epub', label: 'EPUB', formats: ['epub'] },
  { id: 'html', label: 'HTML', formats: ['html'] },
  { id: 'xmind', label: 'XMind', formats: ['xmind'] },
]

function colToA1(col: number): string {
  let n = col + 1
  let out = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    out = String.fromCharCode(65 + rem) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

function formatLocationLabel(
  location: DocumentJumpTarget,
  fallback: string,
  t: (
    key: Parameters<ReturnType<typeof useMobileLocale>['t']>[0],
    params?: Record<string, string | number>,
  ) => string,
): string {
  switch (location.kind) {
    case 'pdf':
      return t('docSearchLocPage', { page: location.page })
    case 'hwp':
      return location.section === 0
        ? t('docSearchLocPara', { para: location.para + 1 })
        : t('docSearchLocSectionPara', { section: location.section + 1, para: location.para + 1 })
    case 'docx':
    case 'html':
      return t('docSearchLocPara', { para: location.blockIndex + 1 })
    case 'sheet': {
      const cell = `${colToA1(location.col)}${location.row + 1}`
      return location.sheetName ? `${location.sheetName}!${cell}` : cell
    }
    case 'pptx':
      return location.inNotes
        ? t('docSearchLocSlideNotes', { slide: location.slideIndex + 1 })
        : t('docSearchLocSlide', { slide: location.slideIndex + 1 })
    case 'text':
      return t('docSearchLocLine', { line: location.lineNumber })
    case 'epub':
      return t('docSearchLocChapter', { chapter: location.spineIndex + 1 })
    case 'xmind':
      return t('docSearchLocSheet', { sheet: location.sheetIndex + 1 })
    default:
      return fallback
  }
}

function renderHighlightedSentence(
  sentence: string,
  highlights: readonly HighlightRange[],
): ReactNode {
  if (highlights.length === 0) return sentence
  const parts: ReactNode[] = []
  let cursor = 0
  highlights.forEach((h, idx) => {
    const start = Math.max(cursor, Math.min(h.start, sentence.length))
    const end = Math.max(start, Math.min(h.end, sentence.length))
    if (start > cursor) {
      parts.push(sentence.slice(cursor, start))
    }
    if (end > start) {
      parts.push(
        <mark key={`${start}-${end}-${idx}`} className="doc-search-mark">
          {sentence.slice(start, end)}
        </mark>,
      )
    }
    cursor = end
  })
  if (cursor < sentence.length) {
    parts.push(sentence.slice(cursor))
  }
  return parts
}

function sameScope(a: SearchScope, b: SearchScope): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'folder' && b.kind === 'folder') {
    const ap = (a.subPath ?? []).join('/')
    const bp = (b.subPath ?? []).join('/')
    return a.folderId === b.folderId && ap === bp
  }
  return true
}

/** The search screen is open over the home. */
export function useDocSearchOpen(): boolean {
  return useSyncExternalStore(
    subscribeDocSearch,
    () => getDocSearchSnapshot().open,
    () => getDocSearchSnapshot().open,
  )
}

export interface DocSearchScreenProps {
  readonly host: HomeHost
}

export function DocSearchScreen({ host }: DocSearchScreenProps) {
  const { t } = useMobileLocale()
  const { windowClass } = useViewportLayout()
  const state = useSyncExternalStore(subscribeDocSearch, getDocSearchSnapshot, getDocSearchSnapshot)
  const client = host.client

  const [folders, setFolders] = useState<readonly LinkedFolder[]>([])
  const [deviceAccess, setDeviceAccess] = useState<DeviceDocsAccess>({
    supported: false,
    granted: false,
  })
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [skippedOpen, setSkippedOpen] = useState(false)
  const [presetDraft, setPresetDraft] = useState('')
  const [savingPreset, setSavingPreset] = useState(false)
  const [collapsedDocs, setCollapsedDocs] = useState<ReadonlySet<string>>(new Set())

  const bodyRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const openingRef = useRef(false)

  useBackLayer(state.open && !skippedOpen, closeDocSearch)

  useEffect(() => {
    if (!state.open) return
    let alive = true
    cancelStaleDocSearchesOnAttach(client)
    void loadDocSearchPresets(client)
    void listFolders(client)
      .then((list) => {
        if (alive) setFolders(list.filter((f) => f.status === 'ok'))
      })
      .catch(() => {})
    void deviceDocsAccess(client)
      .then((acc) => {
        if (alive) setDeviceAccess(acc)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [client, state.open])

  // Restore scroll position when returning from an opened document.
  useEffect(() => {
    if (!state.open) return
    if (bodyRef.current && state.scrollTop > 0) {
      bodyRef.current.scrollTop = state.scrollTop
    }
    if (state.results.length === 0 && state.terms.length === 0) {
      inputRef.current?.focus({ preventScroll: true })
    }
  }, [state.open, state.results.length, state.scrollTop, state.terms.length])

  const isRunning = state.progress?.phase === 'walking' || state.progress?.phase === 'searching'

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (isRunning) {
      void stopDocSearch(client)
      return
    }
    if (state.inputDraft.trim()) {
      addDocSearchTerms(state.inputDraft)
    }
    void runDocSearch(client)
  }

  const handleOpenHit = useCallback(
    async (docId: string, location?: DocumentJumpTarget) => {
      if (!state.jobId || openingRef.current) return
      openingRef.current = true
      try {
        const session = await openSearchedDoc(client, state.jobId, docId)
        await host.openSession(session, location ? { initialLocation: location } : undefined)
      } catch (err) {
        const key = homeActErrorKeyOf(err)
        if (key) host.showToast({ message: t(key), tone: 'error' })
      } finally {
        openingRef.current = false
      }
    },
    [client, host, state.jobId, t],
  )

  const toggleFormatGroup = (groupFormats: readonly MobileDocFormat[]) => {
    const allSelected = groupFormats.every((f) => state.formats.includes(f))
    const next = allSelected
      ? state.formats.filter((f) => !groupFormats.includes(f))
      : [...new Set([...state.formats, ...groupFormats])]
    setDocSearchOptions({ formats: next })
  }

  const toggleDocCollapsed = (docId: string) => {
    setCollapsedDocs((prev) => {
      const next = new Set(prev)
      if (next.has(docId)) next.delete(docId)
      else next.add(docId)
      return next
    })
  }

  const handleSavePreset = async () => {
    if (!presetDraft.trim() || savingPreset) return
    setSavingPreset(true)
    const ok = await saveCurrentDocSearchPreset(client, presetDraft)
    setSavingPreset(false)
    if (ok) setPresetDraft('')
  }

  const handleBodyScroll = (ev: UIEvent<HTMLDivElement>) => {
    setDocSearchScrollTop(ev.currentTarget.scrollTop)
  }

  const progressRatio = useMemo(() => {
    const p = state.progress
    if (!p || p.totalFiles <= 0) return 0
    return Math.min(100, Math.round((p.scannedFiles / p.totalFiles) * 100))
  }, [state.progress])

  if (!state.open) return null

  const splitLayout = windowClass !== 'compact' && state.results.length > 0
  const selectedDoc: SearchDocResult | null =
    state.results.find((r) => r.docId === state.selectedDocId) ?? state.results[0] ?? null
  const hasAnyScope = folders.length > 0 || (deviceAccess.supported && deviceAccess.granted)
  const canRun = effectiveSearchTerms().length > 0

  const renderHitsList = (doc: SearchDocResult) => {
    const remaining = doc.hitCount - doc.hits.length
    return (
      <>
        <ul className="doc-search-hit-list">
          {doc.hits.map((hit: SearchSentenceHit) => (
            <li key={hit.hitId} className="doc-search-hit-item">
              <button
                type="button"
                className="doc-search-hit-btn"
                data-testid={`doc-search-hit-${hit.hitId}`}
                onClick={() => void handleOpenHit(doc.docId, hit.location)}
              >
                <span className="doc-search-hit-loc">
                  {formatLocationLabel(hit.location, hit.locationLabel, t)}
                </span>
                <span className="doc-search-hit-text">
                  {renderHighlightedSentence(hit.sentence, hit.highlights)}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {remaining > 0 && (
          <div className="doc-search-more-wrap">
            <Button
              variant="ghost"
              disabled={state.loadingMoreDocId === doc.docId}
              data-testid={`doc-search-more-${doc.docId}`}
              onClick={() => void loadMoreHitsForDoc(client, doc.docId)}
            >
              {t('docSearchLoadMoreHits', { remaining })}
            </Button>
          </div>
        )}
      </>
    )
  }

  return (
    <div
      className="doc-search-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t('docSearchTitle')}
      data-testid="doc-search-screen"
    >
      <header className="doc-search-header">
        <IconButton
          label={t('docSearchBack')}
          icon={<IconBack size={iconPx('m')} />}
          data-testid="doc-search-back"
          onClick={closeDocSearch}
        />
        <form className="doc-search-form" onSubmit={handleSubmit}>
          <input
            ref={inputRef}
            type="search"
            className="doc-search-input"
            value={state.inputDraft}
            placeholder={t('docSearchInputPlaceholder')}
            aria-label={t('docSearchTitle')}
            enterKeyHint="search"
            data-testid="doc-search-input"
            onChange={(e) => {
              const v = e.target.value
              if (v.includes(',')) {
                const parts = v.split(',')
                const trailing = parts.pop() ?? ''
                addDocSearchTerms(parts.join(','))
                setDocSearchInputDraft(trailing)
              } else {
                setDocSearchInputDraft(v)
              }
            }}
          />
          {isRunning ? (
            <Button
              key="stop"
              type="button"
              variant="danger"
              data-testid="doc-search-stop"
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                void stopDocSearch(client)
              }}
            >
              {t('docSearchStop')}
            </Button>
          ) : (
            <Button
              key="run"
              type="submit"
              variant="primary"
              disabled={!canRun}
              data-testid="doc-search-run"
            >
              {t('docSearchRun')}
            </Button>
          )}
        </form>
        <IconButton
          label={t('docSearchOptionsToggle')}
          icon={<IconSliders size={iconPx('m')} />}
          aria-expanded={optionsOpen}
          data-testid="doc-search-options-toggle"
          onClick={() => setOptionsOpen((v) => !v)}
        />
      </header>

      <div className="doc-search-controls">
        {state.terms.length > 0 && (
          <div className="doc-search-row" data-testid="doc-search-terms">
            {state.terms.map((term) => (
              <span
                key={term}
                className="doc-search-term-chip"
                data-exclude={term.startsWith('-') ? 'true' : undefined}
              >
                <span>{term}</span>
                <button
                  type="button"
                  className="doc-search-term-remove"
                  aria-label={`${t('docSearchPresetDelete')} ${term}`}
                  onClick={() => removeDocSearchTerm(term)}
                >
                  <IconClose size={iconPx('s')} />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="doc-search-row" role="group" aria-label={t('docSearchScopeLabel')}>
          {state.scope.kind === 'folder' &&
            state.scope.subPath &&
            state.scope.subPath.length > 0 && (
              <Chip selected={true} onClick={() => setDocSearchScope(state.scope)}>
                {state.scope.label || t('docSearchScopeCurrentFolder')}
              </Chip>
            )}
          <Chip
            selected={state.scope.kind === 'allFolders'}
            data-testid="doc-search-scope-all"
            onClick={() => setDocSearchScope({ kind: 'allFolders' })}
          >
            {t('docSearchScopeAllFolders')}
          </Chip>
          {deviceAccess.supported && deviceAccess.granted && (
            <Chip
              selected={state.scope.kind === 'deviceDocs'}
              data-testid="doc-search-scope-device"
              onClick={() => setDocSearchScope({ kind: 'deviceDocs' })}
            >
              {t('docSearchScopeDeviceDocs')}
            </Chip>
          )}
          {folders.map((folder) => {
            const target: SearchScope = {
              kind: 'folder',
              folderId: folder.id,
              subPath: [],
              label: folder.name,
            }
            return (
              <Chip
                key={folder.id}
                selected={sameScope(state.scope, target)}
                data-testid={`doc-search-scope-folder-${folder.id}`}
                onClick={() => setDocSearchScope(target)}
              >
                {folder.name}
              </Chip>
            )
          })}
        </div>

        {state.presets.length > 0 && !optionsOpen && (
          <div className="doc-search-row" aria-label={t('docSearchPresetsTitle')}>
            {state.presets.map((preset) => (
              <Chip
                key={preset.id}
                selected={false}
                data-testid={`doc-search-preset-${preset.id}`}
                onClick={() => {
                  applyDocSearchPreset(preset)
                  void runDocSearch(client, preset.terms)
                }}
              >
                {preset.name}
              </Chip>
            ))}
          </div>
        )}

        {optionsOpen && (
          <div className="doc-search-options-panel" data-testid="doc-search-options-panel">
            <div className="doc-search-row">
              <Chip
                selected={state.mode === 'or'}
                data-testid="doc-search-mode-or"
                onClick={() => setDocSearchOptions({ mode: 'or' })}
              >
                {t('docSearchModeOr')}
              </Chip>
              <Chip
                selected={state.mode === 'and'}
                data-testid="doc-search-mode-and"
                onClick={() => setDocSearchOptions({ mode: 'and' })}
              >
                {t('docSearchModeAnd')}
              </Chip>
              <Chip
                selected={state.ignoreWhitespace}
                data-testid="doc-search-opt-space"
                onClick={() => setDocSearchOptions({ ignoreWhitespace: !state.ignoreWhitespace })}
              >
                {t('docSearchOptIgnoreSpace')}
              </Chip>
              <Chip
                selected={state.wholeWord}
                data-testid="doc-search-opt-word"
                onClick={() => setDocSearchOptions({ wholeWord: !state.wholeWord })}
              >
                {t('docSearchOptWholeWord')}
              </Chip>
              <Chip
                selected={state.caseSensitive}
                data-testid="doc-search-opt-case"
                onClick={() => setDocSearchOptions({ caseSensitive: !state.caseSensitive })}
              >
                {t('docSearchOptCase')}
              </Chip>
            </div>

            <div className="doc-search-row">
              <Chip
                selected={state.formats.length === 0}
                onClick={() => setDocSearchOptions({ formats: [] })}
              >
                {t('docSearchFormatsAll')}
              </Chip>
              {FORMAT_GROUPS.map((g) => (
                <Chip
                  key={g.id}
                  selected={g.formats.every((f) => state.formats.includes(f))}
                  onClick={() => toggleFormatGroup(g.formats)}
                >
                  {g.label}
                </Chip>
              ))}
            </div>

            <div className="doc-search-preset-save">
              <input
                type="text"
                className="doc-search-preset-input"
                value={presetDraft}
                placeholder={t('docSearchPresetSavePrompt')}
                onChange={(e) => setPresetDraft(e.target.value)}
                data-testid="doc-search-preset-input"
              />
              <Button
                disabled={!presetDraft.trim() || !canRun || savingPreset}
                data-testid="doc-search-preset-save-btn"
                onClick={() => void handleSavePreset()}
              >
                {t('docSearchPresetSave')}
              </Button>
            </div>

            {state.presets.length > 0 && (
              <div className="doc-search-row">
                {state.presets.map((preset) => (
                  <span key={preset.id} className="doc-search-term-chip">
                    <button
                      type="button"
                      className="doc-search-term-remove"
                      onClick={() => {
                        applyDocSearchPreset(preset)
                        void runDocSearch(client, preset.terms)
                      }}
                    >
                      {preset.name}
                    </button>
                    <button
                      type="button"
                      className="doc-search-term-remove"
                      aria-label={`${t('docSearchPresetDelete')} ${preset.name}`}
                      onClick={() => void deleteDocSearchPreset(client, preset.id)}
                    >
                      <IconClose size={iconPx('s')} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {isRunning && (
        <div className="doc-search-progress-track" role="progressbar" aria-valuenow={progressRatio}>
          <div className="doc-search-progress-fill" style={{ width: `${progressRatio}%` }} />
        </div>
      )}

      {state.progress && (
        <div
          className="doc-search-status-bar"
          role="status"
          aria-live="polite"
          data-testid="doc-search-status"
        >
          <div className="doc-search-status-main">
            {isRunning && <Spinner label={t('docSearchProgressWalking')} />}
            <span className="doc-search-status-text">
              {state.progress.phase === 'walking'
                ? t('docSearchProgressWalking')
                : state.progress.phase === 'searching'
                  ? t('docSearchProgressScanning', {
                      scanned: state.progress.scannedFiles,
                      total: state.progress.totalFiles,
                      docs: state.progress.matchedDocs,
                      hits: state.progress.totalHits,
                    })
                  : state.progress.phase === 'cancelled'
                    ? t('docSearchSummaryCancelled', {
                        docs: state.progress.matchedDocs,
                        hits: state.progress.totalHits,
                      })
                    : t('docSearchSummaryDone', {
                        total: state.progress.totalFiles,
                        docs: state.progress.matchedDocs,
                        hits: state.progress.totalHits,
                      })}
            </span>
          </div>
        </div>
      )}

      {state.skipped.length > 0 && (
        <button
          type="button"
          className="doc-search-skipped-bar"
          data-testid="doc-search-skipped-banner"
          onClick={() => setSkippedOpen(true)}
        >
          <span>{t('docSearchSkippedBanner', { count: state.skipped.length })}</span>
          <IconChevronRight size={iconPx('s')} />
        </button>
      )}

      <div ref={bodyRef} className="doc-search-body" onScroll={handleBodyScroll}>
        {!hasAnyScope && state.results.length === 0 ? (
          <EmptyState
            testId="doc-search-no-folders"
            icon={<IconDocSearch size={iconPx('xl')} />}
            title={t('docSearchNoFoldersTitle')}
            body={t('docSearchNoFoldersBody')}
          />
        ) : !state.progress && state.results.length === 0 ? (
          <EmptyState
            testId="doc-search-empty-prompt"
            icon={<IconDocSearch size={iconPx('xl')} />}
            title={t('docSearchEmptyPromptTitle')}
            body={t('docSearchEmptyPromptBody')}
          />
        ) : !isRunning && state.results.length === 0 ? (
          <EmptyState
            testId="doc-search-no-results"
            icon={<IconDocSearch size={iconPx('xl')} />}
            title={t('docSearchNoResultsTitle')}
            body={t('docSearchNoResultsBody')}
          />
        ) : splitLayout ? (
          <div className="doc-search-split" data-testid="doc-search-split-layout">
            <div
              className="doc-search-split-sidebar"
              role="listbox"
              aria-label={t('docSearchTitle')}
            >
              {state.results.map((doc) => {
                const active = selectedDoc?.docId === doc.docId
                return (
                  <button
                    key={doc.docId}
                    type="button"
                    role="option"
                    aria-selected={active}
                    className="doc-search-split-doc-btn"
                    data-testid={`doc-search-doc-${doc.docId}`}
                    onClick={() => setDocSearchSelectedDoc(doc.docId)}
                  >
                    <DocTypeIcon format={doc.format} size={28} />
                    <span className="doc-search-doc-head-info">
                      <span className="doc-search-doc-name">{doc.name}</span>
                      <span className="doc-search-doc-path">
                        {[doc.folderName, doc.relativePath].filter(Boolean).join(' › ')}
                      </span>
                    </span>
                    <span className="doc-search-doc-badge">
                      {t('docSearchDocMatchesCount', { count: doc.hitCount })}
                    </span>
                  </button>
                )
              })}
            </div>
            <div className="doc-search-split-detail">
              {selectedDoc && (
                <section className="doc-search-doc-card">
                  <button
                    type="button"
                    className="doc-search-doc-head"
                    onClick={() => void handleOpenHit(selectedDoc.docId)}
                  >
                    <DocTypeIcon format={selectedDoc.format} size={28} />
                    <span className="doc-search-doc-head-info">
                      <span className="doc-search-doc-name">{selectedDoc.name}</span>
                      <span className="doc-search-doc-path">
                        {[selectedDoc.folderName, selectedDoc.relativePath]
                          .filter(Boolean)
                          .join(' › ')}
                      </span>
                    </span>
                    <span className="doc-search-doc-badge">
                      {t('docSearchDocMatchesCount', { count: selectedDoc.hitCount })}
                    </span>
                  </button>
                  {renderHitsList(selectedDoc)}
                </section>
              )}
            </div>
          </div>
        ) : (
          <div className="doc-search-results-wrap" data-testid="doc-search-results-list">
            {state.results.map((doc) => {
              const collapsed = collapsedDocs.has(doc.docId)
              return (
                <section key={doc.docId} className="doc-search-doc-card">
                  <button
                    type="button"
                    className="doc-search-doc-head"
                    aria-expanded={!collapsed}
                    data-testid={`doc-search-doc-${doc.docId}`}
                    onClick={() => toggleDocCollapsed(doc.docId)}
                  >
                    <DocTypeIcon format={doc.format} size={28} />
                    <span className="doc-search-doc-head-info">
                      <span className="doc-search-doc-name">{doc.name}</span>
                      <span className="doc-search-doc-path">
                        {[doc.folderName, doc.relativePath].filter(Boolean).join(' › ')}
                      </span>
                    </span>
                    <span className="doc-search-doc-badge">
                      {t('docSearchDocMatchesCount', { count: doc.hitCount })}
                    </span>
                  </button>
                  {!collapsed && renderHitsList(doc)}
                </section>
              )
            })}
          </div>
        )}
      </div>

      <SkippedDocsSheet
        open={skippedOpen}
        skipped={state.skipped}
        onClose={() => setSkippedOpen(false)}
        onOpenDoc={(docId) => {
          setSkippedOpen(false)
          void handleOpenHit(docId)
        }}
      />
    </div>
  )
}
