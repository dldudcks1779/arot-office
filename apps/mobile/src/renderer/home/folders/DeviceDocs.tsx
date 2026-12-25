// "Documents on this device" in the [Folders] tab (decision 0218). On Android 11+ the person may
// turn on "All files access"; the list then shows every openable document on shared storage.
// Without the access (or on a device that has no such access) nothing here is drawn except the
// short offer, and the tab works as before.
import { htmlLang } from '@genoffice/i18n'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  deviceDocsAccess,
  listDeviceDocs,
  openDeviceDoc,
  requestDeviceDocsAccess,
  type DeviceDoc,
  type DeviceDocsAccess,
} from '@genoffice/mobile-bridge/home'
import { isMobileCommandError, type MobileClient } from '@genoffice/mobile-bridge/transport'
import type { ToastRequest } from '../../components/Toast'
import { DocTypeIcon, IconBack, IconChevronRight, IconFileText } from '../../components/MobileIcons'
import { IconDocSearch, openDocSearch } from '../../search'
import { Button, Chip, EmptyState, IconButton, Spinner, iconPx } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { useBackLayer } from '../../shell/backStack'
import { formatRowTime } from '../actions'
import type { HomeHost } from '../homeHost'
import {
  DEVICE_DOC_KIND_LABEL,
  DEVICE_DOCS_PAGE,
  filterDeviceDocs,
  isDeviceDoc,
  newestFirst,
  presentKinds,
  type DeviceDocKind,
} from './deviceDocsModel'
import { folderErrorKey } from './folderModel'
import '../frame/homeFrame.css'
import './folders.css'

/** Runs `onVisible` each time the app comes back to the front (e.g. from the settings page). */
function useOnVisible(onVisible: () => void): void {
  const latest = useRef(onVisible)
  latest.current = onVisible
  useEffect(() => {
    if (typeof document === 'undefined') return
    const listener = () => {
      if (document.visibilityState === 'visible') latest.current()
    }
    document.addEventListener('visibilitychange', listener)
    return () => document.removeEventListener('visibilitychange', listener)
  }, [])
}

/**
 * The access state, asked on mount and again whenever the app returns to the front. `null`
 * while the first answer is on its way.
 */
export function useDeviceDocsAccess(client: MobileClient | null): {
  readonly access: DeviceDocsAccess | null
  readonly recheck: () => Promise<DeviceDocsAccess | null>
  readonly set: (next: DeviceDocsAccess) => void
} {
  const [access, setAccess] = useState<DeviceDocsAccess | null>(null)
  const recheck = useCallback(async () => {
    if (!client) return null
    try {
      const next = await deviceDocsAccess(client)
      setAccess(next)
      return next
    } catch {
      const none = { supported: false, granted: false }
      setAccess(none)
      return none
    }
  }, [client])
  useEffect(() => {
    void recheck()
  }, [recheck])
  useOnVisible(() => void recheck())
  return { access, recheck, set: setAccess }
}

export interface DeviceDocsEntryProps {
  readonly client: MobileClient | null
  readonly access: DeviceDocsAccess | null
  readonly onAccess: (next: DeviceDocsAccess) => void
  readonly onOpen: () => void
  readonly toast: (request: ToastRequest) => void
}

/**
 * The top of the [Folders] tab: nothing where the access does not exist, the offer card while
 * it is off, and a row into the list once it is on.
 */
