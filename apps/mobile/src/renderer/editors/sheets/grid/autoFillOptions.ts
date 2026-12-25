/**
 * Keeps Univer's fill-options button off the phone.
 *
 * After any auto-fill, Univer's desktop `AutoFillPopupMenu` floats a small icon at the
 * filled range's bottom-right corner; hovering it opens a dropdown that refills as copy,
 * series or format only. On the phone the icon sat half off screen at the right edge,
 * was well under the 48px touch size, and has no hover. The phone's fill commands
 * already name the kind of fill ([Fill series down / right]) and one undo takes
 * a fill back, so the button is put back down as soon as Univer raises it.
 *
 * Univer raises it synchronously inside the fill command, so the lowering is deferred
 * to a microtask: lowering it from inside the subscription would reach the popup
 * before the raise does and leave it up.
 */
import { IAutoFillService } from '@univerjs/sheets'
import type { UniverRuntime } from '../../../../../../sheets/src/renderer/univer-state'

export function installNoAutoFillOptions(runtime: UniverRuntime): () => void {
  const autoFill = runtime.univer.__getInjector().get(IAutoFillService)
  let disposed = false
  const subscription = autoFill.showMenu$.subscribe((show) => {
    if (!show) return
    queueMicrotask(() => {
      if (!disposed) autoFill.setShowMenu(false)
    })
  })
  return () => {
    disposed = true
    subscription.unsubscribe()
  }
}
