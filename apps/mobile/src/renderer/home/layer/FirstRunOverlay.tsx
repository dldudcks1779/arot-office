import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { htmlDir } from '@genoffice/i18n'
import { linkFolder } from '@genoffice/mobile-bridge/home'
import { isMobileCommandError } from '@genoffice/mobile-bridge/transport'
import { HomeRunDeviceDocsIcon } from '../../components/icons/home'
import { IconCheck, IconFolderOpen } from '../../components/MobileIcons'
import { Button, iconPx } from '../../ds'
import { useMobileLocale, type MobileStringKey } from '../../i18n'
import { useBackLayer } from '../../shell/backStack'
import type { HomeHost } from '../homeHost'
import { useDeviceDocsAccess } from '../help/deviceDocs'
import { FirstRunArt } from './FirstRunArt'
import './layer.css'

export interface FirstRunOverlayProps {
  readonly host: HomeHost
  /** Finished or closed with Back: the guide does not show again. */
  readonly onFinish: () => void
}

export const FIRST_RUN_PAGES = ['welcome', 'documents', 'editing', 'free', 'access'] as const
export type FirstRunPage = (typeof FIRST_RUN_PAGES)[number]

const LAST = FIRST_RUN_PAGES.length - 1
/** A horizontal move this far (px) decides a swipe before the page scrolls up and down. */
const SWIPE_SLOP = 10
/** Share of the page width a swipe has to travel to turn the page. */
const SWIPE_TURN = 0.18
/** Pull past the first or last page moves this much of the finger's way. */
const EDGE_PULL = 1 / 3

/** The sentences under a page's picture: already translated lines, joined. */
const BODY: Partial<Record<FirstRunPage, readonly MobileStringKey[]>> = {
  welcome: ['homeRunIntroBody'],
  documents: ['homeRunDocsOfficeBody', 'homeRunDocsMoreBody'],
  editing: ['homeRunEditTextBody', 'homeRunEditSaveBody'],
  free: ['homeRunFreeBody'],
}

const FREE: readonly MobileStringKey[] = [
  'homeRunFreeAccount',
  'homeRunFreeAds',
  'homeRunFreePayment',
]

const TITLE: Record<FirstRunPage, MobileStringKey> = {
  welcome: 'homeRunIntroTitle',
  documents: 'homeRunDocsTitle',
  editing: 'homeRunEditTitle',
  free: 'homeRunFreeTitle',
  access: 'homeRunPermTitle',
}

interface Drag {
  readonly pointerId: number
  readonly x: number
  readonly y: number
  moving: boolean
  dx: number
}