export function DeviceDocsEntry({ client, access, onAccess, onOpen, toast }: DeviceDocsEntryProps) {
  const { t } = useMobileLocale()
  const asking = useRef(false)
  const [busy, setBusy] = useState(false)

  if (!client || !access || !access.supported) return null

  if (access.granted) {
    return (
      <ul className="mobile-doc-list" data-testid="home-device-docs-entry">
        <li className="mobile-doc-list-item home-folders-row">
          <button
            type="button"
            className="mobile-doc-row-btn home-folders-row-open"
            data-testid="home-device-docs-open"
            onClick={onOpen}
          >
            <span className="home-act-row-glyph" aria-hidden="true">
              <IconFileText size={iconPx('m')} />
            </span>
            <span className="mobile-doc-row-main">
              <span className="mobile-doc-row-info">
                <span className="mobile-list-name">{t('homeDeviceDocsTitle')}</span>
                <span className="mobile-doc-row-meta">{t('homeDeviceDocsRowMeta')}</span>
              </span>
              <IconChevronRight size={iconPx('s')} className="mobile-chevron" />
            </span>
          </button>
        </li>
      </ul>
    )
  }

  const allow = async () => {
    if (asking.current) return
    asking.current = true
    setBusy(true)
    try {
      const next = await requestDeviceDocsAccess(client)
      onAccess(next)
      if (next.granted) onOpen()
      else if (next.supported) toast({ message: t('homeDeviceDocsNotGranted') })
    } catch {
      toast({ message: t('homeActFailed'), tone: 'error' })
    } finally {
      asking.current = false
      setBusy(false)
    }
  }

  return (
    <section
      className="mobile-card home-device-docs-offer"
      aria-labelledby="home-device-docs-offer-title"
      data-testid="home-device-docs-offer"
    >
      <h2 id="home-device-docs-offer-title" className="mobile-section-title">
        {t('homeDeviceDocsTitle')}
      </h2>
      <p className="mobile-muted">{t('homeDeviceDocsAskBody')}</p>
      <p className="mobile-muted">{t('homeDeviceDocsAskPrivacy')}</p>
      <div className="home-device-docs-offer-actions">
        <Button
          variant="primary"
          data-testid="home-device-docs-allow"
          disabled={busy}
          onClick={() => void allow()}
        >
          {t('homeDeviceDocsAllow')}
        </Button>
      </div>
      <p className="mobile-muted home-device-docs-hint">{t('homeDeviceDocsAllowHint')}</p>
    </section>
  )
}

export interface DeviceDocsBrowserProps {
  readonly host: HomeHost
  readonly client: MobileClient
  /** Back to the folder list. */
  readonly onClose: () => void
  /** The access was turned off meanwhile: re-check it and go back. */
  readonly onRevoked: () => void
}

type ListState = 'loading' | 'ready' | 'failed'

