import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { platformShortcuts } from '@genoffice/i18n'
import { useI18n } from '../i18n/locale'
import { slidesText, type HtmlSlideStringKey } from '../i18n/strings-slides'
import type { HtmlOp } from '../document/ops'
import type { ParseMap } from '../document/parse-map'
import { addSlideOps, duplicateSlideOps, moveSlideOps, removeSlideOps } from '../document/slide-ops'
import { isFromInspector, type SlideReport, type ToInspector } from './inspector-protocol'
import { railKeyCommand, type RailCommand } from './rail-keys'
import './slide-rail.css'

/** CSS px a thumbnail is drawn at (the rail's column) */
const THUMB_WIDTH = 112
/** thumbnails this far outside the rail's view still keep (or get) their frame */
const NEAR_MARGIN = '240px 0px'
/** a reloaded frame replaces the old one after this long even if it never reports landing */
const LANDING_HOLD_MS = 1500
/** pointer distance from the rail's ends that starts auto-scrolling a reorder drag */
const AUTOSCROLL_EDGE = 32
const AUTOSCROLL_STEP = 12

interface Props {
  /** html-preview:// URL of this view */
  url: string
  /** parse-map version of the copy the main process serves; thumbnails reload when it changes */
  version: number
  /** parse-map version `deck` is valid for */
  deckVersion: number
  deck: SlideReport
  onPick(index: number): void
  source: string
  map: ParseMap | null
  /** applies ops as one undo step, then shows slide `select`; false when refused */
  onOps(ops: HtmlOp[], select: number): boolean
}

interface SlideIdentity {
  key: string
  /** hash of the slide's own source */
  slideHash: string
  /** slide hash plus everything outside all slides: the thumbnail reloads when this changes */
  hash: string
}

function fnv1a(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16)
}

function slideRanges(
  sourceLength: number,
  map: ParseMap | null,
  sids: ReadonlyArray<number | null>,
): Array<[number, number] | null> {
  return sids.map((sid) => {
    if (sid === null || !map) return null
    const entry = map.bySid.get(sid)
    if (!entry) return null
    const [from, to] = entry.range
    if (from < 0 || to > sourceLength || to < from) return null
    return [from, to]
  })
}

function outsideHash(source: string, ranges: ReadonlyArray<[number, number] | null>): string {
  const covered = ranges
    .filter((range): range is [number, number] => range !== null)
    .slice()
    .sort((a, b) => a[0] - b[0])
  let h = 0x811c9dc5
  let fed = 0
  const feed = (text: string) => {
    fed += text.length
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i)
      h = Math.imul(h, 0x01000193)
    }
  }
  let cursor = 0
  // gaps that hold only the whitespace between slides do not count: adding or removing a slide
  // must not reload the others, only a change to styles, scripts or other shared markup does
  const gap = (text: string) => {
    if (text.trim()) feed(text)
  }
  for (const [from, to] of covered) {
    if (from > cursor) gap(source.slice(cursor, from))
    if (to > cursor) cursor = to
  }
  if (cursor < source.length) gap(source.slice(cursor))
  return `${fed}:${(h >>> 0).toString(16)}`
}

