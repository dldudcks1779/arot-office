function editableTarget(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof HTMLElement)) return null
  const editable = target.closest<HTMLElement>('[contenteditable]')
  return editable && editable.getAttribute('contenteditable') !== 'false' ? editable : null
}

export function createDocxCompositionGuard(root: HTMLElement | Document) {
  let editor: HTMLElement | null = null
  let pending: (() => void)[] = []
  let flushTimer: ReturnType<typeof setTimeout> | undefined

  const cancel = () => {
    clearTimeout(flushTimer)
    flushTimer = undefined
    editor = null
    pending = []
  }

  const start = (event: Event) => {
    const target = editableTarget(event.target)
    if (!target) return
    if (editor && editor !== target) cancel()
    clearTimeout(flushTimer)
    flushTimer = undefined
    editor = target
  }
  const end = (event: Event) => {
    if (!editor || editableTarget(event.target) !== editor) return
    editor = null
    if (pending.length === 0) return
    // Let the browser and editor process the committed input before editing the selection.
    flushTimer = setTimeout(() => {
      flushTimer = undefined
      const actions = pending
      pending = []
      for (const action of actions) action()
    }, 0)
  }
  const blur = (event: Event) => {
    if (editor && editableTarget(event.target) === editor) cancel()
  }

  root.addEventListener('compositionstart', start, true)
  root.addEventListener('compositionend', end, true)
  root.addEventListener('focusout', blur, true)

  return {
    run(action: () => void) {
      if (editor || flushTimer !== undefined) pending.push(action)
      else action()
    },
    dispose() {
      cancel()
      root.removeEventListener('compositionstart', start, true)
      root.removeEventListener('compositionend', end, true)
      root.removeEventListener('focusout', blur, true)
    },
  }
}