/** The whole-device list: newest first, a name search, kind chips; a tap opens the document. */
export function DeviceDocsBrowser({ host, client, onClose, onRevoked }: DeviceDocsBrowserProps) {
  const { lang, t } = useMobileLocale()
  const [docs, setDocs] = useState<readonly DeviceDoc[]>([])
  const [state, setState] = useState<ListState>('loading')
  const [kind, setKind] = useState<DeviceDocKind>('all')
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(DEVICE_DOCS_PAGE)
  const [seq, setSeq] = useState(0)
  const opening = useRef(false)
  const sentinel = useRef<HTMLLIElement | null>(null)

  useBackLayer(true, onClose)

  const toast = useCallback(
    (request: ToastRequest) => {
      if (typeof host.showToast === 'function') host.showToast(request)
    },
    [host],
  )
  const live = useRef({ onRevoked, toast, t })
  live.current = { onRevoked, toast, t }

  useEffect(() => {
    let alive = true
    listDeviceDocs(client).then(
      (answer) => {
        if (!alive) return
        setDocs(newestFirst(Array.isArray(answer) ? answer.filter(isDeviceDoc) : []))
        setState('ready')
      },
      (err: unknown) => {
        if (!alive) return
        if (isMobileCommandError(err) && err.code === 'PERMISSION_DENIED') {
          live.current.onRevoked()
          return
        }
        setState('failed')
        const key = folderErrorKey(err)
        if (key) live.current.toast({ message: live.current.t(key), tone: 'error' })
      },
    )
    return () => {
      alive = false
    }
  }, [client, seq])

  // Files may have been added or removed while the app was in the background.
  useOnVisible(() => setSeq((n) => n + 1))

  const kinds = useMemo(() => presentKinds(docs), [docs])
  const effectiveKind = kinds.includes(kind) ? kind : 'all'
  const filtered = useMemo(
    () => filterDeviceDocs(docs, effectiveKind, query),
    [docs, effectiveKind, query],
  )
  const visible = filtered.slice(0, shown)
  const rest = filtered.length - visible.length

  // A new search or chip starts again from the top page.
  useEffect(() => {
    setShown(DEVICE_DOCS_PAGE)
  }, [effectiveKind, query])

  // Draw the next page when the end of the list scrolls into view.
  useEffect(() => {
    const target = sentinel.current
    if (!target || rest <= 0 || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver((records) => {
      if (records.some((r) => r.isIntersecting)) setShown((n) => n + DEVICE_DOCS_PAGE)
    })
    observer.observe(target)
    return () => observer.disconnect()
  }, [rest, visible.length])

  const open = async (doc: DeviceDoc) => {
    if (opening.current) return
    opening.current = true
    try {
      const session = await openDeviceDoc(client, doc.id)
      if (typeof host.openSession === 'function') await host.openSession(session)
    } catch (err) {
      if (isMobileCommandError(err) && err.code === 'PERMISSION_DENIED') {
        // The access was turned off, or the file is gone: list again to tell which.
        setSeq((n) => n + 1)
        toast({ message: t('homeDeviceDocsOpenFailed'), tone: 'error' })
        return
      }
      const key = folderErrorKey(err)
      if (key) toast({ message: t(key), tone: 'error' })
    } finally {
      opening.current = false
    }
  }

  const locale = htmlLang(lang)

  return (
    <section className="home-folders-browse home-device-docs" data-testid="home-device-docs">
      <div className="home-folders-pathbar">
        <IconButton
          label={t('homeDeviceDocsBack')}
          icon={<IconBack size={iconPx('m')} />}
          data-testid="home-device-docs-back"
          onClick={onClose}
        />
        <span className="home-folders-path" role="heading" aria-level={2}>
          {t('homeDeviceDocsTitle')}
        </span>
        <IconButton
          label={t('docSearchOpenBtn')}
          icon={<IconDocSearch size={iconPx('m')} />}
          data-testid="device-docs-search-btn"
          onClick={() => openDocSearch({ kind: 'deviceDocs' })}
        />
      </div>

      {state === 'loading' && docs.length === 0 ? (
        <div className="home-device-docs-wait" data-testid="home-device-docs-loading">
          <Spinner label={t('homeDeviceDocsLoading')} />
        </div>
      ) : state === 'failed' && docs.length === 0 ? (
        <EmptyState
          testId="home-device-docs-failed"
          icon={<IconFileText size={iconPx('xl')} />}
          title={t('homeDeviceDocsFailed')}
          action={
            <Button data-testid="home-device-docs-retry" onClick={() => setSeq((n) => n + 1)}>
              {t('homeDeviceDocsRetry')}
            </Button>
          }
        />
      ) : docs.length === 0 ? (
        <EmptyState
          testId="home-device-docs-empty"
          icon={<IconFileText size={iconPx('xl')} />}
          title={t('homeDeviceDocsEmpty')}
        />
      ) : (
        <>
          <input
            type="search"
            className="mobile-input"
            value={query}
            placeholder={t('homeDeviceDocsSearch')}
            aria-label={t('homeDeviceDocsSearch')}
            enterKeyHint="search"
            onChange={(e) => setQuery(e.target.value)}
            data-testid="home-device-docs-search"
          />
          {kinds.length > 2 && (
            <div
              className="home-frame-chips"
              role="group"
              aria-label={t('homeDeviceDocsKinds')}
              data-testid="home-device-docs-kinds"
            >
              {kinds.map((k) => (
                <Chip
                  key={k}
                  selected={k === effectiveKind}
                  data-testid={`home-device-docs-kind-${k}`}
                  onClick={() => setKind(k)}
                >
                  {t(DEVICE_DOC_KIND_LABEL[k])}
                </Chip>
              ))}
            </div>
          )}
          <p
            className="mobile-section-count"
            role="status"
            aria-live="polite"
            data-testid="home-device-docs-count"
          >
            {t('homeDeviceDocsCount', { count: filtered.length })}
          </p>
          {filtered.length === 0 ? (
            <EmptyState
              plain
              testId="home-device-docs-nomatch"
              icon={<IconFileText size={iconPx('xl')} />}
              title={t('homeDeviceDocsNoMatch')}
            />
          ) : (
            <ul className="mobile-doc-list" aria-label={t('homeDeviceDocsTitle')}>
              {visible.map((doc) => {
                const meta = [
                  doc.format.toUpperCase(),
                  formatRowTime(doc.modifiedAt, locale),
                  doc.location ?? '',
                ].filter((part) => part.length > 0)
                return (
                  <li key={doc.id} className="mobile-doc-list-item">
                    <button
                      type="button"
                      className="mobile-doc-row-btn"
                      data-testid={`home-device-doc-${doc.id}`}
                      onClick={() => void open(doc)}
                    >
                      <span className="home-act-thumb" aria-hidden="true">
                        <DocTypeIcon format={doc.format} size={iconPx('xl')} />
                      </span>
                      <span className="mobile-doc-row-main">
                        <span className="mobile-doc-row-info">
                          <span className="mobile-list-name">{doc.name}</span>
                          <span className="mobile-doc-row-meta">{meta.join(' · ')}</span>
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
              {rest > 0 && (
                <li ref={sentinel} className="home-device-docs-more">
                  <Button
                    variant="ghost"
                    data-testid="home-device-docs-more"
                    onClick={() => setShown((n) => n + DEVICE_DOCS_PAGE)}
                  >
                    {t('homeDeviceDocsMore', { count: rest })}
                  </Button>
                </li>
              )}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
