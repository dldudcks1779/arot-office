import type { EditorHost } from '../../editorKind'

const RULE_WAIT_TOAST = 'sheets-rule-wait'
/** Within a toast with an action's 8 s, so the notice stays up while the wait lasts. */
const SHOW_AGAIN_MS = 7_000

/**
 * The notice that a save waits for a data-validation rule, with Stop. Shown again while the wait lasts
 * (another toast may have taken its place); what it returns takes it down when the wait ends.
 */
export function showRuleWait(
  host: Pick<EditorHost, 'showToast' | 'dismissToast' | 'translate'>,
  message: string,
  stop: () => void,
): () => void {
  const show = () =>
    host.showToast({
      id: RULE_WAIT_TOAST,
      message,
      action: { label: host.translate('sheetsValidationStopWaiting'), onPress: stop },
    })
  show()
  const again = setInterval(show, SHOW_AGAIN_MS)
  return () => {
    clearInterval(again)
    host.dismissToast?.(RULE_WAIT_TOAST)
  }
}