/** Five full-screen pages: what the app is, what it opens, editing, free, access (decision 0211). */
export function FirstRunOverlay({ host, onFinish }: FirstRunOverlayProps) {
  const { t, lang } = useMobileLocale()
  const [index, setIndex] = useState(0)
  const [dragDx, setDragDx] = useState(0)
  const [linking, setLinking] = useState(false)
  const baseId = useId()
  const headingRefs = useRef<(HTMLHeadingElement | null)[]>([])
  const dragRef = useRef<Drag | null>(null)
  const draggedRef = useRef(false)
  const rtl = htmlDir(lang) === 'rtl'
  const page = FIRST_RUN_PAGES[index]

  const deviceDocs = useDeviceDocsAccess(host.client, {
    onGranted: () => void host.refreshHome(),
    onError: () => host.showToast({ message: t('homeSetFailed'), tone: 'error' }),
  })
  // A system screen (folder picker, settings page) is open and answers Back itself.
  const away = linking || deviceDocs.busy

  const go = useCallback((next: number) => {
    setIndex(Math.max(0, Math.min(LAST, next)))
  }, [])

  useBackLayer(true, () => {
    if (away) return
    if (index > 0) go(index - 1)
    else onFinish()
  })

  useEffect(() => {
    headingRefs.current[index]?.focus({ preventScroll: true })
  }, [index])

  const connect = async () => {
    setLinking(true)
    try {
      await linkFolder(host.client)
      void host.refreshHome()
    } catch (error) {
      if (!isMobileCommandError(error) || error.code !== 'USER_CANCELLED') {
        host.showToast({ message: t('homeSetFailed'), tone: 'error' })
      }
    } finally {
      setLinking(false)
    }
  }

  // --- swipe between pages; up and down stays the page's own scroll (touch-action: pan-y) ---
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    draggedRef.current = false
    dragRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      moving: false,
      dx: 0,
    }
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    if (!drag.moving) {
      if (Math.abs(dx) < SWIPE_SLOP) return
      if (Math.abs(dx) <= Math.abs(dy)) {
        dragRef.current = null
        return
      }
      drag.moving = true
      event.currentTarget.setPointerCapture?.(event.pointerId)
    }
    const forward = rtl ? dx > 0 : dx < 0
    const pastEdge = (index === 0 && !forward) || (index === LAST && forward)
    drag.dx = pastEdge ? dx * EDGE_PULL : dx
    setDragDx(drag.dx)
  }

  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    if (!drag.moving) return
    draggedRef.current = true
    setDragDx(0)
    const width = event.currentTarget.clientWidth
    if (event.type === 'pointercancel' || Math.abs(drag.dx) < width * SWIPE_TURN) return
    const forward = rtl ? drag.dx > 0 : drag.dx < 0
    go(forward ? index + 1 : index - 1)
  }

  // the press that ends a swipe is not a tap on what lies under the finger
  const onClickCapture = (event: MouseEvent) => {
    if (!draggedRef.current) return
    draggedRef.current = false
    event.preventDefault()
    event.stopPropagation()
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    if ((event.target as HTMLElement).closest('input, textarea, select')) return
    const forward = (event.key === 'ArrowRight') !== rtl
    event.preventDefault()
    go(forward ? index + 1 : index - 1)
  }

  const headingId = (i: number) => `${baseId}-title-${i}`
  const heading = (i: number, className = 'home-run-first-title') => (
    <h2
      id={headingId(i)}
      ref={(el) => {
        headingRefs.current[i] = el
      }}
      tabIndex={-1}
      className={className}
    >
      {t(TITLE[FIRST_RUN_PAGES[i]])}
    </h2>
  )

  const body = (id: FirstRunPage) => (
    <p className="home-run-first-body">{(BODY[id] ?? []).map((key) => t(key)).join(' ')}</p>
  )

  const free = FREE.map((key) => ({ key, label: t(key) }))

  // Page 5: what to allow, kept to one screen; the full list of what the app uses is in Help.
  const accessPage = (i: number): ReactNode => {
    const device = deviceDocs.supported
    const optional = <span className="home-run-first-badge">{t('homeRunPermOptional')}</span>
    const folderButton = (
      <Button
        wide={!device}
        busy={linking}
        onClick={() => void connect()}
        data-testid="home-run-first-pick"
      >
        {t('homeSetFolderLink')}
      </Button>
    )
    return (
      <>
        <FirstRunArt page="access" free={free} />
        <div className="home-run-first-heading">
          {heading(i)}
          <p className="home-run-first-body">{t('homeRunPermSub')}</p>
        </div>
        {device && (
          <section
            className="home-run-first-perm"
            data-main="true"
            data-granted={deviceDocs.granted || undefined}
            aria-labelledby={`${baseId}-device`}
            data-testid="home-run-first-device"
          >
            <div className="home-run-first-perm-head">
              <span className="home-run-first-perm-icon" aria-hidden="true">
                <HomeRunDeviceDocsIcon size={iconPx('xl')} />
              </span>
              <h3 id={`${baseId}-device`} className="home-run-first-perm-title">
                {t('homeAccessDevice')}
              </h3>
              {optional}
            </div>
            <p className="home-run-first-perm-body">
              {t('homeRunPermDeviceBody', { section: t('homeDeviceDocsTitle') })}
            </p>
            {deviceDocs.granted ? (
              <p className="home-run-first-perm-done" data-testid="home-run-first-device-granted">
                <IconCheck size={iconPx('l')} aria-hidden="true" />
                {t('homeAccessDeviceGranted')}
              </p>
            ) : (
              <Button
                variant="primary"
                wide
                busy={deviceDocs.busy}
                onClick={deviceDocs.allow}
                data-testid="home-run-first-device-allow"
              >
                {t('homeAccessDeviceAllow')}
              </Button>
            )}
          </section>
        )}
        {device ? (
          // a smaller second card: the name and its button on one line, one line under them
          <section
            className="home-run-first-perm"
            data-compact="true"
            aria-labelledby={`${baseId}-folder`}
            data-testid="home-run-first-folder"
          >
            <span className="home-run-first-perm-icon" aria-hidden="true">
              <IconFolderOpen size={iconPx('l')} />
            </span>
            <h3 id={`${baseId}-folder`} className="home-run-first-perm-title">
              {t('homeAccessFolders')}
            </h3>
            {folderButton}
            <p className="home-run-first-perm-body">{t('homeRunPermFolderBody')}</p>
          </section>
        ) : (
          <section
            className="home-run-first-perm"
            data-main="true"
            aria-labelledby={`${baseId}-folder`}
            data-testid="home-run-first-folder"
          >
            <div className="home-run-first-perm-head">
              <span className="home-run-first-perm-icon" aria-hidden="true">
                <IconFolderOpen size={iconPx('xl')} />
              </span>
              <h3 id={`${baseId}-folder`} className="home-run-first-perm-title">
                {t('homeAccessFolders')}
              </h3>
              {optional}
            </div>
            <p className="home-run-first-perm-body">{t('homeRunPermFolderBody')}</p>
            {folderButton}
          </section>
        )}
        <p className="home-run-first-note">
          {t('homeRunPermMore', {
            settings: t('homeTabSettings'),
            help: t('homeHelpSection'),
            access: t('homeHelpAccessTitle'),
          })}
        </p>
      </>
    )
  }

  const content = (id: FirstRunPage, i: number): ReactNode => {
    if (id === 'access') return accessPage(i)
    return (
      <>
        <FirstRunArt page={id} free={free} />
        <div className="home-run-first-heading">
          {heading(i)}
          {body(id)}
        </div>
      </>
    )
  }

  // Moved by its place, not by a transform: Android's screen reader keeps the old places of text
  // that an animated transform moved, and found the pages after the first with no size at all.
  const trackStyle = {
    insetInlineStart: `calc(${-index * 100}% + ${rtl ? -dragDx : dragDx}px)`,
  } as CSSProperties

  return (
    <div
      className="home-run-first"
      role="dialog"
      aria-modal="true"
      aria-labelledby={headingId(index)}
      data-testid="home-run-first"
      data-step={page}
      onKeyDown={onKeyDown}
    >
      <div className="home-run-first-top">
        <Button variant="ghost" data-testid="home-run-first-skip" onClick={onFinish}>
          {t('homeRunSkip')}
        </Button>
      </div>
      <div
        className="home-run-first-viewport"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClickCapture={onClickCapture}
      >
        <div
          className="home-run-first-track"
          style={trackStyle}
          data-dragging={dragDx !== 0 ? 'true' : undefined}
        >
          {FIRST_RUN_PAGES.map((id, i) => (
            <section
              key={id}
              className="home-run-first-page"
              data-page={id}
              aria-labelledby={headingId(i)}
              inert={i !== index}
              aria-hidden={i !== index || undefined}
            >
              <div className="home-run-first-page-body">{content(id, i)}</div>
            </section>
          ))}
        </div>
      </div>
      <div className="home-run-first-bottom">
        <div className="home-run-first-dots" aria-hidden="true">
          {FIRST_RUN_PAGES.map((id, i) => (
            <span key={id} className="home-run-first-dot" data-current={i === index || undefined} />
          ))}
        </div>
        <p className="mobile-sr-only" aria-live="polite" data-testid="home-run-first-progress">
          {t('homeRunProgress', { current: index + 1, total: FIRST_RUN_PAGES.length })}
        </p>
        {index < LAST ? (
          <Button
            variant="primary"
            wide
            data-testid="home-run-first-next"
            onClick={() => go(index + 1)}
          >
            {t('homeRunNext')}
          </Button>
        ) : (
          <Button
            variant={deviceDocs.supported && !deviceDocs.granted ? 'secondary' : 'primary'}
            wide
            data-testid="home-run-first-start"
            disabled={away}
            onClick={onFinish}
          >
            {t('homeRunStart')}
          </Button>
        )}
      </div>
    </div>
  )
}
