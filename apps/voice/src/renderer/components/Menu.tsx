/** A menu at the place it was asked from. It lies over the page, so nothing around it cuts it off. */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'
import { useDismissablePopover } from '@genoffice/ui'

export interface MenuItem {
  key: string
  content: ReactNode
  checked?: boolean
  /** why it cannot be used now; it stays in the list */
  whyNot?: string
  run(): void
}

const EDGE = 8

export function Menu({
  anchor,
  title,
  items,
  onClose,
}: {
  anchor: HTMLElement
  title: string
  items: readonly MenuItem[]
  onClose(): void
}): ReactElement {
  const ref = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)
  useDismissablePopover(true, onClose, { inside: () => [ref.current, anchor] })
  useLayoutEffect(() => {
    const menu = ref.current!.getBoundingClientRect()
    const from = anchor.getBoundingClientRect()
    const rtl = getComputedStyle(anchor).direction === 'rtl'
    const left = rtl ? from.right - menu.width : from.left
    const below = from.bottom + 4
    const top = below + menu.height > innerHeight - EDGE ? from.top - menu.height - 4 : below
    setPlace({
      left: Math.max(EDGE, Math.min(left, innerWidth - menu.width - EDGE)),
      top: Math.max(EDGE, top),
    })
  }, [anchor, items.length])
  useEffect(() => {
    const first = (which: string) => ref.current?.querySelector<HTMLElement>(which)
    ;(first('[aria-checked="true"]') ?? first('[role^="menuitem"]'))?.focus()
    return () => {
      // Back to where it came from, unless the choice took the caret somewhere else.
      if (document.activeElement === document.body && anchor.isConnected) anchor.focus()
    }
  }, [anchor])

  const move = (by: number) => {
    const all = [...ref.current!.querySelectorAll<HTMLElement>('[role^="menuitem"]')]
    const at = all.indexOf(document.activeElement as HTMLElement)
    all[(at + by + all.length) % all.length]?.focus()
  }
  const checks = items.some(({ checked }) => checked !== undefined)
  return (
    <div
      ref={ref}
      className="vn-menu"
      role="menu"
      aria-label={title}
      style={place ?? { visibility: 'hidden' }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown') move(1)
        else if (event.key === 'ArrowUp') move(-1)
        else if (event.key === 'Escape' || event.key === 'Tab') onClose()
        else return
        event.preventDefault()
        event.stopPropagation()
      }}
    >
      <span className="vn-cap">{title}</span>
      {items.map(({ key, content, checked, whyNot, run }) => (
        <button
          key={key}
          type="button"
          role={checks ? 'menuitemradio' : 'menuitem'}
          aria-checked={checks ? checked === true : undefined}
          aria-disabled={whyNot !== undefined}
          onClick={() => {
            if (whyNot !== undefined) return
            onClose()
            run()
          }}
        >
          {content}
          {whyNot && <span className="vn-cap">{whyNot}</span>}
        </button>
      ))}
    </div>
  )
}
