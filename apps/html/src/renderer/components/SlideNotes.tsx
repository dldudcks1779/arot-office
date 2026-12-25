import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type {
  ChangeEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MutableRefObject,
  PointerEvent as ReactPointerEvent,
  ReactElement,
} from 'react'
import { useI18n } from '../i18n/locale'
import { notesText } from '../i18n/strings-notes'
import type { SlideNote } from '../document/slide-notes'
import './slide-panels.css'

const OPEN_KEY = 'htmlapp.notesOpen'
const HEIGHT_KEY = 'htmlapp.notesHeight'
const MIN_HEIGHT = 72
const MAX_HEIGHT = 240
const DEFAULT_HEIGHT = 80

function clampHeight(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_HEIGHT
  return Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.round(value)))
}

function readOpen(): boolean {
  try {
    return localStorage.getItem(OPEN_KEY) !== '0'
  } catch {
    return true
  }
}

function readHeight(): number {
  try {
    const raw = localStorage.getItem(HEIGHT_KEY)
    if (raw !== null) return clampHeight(Number(raw))
  } catch {
    // storage unavailable: keep the default
  }
  return DEFAULT_HEIGHT
}

function persist(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // storage unavailable: the state still lives for this session
  }
}

/** speaker notes strip under the deck stage; commits changed text on blur, Ctrl/Cmd+Enter, slide change, unmount and flush */
export function SlideNotes(props: {
  slide: number
  note: SlideNote | null
  onCommit(slide: number, text: string): void
  flushRef?: MutableRefObject<(() => void) | null>
}): ReactElement {
  const { slide, note, flushRef } = props
  const { lang } = useI18n()
  const [open, setOpen] = useState(readOpen)
  const [height, setHeight] = useState(readHeight)
  const [value, setValue] = useState(() => note?.text ?? '')

  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const slideRef = useRef(slide)
  const valueRef = useRef(value)
  const baseRef = useRef(note?.text ?? '')
  const onCommitRef = useRef(props.onCommit)
  onCommitRef.current = props.onCommit
  // whether the slide on screen right now can take notes; only updated with slideRef, so a
  // commit of the previous slide during a slide change still sees that slide's own state
  const disabledRef = useRef(note === null)
  const composingRef = useRef(false)
  const pendingBlurRef = useRef(false)
  const heightRef = useRef(height)
  heightRef.current = height
  const dragEndRef = useRef<(() => void) | null>(null)

  const commitRef = useRef<(forSlide: number, force?: boolean) => void>(() => {})
  commitRef.current = (forSlide: number, force = false) => {
    // never commit mid-composition unless the text is leaving (slide change, unmount, save)
    if (composingRef.current && !force) return
    if (disabledRef.current) return
    const text = valueRef.current
    if (text === baseRef.current) return
    baseRef.current = text
    onCommitRef.current(forSlide, text)
  }
  const flush = useRef(() => commitRef.current(slideRef.current, true)).current
  if (flushRef) flushRef.current = flush

  useLayoutEffect(() => {
    if (slideRef.current === slide) return
    const previous = slideRef.current
    // save to the slide we are leaving with that slide's state, even mid-composition
    commitRef.current(previous, true)
    slideRef.current = slide
    composingRef.current = false
    pendingBlurRef.current = false
    disabledRef.current = note === null
    const next = note?.text ?? ''
    baseRef.current = next
    valueRef.current = next
    setValue(next)
  }, [slide, note])

  useEffect(() => {
    if (slideRef.current !== slide) return
    disabledRef.current = note === null
    if (note === null) {
      baseRef.current = ''
      valueRef.current = ''
      setValue('')
      return
    }
    const next = note.text
    if (next === baseRef.current) return
    // an undo or an edit elsewhere replaces the text unless the user is typing here
    const textarea = textareaRef.current
    const typing = document.activeElement === textarea && valueRef.current !== baseRef.current
    if (typing) return
    baseRef.current = next
    valueRef.current = next
    setValue(next)
  }, [note, slide])

  useEffect(
    () => () => {
      commitRef.current(slideRef.current, true)
      dragEndRef.current?.()
      if (flushRef && flushRef.current === flush) flushRef.current = null
    },
    [flush, flushRef],
  )

  const onChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    const next = e.target.value
    valueRef.current = next
    setValue(next)
  }

  const onBlur = () => {
    if (composingRef.current) {
      pendingBlurRef.current = true
      return
    }
    commitRef.current(slideRef.current)
  }

  const onCompositionStart = () => {
    composingRef.current = true
  }

  const onCompositionEnd = () => {
    composingRef.current = false
    if (pendingBlurRef.current) {
      pendingBlurRef.current = false
      commitRef.current(slideRef.current)
    }
  }

  const onKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      if (composingRef.current || e.nativeEvent.isComposing) return
      e.preventDefault()
      e.stopPropagation()
      commitRef.current(slideRef.current)
      return
    }
    // plain keys stay in the textarea; Ctrl/Cmd shortcuts still reach the app
    if (!e.ctrlKey && !e.metaKey) e.stopPropagation()
  }

  const toggleOpen = () => {
    if (open) commitRef.current(slideRef.current)
    const next = !open
    setOpen(next)
    persist(OPEN_KEY, next ? '1' : '0')
  }

  const startResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button && e.button !== 0) return
    e.preventDefault()
    dragEndRef.current?.()
    const startY = e.clientY
    const startHeight = heightRef.current
    let latest = startHeight
    const move = (ev: PointerEvent) => {
      const next = clampHeight(startHeight + (startY - ev.clientY))
      latest = next
      heightRef.current = next
      setHeight(next)
    }
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      dragEndRef.current = null
      persist(HEIGHT_KEY, String(latest))
    }
    dragEndRef.current = end
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  const disabled = note === null
  const label = notesText(lang, 'notesLabel')

  return (
    <section className="hx-notes" aria-label={label} data-open={open ? 'true' : 'false'}>
      {open && (
        <div
          className="hx-notes-resize"
          role="separator"
          aria-orientation="horizontal"
          aria-label={notesText(lang, 'notesResize')}
          aria-valuemin={MIN_HEIGHT}
          aria-valuemax={MAX_HEIGHT}
          aria-valuenow={height}
          onPointerDown={startResize}
        />
      )}
      <div className="hx-notes-head">
        <span className="hx-notes-title">{label}</span>
        <span className="hx-notes-number">{notesText(lang, 'notesSlide', { n: slide + 1 })}</span>
        <button
          type="button"
          className="hx-notes-toggle"
          aria-expanded={open}
          aria-label={notesText(lang, open ? 'notesCollapse' : 'notesExpand')}
          onClick={toggleOpen}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path
              d="M2.5 4.5 6 8l3.5-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
      {open && (
        <>
          <textarea
            ref={textareaRef}
            className="hx-notes-input"
            style={{ height }}
            value={disabled ? '' : value}
            placeholder={notesText(lang, 'notesPlaceholder')}
            aria-label={label}
            disabled={disabled}
            onChange={onChange}
            onBlur={onBlur}
            onKeyDown={onKeyDown}
            onCompositionStart={onCompositionStart}
            onCompositionEnd={onCompositionEnd}
          />
          {disabled && <p className="hx-notes-reason">{notesText(lang, 'notesUnavailable')}</p>}
        </>
      )}
    </section>
  )
}
