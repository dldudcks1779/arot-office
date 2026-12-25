// Tells a tap or a drag from a press that is part of something else. The page layers of [Text box]
// each see only what lands on them, so when one of two fingers lifts it looks like a tap: a
// two-finger undo would also open a box, or confirm the open one. The document sees them all; only
// those on the pages count (a thumb may rest on the page panel).
import { isPagePress } from '../../view/pagePresses'

export interface PressGuard {
  /**
   * Whether the press of this pointer, down or just released, is not one of its own: a finger with
   * another finger or the pen down at any time of it. The pen and the mouse always mean what they
   * do: a hand resting on the screen is not part of their press.
   */
  stray(pointerId: number): boolean
  detach(): void
}

interface Press {
  readonly touch: boolean
  readonly type: string
  stray: boolean
  /** Released ones stay listed until the next press: the layers ask when the release reaches them. */
  down: boolean
}

export function attachPressGuard(target: Document): PressGuard {
  const presses = new Map<number, Press>()
  const onDown = (e: Event) => {
    const { pointerId, pointerType, isPrimary } = e as PointerEvent
    for (const [id, p] of [...presses]) {
      // a primary pointer is the first of its kind: one still listed lost its release
      if (!p.down || (isPrimary && p.type === pointerType)) presses.delete(id)
    }
    if (!isPagePress(e)) return
    const press: Press = {
      touch: pointerType === 'touch',
      type: pointerType,
      stray: false,
      down: true,
    }
    for (const other of presses.values()) {
      if (press.touch) press.stray = true
      if (other.touch) other.stray = true
    }
    presses.set(pointerId, press)
  }
  const onEnd = (e: Event) => {
    const press = presses.get((e as PointerEvent).pointerId)
    if (press) press.down = false
  }
  const listen = { capture: true, passive: true } as const
  target.addEventListener('pointerdown', onDown, listen)
  target.addEventListener('pointerup', onEnd, listen)
  target.addEventListener('pointercancel', onEnd, listen)
  return {
    stray: (pointerId) => presses.get(pointerId)?.stray ?? false,
    detach() {
      target.removeEventListener('pointerdown', onDown, listen)
      target.removeEventListener('pointerup', onEnd, listen)
      target.removeEventListener('pointercancel', onEnd, listen)
    },
  }
}