/** Keeps one React key per logical slide across edits and reorders without rescanning on render. */
function useSlideIdentities(
  source: string,
  map: ParseMap | null,
  sids: ReadonlyArray<number | null>,
  sidsKey: string,
  settled: boolean,
): SlideIdentity[] {
  const cacheRef = useRef<{
    source: string
    sidsKey: string
    ids: SlideIdentity[]
    next: number
  } | null>(null)
  const cache = cacheRef.current
  if (cache && (!settled || (cache.source === source && cache.sidsKey === sidsKey))) {
    return cache.ids
  }
  const ranges = slideRanges(source.length, map, sids)
  const outside = outsideHash(source, ranges)
  const slideHashes = sids.map((_sid, i) => {
    const range = ranges[i]
    if (!range) return `dyn:${i}`
    const text = source.slice(range[0], range[1])
    return `${text.length}:${fnv1a(text)}`
  })
  const prev = cache?.ids ?? []
  const used = prev.map(() => false)
  const keys: string[] = new Array(slideHashes.length).fill('')
  // an unchanged slide keeps its frame wherever it moved
  for (let i = 0; i < slideHashes.length; i++) {
    const at = prev.findIndex((p, j) => !used[j] && p.slideHash === slideHashes[i])
    if (at >= 0) {
      used[at] = true
      keys[i] = prev[at]!.key
    }
  }
  // a slide edited in place keeps its frame (and so its old picture while the new one loads)
  for (let i = 0; i < slideHashes.length; i++) {
    if (keys[i]) continue
    if (i < prev.length && !used[i]) {
      used[i] = true
      keys[i] = prev[i]!.key
    }
  }
  let next = cache?.next ?? 1
  for (let i = 0; i < slideHashes.length; i++) {
    if (!keys[i]) keys[i] = `s${next++}`
  }
  const ids = slideHashes.map((slideHash, i) => ({
    key: keys[i]!,
    slideHash,
    hash: `${slideHash}|${outside}`,
  }))
  cacheRef.current = { source, sidsKey, ids, next }
  return ids
}

interface RailMenuItem {
  key: HtmlSlideStringKey
  hint: string
  disabled: boolean
  run(): void
}

/**
 * The slides of a deck, small, as a list that can be worked with: roving keyboard
 * focus, a context menu, drag reordering and thumbnails that reload only when their
 * own slide (or the shared styles and scripts) changed.
 */
