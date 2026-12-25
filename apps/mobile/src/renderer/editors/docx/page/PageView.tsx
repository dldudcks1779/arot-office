import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import type { Lang } from '@genoffice/i18n'
import { PaginationPreview } from '../../../../../../docs/src/renderer/components/PaginationPreview'
import { HomePageGridIcon } from '../../../components/icons/home'
import { Sheet } from '../../../components/Sheet'
import {
  fitsWidth,
  iconPx,
  PageIndicator,
  PageThumbGrid,
  DocSkeleton,
  useFloatingReporter,
} from '../../../ds'
import { useMobileLocale } from '../../../i18n'
import type { DocxParsed } from '../contract'
import { parseDocxOffThread } from '../read/parseOffThread'
import { clampPageScale, closestPageIndex, fitPageScale } from './layout'
import { openPreviewSource } from './previewSource'
import './page.css'

export interface DocxPageHandle {
  fitToWidth(): void
  showThumbnails(): void
}

type Props = {
  parsed: DocxParsed
  savedBytes: Uint8Array | null
  /** The document with edits not saved yet (Back leaves editing without saving), or null. */
  unsavedBytes: () => Promise<Uint8Array | null>
  lang: Lang
  /** When the wait for the pages began (Date.now()). */
  since?: number
  /** Whether the zoom is (nearly) the one that fits the width. */
  onFitChange?: (fits: boolean) => void
}

type Preview = Awaited<ReturnType<typeof openPreviewSource>['ready']>
const noop = () => {}

function Thumbnail({ source }: { source: HTMLElement }) {
  const holder = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const target = holder.current
    if (!target) return
    const render = () => {
      if (target.firstChild || !target.clientWidth) return
      const clone = source.cloneNode(true) as HTMLElement
      const scale = target.clientWidth / Math.max(1, Number.parseFloat(source.style.width))
      clone.style.zoom = String(scale)
      for (const image of clone.querySelectorAll('img')) image.loading = 'lazy'
      target.append(clone)
    }
    if (typeof IntersectionObserver === 'undefined') {
      render()
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) render()
        else target.replaceChildren()
      },
      { rootMargin: '120px' },
    )
    observer.observe(target)
    return () => {
      observer.disconnect()
      target.replaceChildren()
    }
  }, [source])
  return <div aria-hidden="true" className="m-docx-thumb-page m-docx-page-scope" ref={holder} />
}

