// The marker is a sibling of body so body layout, generated content and child selectors keep
// their original inputs. Important shadow-host rules win over the page's important rules.
export function watchPreviewEnd(doc: Document, room: number, measured: () => void) {
  const root = doc.documentElement
  const win = doc.defaultView
  const marker = doc.createElement('span')
  marker.setAttribute('aria-hidden', 'true')
  const style = doc.createElement('style')
  style.textContent = `
    :host { all: initial !important; display: none !important; }
    :host::before, :host::after { content: none !important; }
    @media screen {
      :host { display: block !important; position: absolute !important; left: 0 !important;
        top: var(--ieum-end-top) !important; height: var(--ieum-end-height) !important;
        width: 1px !important; visibility: hidden !important; pointer-events: none !important;
        transition: none !important; animation: none !important; }
    }`
  marker.attachShadow({ mode: 'closed' }).append(style)
  let originalMax = 0
  const update = () => {
    const scroller = doc.scrollingElement ?? root
    // Removing the marker can clamp the scroll offset while the reader is in the end room.
    const previousTop = scroller.scrollTop
    marker.remove()
    const height = scroller.scrollHeight
    originalMax = Math.max(0, height - scroller.clientHeight)
    const rootOverflow = win?.getComputedStyle(scroller).overflowY
    const overflow =
      rootOverflow === 'visible' && doc.body
        ? win?.getComputedStyle(doc.body).overflowY
        : rootOverflow
    if (originalMax && doc.body && overflow !== 'clip' && overflow !== 'hidden') {
      marker.style.setProperty('--ieum-end-top', '0px', 'important')
      marker.style.setProperty('--ieum-end-height', '1px', 'important')
      root.insertBefore(marker, doc.body)
      const rect = marker.getBoundingClientRect()
      // CSS zoom scales the absolute coordinates; scrollHeight is in viewport pixels.
      const applied = win?.getComputedStyle(marker)
      if (
        applied?.display !== 'none' &&
        (applied?.position !== 'absolute' ||
          applied.visibility !== 'hidden' ||
          applied.pointerEvents !== 'none')
      ) {
        // A page's own style policy can block the screen stylesheet.
        marker.remove()
      } else if (rect.height) {
        const origin = rect.top + (win?.scrollY ?? 0)
        marker.style.setProperty(
          '--ieum-end-top',
          `${(height - origin) / rect.height}px`,
          'important',
        )
        marker.style.setProperty('--ieum-end-height', `${room / rect.height}px`, 'important')
      }
    }
    if (scroller.scrollTop !== previousTop) scroller.scrollTop = previousTop
    measured()
  }
  const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
  sizes?.observe(root)
  if (doc.body) sizes?.observe(doc.body)
  const changes = new MutationObserver((records) => {
    if (
      records.some(
        (record) =>
          record.target !== marker &&
          (record.type !== 'childList' ||
            [...record.addedNodes, ...record.removedNodes].some((node) => node !== marker)),
      )
    )
      update()
  })
  changes.observe(root, { subtree: true, childList: true, attributes: true, characterData: true })
  const screen = win?.matchMedia?.('screen')
  screen?.addEventListener('change', update)
  win?.addEventListener('resize', update)
  doc.addEventListener('load', update, true)
  doc.fonts?.addEventListener('loadingdone', update)
  update()
  return {
    originalMax: () => originalMax,
    dispose() {
      sizes?.disconnect()
      changes.disconnect()
      doc.removeEventListener('load', update, true)
      doc.fonts?.removeEventListener('loadingdone', update)
      screen?.removeEventListener('change', update)
      win?.removeEventListener('resize', update)
      marker.remove()
      measured()
    },
  }
}
