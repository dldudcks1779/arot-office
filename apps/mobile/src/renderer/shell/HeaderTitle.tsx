import { useEffect, useRef, useState } from 'react'

const ELLIPSIS = '…'
/** Letters and digits after the last dot; anything longer is part of the name. */
const EXTENSION = /\.[\p{L}\p{N}]{1,10}$/u
/** Formats whose title can be the one written in the document instead of a file name. */
const TITLED_FORMATS = new Set(['epub', 'pptx'])

function extensionOf(name: string, format: string): string {
  const found = EXTENSION.exec(name)
  if (!found || found.index === 0) return ''
  const extension = found[0]
  if (TITLED_FORMATS.has(format) && extension.toLowerCase() !== `.${format}`) return ''
  return extension
}

/** User-perceived characters, so an emoji or a combining mark is never split. */
function characters(text: string): string[] {
  if (typeof Intl.Segmenter !== 'function') return Array.from(text)
  return Array.from(new Intl.Segmenter().segment(text), (part) => part.segment)
}

/**
 * The name with its middle cut so both ends and the extension stay ("회의…메모.md"). A name
 * without an extension, or with no room for one character and the extension, comes back
 * whole: its end is cut by the CSS ellipsis. `fits` is asked a few times only.
 */
export function cutTitle(name: string, format: string, fits: (text: string) => boolean): string {
  const extension = extensionOf(name, format)
  if (extension === '' || fits(name)) return name
  const stem = characters(name.slice(0, name.length - extension.length))
  const keeping = (count: number) => {
    const head = stem.slice(0, Math.ceil(count / 2)).join('')
    const tail = stem.slice(stem.length - Math.floor(count / 2)).join('')
    return head.trimEnd() + ELLIPSIS + tail.trimStart() + extension
  }
  let low = 0
  let high = stem.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (fits(keeping(middle))) low = middle
    else high = middle - 1
  }
  return low > 0 ? keeping(low) : name
}

let canvas: HTMLCanvasElement | null = null

/** Width of a text in the font of `el`, without laying anything out; null when unknown. */
function textMeasurer(el: Element): ((text: string) => number) | null {
  canvas ??= document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) return null
  const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(el)
  context.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`
  return (text) => context.measureText(text).width
}

/** Document name of the app bar. The full name is spoken even when a part of it is cut. */
export function HeaderTitle({
  title,
  format,
}: {
  readonly title: string
  readonly format: string
}) {
  const box = useRef<HTMLSpanElement | null>(null)
  const [cut, setCut] = useState({ title, shown: title })

  // The observer reports the width after each layout (first one included), so the width is
  // never read in the middle of a render.
  useEffect(() => {
    const el = box.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let width = 0
    const apply = () => {
      const measure = width > 0 ? textMeasurer(el) : null
      const shown = measure ? cutTitle(title, format, (text) => measure(text) <= width) : title
      setCut((old) => (old.title === title && old.shown === shown ? old : { title, shown }))
    }
    const observer = new ResizeObserver((entries) => {
      width = entries[entries.length - 1]?.contentRect.width ?? 0
      apply()
    })
    observer.observe(el)
    // the app font can arrive after the first measure
    const fonts = document.fonts as FontFaceSet | undefined
    fonts?.addEventListener?.('loadingdone', apply)
    return () => {
      observer.disconnect()
      fonts?.removeEventListener?.('loadingdone', apply)
    }
  }, [title, format])

  const shown = cut.title === title ? cut.shown : title
  return (
    <span ref={box} className="mobile-header-title" dir="auto">
      {shown === title ? (
        title
      ) : (
        <>
          <span className="mobile-sr-only">{title}</span>
          <span aria-hidden="true">{shown}</span>
        </>
      )}
    </span>
  )
}