export default forwardRef<DocxPageHandle, Props>(function DocxPageView(
  { parsed, savedBytes, unsavedBytes, lang, since, onFitChange },
  ref,
) {
  const { t } = useMobileLocale()
  const renderRoot = useRef<HTMLDivElement>(null)
  const [snapshot, setSnapshot] = useState<Preview | null>(null)
  const [failure, setFailure] = useState(false)
  const [sheets, setSheets] = useState<HTMLElement[]>([])
  const [active, setActive] = useState(0)
  const [thumbs, setThumbs] = useState(false)
  const fit = useRef<() => void>(noop)
  const floating = useFloatingReporter()
  const reportFit = useRef(onFitChange)
  reportFit.current = onFitChange
  const closeThumbs = useCallback(() => setThumbs(false), [])
  useImperativeHandle(
    ref,
    () => ({
      fitToWidth: () => fit.current(),
      showThumbnails: () => setThumbs(true),
    }),
    [],
  )

  useEffect(() => {
    const host = renderRoot.current
    if (!host) return
    setSnapshot(null)
    setFailure(false)
    setSheets([])
    setActive(0)
    let live = true
    let source: ReturnType<typeof openPreviewSource> | undefined
    let worker: ReturnType<typeof parseDocxOffThread> | undefined
    const prepare = async () => {
      let model = parsed
      const bytes = (await unsavedBytes()) ?? savedBytes
      if (!live) return
      if (bytes) {
        worker = parseDocxOffThread(bytes.slice())
        const result = await worker.result
        if (!live) return
        if (!result || !('parsed' in result)) throw new Error('Unable to read saved Word pages')
        model = result.parsed
      }
      source = openPreviewSource(host, model, lang)
      const next = await source.ready
      if (live) setSnapshot(next)
    }
    void prepare().catch(() => {
      source?.dispose()
      if (live) setFailure(true)
    })
    return () => {
      live = false
      worker?.dispose()
      source?.dispose()
    }
  }, [parsed, savedBytes, unsavedBytes, lang])

  useLayoutEffect(() => {
    const host = renderRoot.current
    const scroll = host?.querySelector<HTMLElement>('.pv-scroll')
    if (!host || !scroll) return
    let pages: HTMLElement[] = []
    let tops: number[] = []
    let fitScale = 1
    let scale = 1
    let followingFit = true
    let frame = 0
    let pinch: {
      distance: number
      scale: number
      x: number
      y: number
      ox: number
      oy: number
    } | null = null
    const currentPage = () =>
      closestPageIndex(
        tops,
        scroll.scrollTop,
        scroll.scrollHeight - scroll.clientHeight,
        scroll.clientHeight,
      )
    const updateCurrent = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        setActive(currentPage())
      })
    }
    const pageTops = () => {
      const top = scroll.getBoundingClientRect().top
      tops = pages.map((page) => page.getBoundingClientRect().top - top + scroll.scrollTop)
      updateCurrent()
    }
    const zoom = (next: number) => {
      scale = next
      host.style.setProperty('--docx-paper-zoom', String(next))
      scroll.dataset.zoom = String(next)
      reportFit.current?.(fitsWidth(next, fitScale))
      pageTops()
    }
    const resize = () => {
      const width = Math.max(0, ...pages.map((page) => Number.parseFloat(page.style.width) || 0))
      fitScale = fitPageScale(Math.max(0, scroll.clientWidth - 16), width)
      zoom(followingFit ? fitScale : clampPageScale(scale, fitScale))
    }
    const refresh = () => {
      const next = [...scroll.querySelectorAll<HTMLElement>('.pv-page')]
      if (next.length === pages.length && next.every((page, i) => page === pages[i])) return
      pages = next
      setSheets(next)
      resize()
    }
    fit.current = () => {
      followingFit = true
      floating.programScroll()
      const page = currentPage()
      zoom(fitScale)
      scroll.scrollLeft = 0
      if (tops[page] !== undefined) scroll.scrollTop = tops[page]!
    }
    const points = (event: TouchEvent) => {
      const a = event.touches[0]!
      const b = event.touches[1]!
      const box = scroll.getBoundingClientRect()
      return {
        distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        x: (a.clientX + b.clientX) / 2 - box.left,
        y: (a.clientY + b.clientY) / 2 - box.top,
      }
    }
    const start = (event: TouchEvent) => {
      if (event.touches.length !== 2) return
      floating.zooming(true)
      const p = points(event)
      pinch = { ...p, scale, ox: scroll.scrollLeft + p.x, oy: scroll.scrollTop + p.y }
    }
    const move = (event: TouchEvent) => {
      if (!pinch || event.touches.length !== 2 || pinch.distance <= 0) return
      event.preventDefault()
      const p = points(event)
      const next = clampPageScale((pinch.scale * p.distance) / pinch.distance, fitScale)
      followingFit = false
      zoom(next)
      scroll.scrollLeft = (pinch.ox * next) / pinch.scale - p.x
      scroll.scrollTop = (pinch.oy * next) / pinch.scale - p.y
    }
    const end = (event: TouchEvent) => {
      pinch = null
      if (event.touches.length < 2) floating.zooming(false)
    }
    refresh()
    const unwatch = floating.attach(scroll, {
      selection: 'reported',
      onDoubleTap: () => {
        if (!fitsWidth(scale, fitScale)) fit.current()
      },
    })
    const observe = new MutationObserver(refresh)
    observe.observe(scroll, { childList: true })
    const size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize)
    size?.observe(scroll)
    if (!size) window.addEventListener('resize', resize)
    scroll.addEventListener('scroll', updateCurrent, { passive: true })
    scroll.addEventListener('touchstart', start, { passive: true })
    scroll.addEventListener('touchmove', move, { passive: false })
    scroll.addEventListener('touchend', end)
    scroll.addEventListener('touchcancel', end)
    return () => {
      unwatch()
      // the next pages start fitted
      reportFit.current?.(true)
      fit.current = noop
      cancelAnimationFrame(frame)
      observe.disconnect()
      size?.disconnect()
      if (!size) window.removeEventListener('resize', resize)
      scroll.removeEventListener('scroll', updateCurrent)
      scroll.removeEventListener('touchstart', start)
      scroll.removeEventListener('touchmove', move)
      scroll.removeEventListener('touchend', end)
      scroll.removeEventListener('touchcancel', end)
    }
  }, [snapshot, floating])

  const revealCurrentCell = useCallback((_index: number, cell: HTMLElement | null) => {
    if (cell?.getAttribute('aria-current') === 'page') cell.scrollIntoView?.({ block: 'nearest' })
  }, [])

  const go = (index: number) => {
    const page = sheets[index]
    const scroll = page?.closest<HTMLElement>('.pv-scroll')
    if (!page || !scroll) return
    setActive(index)
    floating.programScroll()
    scroll.scrollTop =
      index === 0
        ? 0
        : scroll.scrollTop + page.getBoundingClientRect().top - scroll.getBoundingClientRect().top
    closeThumbs()
  }
  return (
    <>
      <div className="m-docx-paged" data-testid="docx-page-view">
        <div ref={renderRoot} className="m-docx-page-scope m-docx-page-stack" lang={lang}>
          {snapshot && (
            <PaginationPreview {...snapshot} onClose={noop} onExportPdf={noop} suppressEscape />
          )}
        </div>
        {sheets.length ? (
          <PageIndicator
            icon={<HomePageGridIcon size={iconPx('s')} />}
            text={`${active + 1} / ${sheets.length}`}
            label={t('pdfViewPageIndicator', { page: active + 1, count: sheets.length })}
            onPress={() => setThumbs(true)}
            testId="docx-page-number"
          />
        ) : failure ? (
          <p className="m-docx-message" role="alert">
            {t('docxReadPageUnavailable')}
          </p>
        ) : (
          <DocSkeleton active since={since} label={t('checkRunning')} />
        )}
      </div>
      <Sheet
        open={thumbs}
        onClose={closeThumbs}
        title={t('homePageThumbnails')}
        closeLabel={t('cancel')}
        testId="docx-page-thumbnails"
      >
        <PageThumbGrid
          count={sheets.length}
          current={active}
          currentValue="page"
          onCell={revealCurrentCell}
          onPick={go}
          aspectRatio="0.72"
          renderThumb={(index) => <Thumbnail source={sheets[index]!} />}
          caption={(index) => index + 1}
          cellLabel={(index) => t('pdfViewPageLabel', { page: index + 1 })}
        />
      </Sheet>
    </>
  )
})