export function SlideRail({ url, version, deckVersion, deck, onPick, source, map, onOps }: Props) {
  const { lang, t } = useI18n()
  const railRef = useRef<HTMLElement>(null)
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([])
  const hintId = useId()
  const count = deck.count
  const shown = count > 0 ? Math.max(0, Math.min(deck.current, count - 1)) : 0
  const sids = deck.sids ?? []
  const sidsKey = sids.join(',')
  const settled = map !== null && map.version === version && deckVersion === version
  const identities = useSlideIdentities(source, map, sids, sidsKey, settled)
  const [menu, setMenu] = useState<{ index: number; x: number; y: number } | null>(null)
  const [drag, setDrag] = useState<{ from: number; at: number } | null>(null)
  const dragRef = useRef<{ from: number; at: number; cancelled: boolean } | null>(null)
  const [dropTop, setDropTop] = useState<number | null>(null)

  const scale = deck.width > 0 ? THUMB_WIDTH / deck.width : 1
  const sheetHeight = Math.round(deck.height * scale)

  // the thumbnail under the shown number: it changes when a slide is added or removed before it
  const shownKey = identities[shown]?.key ?? ''

  // scroll the current thumbnail into view; when the rail holds focus, move focus with it
  useEffect(() => {
    const btn = buttonRefs.current[shown]
    btn?.scrollIntoView?.({ block: 'nearest' })
    const rail = railRef.current
    const active = document.activeElement
    if (!rail || !btn || !active || !rail.contains(active)) return
    if (active !== btn) btn.focus({ preventScroll: true })
  }, [shown, shownKey])

  // a reorder drag can be called off with Escape
  useEffect(() => {
    if (!drag) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      if (dragRef.current) dragRef.current.cancelled = true
      setDrag(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [drag])

  useLayoutEffect(() => {
    if (!drag) {
      setDropTop(null)
      return
    }
    let top: number
    if (drag.at >= count) {
      const last = buttonRefs.current[count - 1]
      top = last ? last.offsetTop + last.offsetHeight + 4 : 0
    } else {
      const target = buttonRefs.current[drag.at]
      top = target ? Math.max(0, target.offsetTop - 4) : 0
    }
    setDropTop(top)
  }, [drag, count])

  const pick = (from: number, to: Extract<RailCommand, { kind: 'pick' }>['to']) => {
    let target: number
    if (to === 'prev') target = from - 1
    else if (to === 'next') target = from + 1
    else if (to === 'first') target = 0
    else target = count - 1
    if (target < 0 || target >= count || target === from) return
    onPick(target)
    const btn = buttonRefs.current[target]
    btn?.focus({ preventScroll: true })
    btn?.scrollIntoView?.({ block: 'nearest' })
  }

  const addAt = (index: number) => {
    if (!settled || !map) return
    const ops = addSlideOps(source, map, sids, index, {
      title: slidesText(lang, 'slidesNewTitle'),
      body: slidesText(lang, 'slidesNewBody'),
      titleSize: Math.round(deck.height * 0.055),
      bodySize: Math.round(deck.height * 0.03),
    })
    if (ops) onOps(ops, index + 1)
  }

  const duplicateAt = (index: number) => {
    if (!settled || !map) return
    const ops = duplicateSlideOps(source, map, sids, index)
    if (ops) onOps(ops, index + 1)
  }

  const deleteAt = (index: number) => {
    if (!settled || !map || count <= 1) return
    const ops = removeSlideOps(source, map, sids, index)
    if (ops) onOps(ops, Math.min(index, count - 2))
  }

  const moveTo = (index: number, to: number) => {
    if (!settled || !map) return
    if (to < 0 || to >= count || to === index) return
    const ops = moveSlideOps(source, map, sids, index, to)
    if (ops) onOps(ops, to)
  }

  const moveAt = (index: number, dir: -1 | 1) => moveTo(index, index + dir)

  const openMenu = (index: number, x: number, y: number) => {
    setMenu({ index, x, y })
  }

  const openMenuForButton = (index: number, button: HTMLElement) => {
    const rect = button.getBoundingClientRect()
    openMenu(index, rect.left + 8, rect.bottom + 2)
  }

  const closeMenu = (restoreFocus: boolean) => {
    const index = menu?.index
    setMenu(null)
    if (restoreFocus && index !== undefined) {
      buttonRefs.current[index]?.focus({ preventScroll: true })
    }
  }

  const onThumbKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const cmd = railKeyCommand(event)
    if (!cmd) return
    event.preventDefault()
    event.stopPropagation()
    switch (cmd.kind) {
      case 'pick':
        pick(index, cmd.to)
        break
      case 'delete':
        deleteAt(index)
        break
      case 'duplicate':
        duplicateAt(index)
        break
      case 'move':
        moveAt(index, cmd.dir)
        break
      case 'add':
        addAt(index)
        break
      case 'menu':
        openMenuForButton(index, event.currentTarget)
        break
    }
  }

  const canEdit = (index: number) =>
    settled &&
    map !== null &&
    index >= 0 &&
    index < count &&
    sids[index] !== null &&
    sids[index] !== undefined

  const insertionIndexAt = (clientY: number): number => {
    for (let i = 0; i < count; i++) {
      const el = buttonRefs.current[i]
      if (!el) continue
      const rect = el.getBoundingClientRect()
      if (clientY < rect.top + rect.height / 2) return i
    }
    return count
  }

  const startDrag = (index: number, event: ReactDragEvent<HTMLButtonElement>) => {
    if (count <= 1 || !canEdit(index)) {
      event.preventDefault()
      return
    }
    event.stopPropagation()
    event.dataTransfer?.setData('text/plain', String(index))
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
    dragRef.current = { from: index, at: index, cancelled: false }
    setDrag({ from: index, at: index })
    setMenu(null)
  }

  const endDrag = () => {
    dragRef.current = null
    setDrag(null)
  }

  const onDragOver = (event: ReactDragEvent<HTMLElement>) => {
    const current = dragRef.current
    if (!current || current.cancelled) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    const rail = railRef.current
    if (rail) {
      const rect = rail.getBoundingClientRect()
      if (event.clientY < rect.top + AUTOSCROLL_EDGE) rail.scrollTop -= AUTOSCROLL_STEP
      else if (event.clientY > rect.bottom - AUTOSCROLL_EDGE) rail.scrollTop += AUTOSCROLL_STEP
    }
    const at = insertionIndexAt(event.clientY)
    if (current.at !== at) {
      current.at = at
      setDrag({ from: current.from, at })
    }
  }

  const onDrop = (event: ReactDragEvent<HTMLElement>) => {
    const current = dragRef.current
    dragRef.current = null
    setDrag(null)
    if (!current || current.cancelled || !settled) return
    event.preventDefault()
    const to = current.at > current.from ? current.at - 1 : current.at
    if (to === current.from || to < 0 || to >= count) return
    moveTo(current.from, to)
  }

  const menuIndex = menu?.index ?? -1
  const menuEditable = menuIndex >= 0 && canEdit(menuIndex)
  const menuItems: RailMenuItem[] = menu
    ? [
        {
          key: 'slidesMenuNew',
          hint: platformShortcuts('⌘M'),
          disabled: !menuEditable,
          run: () => addAt(menuIndex),
        },
        {
          key: 'slidesMenuDuplicate',
          hint: platformShortcuts('⌘D'),
          disabled: !menuEditable,
          run: () => duplicateAt(menuIndex),
        },
        {
          key: 'slidesMenuMoveUp',
          hint: platformShortcuts('⇧⌘↑'),
          disabled: !menuEditable || menuIndex <= 0,
          run: () => moveAt(menuIndex, -1),
        },
        {
          key: 'slidesMenuMoveDown',
          hint: platformShortcuts('⇧⌘↓'),
          disabled: !menuEditable || menuIndex >= count - 1,
          run: () => moveAt(menuIndex, 1),
        },
        {
          key: 'slidesMenuDelete',
          hint: platformShortcuts('⌫'),
          disabled: !menuEditable || count <= 1,
          run: () => deleteAt(menuIndex),
        },
      ]
    : []

  const runMenuItem = (item: RailMenuItem) => {
    const index = menuIndex
    setMenu(null)
    if (index >= 0) buttonRefs.current[index]?.focus({ preventScroll: true })
    item.run()
  }

  const thumbs = useMemo(() => {
    const items: number[] = []
    for (let i = 0; i < count; i++) items.push(i)
    return items
  }, [count])

  return (
    <>
      <nav
        className="page-rail slide-rail"
        aria-label={t('slideThumbs')}
        aria-describedby={hintId}
        ref={railRef}
        data-dragging={drag ? 'true' : undefined}
        onDragOver={onDragOver}
        onDrop={onDrop}
      >
        <span id={hintId} className="slide-rail-hint">
          {slidesText(lang, 'slidesDragHint')}
        </span>
        {thumbs.map((i) => {
          const identity = identities[i] ?? { key: `x${i}`, slideHash: '', hash: '' }
          const canDrag = count > 1 && canEdit(i)
          return (
            <button
              key={identity.key}
              type="button"
              ref={(el) => {
                buttonRefs.current[i] = el
              }}
              className={`page-thumb${i === shown ? ' current' : ''}`}
              aria-label={t('slideThumbGo', { n: i + 1 })}
              aria-current={i === shown ? 'page' : undefined}
              tabIndex={i === shown ? 0 : -1}
              draggable={canDrag}
              onClick={() => onPick(i)}
              onKeyDown={(event) => onThumbKeyDown(event, i)}
              onContextMenu={(event) => {
                event.preventDefault()
                event.stopPropagation()
                openMenu(i, event.clientX, event.clientY)
              }}
              onDragStart={(event) => startDrag(i, event)}
              onDragEnd={endDrag}
            >
              <span className="page-thumb-sheet slide-thumb-sheet" style={{ height: sheetHeight }}>
                <SlideThumbFrame
                  url={url}
                  version={version}
                  slide={i}
                  hash={identity.hash}
                  width={deck.width}
                  height={deck.height}
                  scale={scale}
                  rail={railRef}
                />
              </span>
              <span className="page-thumb-no">{i + 1}</span>
            </button>
          )
        })}
        {drag && dropTop !== null && (
          <div className="slide-rail-drop-line" style={{ top: dropTop }} aria-hidden="true" />
        )}
      </nav>
      {menu && (
        <SlideContextMenu
          key={menu.index}
          x={menu.x}
          y={menu.y}
          label={slidesText(lang, 'slidesMenuLabel')}
          lang={lang}
          items={menuItems}
          onAction={runMenuItem}
          onClose={() => closeMenu(true)}
        />
      )}
    </>
  )
}

function SlideContextMenu({
  x,
  y,
  label,
  lang,
  items,
  onAction,
  onClose,
}: {
  x: number
  y: number
  label: string
  lang: Parameters<typeof slidesText>[0]
  items: RailMenuItem[]
  onAction(item: RailMenuItem): void
  onClose(): void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [pos, setPos] = useState({ x, y })
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const maxX = Math.max(0, window.innerWidth - rect.width - 4)
    const maxY = Math.max(0, window.innerHeight - rect.height - 4)
    setPos({ x: Math.max(0, Math.min(x, maxX)), y: Math.max(0, Math.min(y, maxY)) })
  }, [x, y])

  useEffect(() => {
    const first = itemRefs.current.find((el) => el && !el.disabled)
    first?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      closeRef.current()
    }
    const onDown = (event: Event) => {
      if (!ref.current?.contains(event.target as Node)) closeRef.current()
    }
    const onWheel = (event: WheelEvent) => {
      if (!ref.current?.contains(event.target as Node)) closeRef.current()
    }
    const onScroll = () => closeRef.current()
    const onBlur = () => closeRef.current()
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('wheel', onWheel, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('wheel', onWheel, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const enabled = itemRefs.current.filter(
      (el): el is HTMLButtonElement => el !== null && !el.disabled,
    )
    if (enabled.length === 0) return
    const at = enabled.indexOf(document.activeElement as HTMLButtonElement)
    let next: HTMLButtonElement | undefined
    if (event.key === 'ArrowDown') next = enabled[(at + 1) % enabled.length]
    else if (event.key === 'ArrowUp') next = enabled[(at - 1 + enabled.length) % enabled.length]
    else if (event.key === 'Home') next = enabled[0]
    else if (event.key === 'End') next = enabled[enabled.length - 1]
    else if (event.key === 'Tab') {
      event.preventDefault()
      closeRef.current()
      return
    }
    if (next) {
      event.preventDefault()
      event.stopPropagation()
      next.focus()
    }
  }

  return createPortal(
    <div
      ref={ref}
      className="slide-ctx"
      role="menu"
      aria-label={label}
      style={{ left: pos.x, top: pos.y }}
      onKeyDown={onMenuKeyDown}
      onContextMenu={(event: ReactMouseEvent) => event.preventDefault()}
    >
      {items.map((item, i) => (
        <button
          key={item.key}
          type="button"
          role="menuitem"
          ref={(el) => {
            itemRefs.current[i] = el
          }}
          className="slide-ctx-item"
          disabled={item.disabled}
          onClick={() => onAction(item)}
        >
          <span>{slidesText(lang, item.key)}</span>
          <span className="slide-ctx-hint" aria-hidden="true">
            {item.hint}
          </span>
        </button>
      ))}
    </div>,
    document.body,
  )
}

function SlideThumbFrame({
  url,
  version,
  slide,
  hash,
  width,
  height,
  scale,
  rail,
}: {
  url: string
  version: number
  slide: number
  hash: string
  width: number
  height: number
  scale: number
  rail: RefObject<HTMLElement | null>
}) {
  const holderRef = useRef<HTMLSpanElement>(null)
  const frameRefs = useRef<Array<HTMLIFrameElement | null>>([null, null])
  const readyRefs = useRef<[boolean, boolean]>([false, false])
  const loadedRef = useRef<{ hash: string; version: number } | null>(null)
  const pendingRef = useRef<{ slot: 0 | 1; hash: string; version: number } | null>(null)
  const shownSlotRef = useRef<0 | 1>(0)
  const slideRef = useRef(slide)
  slideRef.current = slide
  const [near, setNear] = useState(false)
  const [slots, setSlots] = useState<[string | null, string | null]>([null, null])
  const [shownSlot, setShownSlot] = useState<0 | 1>(0)
  const [pendingSlot, setPendingSlot] = useState<0 | 1 | null>(null)

  useEffect(() => {
    const holder = holderRef.current
    if (!holder) return
    const observer = new IntersectionObserver(
      (entries) => setNear(entries.some((entry) => entry.isIntersecting)),
      { root: rail.current, rootMargin: NEAR_MARGIN },
    )
    observer.observe(holder)
    return () => observer.disconnect()
  }, [rail])

  const finishPending = useCallback(() => {
    const pending = pendingRef.current
    if (!pending) return
    pendingRef.current = null
    loadedRef.current = { hash: pending.hash, version: pending.version }
    const oldSlot: 0 | 1 = pending.slot === 0 ? 1 : 0
    readyRefs.current[oldSlot] = false
    shownSlotRef.current = pending.slot
    setShownSlot(pending.slot)
    setPendingSlot(null)
    setSlots((prev) => {
      const next: [string | null, string | null] = [prev[0], prev[1]]
      next[oldSlot] = null
      return next
    })
  }, [])

  // mount a frame near the view; drop it when far away
  useEffect(() => {
    if (!near) {
      loadedRef.current = null
      pendingRef.current = null
      readyRefs.current = [false, false]
      shownSlotRef.current = 0
      setShownSlot(0)
      setPendingSlot(null)
      setSlots([null, null])
      return
    }
    if (!loadedRef.current) {
      loadedRef.current = { hash, version }
      shownSlotRef.current = 0
      setShownSlot(0)
      setPendingSlot(null)
      setSlots([`${url}?slide=${version}-${slide}`, null])
      return
    }
    if (pendingRef.current) return
    const loaded = loadedRef.current
    if (hash === loaded.hash || version === loaded.version) return
    const slot: 0 | 1 = shownSlotRef.current === 0 ? 1 : 0
    const src = `${url}?slide=${version}-${slide}`
    pendingRef.current = { slot, hash, version }
    readyRefs.current[slot] = false
    setPendingSlot(slot)
    setSlots((prev) => {
      const next: [string | null, string | null] = [prev[0], prev[1]]
      next[slot] = src
      return next
    })
  }, [near, hash, version, url, slide, pendingSlot])

  // the old picture stays until the new frame reports landing (or the hold runs out)
  useEffect(() => {
    if (pendingSlot === null) return
    const timer = window.setTimeout(finishPending, LANDING_HOLD_MS)
    return () => window.clearTimeout(timer)
  }, [pendingSlot, finishPending])

  useEffect(() => {
    if (!near) return
    const listener = (event: MessageEvent) => {
      const source = event.source
      if (!source || !isFromInspector(event.data)) return
      let slot: 0 | 1 | null = null
      if (source === frameRefs.current[0]?.contentWindow) slot = 0
      else if (source === frameRefs.current[1]?.contentWindow) slot = 1
      if (slot === null) return
      const frame = frameRefs.current[slot]
      if (!frame) return
      if (event.data.type === 'gx:ready') {
        readyRefs.current[slot] = true
        const post = (msg: ToInspector) => frame.contentWindow?.postMessage(msg, '*')
        post({ type: 'gx:setMode', mode: 'browse' })
        post({ type: 'gx:thumbnail', slide: slideRef.current })
        return
      }
      if (event.data.type === 'gx:landed' && pendingRef.current?.slot === slot) {
        finishPending()
      }
    }
    window.addEventListener('message', listener)
    return () => window.removeEventListener('message', listener)
  }, [near, finishPending])

  const frameStyle: CSSProperties = { width, height, transform: `scale(${scale})` }
  const renderFrame = (slot: 0 | 1) => {
    const src = slots[slot]
    if (!src) return null
    return (
      <iframe
        key={`slot-${slot}`}
        ref={(el) => {
          frameRefs.current[slot] = el
        }}
        className={`slide-thumb-frame${shownSlot === slot ? ' slide-thumb-frame-shown' : ''}`}
        src={src}
        // the document's scripts run (they draw the deck) but get nothing beyond that
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        aria-hidden="true"
        tabIndex={-1}
        style={frameStyle}
      />
    )
  }

  return (
    <span ref={holderRef} className="slide-thumb-holder">
      {near && (
        <>
          {renderFrame(0)}
          {renderFrame(1)}
        </>
      )}
    </span>
  )
}
