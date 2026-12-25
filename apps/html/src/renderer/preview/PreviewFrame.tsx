import {
  forwardRef,
  memo,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { isFromInspector, type FromInspector, type ToInspector } from './inspector-protocol'
import { DraftPreview } from './DraftPreview'
import { useI18n } from '../i18n/locale'
import type { DeckCanvas } from './deck-canvas'
import './deck-canvas.css'

export interface PreviewFrameHandle {
  post(msg: ToInspector): void
}

/** how long a reloaded deck may cover the new frame with the old one before giving up waiting */
export const LANDING_HOLD_MS = 1500
/** ceiling counted from the first hold, however often the covered frame is replaced again */
const HOLD_MAX_MS = 3000

interface Props {
  /** html-preview:// URL bound to this view; null until the main process reports it */
  url: string | null
  /** bump to reload the frame after the buffer was pushed to the main process */
  nonce: number
  zoom: number
  onMessage: (msg: FromInspector) => void
  /** fires for every document the frame loads, link navigations included */
  onLoad?: () => void
  /** page the AI is still writing: mirrored over the frame until it lands */
  draft?: string | null
  /** fixed deck size: the host box is this many css px, scaled by `scale` */
  canvas?: DeckCanvas | null
  /** css scale of the host box when `canvas` is set (defaults to zoom / 100) */
  scale?: number
  /** slide the next load must reach; the previous frame stays on top until it has */
  landing?: number | null
}

interface FrameEntry {
  /** changes only when a new iframe element is needed (a hold); simple reloads keep it */
  key: number
  src: string
}

interface HeldEntry extends FrameEntry {
  /** when the cover first went up; the total waiting time is capped from here */
  since: number
}

/**
 * The document runs in a sandboxed frame with an opaque origin: scripts and
 * network are allowed (CDN-dependent pages must render), the app itself is out
 * of reach. Reloads go through the src attribute because the frame's window is
 * cross-origin to us; the inspector talks back over postMessage.
 */
export const PreviewFrame = memo(
  forwardRef<PreviewFrameHandle, Props>(function PreviewFrame(
    { url, nonce, zoom, onMessage, onLoad, draft, canvas, scale, landing },
    ref,
  ) {
    const frameRef = useRef<HTMLIFrameElement>(null)
    const { t } = useI18n()
    const onMessageRef = useRef(onMessage)
    onMessageRef.current = onMessage
    const src = useMemo(() => (url ? `${url}?v=${nonce}` : 'about:blank'), [url, nonce])

    // A reload shows slide 1 before the host can send gx:goToSlide. Then keep the
    // previous frame (same keyed DOM node, never reloaded) on top until the new one
    // reports it reached `landing`, or LANDING_HOLD_MS passes. At most one is held.
    const [live, setLive] = useState<FrameEntry>({ key: 0, src })
    const [held, setHeld] = useState<HeldEntry | null>(null)
    const focusNextRef = useRef(false)
    // the replaced document had keyboard focus: once its replacement is ready,
    // hand focus back (blur + focus + contentWindow.focus) or the new document
    // has no focus inside it even though the host's activeElement is the iframe
    const refocusRef = useRef(false)
    const landingRef = useRef(landing)
    landingRef.current = landing
    const liveSrcRef = useRef(live.src)
    liveSrcRef.current = live.src
    // the document that posted gx:ready for the live frame: a late gx:landed from the
    // document a src change replaced must not drop the held frame
    const readyRef = useRef<{ src: string; version: number } | null>(null)
    if (live.src !== src) {
      readyRef.current = null
      const hadFocus = frameRef.current != null && document.activeElement === frameRef.current
      refocusRef.current = hadFocus
      const hold =
        landing != null && landing > 0 && live.src !== 'about:blank' && src !== 'about:blank'
      if (hold && held != null) {
        // already covering with a real slide: keep it, reload the covered frame in place
        // so a frame still showing slide 1 never becomes the cover
        setLive({ key: live.key, src })
      } else if (hold) {
        // the old iframe becomes inert: hand keyboard focus to the new one if it had it
        focusNextRef.current = hadFocus
        setHeld({ ...live, since: Date.now() })
        setLive({ key: live.key + 1, src })
      } else {
        // plain reload: the same iframe element just gets the new src
        setHeld(null)
        setLive({ key: live.key, src })
      }
    }

    const holdWanted = landing != null && landing > 0
    useEffect(() => {
      if (!holdWanted) setHeld(null)
    }, [holdWanted])

    useEffect(() => {
      if (held == null) return
      // restarts on every replacement, but never outlives HOLD_MAX_MS from the first hold
      const elapsed = Date.now() - held.since
      const delay = Math.min(LANDING_HOLD_MS, Math.max(0, HOLD_MAX_MS - elapsed))
      const timer = window.setTimeout(() => setHeld(null), delay)
      return () => window.clearTimeout(timer)
    }, [held, live.src])

    useLayoutEffect(() => {
      if (!focusNextRef.current) return
      focusNextRef.current = false
      frameRef.current?.focus()
    }, [live.key])

    useEffect(() => {
      const listener = (event: MessageEvent) => {
        // only the live frame is heard: the held one is ignored the moment a new frame exists
        if (event.source !== frameRef.current?.contentWindow) return
        if (!isFromInspector(event.data)) return
        if (event.data.type === 'gx:ready') {
          readyRef.current = { src: liveSrcRef.current, version: event.data.version }
          if (refocusRef.current) {
            refocusRef.current = false
            const frame = frameRef.current
            // never take focus from somewhere the user moved it (notes, AI panel)
            if (
              frame &&
              (document.activeElement === frame || document.activeElement === document.body)
            ) {
              frame.blur()
              frame.focus()
              frame.contentWindow?.focus()
            }
          }
        } else if (
          event.data.type === 'gx:landed' &&
          event.data.index === landingRef.current &&
          readyRef.current?.src === liveSrcRef.current &&
          readyRef.current.version === event.data.version
        ) {
          setHeld(null)
        }
        onMessageRef.current(event.data)
      }
      window.addEventListener('message', listener)
      return () => window.removeEventListener('message', listener)
    }, [])

    useImperativeHandle(
      ref,
      () => ({
        post(msg) {
          frameRef.current?.contentWindow?.postMessage(msg, '*')
        },
      }),
      [],
    )

    const style = canvas
      ? { width: canvas.width, height: canvas.height, zoom: scale ?? zoom / 100 }
      : { zoom: zoom / 100 }

    return (
      <div className="preview-host" style={style}>
        {/* held first in DOM order so it is never moved: the live frame simply appends after it */}
        {held != null && (
          <iframe
            key={held.key}
            className="preview-frame-held"
            title={t('viewPreview')}
            src={held.src}
            inert
            aria-hidden="true"
            tabIndex={-1}
            style={{ pointerEvents: 'none', zIndex: 1 }}
            sandbox="allow-scripts allow-forms allow-popups allow-modals"
            referrerPolicy="no-referrer"
          />
        )}
        <iframe
          key={live.key}
          ref={frameRef}
          className="preview-frame"
          title={t('viewPreview')}
          src={live.src}
          onLoad={onLoad}
          sandbox="allow-scripts allow-forms allow-popups allow-modals"
          referrerPolicy="no-referrer"
        />
        {draft != null && <DraftPreview html={draft} />}
      </div>
    )
  }),
)
