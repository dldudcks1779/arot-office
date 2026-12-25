import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

export interface StagePanMessage {
  phase: 'start' | 'move' | 'end'
  dx: number
  dy: number
}

interface Drag {
  pointerId: number
  x: number
  y: number
}

const MIDDLE_BUTTON = 1
/** things that keep their own keys and presses: Space types or presses them, drags do not pan from them */
const KEEP_TARGET =
  'input, textarea, select, button, a[href], area[href], [contenteditable]:not([contenteditable="false"])'

function isKeptTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(KEEP_TARGET) !== null
}

function isSpaceKey(e: KeyboardEvent): boolean {
  return e.key === ' ' || e.code === 'Space'
}

/**
 * Pans the preview stage (decks drawn at a fixed canvas): Space + left drag and
 * middle-button drag on the stage itself, and `gx:pan` messages from the frame.
 */
export function useStagePan(
  stageRef: RefObject<HTMLDivElement | null>,
  enabled: boolean,
): {
  onFramePan(msg: StagePanMessage): void
  spaceHeld: boolean
} {
  const [spaceHeld, setSpaceHeld] = useState(false)
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled
  const spaceRef = useRef(false)
  const dragRef = useRef<Drag | null>(null)
  const framePanRef = useRef(false)

  const sync = useCallback(() => {
    const stage = stageRef.current
    if (!stage) return
    if (!enabledRef.current) {
      stage.removeAttribute('data-pan')
      return
    }
    if (dragRef.current || framePanRef.current) stage.setAttribute('data-pan', 'active')
    else if (spaceRef.current) stage.setAttribute('data-pan', 'ready')
    else stage.removeAttribute('data-pan')
  }, [stageRef])

  useEffect(() => {
    const stage = stageRef.current
    if (!enabled || !stage) return
    // installMiddleAutoscroll skips presses inside [data-no-autoscroll]; without it a
    // middle drag would both autoscroll and pan
    stage.setAttribute('data-no-autoscroll', '')
    const releaseCapture = (drag: Drag) => {
      try {
        if (stage.hasPointerCapture?.(drag.pointerId)) stage.releasePointerCapture(drag.pointerId)
      } catch {
        /* the pointer is already gone */
      }
    }
    const endDrag = () => {
      const drag = dragRef.current
      if (!drag) return
      dragRef.current = null
      releaseCapture(drag)
      sync()
    }
    const scrollBy = (dx: number, dy: number) => {
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return
      stage.scrollLeft -= dx
      stage.scrollTop -= dy
    }
    const onPointerDown = (e: PointerEvent) => {
      if (dragRef.current) return
      if (e.button !== 0 && e.button !== MIDDLE_BUTTON) return
      if (e.button === 0 && !spaceRef.current) return
      if (isKeptTarget(e.target)) return
      const pointerId = e.pointerId ?? 0
      dragRef.current = { pointerId, x: e.clientX, y: e.clientY }
      try {
        stage.setPointerCapture?.(pointerId)
      } catch {
        /* synthetic event or pointer already gone */
      }
      e.preventDefault()
      sync()
    }
    const onPointerMove = (e: PointerEvent) => {
      const drag = dragRef.current
      if (!drag || (e.pointerId ?? 0) !== drag.pointerId) return
      const dx = e.clientX - drag.x
      const dy = e.clientY - drag.y
      drag.x = e.clientX
      drag.y = e.clientY
      scrollBy(dx, dy)
    }
    const onPointerEnd = (e: PointerEvent) => {
      const drag = dragRef.current
      if (!drag || (e.pointerId ?? 0) !== drag.pointerId) return
      endDrag()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isSpaceKey(e) || isKeptTarget(e.target)) return
      e.preventDefault()
      if (spaceRef.current) return
      spaceRef.current = true
      setSpaceHeld(true)
      sync()
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (!isSpaceKey(e) || !spaceRef.current) return
      e.preventDefault()
      spaceRef.current = false
      setSpaceHeld(false)
      sync()
    }
    const onBlur = () => {
      const drag = dragRef.current
      if (drag) {
        dragRef.current = null
        releaseCapture(drag)
      }
      framePanRef.current = false
      if (spaceRef.current) {
        spaceRef.current = false
        setSpaceHeld(false)
      }
      sync()
    }
    stage.addEventListener('pointerdown', onPointerDown)
    stage.addEventListener('pointermove', onPointerMove)
    stage.addEventListener('pointerup', onPointerEnd)
    stage.addEventListener('pointercancel', onPointerEnd)
    stage.addEventListener('lostpointercapture', onPointerEnd)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('blur', onBlur)
    return () => {
      stage.removeEventListener('pointerdown', onPointerDown)
      stage.removeEventListener('pointermove', onPointerMove)
      stage.removeEventListener('pointerup', onPointerEnd)
      stage.removeEventListener('pointercancel', onPointerEnd)
      stage.removeEventListener('lostpointercapture', onPointerEnd)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('blur', onBlur)
      stage.removeAttribute('data-no-autoscroll')
      stage.removeAttribute('data-pan')
      if (dragRef.current) {
        releaseCapture(dragRef.current)
        dragRef.current = null
      }
      framePanRef.current = false
      if (spaceRef.current) {
        spaceRef.current = false
        setSpaceHeld(false)
      }
    }
  }, [stageRef, enabled, sync])

  const onFramePan = useCallback(
    (msg: StagePanMessage) => {
      if (!enabledRef.current) return
      const stage = stageRef.current
      if (!stage) return
      if (Number.isFinite(msg.dx) && Number.isFinite(msg.dy)) {
        stage.scrollLeft -= msg.dx
        stage.scrollTop -= msg.dy
      }
      if (msg.phase === 'start') {
        framePanRef.current = true
        sync()
        return
      }
      if (msg.phase === 'end') {
        framePanRef.current = false
        sync()
      }
    },
    [stageRef, sync],
  )

  return { onFramePan, spaceHeld }
}
