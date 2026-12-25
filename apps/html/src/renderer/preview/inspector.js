/* global window, document */
/* Injected into the sandboxed preview frame. Plain ES2020, no imports: this
 * file is loaded as a raw string and appended as a <script>. It never mutates
 * the document except for its own overlay nodes (marked data-gx-inspector) and
 * a temporary contenteditable during text edits (a single click on rendered text
 * starts one with the caret at the click, like PowerPoint). The paper view adds
 * a stylesheet of its own and flips media conditions in the CSSOM; neither is
 * markup, so neither can travel back to the source with an edit. */
;(() => {
  const SID = 'data-gx-sid'
  const MARK = 'data-gx-inspector'
  // replaced by instrumentForPreview with the parse-map version this copy was built from
  const VERSION = Number('__GX_VERSION__')
  const post = (msg) => window.parent.postMessage({ ...msg, version: VERSION }, '*')
  const TEXT_TAGS = new Set([
    'p',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'li',
    'td',
    'th',
    'span',
    'a',
    'blockquote',
    'figcaption',
    'label',
    'button',
    'dt',
    'dd',
    'caption',
    'summary',
    'legend',
    'em',
    'strong',
    'b',
    'i',
    'u',
    's',
    'small',
    'code',
    'cite',
    'q',
    'time',
    'div',
    'section',
    'article',
    'header',
    'footer',
    'nav',
    'aside',
    'main',
    'pre',
  ])
  const ATOMIC = new Set(['svg', 'canvas', 'iframe', 'video', 'audio', 'object', 'embed', 'math'])
  /** phrasing children a text element may carry and still edit inline as one run of rich text */
  const INLINE_TAGS = new Set([
    'a',
    'abbr',
    'b',
    'bdi',
    'bdo',
    'br',
    'cite',
    'code',
    'data',
    'del',
    'dfn',
    'em',
    'i',
    'ins',
    'kbd',
    'mark',
    'q',
    's',
    'samp',
    'small',
    'span',
    'strong',
    'sub',
    'sup',
    'time',
    'u',
    'var',
    'wbr',
  ])

  let mode = 'inspect'
  const selecting = () => mode === 'inspect'
  let selected = null
  let extras = []
  let extraBoxes = []
  let editing = null
  let dark = false
  let resizing = null
  let drag = null
  /** horizontal slide of a replaced element (image / video): live margin-left, committed as styles */
  let slide = null
  let pressed = null
  let swallowClick = false
  let spaceHeld = false
  let spacePanned = false
  let pan = null
  let composing = false
  let compEnter = false
  /** a Mac keeps Cmd+H for hiding the app: replace is Ctrl+H there only */
  const onMac = () =>
    /Mac|iPhone|iPad|iPod/i.test(
      (typeof navigator !== 'undefined' && (navigator.platform || navigator.userAgent)) || '',
    )
  const isFieldTarget = (t) =>
    !!(t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable))

  /** overlay size in the frame's own css px that reads as `n` screen px at the host's scale */
  let ui = 1
  const uiPx = (n) => (ui === 1 ? `${n}px` : `${Math.round(n * ui * 1e4) / 1e4}px`)
  const chromeCss = () => `
    [${MARK}-overlay] { position: fixed; pointer-events: none; z-index: 2147483646; box-sizing: border-box; border-radius: ${uiPx(2)}; transition: none; }
    [${MARK}-overlay="hover"] { outline: ${uiPx(1.5)} dashed var(--gx-hover, #0f7fff); outline-offset: ${uiPx(-1)}; }
    [${MARK}-overlay="select"] { outline: ${uiPx(2)} solid var(--gx-select, #0f7fff); outline-offset: ${uiPx(-1)}; background: rgba(15,127,255,0.05); }
    [${MARK}-overlay="dynamic"] { outline: ${uiPx(2)} solid #f59e0b; outline-offset: ${uiPx(-1)}; }
    [${MARK}-overlay="highlight"] { background: var(--gx-ai-bg); box-shadow: inset 0 ${uiPx(-2)} 0 var(--gx-ai-line); }
    [${MARK}-label] { position: fixed; z-index: 2147483647; pointer-events: none; font: ${uiPx(11)}/1 -apple-system, system-ui, sans-serif; color: #fff; background: var(--gx-select, #0f7fff); padding: ${uiPx(2)} ${uiPx(6)}; border-radius: ${uiPx(3)}; white-space: nowrap; }
    [${MARK}-editing] { outline: ${uiPx(2)} solid #2563eb !important; outline-offset: ${uiPx(-1)}; }
    [${MARK}-pin] { position: fixed; z-index: 2147483647; min-width: ${uiPx(18)}; height: ${uiPx(18)}; padding: 0 ${uiPx(5)}; box-sizing: border-box; border-radius: ${uiPx(9)}; background: var(--gx-select, #0f7fff); color: #fff; font: 600 ${uiPx(11)}/${uiPx(18)} -apple-system, system-ui, sans-serif; text-align: center; cursor: pointer; box-shadow: 0 ${uiPx(1)} ${uiPx(3)} rgba(0,0,0,0.3); }
    [${MARK}-handle] { position: fixed; z-index: 2147483647; width: ${uiPx(9)}; height: ${uiPx(9)}; box-sizing: border-box; border: ${uiPx(1.5)} solid var(--gx-select, #0f7fff); border-radius: ${uiPx(2)}; background: #fff; pointer-events: auto; }
    [${MARK}-handle="n"], [${MARK}-handle="s"] { cursor: ns-resize; }
    [${MARK}-handle="e"], [${MARK}-handle="w"] { cursor: ew-resize; }
    [${MARK}-handle="ne"], [${MARK}-handle="sw"] { cursor: nesw-resize; }
    [${MARK}-handle="nw"], [${MARK}-handle="se"] { cursor: nwse-resize; }
    [${MARK}-grip] { position: fixed; z-index: 2147483647; width: ${uiPx(12)}; height: ${uiPx(22)}; box-sizing: border-box; border-radius: ${uiPx(4)}; background: var(--gx-select, #0f7fff); color: #fff; font: 700 ${uiPx(10)}/${uiPx(22)} -apple-system, system-ui, sans-serif; letter-spacing: ${uiPx(-1)}; text-align: center; cursor: grab; pointer-events: auto; box-shadow: 0 ${uiPx(1)} ${uiPx(3)} rgba(0,0,0,0.3); }
    [${MARK}-drop] { position: fixed; z-index: 2147483647; pointer-events: none; background: var(--gx-select, #0f7fff); border-radius: ${uiPx(2)}; box-shadow: 0 0 0 ${uiPx(1)} #fff; }
    [${MARK}-dragsrc] { opacity: 0.4 !important; }
    [${MARK}-band] { position: fixed; z-index: 2147483647; pointer-events: none; box-sizing: border-box; border: ${uiPx(1)} solid var(--gx-select, #0f7fff); background: rgba(15,127,255,0.08); }
    html[${MARK}-banding], html[${MARK}-banding] * { user-select: none !important; cursor: crosshair !important; }
    html[${MARK}-dragging], html[${MARK}-dragging] * { cursor: grabbing !important; user-select: none !important; }
    [${MARK}-hover-cursor="text"] { cursor: text !important; }
    [${MARK}-hover-cursor="move"] { cursor: move !important; }
    html[${MARK}-resizing], html[${MARK}-resizing] * { user-select: none !important; }
    html[${MARK}-sliding], html[${MARK}-sliding] * { cursor: move !important; user-select: none !important; }
    html[${MARK}-pan], html[${MARK}-pan] * { cursor: grab !important; user-select: none !important; }
    html[${MARK}-panning], html[${MARK}-panning] * { cursor: grabbing !important; user-select: none !important; }
  `
  const style = document.createElement('style')
  style.setAttribute(MARK, '')
  style.textContent = chromeCss()
  document.documentElement.appendChild(style)

  const overlay = (kind) => {
    const el = document.createElement('div')
    el.setAttribute(MARK, '')
    el.setAttribute(`${MARK}-overlay`, kind)
    el.style.display = 'none'
    document.documentElement.appendChild(el)
    return el
  }
  const hoverBox = overlay('hover')
  const selectBox = overlay('select')
  const label = document.createElement('div')
  label.setAttribute(MARK, '')
  label.setAttribute(`${MARK}-label`, '')
  label.style.display = 'none'
  document.documentElement.appendChild(label)
  let highlightBoxes = []
  let markPins = []
  const HANDLE_DIRS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
  const handles = HANDLE_DIRS.map((dir) => {
    const h = document.createElement('div')
    h.setAttribute(MARK, '')
    h.setAttribute(`${MARK}-handle`, dir)
    h.style.display = 'none'
    document.documentElement.appendChild(h)
    return { dir, el: h }
  })
  const grip = document.createElement('div')
  grip.setAttribute(MARK, '')
  grip.setAttribute(`${MARK}-grip`, '')
  grip.textContent = '\u22ee\u22ee'
  grip.style.display = 'none'
  document.documentElement.appendChild(grip)
  const dropBar = document.createElement('div')
  dropBar.setAttribute(MARK, '')
  dropBar.setAttribute(`${MARK}-drop`, '')
  dropBar.style.display = 'none'
  document.documentElement.appendChild(dropBar)

  const applyBoxRect = (box, el, r) => {
    if (!el || !r) {
      box.style.display = 'none'
      return
    }
    box.style.display = 'block'
    box.style.left = `${r.left}px`
    box.style.top = `${r.top}px`
    box.style.width = `${Math.max(r.width, 2 * ui)}px`
    box.style.height = `${Math.max(r.height, 2 * ui)}px`
  }
  const rectFor = (el) => (el && el.isConnected ? el.getBoundingClientRect() : null)
  const place = (box, el) => applyBoxRect(box, el, rectFor(el))
  const describe = (el) => {
    const cls = (el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 2)
    return (
      el.tagName.toLowerCase() +
      (el.id ? `#${el.id}` : '') +
      (cls.length ? `.${cls.join('.')}` : '')
    )
  }
  const applyLabelRect = (el, r) => {
    if (!el || !r) {
      label.style.display = 'none'
      return
    }
    label.textContent = describe(el)
    label.style.display = 'block'
    label.style.left = `${Math.max(0, r.left)}px`
    label.style.top = `${r.top >= 18 * ui ? r.top - 18 * ui : r.bottom + 2 * ui}px`
  }
  const isOwn = (el) => !!(el && el.closest && el.closest(`[${MARK}]`))
  const sidOf = (el) => {
    const v = el && el.getAttribute && el.getAttribute(SID)
    return v ? Number(v) : null
  }
  /** nearest selectable target: atomic subtrees select as a whole, own overlays never */
  const targetOf = (node) => {
    let el = node && node.nodeType === 3 ? node.parentElement : node
    if (!el || isOwn(el)) return null
    const formula = el.closest('span[data-latex],div[data-latex]')
    if (formula && sidOf(formula) !== null) return formula
    for (let cur = el; cur && cur !== document.documentElement; cur = cur.parentElement) {
      if (ATOMIC.has(cur.tagName.toLowerCase())) el = cur
    }
    if (el === document.documentElement || el === document.body) return null
    return el
  }
  const rectOf = (el) => {
    const r = el.getBoundingClientRect()
    return { x: r.left, y: r.top, width: r.width, height: r.height }
  }
  const px = (v) => (v && v.endsWith('px') ? String(Math.round(parseFloat(v) * 10) / 10) : v)
  const toHex = (rgb) => {
    const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(rgb || '')
    if (!m) return ''
    if (m[4] !== undefined && Number(m[4]) === 0) return ''
    const h = (n) => Number(n).toString(16).padStart(2, '0')
    return `#${h(m[1])}${h(m[2])}${h(m[3])}`
  }
  /** effective styles the floating toolbar / style panel start from */
  const snapshot = (el) => {
    const c = window.getComputedStyle(el)
    return {
      color: toHex(c.color),
      fontSize: px(c.fontSize),
      fontWeight: c.fontWeight,
      fontStyle: c.fontStyle,
      textAlign: c.textAlign,
      background: toHex(c.backgroundColor),
      backgroundImage: c.backgroundImage,
      width: px(c.width),
      height: px(c.height),
      borderRadius: px(c.borderTopLeftRadius),
      padding: px(c.paddingTop),
      opacity: c.opacity,
      transform: el.style.transform,
      marginLeft: el.style.marginLeft,
      marginRight: el.style.marginRight,
      objectFit: c.objectFit,
      ...(el.tagName === 'IMG'
        ? {
            image: {
              src: el.getAttribute('src') || '',
              alt: el.getAttribute('alt') || '',
              naturalWidth: el.naturalWidth,
              naturalHeight: el.naturalHeight,
            },
          }
        : {}),
    }
  }
  /** the single editable text run (and its index among the direct text nodes) for the style panel's
   * text field, plus whether the element edits inline at all (same rules as beginEdit) */
  const textRunOf = (el) => {
    const inlineEditable = editMode(el) !== null
    const runs = Array.from(el.childNodes).filter((n) => n.nodeType === 3 && n.textContent.trim())
    if (runs.length !== 1) return { textRun: null, textRunIndex: -1, inlineEditable }
    return {
      textRun: runs[0].textContent,
      textRunIndex: textNodeIndex(el, runs[0]),
      inlineEditable,
    }
  }
  const fingerprint = (el) => ({
    sid: sidOf(el),
    tag: el.tagName.toLowerCase(),
    className: el.getAttribute('class') || '',
    childElementCount: el.childElementCount,
    text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 400),
    rect: rectOf(el),
    computed: snapshot(el),
    ...textRunOf(el),
  })
  let rectQueued = false
  let rectGeometryOnly = true
  /** the host draws the floating toolbar from this; sent after every scroll / resize / live style poke */
  const postRect = (geometryOnly = false) => {
    if (!geometryOnly) rectGeometryOnly = false
    if (rectQueued) return
    rectQueued = true
    window.requestAnimationFrame(() => {
      rectQueued = false
      const geomOnly = rectGeometryOnly
      rectGeometryOnly = true
      const sid = selected && selected.isConnected ? sidOf(selected) : null
      if (sid === null) return
      if (geomOnly) {
        post({
          type: 'gx:rect',
          sid,
          rect: rectOf(selected),
        })
        return
      }
      post({
        type: 'gx:rect',
        sid,
        rect: rectOf(selected),
        computed: snapshot(selected),
        ...textRunOf(selected),
      })
    })
  }
  const applyPinRect = (pin, el, r) => {
    if (!el || !r) {
      pin.style.display = 'none'
      return
    }
    pin.style.display = 'block'
    pin.style.left = `${Math.max(0, r.right - 9 * ui)}px`
    pin.style.top = `${Math.max(0, r.top - 9 * ui)}px`
  }
  // the hover box is fixed-position: without re-hit-testing under the pointer it stays put while the page scrolls under it
  let pointer = null
  /** pointer feedback like PowerPoint/WPS: an I-beam over editable text (a click there places the
   * caret), the move cursor over the rest of the selected element (a press there drags it) */
  let cursorEl = null
  let cursorKind = null
  const setCursor = (kind, target = hovered) => {
    const nextEl = kind && target && target.isConnected ? target : null
    const nextKind = nextEl ? kind : null
    if (nextEl === cursorEl && nextKind === cursorKind) return
    if (cursorEl && cursorEl.isConnected) cursorEl.removeAttribute(`${MARK}-hover-cursor`)
    cursorEl = nextEl
    cursorKind = nextKind
    if (cursorEl && cursorKind) cursorEl.setAttribute(`${MARK}-hover-cursor`, cursorKind)
  }
  const cursorFor = (el, x, y) => {
    if (!el) return null
    if (editMode(el) && overText(el, x, y)) return 'text'
    return el === selected && sidOf(el) !== null ? 'move' : null
  }
  let hovered = null
  const reportHover = (el) => {
    if (el === hovered) return
    hovered = el
    post({ type: 'gx:hover', sid: el ? sidOf(el) : null })
  }
  const hover = (el) => {
    place(hoverBox, el)
    reportHover(el)
  }
  const hitTargetUnderPointer = () => {
    if (!pointer || !selecting() || editing || drag || resizing || slide) return null
    return targetOf(document.elementFromPoint(pointer.x, pointer.y))
  }
  const rehover = () => {
    hover(hitTargetUnderPointer())
  }
  const NO_RESIZE = new Set(['tr', 'tbody', 'thead', 'tfoot', 'colgroup', 'col', 'li', 'option'])
  /** replaced elements take width / height (and slide sideways) whatever their display */
  const REPLACED = new Set(['img', 'video', 'iframe', 'canvas', 'svg'])
  /** sized boxes only: inline text and table rows ignore width / height */
  const resizable = (el) => {
    if (!el || !el.isConnected || sidOf(el) === null || el === document.body) return false
    const tag = el.tagName.toLowerCase()
    if (NO_RESIZE.has(tag)) return false
    if (REPLACED.has(tag)) return true
    const d = window.getComputedStyle(el).display
    return d !== 'inline' && d !== 'contents' && d !== 'none'
  }
  const applyHandlesRect = (show, r) => {
    if (!show || !r) {
      for (const { el: h } of handles) h.style.display = 'none'
      return
    }
    const xs = { w: r.left, e: r.right, n: r.left + r.width / 2, s: r.left + r.width / 2 }
    const ys = { n: r.top, s: r.bottom, e: r.top + r.height / 2, w: r.top + r.height / 2 }
    for (const { dir, el: h } of handles) {
      // a mid-edge handle on a tiny side would sit on top of the corner handles
      const tinySide = dir === 'n' || dir === 's' ? r.width < 30 * ui : r.height < 14 * ui
      if (dir.length === 1 && tinySide) {
        h.style.display = 'none'
        continue
      }
      const x = dir.includes('w') ? xs.w : dir.includes('e') ? xs.e : xs.n
      const y = dir.includes('n') ? ys.n : dir.includes('s') ? ys.s : ys.e
      h.style.display = 'block'
      h.style.left = `${x - 4.5 * ui}px`
      h.style.top = `${y - 4.5 * ui}px`
    }
  }
  /** drag grip beside the left edge; below the box when the element hugs the viewport edge, inside as a last resort.
   * Replaced elements (images / video) have no text to protect: their whole body drags, so they carry no grip. */
  const shouldShowGrip = (el) =>
    Boolean(
      selecting() &&
      !editing &&
      !drag &&
      !slide &&
      el &&
      el.isConnected &&
      sidOf(el) !== null &&
      el !== document.body &&
      !REPLACED.has(el.tagName.toLowerCase()),
    )
  const applyGripRect = (show, r) => {
    if (!show || !r) {
      grip.style.display = 'none'
      return
    }
    grip.style.display = 'block'
    if (r.left >= 16 * ui) {
      grip.style.left = `${r.left - 15 * ui}px`
      grip.style.top = `${Math.max(0, r.top + r.height / 2 - 11 * ui)}px`
    } else if (r.bottom + 26 * ui <= window.innerHeight) {
      grip.style.left = `${Math.max(0, r.left)}px`
      grip.style.top = `${r.bottom + 3 * ui}px`
    } else {
      grip.style.left = `${r.left + 3 * ui}px`
      grip.style.top = `${Math.max(0, r.top + 3 * ui)}px`
    }
  }
  const refresh = (geometryOnly = false) => {
    // Read phase: gather all layout metrics before mutating any overlay styles
    const hoverTarget = hitTargetUnderPointer()
    const hoverRect =
      hoverTarget && hoverTarget.isConnected ? hoverTarget.getBoundingClientRect() : null
    const selConnected = !!(selected && selected.isConnected)
    const selRect = selConnected ? selected.getBoundingClientRect() : null
    const showHandles =
      extras.length === 0 && selConnected && selecting() && !editing && !drag && resizable(selected)
    const showGrip = extras.length === 0 && selConnected && shouldShowGrip(selected)
    const extraRects = extras.map(rectFor)
    // Hidden or collapsed elements have no overlay for an AI change.
    const hlRects = highlightBoxes.map(({ box, el }) => [
      box,
      el,
      el && el.isConnected && el.getClientRects().length > 0 ? rectFor(el) : null,
    ])
    const pinRects = markPins.map(({ pin, el }) => [
      pin,
      el,
      el && el.isConnected ? el.getBoundingClientRect() : null,
    ])

    // Write phase: apply all overlay updates together without interleaving layout reads
    applyBoxRect(hoverBox, hoverTarget, hoverRect)
    reportHover(hoverTarget)
    applyBoxRect(selectBox, selConnected ? selected : null, selRect)
    applyLabelRect(selConnected ? selected : null, selRect)
    applyHandlesRect(showHandles, selRect)
    applyGripRect(showGrip, selRect)
    extraRects.forEach((r, i) => applyBoxRect(extraBoxes[i], extras[i], r))
    for (const [box, el, r] of hlRects) applyBoxRect(box, el, r)
    for (const [pin, el, r] of pinRects) applyPinRect(pin, el, r)
    if (selected) postRect(geometryOnly)
  }

  /** elements selected alongside `selected` (shift / ctrl+click); the host applies delete,
   * duplicate, style edits and AI requests to the whole selection */
  const setExtras = (list, notify) => {
    extras = list
    while (extraBoxes.length > extras.length) extraBoxes.pop().remove()
    while (extraBoxes.length < extras.length) extraBoxes.push(overlay('select'))
    refresh()
    if (notify) post({ type: 'gx:multiSelect', sids: extras.map(sidOf) })
  }
  const select = (el, notify) => {
    if (editing && el !== editing.el) finishEdit(true)
    selected = el
    // selecting one element starts over: the host drops its extras on the same message
    if (extras.length) setExtras([], false)
    refresh()
    if (notify) {
      if (!el) post({ type: 'gx:select', element: null, dynamic: false })
      else post({ type: 'gx:select', element: fingerprint(el), dynamic: sidOf(el) === null })
    }
  }
  let sidCache = null
  const buildSidCache = () => {
    const map = new Map()
    for (const el of document.querySelectorAll(`[${SID}]`)) {
      const id = sidOf(el)
      if (id !== null && !map.has(id)) map.set(id, el)
    }
    return map
  }
  const bySid = (sid) => {
    if (!sidCache) sidCache = buildSidCache()
    const cached = sidCache.get(sid)
    if (cached && cached.isConnected && cached.getAttribute(SID) === String(sid)) return cached
    const fresh = document.querySelector(`[${SID}="${sid}"]`)
    if (fresh) sidCache.set(sid, fresh)
    return fresh
  }
  if (typeof window.MutationObserver === 'function') {
    const isInspectorNode = (node) => !!(node && node.nodeType === 1 && node.hasAttribute(MARK))
    new window.MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'attributes') {
          if (!isInspectorNode(m.target)) {
            sidCache = null
            return
          }
        } else {
          for (const n of m.addedNodes) {
            if (!isInspectorNode(n)) {
              sidCache = null
              return
            }
          }
          for (const n of m.removedNodes) {
            if (!isInspectorNode(n)) {
              sidCache = null
              return
            }
          }
        }
      }
    }).observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [SID],
    })
  }
  /** shift / ctrl+click: add the element to the selection, or take it out again */
  const toggleSelect = (el) => {
    if (sidOf(el) === null) return
    // a shift+click would also stretch the native text selection up to the click
    const native = window.getSelection()
    if (native) native.removeAllRanges()
    if (!selected || sidOf(selected) === null) {
      select(el, true)
      return
    }
    const all = [selected, ...extras]
    const next = all.includes(el)
      ? all.filter((x) => x !== el)
      : // an element and something inside it are never selected together (one edit would
        // swallow the other): the click wins over what contains it or sits inside it
        [...all.filter((x) => !x.contains(el) && !el.contains(x)), el]
    if (!next.length) {
      select(null, true)
      return
    }
    const [first, ...rest] = next
    if (first !== selected) select(first, true)
    setExtras(rest, true)
  }

  // ---- inline text editing (one element at a time) ----
  const textNodeIndex = (el, node) => {
    let i = 0
    for (const child of el.childNodes) {
      if (child.nodeType === 3) {
        if (child === node) return i
        i++
      }
    }
    return -1
  }
  const directTextNodes = (el) =>
    Array.from(el.childNodes).filter((n) => n.nodeType === 3 && n.textContent.trim())
  const hasVisibleText = (el) => {
    const walker = document.createTreeWalker(
      el,
      window.NodeFilter ? window.NodeFilter.SHOW_TEXT : 4,
    )
    let node
    while ((node = walker.nextNode())) {
      if (node.nodeValue && node.nodeValue.trim()) return true
    }
    return false
  }
  /** how the element's text edits inline: 'text' = one direct text node and no child elements
   * (committed as set_text_node, the smallest source diff); 'html' = text mixed with phrasing
   * children like <strong> / <a> / <br> (committed as the whole inner HTML); null = not inline
   * editable (no text, or block children next to several runs: those edits go through AI or source) */
  const editMode = (el) => {
    if (!el || sidOf(el) === null || !TEXT_TAGS.has(el.tagName.toLowerCase())) return null
    if (el.matches('span[data-latex],div[data-latex]')) return null
    if (!hasVisibleText(el)) return null
    const children = Array.from(el.children)
    if (children.length && children.every((c) => INLINE_TAGS.has(c.tagName.toLowerCase())))
      return 'html'
    // no children, or block children (an <li> with a nested list): its single direct run still edits on its own
    return directTextNodes(el).length === 1 ? 'text' : null
  }
  /** a copy of the element with the preview's own data-gx-sid markers stripped */
  const sourceClone = (el) => {
    const clone = el.cloneNode(true)
    clone.removeAttribute(`${MARK}-hover-cursor`)
    for (const n of clone.querySelectorAll(`[${SID}], [${MARK}-hover-cursor]`)) {
      n.removeAttribute(SID)
      n.removeAttribute(`${MARK}-hover-cursor`)
    }
    return clone
  }
  /** inner HTML as the source would carry it: the preview's own data-gx-sid markers stripped */
  const innerSource = (el) => sourceClone(el).innerHTML
  /** how many <br> end the content (empty text nodes between them do not count) */
  const trailingBreaks = (root) => {
    let n = 0
    let cur = root.lastChild
    while (cur) {
      if (cur.nodeType === 3 && cur.textContent === '') {
        cur = cur.previousSibling
        continue
      }
      if (cur.nodeType === 1 && cur.tagName === 'BR') {
        n++
        cur = cur.previousSibling
        continue
      }
      break
    }
    return n
  }
  /** the edited element's HTML without the trailing filler <br> the browser keeps for the caret */
  const committedInnerSource = (el, before) => {
    const clone = sourceClone(el)
    let beforeBreaks
    try {
      const t = document.createElement('template')
      t.innerHTML = before || ''
      beforeBreaks = trailingBreaks(t.content)
    } catch {
      beforeBreaks = 0
    }
    const afterBreaks = trailingBreaks(clone)
    // one trailing <br> next to another is the browser's caret filler, not typed content
    if (afterBreaks >= 2 && afterBreaks > beforeBreaks) {
      let last = clone.lastChild
      while (last && last.nodeType === 3 && last.textContent === '') last = last.previousSibling
      if (last) last.remove()
    }
    return clone.innerHTML
  }
  /** the current native selection, when it lies entirely inside `el` */
  const selectionIn = (el) => {
    const sel = window.getSelection()
    if (!sel || sel.rangeCount === 0) return null
    const r = sel.getRangeAt(0)
    return el.contains(r.startContainer) && el.contains(r.endContainer) ? r : null
  }
  /** `at` = the click that started the edit: the caret lands there, like PowerPoint (a drag-selected
   * range made before the edit is kept). Without a point the whole run is selected (toolbar / host entry). */
  const beginEdit = (el, at) => {
    if (!el || editing) return
    if (el.matches('span[data-latex],div[data-latex]')) {
      post({ type: 'gx:editMath', sid: sidOf(el) })
      return
    }
    const mode = editMode(el)
    if (!mode) return
    setCursor(null)
    // read the pre-edit selection before focus() can move it
    const kept = at ? selectionIn(el) : null
    const node = mode === 'text' ? directTextNodes(el)[0] : null
    editing = {
      el,
      mode,
      node,
      index: node ? textNodeIndex(el, node) : -1,
      before: node ? node.textContent : innerSource(el),
      rawBefore: el.innerHTML,
      // a text-mode element with child elements holds block children (e.g. <li> with a list):
      // a line break stays a space there, never a <br> next to blocks
      blockChildren: mode === 'text' && el.children.length > 0,
      // read before contenteditable is set: the browser may force its own white-space on it
      whiteSpace: window.getComputedStyle(el).whiteSpace,
    }
    el.setAttribute(`${MARK}-editing`, '')
    // not plaintext-only: Chromium forces white-space: pre-wrap on it (past any stylesheet),
    // surfacing the source's newlines and indentation; plain text is enforced in beforeinput
    el.setAttribute('contenteditable', 'true')
    el.focus()
    let range = null
    if (kept && !kept.collapsed) range = kept
    else if (at) {
      const caret = document.caretRangeFromPoint && document.caretRangeFromPoint(at.x, at.y)
      if (caret && el.contains(caret.startContainer)) range = caret
    }
    if (!range) {
      range = document.createRange()
      range.selectNodeContents(node || el)
    }
    const sel = window.getSelection()
    sel.removeAllRanges()
    sel.addRange(range)
    // the host cleared its text selection on gx:select; re-adding an unchanged range fires no selectionchange
    if (!range.collapsed) postTextSelection()
  }
  const finishEdit = (commit) => {
    if (!editing) return
    const { el, mode, node, index, before, rawBefore, blockChildren } = editing
    editing = null
    compEnter = false
    el.removeAttribute('contenteditable')
    el.removeAttribute(`${MARK}-editing`)
    // a run that gained a <br> is rich text now: it goes out as the whole inner HTML
    const converted = mode === 'text' && !blockChildren && el.children.length > 0
    if (mode === 'html' || converted) {
      const rawAfter = converted ? '' : innerSource(el)
      const html = committedInnerSource(el, converted ? '' : before)
      const changed = converted || rawAfter !== before
      const commits = commit && changed && html !== before
      if (commits) {
        post({ type: 'gx:htmlEditCommit', sid: sidOf(el), html })
        // the host drops its text selection when it re-selects after the commit: a range still
        // selected in the run goes out again so bold / italic right after typing wrap it
        postTextSelection()
      } else {
        // an unchanged run is left untouched (rewriting it would collapse the selection)
        if (changed) el.innerHTML = rawBefore
        post({ type: 'gx:textEditCancel' })
      }
      refresh()
      return
    }
    // contenteditable may have split/merged text nodes; read the element's direct text again
    const after = Array.from(el.childNodes)
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent)
      .join('')
    if (commit && after !== before) {
      post({ type: 'gx:textEditCommit', sid: sidOf(el), textNodeIndex: index, newText: after })
      postTextSelection()
    } else {
      if (after !== before && node.isConnected) node.textContent = before
      post({ type: 'gx:textEditCancel' })
    }
    refresh()
  }

  // ---- layout px helpers: a scaled (transform / zoom) ancestor makes screen px differ from layout px ----
  const numPx = (v) => {
    const n = parseFloat(v)
    return Number.isFinite(n) ? n : 0
  }
  /** the element or an ancestor is rotated / skewed: its bounding rect is no scale measure */
  const hasRotation = (el) => {
    for (let cur = el; cur && cur.nodeType === 1; cur = cur.parentElement) {
      const t = window.getComputedStyle(cur).transform
      if (t && t !== 'none') {
        if (/^matrix\(/.test(t)) {
          const n = t.slice(7, -1).split(',').map(Number)
          if (n.length === 6 && (Math.abs(n[1]) > 1e-4 || Math.abs(n[2]) > 1e-4)) return true
        } else if (/^matrix3d\(/.test(t)) {
          const n = t.slice(9, -1).split(',').map(Number)
          if (n.length === 16 && [1, 2, 4, 6, 8, 9].some((i) => Math.abs(n[i]) > 1e-4)) return true
        } else if (/(rotate[XYZ3]?|skew[XYZ]?)\(/.test(t)) {
          // a non-browser computed style keeps the function string as written
          return true
        }
      }
      if (cur === document.documentElement) break
    }
    return false
  }
  /** screen px per layout px at el: 1 when unscaled, unlaid or rotated; 0 and rotation are guarded */
  const screenScale = (el) => {
    if (!el || !el.isConnected) return 1
    const cs = window.getComputedStyle(el)
    // svg has no offsetWidth: its computed css size is the layout size
    const w = el.offsetWidth || numPx(cs.width)
    const h = el.offsetHeight || numPx(cs.height)
    const r = el.getBoundingClientRect()
    if (!(w > 0) || !(h > 0) || !(r.width > 0) || !(r.height > 0)) return 1
    const sx = r.width / w
    const sy = r.height / h
    if (!Number.isFinite(sx) || !Number.isFinite(sy) || sx <= 0 || sy <= 0) return 1
    if (Math.abs(sx - sy) > 0.02 * Math.max(sx, sy)) return 1
    if (hasRotation(el)) return 1
    return sx
  }
  /** the element's own layout box in layout px (border box for HTML, computed size for svg) */
  const layoutBox = (el) => {
    const cs = window.getComputedStyle(el)
    const svg = el.tagName.toLowerCase() === 'svg'
    let width = el.offsetWidth
    let height = el.offsetHeight
    if (svg || !(width > 0)) {
      const v = parseFloat(cs.width)
      if (Number.isFinite(v) && v > 0) width = v
    }
    if (svg || !(height > 0)) {
      const v = parseFloat(cs.height)
      if (Number.isFinite(v) && v > 0) height = v
    }
    if (!(width > 0) || !(height > 0)) {
      const r = el.getBoundingClientRect()
      const s = screenScale(el)
      if (!(width > 0)) width = r.width / s
      if (!(height > 0)) height = r.height / s
    }
    return { width: width || 0, height: height || 0 }
  }
  /** inline width / height that give el a border box of width x height layout px (honours box-sizing) */
  const boxStyleSize = (el, width, height) => {
    const cs = window.getComputedStyle(el)
    if (el.tagName.toLowerCase() === 'svg' || cs.boxSizing === 'border-box')
      return { width, height }
    return {
      width:
        width -
        numPx(cs.paddingLeft) -
        numPx(cs.paddingRight) -
        numPx(cs.borderLeftWidth) -
        numPx(cs.borderRightWidth),
      height:
        height -
        numPx(cs.paddingTop) -
        numPx(cs.paddingBottom) -
        numPx(cs.borderTopWidth) -
        numPx(cs.borderBottomWidth),
    }
  }

  // ---- pan: hold Space + left drag, or middle-button drag on a deck. Travel goes out in screen px. ----
  const panPointer = (e) => [
    typeof e.screenX === 'number' ? e.screenX : e.clientX,
    typeof e.screenY === 'number' ? e.screenY : e.clientY,
  ]
  const beginPan = (e, kind) => {
    const [x, y] = panPointer(e)
    pan = { kind, x, y, scrollsPage: kind === 'space' && !deckSlides() }
    if (kind === 'space') spacePanned = true
    // the click that follows this gesture belongs to the pan, not to what is under it
    swallowClick = true
    document.documentElement.setAttribute(`${MARK}-panning`, '')
    post({ type: 'gx:pan', phase: 'start', dx: 0, dy: 0 })
  }
  const movePan = (e) => {
    if (!pan) return
    const [x, y] = panPointer(e)
    const dx = x - pan.x
    const dy = y - pan.y
    if (!dx && !dy) return
    pan.x = x
    pan.y = y
    if (pan.scrollsPage) window.scrollBy(-dx, -dy)
    post({ type: 'gx:pan', phase: 'move', dx, dy })
  }
  const endPan = () => {
    if (!pan) return
    pan = null
    document.documentElement.removeAttribute(`${MARK}-panning`)
    if (spaceHeld) document.documentElement.setAttribute(`${MARK}-pan`, '')
    post({ type: 'gx:pan', phase: 'end', dx: 0, dy: 0 })
  }
  const armSpace = () => {
    if (spaceHeld) return
    spaceHeld = true
    spacePanned = false
    document.documentElement.setAttribute(`${MARK}-pan`, '')
  }
  const releaseSpace = () => {
    if (!spaceHeld) return
    spaceHeld = false
    document.documentElement.removeAttribute(`${MARK}-pan`)
    if (pan && pan.kind === 'space') endPan()
  }
  const stopPanAndSpace = () => {
    if (pan) endPan()
    if (spaceHeld) {
      spaceHeld = false
      spacePanned = false
      document.documentElement.removeAttribute(`${MARK}-pan`)
    }
  }
  const spaceStep = () => Math.max(1, Math.round(window.innerHeight * 0.9))

  // ---- resize handles: live inline width / height, committed by the host as one set_style ----
  const KEEP_RATIO = new Set(['IMG', 'VIDEO', 'IFRAME', 'CANVAS', 'SVG', 'PICTURE'])
  for (const { dir, el: h } of handles) {
    h.addEventListener('pointerdown', (e) => {
      if (!selected || e.button !== 0 || spaceHeld || pan) return
      e.preventDefault()
      e.stopPropagation()
      const box = layoutBox(selected)
      resizing = {
        dir,
        el: selected,
        x: e.clientX,
        y: e.clientY,
        w: box.width,
        h: box.height,
        scale: screenScale(selected),
        ratio: KEEP_RATIO.has(selected.tagName) && box.height > 0 ? box.width / box.height : null,
        moved: false,
        before: { width: selected.style.width, height: selected.style.height },
      }
      if (h.setPointerCapture) h.setPointerCapture(e.pointerId)
      document.documentElement.setAttribute(`${MARK}-resizing`, '')
      post({ type: 'gx:drag', active: true })
    })
    h.addEventListener('pointermove', (e) => {
      if (!resizing || resizing.dir !== dir) return
      const { el, x, y, w, ratio, scale } = resizing
      const sx = dir.includes('e') ? 1 : dir.includes('w') ? -1 : 0
      const sy = dir.includes('s') ? 1 : dir.includes('n') ? -1 : 0
      // pointer travel is screen px: take it back to the element's own layout px
      const dx = (e.clientX - x) / (scale || 1)
      const dy = (e.clientY - y) / (scale || 1)
      let nw = Math.max(8, w + sx * dx)
      let nh = Math.max(8, resizing.h + sy * dy)
      if (ratio && sx && sy) nh = nw / ratio
      resizing.moved = true
      const box = boxStyleSize(el, Math.max(0, nw), Math.max(0, nh))
      if (sx) el.style.width = `${Math.max(0, Math.round(box.width))}px`
      if (sy || (ratio && sx)) el.style.height = `${Math.max(0, Math.round(box.height))}px`
      refresh()
    })
    const finish = (e) => {
      if (!resizing || resizing.dir !== dir) return
      const { el, moved, before } = resizing
      resizing = null
      document.documentElement.removeAttribute(`${MARK}-resizing`)
      if (h.hasPointerCapture && h.hasPointerCapture(e.pointerId))
        h.releasePointerCapture(e.pointerId)
      const styles = {}
      if (el.style.width !== before.width) styles.width = el.style.width
      if (el.style.height !== before.height) styles.height = el.style.height
      if (moved && Object.keys(styles).length) post({ type: 'gx:resize', sid: sidOf(el), styles })
      post({ type: 'gx:drag', active: false })
      refresh()
    }
    h.addEventListener('pointerup', finish)
    h.addEventListener('pointercancel', finish)
  }

  // ---- drag the selected element to a new place in the flow (dropped before / after another element) ----
  const DRAG_START_PX = 5
  // a block between two <li>s or <td>s is parsed out of its list / table: such parts only pair with
  // their own kind, anything else lands next to the whole list / table
  const PARTS = new Set([
    'li',
    'dt',
    'dd',
    'tr',
    'td',
    'th',
    'thead',
    'tbody',
    'tfoot',
    'caption',
    'colgroup',
    'col',
    'option',
    'optgroup',
  ])
  const tagOf = (el) => el.tagName.toLowerCase()
  const dropTargetAt = (x, y) => {
    if (!drag) return null
    const dragTag = tagOf(drag.el)
    for (const cand of document.elementsFromPoint(x, y)) {
      if (isOwn(cand) || cand === document.body || cand === document.documentElement) continue
      if (drag.el === cand || drag.el.contains(cand)) continue
      let el = targetOf(cand)
      if (!el) continue
      if (PARTS.has(dragTag)) {
        if (tagOf(el) !== dragTag) continue
      } else {
        while (PARTS.has(tagOf(el)) && el.parentElement && el.parentElement !== document.body) {
          el = el.parentElement
        }
        if (PARTS.has(tagOf(el))) continue
      }
      if (sidOf(el) === null || el.parentElement === document.documentElement) continue
      if (drag.el === el || drag.el.contains(el)) continue
      const r = el.getBoundingClientRect()
      const ps = window.getComputedStyle(el.parentElement)
      const d = window.getComputedStyle(el).display
      // side-by-side children (flex rows, grids, inline boxes) split left / right instead of top / bottom
      const horizontal =
        (ps.display.includes('flex') && !ps.flexDirection.startsWith('column')) ||
        ps.display.includes('grid') ||
        d.startsWith('inline') ||
        d === 'table-cell'
      const position = horizontal
        ? x < r.left + r.width / 2
          ? 'before'
          : 'after'
        : y < r.top + r.height / 2
          ? 'before'
          : 'after'
      return { el, position, horizontal, rect: r }
    }
    return null
  }
  const showDrop = (target) => {
    if (!target) {
      dropBar.style.display = 'none'
      return
    }
    const { rect: r, position, horizontal } = target
    dropBar.style.display = 'block'
    if (horizontal) {
      dropBar.style.left = `${(position === 'before' ? r.left : r.right) - 1.5 * ui}px`
      dropBar.style.top = `${r.top}px`
      dropBar.style.width = `${3 * ui}px`
      dropBar.style.height = `${Math.max(r.height, 4 * ui)}px`
    } else {
      dropBar.style.left = `${r.left}px`
      dropBar.style.top = `${(position === 'before' ? r.top : r.bottom) - 1.5 * ui}px`
      dropBar.style.width = `${Math.max(r.width, 4 * ui)}px`
      dropBar.style.height = `${3 * ui}px`
    }
  }
  const endDrag = (commit) => {
    if (!drag) return
    const { el, target } = drag
    drag = null
    el.removeAttribute(`${MARK}-dragsrc`)
    document.documentElement.removeAttribute(`${MARK}-dragging`)
    showDrop(null)
    if (commit && target) {
      post({
        type: 'gx:moveTo',
        sid: sidOf(el),
        position: target.position,
        ref_sid: sidOf(target.el),
      })
    }
    post({ type: 'gx:drag', active: false })
    refresh()
  }
  /** the point sits on rendered text of the element: a drag there selects words, it does not move the box */
  const overText = (el, x, y) => {
    const caret = document.caretRangeFromPoint && document.caretRangeFromPoint(x, y)
    const node = caret && caret.startContainer
    if (!node || node.nodeType !== 3 || !el.contains(node) || !node.textContent.trim()) return false
    const range = document.createRange()
    range.selectNodeContents(node)
    for (const r of range.getClientRects()) {
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true
    }
    return false
  }
  // ---- pan gestures: left drag while Space is held (any page), middle drag on a deck only ----
  document.addEventListener(
    'mousedown',
    (e) => {
      if (mode !== 'inspect' || editing || isFieldTarget(e.target)) return
      if (e.button === 0 && spaceHeld) {
        e.preventDefault()
        e.stopPropagation()
        beginPan(e, 'space')
        return
      }
      if (e.button === 1 && deckSlides()) {
        // other pages keep the browser's middle-button autoscroll
        e.preventDefault()
        e.stopPropagation()
        beginPan(e, 'middle')
      }
    },
    true,
  )
  document.addEventListener(
    'mousemove',
    (e) => {
      if (!pan) return
      e.preventDefault()
      // the button was released outside the frame and its mouseup never reached us
      if (pan.kind === 'space' && !(e.buttons & 1)) return endPan()
      if (pan.kind === 'middle' && !(e.buttons & 4)) return endPan()
      movePan(e)
    },
    true,
  )
  document.addEventListener(
    'mouseup',
    (e) => {
      if (!pan) return
      if (pan.kind === 'space' && e.button !== 0) return
      if (pan.kind === 'middle' && e.button !== 1) return
      e.preventDefault()
      endPan()
    },
    true,
  )
  document.addEventListener(
    'mousedown',
    (e) => {
      if (spaceHeld || pan) return
      pressed = null
      if (!selecting() || editing || e.button !== 0 || !selected) return
      if (e.target === grip) {
        e.preventDefault()
        pressed = { x: e.clientX, y: e.clientY, grip: true }
        return
      }
      // Alt starts a rubber band even on the selection (see the band below)
      if (e.altKey) return
      const el = targetOf(e.target)
      if (el !== selected || el === document.body || sidOf(el) === null) return
      if (overText(el, e.clientX, e.clientY)) return
      // a replaced element's own drag would otherwise ghost the image under our gesture
      if (REPLACED.has(el.tagName.toLowerCase())) e.preventDefault()
      pressed = { x: e.clientX, y: e.clientY, grip: false }
    },
    true,
  )
  // ---- slide a replaced element sideways inside its container: live margin-left, snapping to
  // left / center / right (written in the toolbar's own auto-margin form so its buttons light up) ----
  const SNAP_PX = 8
  const setInline = (el, styles) => {
    for (const [prop, val] of Object.entries(styles)) {
      if (val) el.style.setProperty(prop, val)
      else el.style.removeProperty(prop)
    }
  }
  const alignStyles = (align) => ({
    display: 'block',
    'margin-left': align === 'left' ? '0' : 'auto',
    'margin-right': align === 'right' ? '0' : 'auto',
  })
  const beginSlide = (el, x) => {
    const parent = el.parentElement
    if (!parent) return false
    const scale = screenScale(el)
    const pc = window.getComputedStyle(parent)
    const pr = parent.getBoundingClientRect()
    const padL = numPx(pc.paddingLeft)
    const contentW = parent.clientWidth - padL - numPx(pc.paddingRight)
    const avail = Math.max(0, contentW - el.offsetWidth)
    if (avail <= 0) return false
    const contentLeft = pr.left + (numPx(pc.borderLeftWidth) + padL) * scale
    // rotation / flip keep the center: the layout left is the visual center minus half the layout width
    const r = el.getBoundingClientRect()
    const center = (r.left + r.width / 2 - contentLeft) / (scale || 1)
    const start = Math.min(avail, Math.max(0, center - el.offsetWidth / 2))
    slide = {
      el,
      x,
      start,
      avail,
      scale,
      moved: false,
      before: {
        display: el.style.display,
        'margin-left': el.style.marginLeft,
        'margin-right': el.style.marginRight,
      },
    }
    document.documentElement.setAttribute(`${MARK}-sliding`, '')
    hover(null)
    post({ type: 'gx:drag', active: true })
    return true
  }
  const applySlide = (styles) => setInline(slide.el, styles)
  const moveSlide = (clientX) => {
    const { start, avail, x, scale } = slide
    const ml = Math.min(avail, Math.max(0, start + (clientX - x) / (scale || 1)))
    // snapping is a distance on screen: 8 screen px in the element's own layout px
    const snap = (SNAP_PX * ui) / (scale || 1)
    slide.moved = true
    if (ml <= snap) applySlide(alignStyles('left'))
    else if (Math.abs(ml - avail / 2) <= snap) applySlide(alignStyles('center'))
    else if (avail - ml <= snap) applySlide(alignStyles('right'))
    else
      applySlide({ display: 'block', 'margin-left': `${Math.round(ml)}px`, 'margin-right': 'auto' })
    refresh()
  }
  const endSlide = (commit) => {
    if (!slide) return
    const { el, moved, before } = slide
    slide = null
    document.documentElement.removeAttribute(`${MARK}-sliding`)
    if (!commit || !moved) setInline(el, before)
    else {
      const styles = {}
      for (const prop of Object.keys(before)) {
        const now = el.style.getPropertyValue(prop)
        if (now !== before[prop]) styles[prop] = now
      }
      if (Object.keys(styles).length) post({ type: 'gx:resize', sid: sidOf(el), styles })
    }
    post({ type: 'gx:drag', active: false })
    refresh()
  }
  document.addEventListener(
    'mousemove',
    (e) => {
      if (slide) {
        e.preventDefault()
        if (!(e.buttons & 1)) return endSlide(false)
        moveSlide(e.clientX)
        return
      }
      if (drag) {
        e.preventDefault()
        // released outside the frame: the mouseup never reached us
        if (!(e.buttons & 1)) return endDrag(false)
        drag.target = dropTargetAt(e.clientX, e.clientY)
        showDrop(drag.target)
        // keep the page moving when the pointer rides an edge of the viewport
        const edge = 32 * ui
        if (e.clientY < edge) window.scrollBy(0, -12 * ui)
        else if (e.clientY > window.innerHeight - edge) window.scrollBy(0, 12 * ui)
        return
      }
      if (!pressed || !(e.buttons & 1)) return
      if (Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) < DRAG_START_PX * ui) return
      const { x, y, grip: fromGrip } = pressed
      pressed = null
      if (!selected || !selected.isConnected) return
      // a mostly horizontal pull on an image moves it sideways; the grip and vertical pulls reorder
      if (
        !fromGrip &&
        REPLACED.has(selected.tagName.toLowerCase()) &&
        Math.abs(e.clientX - x) > Math.abs(e.clientY - y) &&
        beginSlide(selected, x)
      )
        return moveSlide(e.clientX)
      drag = { el: selected, target: null }
      selected.setAttribute(`${MARK}-dragsrc`, '')
      document.documentElement.setAttribute(`${MARK}-dragging`, '')
      hover(null)
      for (const { el: h } of handles) h.style.display = 'none'
      grip.style.display = 'none'
      post({ type: 'gx:drag', active: true })
    },
    true,
  )
  document.addEventListener(
    'mouseup',
    () => {
      pressed = null
      if (slide) {
        swallowClick = true
        endSlide(true)
        return
      }
      if (!drag) return
      swallowClick = true
      endDrag(true)
    },
    true,
  )
  // the page's own draggable images / links must not start a native drag under ours
  document.addEventListener(
    'dragstart',
    (e) => {
      if (selecting()) e.preventDefault()
    },
    true,
  )

  // ---- events (capture phase: we see them before the page's own handlers) ----
  let hoverRaf = 0
  let pendingHover = null
  const flushHover = () => {
    hoverRaf = 0
    const next = pendingHover
    pendingHover = null
    if (!next || !selecting() || editing || drag || resizing || slide) {
      setCursor(null)
      return
    }
    const el = targetOf(next.target)
    // Compute cursor BEFORE hover(el) writes overlay styles
    const nextCursor = cursorFor(el, next.x, next.y)
    hover(el)
    setCursor(nextCursor, el)
  }
  document.addEventListener(
    'mousemove',
    (e) => {
      pointer = { x: e.clientX, y: e.clientY }
      if (!selecting() || editing || drag || resizing || slide || spaceHeld || pan) {
        pendingHover = null
        return setCursor(null)
      }
      pendingHover = { x: e.clientX, y: e.clientY, target: e.target }
      if (!hoverRaf) hoverRaf = window.requestAnimationFrame(flushHover)
    },
    true,
  )
  // on the root element only: a capture listener on document would fire for every descendant
  document.documentElement.addEventListener('mouseleave', () => {
    pointer = null
    pendingHover = null
    if (hoverRaf) {
      window.cancelAnimationFrame(hoverRaf)
      hoverRaf = 0
    }
    setCursor(null)
    hover(null)
    pressed = null
    stopPanAndSpace()
    if (drag) {
      drag.target = null
      showDrop(null)
    }
  })
  window.addEventListener('blur', () => stopPanAndSpace())
  document.addEventListener(
    'click',
    (e) => {
      if (!selecting()) return
      if (swallowClick) {
        swallowClick = false
        e.preventDefault()
        e.stopPropagation()
        return
      }
      const a = e.target && e.target.closest && e.target.closest('a[href]')
      if (a) {
        e.preventDefault()
        if (e.metaKey || e.ctrlKey) post({ type: 'gx:navigateBlocked', href: a.href })
      }
      if (editing) {
        if (editing.el.contains(e.target)) return
        finishEdit(true)
      }
      const el = targetOf(e.target)
      if (!el) {
        // a click on the bare page (body / html) clears the selection like a click on the canvas
        if (e.target === document.body || e.target === document.documentElement) select(null, true)
        return
      }
      e.preventDefault()
      e.stopPropagation()
      if (e.button === 0 && (e.shiftKey || e.metaKey || e.ctrlKey) && !e.altKey) {
        toggleSelect(el)
        return
      }
      select(el, true)
      // A single left click on the text itself starts editing with the caret at the click
      // (PowerPoint/WPS); the box around the text only selects, so it stays the drag surface.
      const plain = e.button === 0 && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey
      if (plain && el.matches('span[data-latex],div[data-latex]')) {
        post({ type: 'gx:editMath', sid: sidOf(el) })
        return
      }
      if (plain && editMode(el) && overText(el, e.clientX, e.clientY))
        beginEdit(el, { x: e.clientX, y: e.clientY })
    },
    true,
  )
  // Double-click on the padding / box of a text element (its text already edits on a single
  // click, where the native double-click selects a word)
  document.addEventListener(
    'dblclick',
    (e) => {
      if (mode !== 'inspect' || editing) return
      const el = targetOf(e.target)
      if (!el || !TEXT_TAGS.has(el.tagName.toLowerCase())) return
      e.preventDefault()
      e.stopPropagation()
      select(el, true)
      beginEdit(el)
    },
    true,
  )
  document.addEventListener(
    'submit',
    (e) => {
      if (selecting()) e.preventDefault()
    },
    true,
  )
  /** a non-collapsed native range inside one direct text run of a source element, as the
   * gx:textSelect message (the host wraps it on bold / italic); null for anything else */
  const textSelection = () => {
    if (mode !== 'inspect') return null
    const sel = window.getSelection()
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null
    const r = sel.getRangeAt(0)
    if (r.startContainer !== r.endContainer || r.startContainer.nodeType !== 3) return null
    const node = r.startContainer
    const el = node.parentElement
    if (!el || isOwn(el) || sidOf(el) === null) return null
    // while editing, only a range inside the edited run counts (bold / italic wrap it after the commit)
    if (editing && el !== editing.el) return null
    return {
      type: 'gx:textSelect',
      sid: sidOf(el),
      textNodeIndex: textNodeIndex(el, node),
      start: r.startOffset,
      end: r.endOffset,
      text: node.textContent.slice(r.startOffset, r.endOffset),
    }
  }
  const postTextSelection = () => {
    const msg = textSelection()
    if (msg) post(msg)
  }
  document.addEventListener('selectionchange', postTextSelection, true)
  // Where white-space collapses the element shows a newline as a space; where it is preserved
  // (pre, pre-wrap, pre-line) the '\n' stays as it is. Pasted whitespace runs collapse to a space.
  const collapsesSpace = (ws) => !ws || /^(normal|nowrap)$/.test(ws)
  const plainFor = (ws, text) => (collapsesSpace(ws) ? text.replace(/\s+/g, ' ') : text)
  const composingEnter = (e) => !!(e.isComposing || composing || compEnter)
  let insertingBreak = false
  /** put a node at the caret of el (no editor command available: tests / minimal engines) */
  const insertAtCaret = (el, node) => {
    const sel = window.getSelection()
    if (!sel || sel.rangeCount === 0) return false
    const range = sel.getRangeAt(0)
    if (!el.contains(range.commonAncestorContainer)) return false
    range.deleteContents()
    range.insertNode(node)
    range.setStartAfter(node)
    range.collapse(true)
    sel.removeAllRanges()
    sel.addRange(range)
    return true
  }
  /** plain text at the caret: the native command when there is one so undo covers it */
  const insertPlainText = (el, text) => {
    if (typeof document.execCommand === 'function') {
      try {
        if (document.execCommand('insertText', false, text)) return
      } catch {
        // fall through to the range insertion
      }
    }
    insertAtCaret(el, document.createTextNode(text))
  }
  /** a real <br> at the caret where white-space collapses (native so undo covers it) */
  const insertRealBreak = (el) => {
    if (typeof document.execCommand === 'function') {
      insertingBreak = true
      try {
        if (document.execCommand('insertLineBreak')) return
      } catch {
        // fall through to the range insertion
      } finally {
        insertingBreak = false
      }
    }
    // no editor command: put the <br> in at the range and add the caret filler the browser
    // would keep after a trailing break
    const br = document.createElement('br')
    if (!insertAtCaret(el, br)) return
    let next = br.nextSibling
    while (next && next.nodeType === 3 && next.textContent === '') next = next.nextSibling
    if (!next && br.parentNode)
      br.parentNode.insertBefore(document.createElement('br'), br.nextSibling)
  }
  document.addEventListener(
    'compositionstart',
    () => {
      composing = true
      compEnter = false
    },
    true,
  )
  document.addEventListener(
    'compositionend',
    () => {
      composing = false
    },
    true,
  )
  document.addEventListener(
    'beforeinput',
    (e) => {
      if (!editing || e.target !== editing.el || insertingBreak) return
      const t = e.inputType
      if (t.startsWith('format') || t === 'insertHorizontalRule' || t === 'insertLink') {
        e.preventDefault()
      } else if (t === 'insertParagraph' || t === 'insertLineBreak') {
        e.preventDefault()
        // the Enter that ends an IME composition commits the text, never a line break
        if (composingEnter(e)) {
          compEnter = false
          return
        }
        const el = editing.el
        if (!editing.blockChildren && collapsesSpace(editing.whiteSpace)) insertRealBreak(el)
        else insertPlainText(el, plainFor(editing.whiteSpace, '\n'))
      } else if (
        e.dataTransfer &&
        (t === 'insertFromPaste' || t === 'insertFromDrop' || t === 'insertReplacementText')
      ) {
        e.preventDefault()
        const text = plainFor(editing.whiteSpace, e.dataTransfer.getData('text/plain'))
        if (text) insertPlainText(editing.el, text)
      }
    },
    true,
  )
  /** keys pressed during a text edit: their keyup stays inside the frame as well */
  const editKeys = new Set()
  // Window capture runs ahead of the page's own key listeners (a slide deck turning the page on
  // Space or an arrow): every key typed into an open text edit, and every key the inspector turns
  // into a command, stops here so the page never acts on it. Typing itself is not prevented.
  const hasTextRange = () => {
    const sel = window.getSelection()
    return !!(sel && sel.rangeCount > 0 && !sel.isCollapsed)
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (pressingDeckKey) return
      const shortcutLetter = (ev) => {
        const k = (ev.key || '').toLowerCase()
        if (/^[a-z]$/.test(k)) return k
        if (ev.altKey || ev.isComposing) return ''
        const m = /^Key([A-Z])$/.exec(ev.code || '')
        if (m) return m[1].toLowerCase()
        return (
          {
            ㅠ: 'b',
            ㅑ: 'i',
            ㅋ: 'z',
            ㅛ: 'y',
            ㅏ: 'k',
            ㅊ: 'c',
            ㅌ: 'x',
            ㅍ: 'v',
            ㅇ: 'd',
            ㄹ: 'f',
            ㅗ: 'h',
          }[ev.key] || ''
        )
      }
      if (editing) {
        e.stopPropagation()
        editKeys.add(e.code)
        const mod = (e.metaKey || e.ctrlKey) && !e.altKey
        if (e.isComposing || composing || e.keyCode === 229) {
          // the Enter that ends a Korean composition commits the text, never a line break
          if (e.key === 'Enter' && !mod) compEnter = true
          return
        }
        compEnter = false
        const editLetter = shortcutLetter(e)
        // host commands commit the open edit first, then go out; a composition in progress ignores them
        if (e.key === 'F5') {
          e.preventDefault()
          finishEdit(true)
          const command =
            mode === 'browse'
              ? 'present'
              : e.ctrlKey || e.shiftKey || e.metaKey
                ? 'presentHere'
                : 'present'
          post({ type: 'gx:keyCommand', command })
          return
        }
        if (
          mod &&
          !e.shiftKey &&
          (editLetter === 'f' || (editLetter === 'h' && (e.ctrlKey || (e.metaKey && !onMac()))))
        ) {
          e.preventDefault()
          finishEdit(true)
          post({ type: 'gx:keyCommand', command: editLetter === 'f' ? 'find' : 'replace' })
          return
        }
        if (e.key === 'Escape') {
          // Esc = commit the text and return to the selected state (typed input is not lost, as in
          // Slides); an unchanged run goes out as a cancel and produces no history step
          e.preventDefault()
          finishEdit(true)
        } else if (e.key === 'Enter' && mod) {
          e.preventDefault()
          finishEdit(true)
        } else if (mod && (editLetter === 'b' || editLetter === 'i')) {
          // bold / italic on a range selected inside the edited run: commit the run first, then
          // hand the host the range again (its re-select after the commit cleared it) and the command
          const range = textSelection()
          if (!range) return
          e.preventDefault()
          finishEdit(true)
          post(range)
          post({ type: 'gx:keyCommand', command: editLetter === 'b' ? 'bold' : 'italic' })
        }
        return
      }
      if ((drag || slide) && e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (drag) endDrag(false)
        else endSlide(false)
        return
      }
      const inField = isFieldTarget(e.target)
      // F5 toggles presenting from anywhere in the frame (browse relays it as plain present)
      if (e.key === 'F5') {
        e.preventDefault()
        e.stopPropagation()
        if (mode === 'browse') flushSlides()
        const command =
          mode === 'browse'
            ? 'present'
            : e.ctrlKey || e.shiftKey || e.metaKey
              ? 'presentHere'
              : 'present'
        post({ type: 'gx:keyCommand', command })
        return
      }
      const isSpaceKey = e.key === ' ' || e.code === 'Space' || e.key === 'Spacebar'
      if (mode === 'inspect' && !inField && isSpaceKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const onDeck = !!deckSlides()
        if (onDeck) e.stopPropagation()
        if (!onDeck && e.shiftKey && !drag && !slide && !resizing) {
          // Shift+Space pages up on an ordinary page, as the browser does
          e.preventDefault()
          if (!e.repeat) window.scrollBy(0, -spaceStep())
          return
        }
        if (!drag && !slide && !resizing) {
          e.preventDefault()
          if (!e.repeat) armSpace()
          return
        }
        if (onDeck) {
          e.preventDefault()
          return
        }
      }
      const mod = (e.metaKey || e.ctrlKey) && !e.altKey
      const letter = shortcutLetter(e)
      // the host owns history and zoom; the frame has keyboard focus, so relay the shortcuts
      if (mod && !inField) {
        const hostCommand =
          letter === 'z'
            ? e.shiftKey
              ? 'redo'
              : 'undo'
            : letter === 'y' && !e.shiftKey
              ? 'redo'
              : { '=': 'zoomIn', '+': 'zoomIn', '-': 'zoomOut', _: 'zoomOut', 0: 'zoomReset' }[
                  e.key
                ]
        if (hostCommand) {
          e.preventDefault()
          e.stopPropagation()
          post({ type: 'gx:keyCommand', command: hostCommand })
          return
        }
        if (mode === 'inspect' && !e.shiftKey) {
          if (letter === 'f') {
            e.preventDefault()
            e.stopPropagation()
            post({ type: 'gx:keyCommand', command: 'find' })
            return
          }
          if (letter === 'h' && (e.ctrlKey || (e.metaKey && !onMac()))) {
            e.preventDefault()
            e.stopPropagation()
            post({ type: 'gx:keyCommand', command: 'replace' })
            return
          }
        }
      }
      if (mode === 'inspect' && mod && !inField && !e.shiftKey && !hasTextRange()) {
        const clip = { c: 'copy', x: 'cut', v: 'paste', d: 'duplicate' }[letter]
        const canClip = selected && selected.isConnected
        if (clip && (canClip || (letter === 'v' && !!deckSlides()))) {
          e.preventDefault()
          e.stopPropagation()
          post({ type: 'gx:keyCommand', command: clip })
          return
        }
      }
      if (mode !== 'inspect') {
        if (e.key === 'Escape') {
          // ending the show reloads the page at the slide last reported
          flushSlides()
          post({ type: 'gx:keyCommand', command: 'escape' })
        }
        return
      }
      const onDeck = !inField && !!deckSlides()
      if (onDeck) {
        const deckCommand =
          e.key === 'PageUp'
            ? 'slidePrev'
            : e.key === 'PageDown'
              ? 'slideNext'
              : !selected && e.key === 'Home'
                ? 'slideFirst'
                : !selected && e.key === 'End'
                  ? 'slideLast'
                  : !selected && (e.key === 'ArrowUp' || e.key === 'ArrowLeft')
                    ? 'slidePrev'
                    : !selected && (e.key === 'ArrowDown' || e.key === 'ArrowRight')
                      ? 'slideNext'
                      : null
        if (deckCommand) {
          e.preventDefault()
          e.stopPropagation()
          post({ type: 'gx:keyCommand', command: deckCommand })
          return
        }
      }
      const map = {
        Delete: 'delete',
        Backspace: 'delete',
        ArrowUp: 'prev',
        ArrowDown: 'next',
        ArrowLeft: 'parent',
        ArrowRight: 'child',
        Escape: 'escape',
      }
      const modKey = mod ? { k: 'askAi', b: 'bold', i: 'italic' }[letter] : undefined
      const altKey =
        e.altKey && !mod ? { ArrowUp: 'moveUp', ArrowDown: 'moveDown' }[e.key] : undefined
      const command = modKey || altKey || map[e.key]
      if (command && selected && !inField) {
        e.preventDefault()
        e.stopPropagation()
        post({ type: 'gx:keyCommand', command })
        return
      }
      if (onDeck) {
        // the deck's own shortcuts (Space, N, G, F and the rest) must not run while inspecting
        if (/^(PageUp|PageDown|Home|End|ArrowUp|ArrowDown|ArrowLeft|ArrowRight)$/.test(e.key))
          e.preventDefault()
        e.stopPropagation()
      }
    },
    true,
  )
  const keepEditKey = (e) => {
    if (pressingDeckKey) return
    if (editing || editKeys.has(e.code)) e.stopPropagation()
    else if (mode === 'inspect' && deckSlides() && !isFieldTarget(e.target)) e.stopPropagation()
    if (e.type === 'keyup') editKeys.delete(e.code)
  }
  window.addEventListener('keypress', keepEditKey, true)
  window.addEventListener('keyup', keepEditKey, true)
  window.addEventListener(
    'keyup',
    (e) => {
      if (pressingDeckKey) return
      if (e.key === 'Enter') compEnter = false
      const isSpaceKey = e.key === ' ' || e.code === 'Space' || e.key === 'Spacebar'
      if (!isSpaceKey) return
      if (!spaceHeld) {
        // Shift+Space already paged up on keydown: keep the browser from scrolling again
        if (e.shiftKey && mode === 'inspect' && !isFieldTarget(e.target) && !deckSlides())
          e.preventDefault()
        return
      }
      if (e.target && isFieldTarget(e.target)) return
      const panned = spacePanned
      const onDeck = !!deckSlides()
      releaseSpace()
      spacePanned = false
      // the browser pages down on the Space keyup: the frame owns that key now
      e.preventDefault()
      if (!onDeck && !panned && mode === 'inspect' && !editing)
        window.scrollBy(0, e.shiftKey ? -spaceStep() : spaceStep())
    },
    true,
  )
  // Ctrl/⌘+wheel (and a trackpad pinch, which Chromium reports as ctrl+wheel) zooms the host's
  // preview; the frame swallows wheel events, so relay it with its delta unit.
  // Browse mode (present views) has no zoom control: leave the event alone there.
  document.addEventListener(
    'wheel',
    (e) => {
      if (mode !== 'inspect' || (!e.ctrlKey && !e.metaKey)) return
      e.preventDefault()
      post({ type: 'gx:zoom', delta: e.deltaY, deltaMode: e.deltaMode })
    },
    { passive: false, capture: true },
  )
  let scrollQueued = false
  let refreshRaf = 0
  let refreshGeometryOnly = true
  const scheduleRefresh = (geometryOnly = false) => {
    if (!geometryOnly) refreshGeometryOnly = false
    if (refreshRaf) return
    refreshRaf = window.requestAnimationFrame(() => {
      refreshRaf = 0
      const geomOnly = refreshGeometryOnly
      refreshGeometryOnly = true
      refresh(geomOnly)
    })
  }
  window.addEventListener(
    'scroll',
    (e) => {
      scheduleRefresh(true)
      if (e.target !== document || scrollQueued) return
      scrollQueued = true
      window.requestAnimationFrame(() => {
        scrollQueued = false
        post({ type: 'gx:scroll', y: window.scrollY })
      })
    },
    true,
  )
  window.addEventListener('resize', () => scheduleRefresh(false))
  document.addEventListener('focusout', (e) => {
    if (editing && e.target === editing.el) finishEdit(true)
  })

  // ---- rubber band: drag from a spot that is neither the selection nor text (or anywhere with
  // Alt held), and everything the rectangle fully encloses is selected (the outermost such
  // elements, like a slide editor). Held at an edge of the viewport, the page keeps scrolling. ----
  let band = null
  const BAND_START = 5
  const BAND_EDGE = 32
  /** px per frame toward the edge the pointer rides (0 when it is not near one) */
  const edgeStep = (pos, size) => {
    const edge = BAND_EDGE * ui
    const step = 20 * ui
    if (pos < edge) return -Math.ceil((Math.min(edge, edge - pos) / edge) * step)
    if (pos > size - edge) return Math.ceil((Math.min(edge, pos - (size - edge)) / edge) * step)
    return 0
  }
  const drawBand = () => {
    const r = bandRect(band, band.at.x, band.at.y)
    band.box.style.left = `${r.left}px`
    band.box.style.top = `${r.top}px`
    band.box.style.width = `${r.right - r.left}px`
    band.box.style.height = `${r.bottom - r.top}px`
  }
  const bandScroll = () => {
    if (!band || !band.box) return
    band.frame = 0
    const dx = edgeStep(band.at.x, window.innerWidth)
    const dy = edgeStep(band.at.y, window.innerHeight)
    if (!dx && !dy) return
    const before = [window.scrollX, window.scrollY]
    window.scrollBy(dx, dy)
    // the page can scroll no further: stop asking every frame
    if (window.scrollX === before[0] && window.scrollY === before[1]) return
    drawBand()
    band.frame = window.requestAnimationFrame(bandScroll)
  }
  /** within this of a side of the page, the band reaches that side: a row as wide as the page
   * can only be enclosed by a band that starts on its very first pixel otherwise */
  const BAND_SNAP = 16
  const bandRect = (from, x, y) => {
    const x0 = from.x - window.scrollX
    const y0 = from.y - window.scrollY
    // the visible page, without the scrollbar
    const width = document.documentElement.clientWidth
    let left = Math.min(x0, x)
    let right = Math.max(x0, x)
    if (left < BAND_SNAP * ui) left = Math.min(left, 0)
    if (width - right < BAND_SNAP * ui) right = Math.max(right, width)
    return { left, top: Math.min(y0, y), right, bottom: Math.max(y0, y) }
  }
  const enclosedBy = (r) => {
    const out = []
    const walk = (parent) => {
      for (const el of parent.children) {
        if (isOwn(el) || out.length >= 200) continue
        const b = el.getBoundingClientRect()
        const sized = b.width > 0 && b.height > 0
        // half a pixel of slack: a box laid out at a fraction sits on the band's snapped edge
        const inside =
          sized &&
          b.left >= r.left - 0.5 &&
          b.right <= r.right + 0.5 &&
          b.top >= r.top - 0.5 &&
          b.bottom <= r.bottom + 0.5
        if (inside && sidOf(el) !== null) out.push(el)
        // a box of no size (display: contents) can still hold boxes that are enclosed
        else if (
          !ATOMIC.has(el.tagName.toLowerCase()) &&
          (!sized || (b.right > r.left && b.left < r.right && b.bottom > r.top && b.top < r.bottom))
        )
          walk(el)
      }
    }
    if (document.body) walk(document.body)
    return out
  }
  const endBand = (commit, x, y) => {
    const done = band
    band = null
    if (!done || !done.box) return
    if (done.frame) window.cancelAnimationFrame(done.frame)
    done.box.remove()
    document.documentElement.removeAttribute(`${MARK}-banding`)
    post({ type: 'gx:drag', active: false })
    if (!commit) return
    const found = enclosedBy(bandRect(done, x, y))
    // with shift / ctrl the band adds to what is selected, like the click does
    const kept = done.additive && selected ? [selected, ...extras] : []
    const next = [
      ...kept.filter((k) => !found.some((f) => f.contains(k) || k.contains(f))),
      ...found,
    ]
    if (!next.length) {
      select(null, true)
      return
    }
    const [first, ...rest] = next
    if (first !== selected) select(first, true)
    setExtras(rest, true)
  }
  document.addEventListener(
    'mousedown',
    (e) => {
      if (spaceHeld || pan) return
      band = null
      // a new press: a click still owed to the last drag never came and must not eat this one
      swallowClick = false
      if (!selecting() || editing || e.button !== 0 || isOwn(e.target)) return
      if (e.altKey) {
        // Alt: a band from anywhere, so a page made of text and full-width boxes still has a
        // place to start one. No word selection or native drag starts under it.
        e.preventDefault()
      } else {
        const el = targetOf(e.target)
        // pressing the selection drags it; pressing words is for the text
        if (el && (el === selected || extras.includes(el))) return
        if (el && overText(el, e.clientX, e.clientY)) return
      }
      band = {
        x: e.clientX + window.scrollX,
        y: e.clientY + window.scrollY,
        at: { x: e.clientX, y: e.clientY },
        additive: e.shiftKey || e.metaKey || e.ctrlKey,
        box: null,
        frame: 0,
      }
    },
    true,
  )
  document.addEventListener(
    'mousemove',
    (e) => {
      if (!band) return
      if (!(e.buttons & 1)) return endBand(false)
      if (!band.box) {
        // the pointer's own travel, not the band's (a snapped side would start it at once)
        const dx = Math.abs(e.clientX + window.scrollX - band.x)
        const dy = Math.abs(e.clientY + window.scrollY - band.y)
        if (dx < BAND_START * ui && dy < BAND_START * ui) return
        band.box = document.createElement('div')
        band.box.setAttribute(MARK, '')
        band.box.setAttribute(`${MARK}-band`, '')
        document.documentElement.appendChild(band.box)
        document.documentElement.setAttribute(`${MARK}-banding`, '')
        const native = window.getSelection()
        if (native) native.removeAllRanges()
        hover(null)
        post({ type: 'gx:drag', active: true })
      }
      e.preventDefault()
      band.at = { x: e.clientX, y: e.clientY }
      drawBand()
      if (!band.frame) bandScroll()
    },
    true,
  )
  document.addEventListener(
    'mouseup',
    (e) => {
      if (!band || !band.box) {
        band = null
        return
      }
      // the click that follows this release belongs to the band, not to what is under it
      swallowClick = true
      endBand(true, e.clientX, e.clientY)
    },
    true,
  )

  // ---- paper view: the same DOM, fragmented into the pages it prints on ----
  // The root becomes a one-column multicol whose rows are page content boxes, so the
  // breaks are decided by Chromium's own fragmentation, the engine print runs on.
  // The frame is exactly as wide as the content box (the host draws the side margins):
  // vw and width queries then resolve as they do on a printed page.
  let paper = null
  const PAGE_BREAKS = new Set(['page', 'left', 'right', 'recto', 'verso'])
  /** `print` holds and `screen` fails while the page is shown on paper. Only the media type is
   * swapped (`tty` never matches): a leading `not` negates the whole query, so it has to keep
   * negating the same conditions. */
  const printMediaText = (text) => text.replace(/\bprint\b/gi, 'all').replace(/\bscreen\b/gi, 'tty')
  const eachMediaList = (visit) => {
    const walk = (rules) => {
      for (const rule of rules) {
        if (rule.media) visit(rule.media)
        if (rule.cssRules) walk(rule.cssRules)
        // @import: its sheet is same-origin or the read throws like any foreign sheet
        if (rule.styleSheet) walk(rule.styleSheet.cssRules)
      }
    }
    for (const sheet of document.styleSheets) {
      if (sheet.ownerNode && isOwn(sheet.ownerNode)) continue
      try {
        visit(sheet.media)
        walk(sheet.cssRules)
      } catch {
        // a cross-origin stylesheet keeps its rules to itself: it stays as on screen
      }
    }
  }
  /** a forced page break is no break at all inside a multicol: restate each one as a column break */
  const breakRules = () => {
    const out = []
    const forced = []
    for (const el of document.querySelectorAll(`[${SID}]`)) {
      const c = window.getComputedStyle(el)
      const d = []
      if (PAGE_BREAKS.has(c.breakBefore)) {
        d.push('break-before: column !important')
        forced.push(el)
      } else if (c.breakBefore === 'avoid-page') d.push('break-before: avoid !important')
      if (PAGE_BREAKS.has(c.breakAfter)) d.push('break-after: column !important')
      else if (c.breakAfter === 'avoid-page') d.push('break-after: avoid !important')
      if (c.breakInside === 'avoid-page') d.push('break-inside: avoid !important')
      if (d.length) out.push(`[${SID}="${el.getAttribute(SID)}"] { ${d.join('; ')}; }`)
    }
    return { css: out.join('\n'), forced }
  }
  /** the colour print fills the whole sheet with: the canvas background, margins included */
  const sheetColor = () => {
    for (const el of [document.documentElement, document.body]) {
      const c = el ? window.getComputedStyle(el).backgroundColor : ''
      if (/^rgba?\(/.test(c) && !/^rgba\([^)]*,\s*0\)$/.test(c)) return c
    }
    return 'rgb(255, 255, 255)'
  }
  const paintPaper = () => {
    const { width, height, marginTop, marginBottom, gap, desk, ink } = paper.layout
    const sheet = marginTop + height + marginBottom
    const period = sheet + gap
    paper.style.textContent = `
      html:root {
        display: block !important; box-sizing: content-box !important;
        width: ${width}px !important; min-width: 0 !important; max-width: none !important;
        height: auto !important; min-height: 0 !important; max-height: none !important;
        margin: 0 !important; border: 0 !important;
        padding: ${gap + marginTop}px 0 ${marginBottom + gap}px !important;
        columns: auto 1 !important; column-gap: 0 !important; column-rule: none !important;
        column-height: ${height}px !important; column-wrap: wrap !important;
        row-gap: ${marginBottom + gap + marginTop}px !important; column-fill: auto !important;
        scrollbar-width: none !important;
        background: repeating-linear-gradient(to bottom, ${paper.sheet} 0, ${paper.sheet} ${sheet}px, ${desk} ${sheet}px, ${desk} ${period}px)
          0 ${gap}px / 100% ${Math.max(1, paper.pages) * period - gap}px no-repeat ${desk} !important;
      }
      [${MARK}-pageno] { position: absolute; left: 0; width: ${width}px; height: ${gap}px; font: 11px/${gap}px -apple-system, system-ui, sans-serif; text-align: center; color: ${ink}; pointer-events: none; user-select: none; }
      ${paper.rules}`
    paper.labels.forEach((el, i) => {
      el.style.top = `${gap + i * period + sheet}px`
      el.textContent = `${i + 1} / ${paper.pages}`
    })
  }
  /** rows of the root multicol: every one is a full page tall, the last included */
  const countPages = () => {
    if (!paper) return
    const { height, marginTop, marginBottom, gap } = paper.layout
    const rowGap = marginBottom + gap + marginTop
    const flow =
      document.documentElement.getBoundingClientRect().height -
      (gap + marginTop) -
      (marginBottom + gap)
    const pages = Math.max(1, Math.round((flow + rowGap) / (height + rowGap)))
    if (pages === paper.pages) return
    paper.pages = pages
    while (paper.labels.length > pages) paper.labels.pop().remove()
    while (paper.labels.length < pages) {
      const el = document.createElement('div')
      el.setAttribute(MARK, '')
      el.setAttribute(`${MARK}-pageno`, '')
      document.documentElement.appendChild(el)
      paper.labels.push(el)
    }
    paintPaper()
    post({ type: 'gx:paged', pages, sheet: paper.sheet })
    refresh()
  }
  const clearPaper = () => {
    if (!paper) return
    paper.observer.disconnect()
    paper.style.remove()
    for (const el of paper.labels) el.remove()
    for (const [list, text] of paper.media) list.mediaText = text
    paper = null
  }
  /** How the pages came out, for the host to put in words: how full each one is, the element
   * that begins it, where the document forces a break and what a page boundary cuts in two. */
  const measurePaper = () => {
    countPages()
    const { height, marginTop, marginBottom, gap } = paper.layout
    const period = marginTop + height + marginBottom + gap
    const pages = paper.pages
    const pageOf = (y) =>
      Math.max(0, Math.min(pages - 1, Math.floor((y + window.scrollY - gap) / period)))
    const fill = new Array(pages).fill(0)
    // a container's fragment runs to the foot of its page whether or not anything is in it:
    // only what has no element inside (and loose text) says how far the content reaches
    const reach = (rect) => {
      if (!rect.width && !rect.height) return
      const page = pageOf(rect.top + 0.5)
      const used = (rect.bottom + window.scrollY - (gap + marginTop + page * period)) / height
      if (used > fill[page]) fill[page] = Math.min(1, used)
    }
    const range = document.createRange()
    const starts = new Array(pages).fill(null)
    const span = new Map()
    for (const el of document.body ? document.body.querySelectorAll('*') : []) {
      if (isOwn(el)) continue
      const rects = el.getClientRects()
      if (!rects.length) continue
      if (!el.childElementCount) for (const r of rects) reach(r)
      else
        for (const node of el.childNodes) {
          if (node.nodeType !== 3 || !node.textContent.trim()) continue
          range.selectNodeContents(node)
          for (const r of range.getClientRects()) reach(r)
        }
      const sid = sidOf(el)
      // a box of no size (symbol sheets, anchors) is on no page in particular
      if (sid === null || !Array.from(rects).some((r) => r.width && r.height)) continue
      const from = pageOf(rects[0].top + 0.5)
      const to = pageOf(rects[rects.length - 1].bottom - 0.5)
      span.set(el, [sid, from, Math.max(from, to)])
      if (starts[from] === null) starts[from] = sid
    }
    const splits = []
    for (const [el, [sid, from, to]] of span) {
      if (from === to) continue
      // the innermost one is the thing actually cut; its ancestors merely contain it
      const inner = Array.from(el.children).some((c) => {
        const s = span.get(c)
        return s && s[1] !== s[2]
      })
      if (!inner) splits.push([sid, from, to])
    }
    const breaks = paper.forced
      .filter((el) => span.has(el))
      .map((el) => [span.get(el)[0], span.get(el)[1]])
    return {
      pages,
      fill: fill.map((v) => Math.round(v * 100) / 100),
      starts,
      splits: splits.slice(0, 40),
      breaks: breaks.slice(0, 200),
    }
  }
  /** fonts and pictures still on their way would move every break after them */
  const whenSettled = () => {
    const loaded =
      document.readyState === 'complete'
        ? Promise.resolve()
        : new Promise((resolve) => window.addEventListener('load', resolve, { once: true }))
    const fonts = document.fonts ? document.fonts.ready : Promise.resolve()
    const cap = new Promise((resolve) => window.setTimeout(resolve, 4000))
    return Promise.race([Promise.all([loaded, fonts]), cap])
  }
  const PAPER_LENGTHS = ['width', 'height', 'marginTop', 'marginBottom', 'gap']
  /** the host's layout, or null when a field is not what the host sends */
  const paperLayout = (p) => {
    if (!p || typeof p !== 'object') return null
    if (!PAPER_LENGTHS.every((k) => Number.isFinite(p[k]) && p[k] >= 0)) return null
    if (!p.width || !p.height) return null
    const colour = (v) => typeof v === 'string' && /^[#\w\s(),.%/-]+$/.test(v)
    return colour(p.desk) && colour(p.ink) ? p : null
  }
  const applyPaper = (layout) => {
    if (paper && layout && PAPER_LENGTHS.every((k) => paper.layout[k] === layout[k])) {
      // only the chrome colours moved (theme switch): the layout, and the reader's place in it, stay
      paper.layout = layout
      paintPaper()
      return
    }
    clearPaper()
    if (!layout) {
      refresh()
      return
    }
    const media = []
    eachMediaList((list) => {
      const text = list.mediaText
      const next = printMediaText(text)
      if (next === text) return
      media.push([list, text])
      list.mediaText = next
    })
    // both read the document as print styles it, before the root is turned into pages
    const sheet = sheetColor()
    const { css: rules, forced } = breakRules()
    const style = document.createElement('style')
    style.setAttribute(MARK, '')
    document.documentElement.appendChild(style)
    paper = {
      layout,
      media,
      sheet,
      rules,
      forced,
      style,
      labels: [],
      pages: 0,
      // fonts and images arriving later move the breaks: every added or dropped row resizes the root
      observer: new window.ResizeObserver(countPages),
    }
    paintPaper()
    countPages()
    paper.observer.observe(document.documentElement)
  }

  // ---- slides: a deck shown a slide at a time (or stacked, a screen each). The host lists them
  // beside the preview and asks for one; they are found in the live DOM, so slides a script builds
  // count as well. None of this is markup, so none of it can reach the source. ----
  const SLIDE_SELECTOR = '.slide, [data-slide]'
  /** classes deck libraries and hand-made decks put on the slide on show */
  const SHOWN_CLASSES = [
    'active',
    'current',
    'present',
    'is-active',
    'is-current',
    'swiper-slide-active',
    'remark-visible',
    'bespoke-marp-active',
    'bespoke-active',
  ]
  /** a deck's own keys, tried in this order until one turns the slide: [key, code, keyCode] */
  const NEXT_KEYS = [
    ['ArrowRight', 'ArrowRight', 39],
    ['PageDown', 'PageDown', 34],
    [' ', 'Space', 32],
    ['ArrowDown', 'ArrowDown', 40],
  ]
  const PREV_KEYS = [
    ['ArrowLeft', 'ArrowLeft', 37],
    ['PageUp', 'PageUp', 33],
    ['ArrowUp', 'ArrowUp', 38],
  ]
  /** the key that turned this deck last time, per direction */
  const deckKeys = { next: null, prev: null }
  const isOverlay = (el) => !!el.closest(`[${MARK}]`)
  const revealSlides = () => document.querySelector('.reveal .slides')
  /**
   * other names a slide goes by: swiper-slide, bespoke-slide, slide-3, slide-container and the
   * like. Not slides, slide-title or slide-content: those are the row or a part of one.
   */
  const SLIDE_NAME = /(^|[-_])slide([-_]?\d+|[-_]?(container|wrapper|page|frame|item|section))?$/i
  const named = (el) => Array.from(el.classList).some((c) => SLIDE_NAME.test(c))
  const content = (root) =>
    Array.from(root.children).filter(
      (el) => !isOverlay(el) && !/^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|LINK|META)$/.test(el.tagName),
    )
  /** the part of the viewport the element covers, as fractions of its width and height */
  const cover = (el) => {
    const r = el.getBoundingClientRect()
    const w = Math.min(r.right, window.innerWidth) - Math.max(r.left, 0)
    const h = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0)
    return w > 0 && h > 0 ? { w: w / window.innerWidth, h: h / window.innerHeight } : { w: 0, h: 0 }
  }
  /** hidden, faded out, or moved off the screen to the side */
  const putAway = (el) => {
    const style = window.getComputedStyle(el)
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      parseFloat(style.opacity) < 0.1
    )
      return true
    const r = el.getBoundingClientRect()
    return r.width === 0 || r.height === 0 || r.right <= 0 || r.left >= window.innerWidth
  }
  /** the slide on show fills the screen, as a deck's does and a carousel on a page's does not */
  const fillsScreen = (group, part) =>
    group.some((el) => {
      if (shownArea(el) === 0) return false
      const c = cover(el)
      return c.w >= part && c.h >= part
    })
  /** the largest row of siblings; a row inside a member of another row is part of that member */
  const largestRow = (els) => {
    const groups = new Map()
    for (const el of els) {
      const parent = el.parentElement
      if (!parent || isOverlay(el)) continue
      const group = groups.get(parent) || []
      group.push(el)
      groups.set(parent, group)
    }
    const rows = Array.from(groups.values()).filter((group) => group.length >= 2)
    const inner = (group) =>
      rows.some((other) => other !== group && other.some((el) => el.contains(group[0])))
    let best = []
    for (const group of rows) if (group.length > best.length && !inner(group)) best = group
    return best
  }
  /**
   * no name at all: a row of like elements on the page's main column, one shown at a time and
   * that one filling the screen. A tab strip's panels are not slides.
   */
  const oneAtATime = () => {
    let root = document.body
    for (let depth = 0; root && depth < 4; depth++) {
      const children = content(root)
      const byTag = new Map()
      for (const el of children) byTag.set(el.tagName, [...(byTag.get(el.tagName) || []), el])
      for (const group of byTag.values()) {
        if (group.length < 2 || group.length * 2 < children.length) continue
        if (root.querySelector('[role="tablist"]')) continue
        const shown = group.filter((el) => shownArea(el) > 0)
        if (shown.length < 1 || shown.length > 2 || shown.length === group.length) continue
        // the rest put away, not just further down the page
        if (group.every((el) => shown.includes(el) || putAway(el)) && fillsScreen(shown, 0.6))
          return group
      }
      // down into the one child that holds the page (a wrapper, a stage)
      let next = null
      for (const el of children) {
        const c = cover(el)
        if (c.w >= 0.8 && c.h >= 0.8) next = next ? null : el
      }
      root = children.length === 1 ? children[0] : next
    }
    return []
  }
  const findSlides = () => {
    const reveal = revealSlides()
    if (reveal) {
      const sections = Array.from(reveal.children).filter((el) => el.tagName === 'SECTION')
      if (sections.length >= 2) return sections
    }
    // tools that name their slides their own way: impress.js steps, Marp's pages
    const impress = document.querySelector('#impress')
    if (impress) {
      const steps = largestRow(impress.querySelectorAll('.step'))
      if (steps.length) return steps
    }
    const marp = largestRow(document.querySelectorAll('svg[data-marpit-svg]'))
    if (marp.length) return marp
    // named slides
    const plain = largestRow(document.querySelectorAll(SLIDE_SELECTOR))
    if (plain.length) return plain
    const others = largestRow(
      Array.from(document.querySelectorAll('[class*="slide" i]')).filter(
        // swiper's loop copies are not slides of their own
        (el) => named(el) && !el.classList.contains('swiper-slide-duplicate'),
      ),
    )
    if (others.length && fillsScreen(others, 0.5)) return others
    // unnamed: sections a screen tall each, straight under <body> or under its single wrapper
    const top = content(document.body)
    for (const root of top.length === 1 ? [document.body, top[0]] : [document.body]) {
      const sections = content(root).filter((el) => el.tagName === 'SECTION')
      if (sections.length < 2) continue
      const shown = sections.filter((el) => window.getComputedStyle(el).display !== 'none')
      const screen = window.innerHeight * 0.9
      if (shown.length && shown.every((el) => el.getBoundingClientRect().height >= screen))
        return sections
    }
    return oneAtATime()
  }
  /** the slides of a deck the page pages through, or null when the page is no deck */
  const deckSlides = () => {
    if (paper) return null
    const slides = findSlides()
    return slides.length >= 2 ? slides : null
  }
  /** how much of the slide the viewport shows; a hidden or faded-out slide shows nothing */
  const shownArea = (el) => {
    const style = window.getComputedStyle(el)
    // an opacity the engine leaves unset is a shown slide, not a faded one
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      parseFloat(style.opacity) < 0.1
    )
      return 0
    const r = el.getBoundingClientRect()
    const w = Math.min(r.right, window.innerWidth) - Math.max(r.left, 0)
    const h = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0)
    return w > 0 && h > 0 ? w * h : 0
  }
  const currentSlide = (slides) => {
    const reveal = window.Reveal
    if (revealSlides() && reveal && typeof reveal.getIndices === 'function') {
      const at = reveal.getIndices()
      if (at && Number.isInteger(at.h)) return Math.max(0, Math.min(at.h, slides.length - 1))
    }
    // a class only the shown slide carries says it before a fade or a slide-in has finished
    const marked = slides.filter((el) => SHOWN_CLASSES.some((c) => el.classList.contains(c)))
    if (marked.length === 1) return slides.indexOf(marked[0])
    let best = 0
    let bestArea = 0
    slides.forEach((el, i) => {
      const area = shownArea(el)
      if (area > bestArea) {
        best = i
        bestArea = area
      }
    })
    return best
  }
  /** slides laid out one under another: the page scrolls from one to the next */
  const stacked = (slides) => {
    const rects = slides.map((el) => el.getBoundingClientRect())
    if (rects.some((r) => r.height === 0)) return false
    return rects.every((r, i) => i === 0 || r.top >= rects[i - 1].bottom - 1)
  }
  /**
   * slides side by side in a row that scrolls sideways. A row that is moved by a transform
   * instead is left to the deck: scrolling its clipped box would tear its layout.
   */
  const sideways = (slides) => {
    const parent = slides[0].parentElement
    if (!parent || !/^(auto|scroll)$/.test(window.getComputedStyle(parent).overflowX)) return false
    const rects = slides.map((el) => el.getBoundingClientRect())
    if (rects.some((r) => r.width === 0)) return false
    return rects.every((r, i) => i === 0 || r.left >= rects[i - 1].right - 1)
  }
  /** a deck library's own way to a slide, when the page has one */
  const deckApi = (slides, index) => {
    const reveal = window.Reveal
    if (revealSlides() && reveal && typeof reveal.slide === 'function') {
      reveal.slide(index)
      return true
    }
    const impress = typeof window.impress === 'function' && document.querySelector('#impress')
    if (impress && impress.contains(slides[0])) {
      const api = window.impress()
      if (api && typeof api.goto === 'function') {
        api.goto(slides[index])
        return true
      }
    }
    const holder = slides[0].closest('.swiper, .swiper-container')
    const swiper = holder && holder.swiper
    if (swiper && typeof swiper.slideTo === 'function') {
      const loop = swiper.params && swiper.params.loop
      if (loop && typeof swiper.slideToLoop === 'function') swiper.slideToLoop(index)
      else swiper.slideTo(index)
      return true
    }
    return false
  }
  /** an ancestor of el carries a transform scale (rotation / translation alone does not count) */
  const ancestorScaled = (el) => {
    for (let cur = el; cur && cur.nodeType === 1; cur = cur.parentElement) {
      const t = window.getComputedStyle(cur).transform
      if (!t || t === 'none') continue
      const m = /^matrix\(([^)]+)\)$/.exec(t)
      if (m) {
        const n = m[1].split(',').map(Number)
        if (n.length !== 6) continue
        if (
          Math.abs(Math.hypot(n[0], n[1]) - 1) > 1e-4 ||
          Math.abs(Math.hypot(n[2], n[3]) - 1) > 1e-4
        )
          return true
        continue
      }
      const m3 = /^matrix3d\(([^)]+)\)$/.exec(t)
      if (m3) {
        const n = m3[1].split(',').map(Number)
        if (n.length !== 16) continue
        if (
          Math.abs(Math.hypot(n[0], n[1], n[2]) - 1) > 1e-4 ||
          Math.abs(Math.hypot(n[4], n[5], n[6]) - 1) > 1e-4
        )
          return true
        continue
      }
      // a non-browser computed style keeps the function string as written
      const s = /scale[XYZ]?\(\s*([-\d.]+)/.exec(t)
      if (s && Math.abs(Math.abs(parseFloat(s[1])) - 1) > 1e-4) return true
      if (/\bscale[XYZ]?\(/.test(t) && !s) return true
    }
    return false
  }
  /** the slide's own layout px: offsetWidth / offsetHeight, falling back to its box when unlaid */
  const slideLayoutSize = (el) => {
    const r = el.getBoundingClientRect()
    return {
      width: el.offsetWidth > 0 ? el.offsetWidth : r.width,
      height: el.offsetHeight > 0 ? el.offsetHeight : r.height,
    }
  }
  /** the document scrolls beyond what the shown slide itself overflows */
  const documentScrolls = (size) => {
    const doc = document.scrollingElement || document.documentElement
    const root = document.documentElement
    const viewW = window.innerWidth
    const viewH = window.innerHeight
    const scrollW = Math.max(doc ? doc.scrollWidth || 0 : 0, root ? root.scrollWidth || 0 : 0)
    const scrollH = Math.max(doc ? doc.scrollHeight || 0 : 0, root ? root.scrollHeight || 0 : 0)
    // a slide larger than the window makes the document overflow on its own: that is the fixed
    // canvas the host gives the frame, not a page that scrolls. The allowance covers the default
    // body margin around the slide, so sizing the frame to the canvas cannot flip this to null.
    const extraW = scrollW - Math.max(viewW, size.width)
    const extraH = scrollH - Math.max(viewH, size.height)
    return extraW > 24 || extraH > 24
  }
  /** the size one slide is laid out at, or null when the deck scrolls from slide to slide */
  const deckCanvas = (slides) => {
    if (!slides.length) return null
    if (stacked(slides) || sideways(slides)) return null
    const shown = slides[currentSlide(slides)] || slides[0]
    if (!shown) return null
    const size = slideLayoutSize(shown)
    if (!(size.width > 0) || !(size.height > 0)) return 'viewport'
    if (documentScrolls(size)) return null
    const differs =
      Math.abs(size.width - window.innerWidth) > 2 || Math.abs(size.height - window.innerHeight) > 2
    if (differs || ancestorScaled(shown))
      return { width: Math.round(size.width), height: Math.round(size.height) }
    return 'viewport'
  }
  /** put back sideways/vertical scroll offsets an overflow-hidden deck wrapper picked up */
  const keepDeckStill = (target) => {
    const slides = deckSlides()
    if (!slides || deckCanvas(slides) === null) return false
    const at =
      (target && slides.find((el) => el === target || el.contains(target))) ||
      slides[currentSlide(slides)]
    if (!at) return true
    for (let cur = at.parentElement; cur; cur = cur.parentElement) {
      const cs = window.getComputedStyle(cur)
      const scrollsX = /^(auto|scroll)$/.test(cs.overflowX)
      const scrollsY = /^(auto|scroll)$/.test(cs.overflowY)
      if (!scrollsX && cur.scrollLeft) cur.scrollLeft = 0
      if (!scrollsY && cur.scrollTop) cur.scrollTop = 0
    }
    return true
  }
  /** a key the frame hands the deck itself: the inspector's own key handling stays out of it */
  let pressingDeckKey = false
  const pressDeckKey = ([key, code, keyCode]) => {
    // a deck ignores its keys while focus sits in an open editable: step it with focus on body
    // and put the caret back afterwards
    const active = document.activeElement
    const editable =
      active &&
      active !== document.body &&
      (active.isContentEditable ||
        (active.closest && active.closest('[contenteditable]')) ||
        /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName))
    if (editable && active.blur) active.blur()
    pressingDeckKey = true
    try {
      for (const type of ['keydown', 'keyup'])
        document.body.dispatchEvent(
          new window.KeyboardEvent(type, {
            key,
            code,
            keyCode,
            which: keyCode,
            bubbles: true,
            cancelable: true,
          }),
        )
    } finally {
      pressingDeckKey = false
      if (editable && active.isConnected && active.focus) active.focus({ preventScroll: true })
    }
  }
  /** the deck answered: a slide, the row they sit in or the page above them changed */
  const deckMoved = (records, slides) =>
    records.some((r) => {
      const t = r.target
      if (t.nodeType !== 1 || isOverlay(t)) return false
      if (r.type === 'childList') return t === slides[0].parentElement
      return slides.includes(t) || t.contains(slides[0])
    })
  const pause = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms))
  /** one slide on with the deck's own key; false when no key moved it */
  const stepDeck = async (slides, forward) => {
    const way = forward ? 'next' : 'prev'
    const keys = deckKeys[way] ? [deckKeys[way]] : forward ? NEXT_KEYS : PREV_KEYS
    for (const key of keys) {
      const watch = new window.MutationObserver(() => {})
      watch.observe(document.documentElement, { attributes: true, childList: true, subtree: true })
      pressDeckKey(key)
      let moved = deckMoved(watch.takeRecords(), slides)
      // a deck may turn on the next frame rather than inside its key handler
      if (!moved) {
        await pause(60)
        moved = deckMoved(watch.takeRecords(), slides)
      }
      watch.disconnect()
      if (moved) {
        deckKeys[way] = key
        return true
      }
    }
    return false
  }
  /** last resort for a deck no key turns: move the classes only the shown slide carries */
  const swapShown = (slides, to) => {
    const from = slides[currentSlide(slides)]
    if (!from || from === to) return
    const others = slides.filter((el) => el !== from)
    const own = Array.from(from.classList).filter(
      (c) => !others.some((el) => el.classList.contains(c)),
    )
    for (const c of own) {
      from.classList.remove(c)
      to.classList.add(c)
    }
  }
  const afterFrames = (fn) => {
    const raf =
      typeof window.requestAnimationFrame === 'function'
        ? window.requestAnimationFrame.bind(window)
        : (cb) => window.setTimeout(cb, 16)
    raf(() => raf(fn))
  }
  const turnTo = async (index, notify) => {
    await whenSettled()
    const slides = findSlides()
    if (!slides[index]) {
      if (notify) afterFrames(() => post({ type: 'gx:landed', index }))
      return
    }
    const isStacked = stacked(slides)
    const isSideways = !isStacked && sideways(slides)
    if (!isStacked && !isSideways && currentSlide(slides) === index) {
      // already on show: nothing to turn, but the host still hears that it landed
    } else if (deckApi(slides, index)) {
      // done by the deck's own library
    } else if (isStacked) {
      if (slides[index].scrollIntoView) slides[index].scrollIntoView({ block: 'start' })
    } else if (isSideways) {
      if (slides[index].scrollIntoView)
        slides[index].scrollIntoView({ block: 'nearest', inline: 'start' })
    } else {
      // the deck's own keys keep its idea of the current slide in step with what it shows
      let at = currentSlide(slides)
      while (at !== index) {
        const forward = index > at
        if (!(await stepDeck(slides, forward))) break
        at += forward ? 1 : -1
      }
      if (at !== index) swapShown(slides, slides[index])
    }
    refresh()
    scheduleSlides(0)
    // two frames on, the chosen slide is the one on show; a deck's entry animation is not waited for
    if (notify) afterFrames(() => post({ type: 'gx:landed', index }))
    window.setTimeout(() => scheduleSlides(0), 600)
  }
  let slideQueue = Promise.resolve()
  let slidePending = 0
  const goToSlide = (index, notify = true) => {
    slidePending++
    const run = slideQueue.then(() => turnTo(index, notify)).catch(() => undefined)
    slideQueue = run.finally(() => {
      slidePending--
    })
  }
  /** run `fn` right away, or after every move already queued for the deck has landed */
  const afterSlides = (fn) => {
    if (!slidePending) {
      fn()
      return
    }
    slideQueue = slideQueue.then(fn).catch(() => undefined)
  }
  let slideReport = ''
  let slideTimer = null
  const reportSlides = () => {
    slideTimer = null
    // the paper view has its own rail
    if (paper) return
    const slides = findSlides()
    const report = {
      count: slides.length,
      current: slides.length ? currentSlide(slides) : 0,
      width: Math.round(window.innerWidth),
      height: Math.round(window.innerHeight),
      sids: slides.map((el) => sidOf(el)),
      canvas: deckCanvas(slides),
    }
    const key = JSON.stringify(report)
    if (key === slideReport) return
    slideReport = key
    post({ type: 'gx:slides', ...report })
  }
  const scheduleSlides = (delay = 150) => {
    if (slideTimer === null) slideTimer = window.setTimeout(reportSlides, delay)
  }
  /** a turn still waiting to be reported goes out now, ahead of a message the host acts on */
  const flushSlides = () => {
    if (slideTimer === null) return
    window.clearTimeout(slideTimer)
    reportSlides()
  }
  // a deck turns its slides through classes and styles; the inspector's own boxes do not count
  new window.MutationObserver((records) => {
    if (records.some((r) => r.target.nodeType === 1 && !isOverlay(r.target))) scheduleSlides()
  }).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'style', 'hidden', 'aria-hidden'],
    childList: true,
    subtree: true,
  })
  window.addEventListener('scroll', () => scheduleSlides(), true)
  window.addEventListener('resize', () => scheduleSlides())
  whenSettled().then(() => scheduleSlides(0))

  window.addEventListener('message', (e) => {
    const msg = e.data
    if (!msg || typeof msg.type !== 'string') return
    switch (msg.type) {
      case 'gx:select': {
        select(msg.sid === null ? null : bySid(msg.sid), false)
        if (selected) {
          // a deck with its own canvas must not be scrolled by selecting inside it
          if (!keepDeckStill(selected) && selected.scrollIntoView)
            selected.scrollIntoView({ block: 'nearest' })
          postRect()
        }
        break
      }
      case 'gx:selectExtra':
        // after a reload: the rest of the selection the host still holds
        if (selected && Array.isArray(msg.sids))
          setExtras(
            msg.sids.map((sid) => bySid(sid)).filter((el) => el && el !== selected),
            false,
          )
        break
      case 'gx:previewStyle': {
        // live preview only: the host commits the same declarations to the source afterwards
        const el = bySid(msg.sid)
        if (!el) break
        for (const [prop, val] of Object.entries(msg.styles)) {
          if (val === null) el.style.removeProperty(prop)
          else el.style.setProperty(prop, val)
        }
        refresh()
        break
      }
      case 'gx:highlight':
        for (const { box } of highlightBoxes) box.remove()
        highlightBoxes = msg.sids
          .map((sid) => bySid(sid))
          .filter(Boolean)
          .map((el) => {
            // the host's mark colours: the page cannot read the app's tokens
            const box = overlay('highlight')
            if (typeof msg.fill === 'string') box.style.setProperty('--gx-ai-bg', msg.fill)
            if (typeof msg.line === 'string') box.style.setProperty('--gx-ai-line', msg.line)
            return { box, el }
          })
        refresh()
        // pictures and fonts still loading move the boxes they mark
        whenSettled().then(refresh)
        break
      case 'gx:mark':
        for (const { pin } of markPins) pin.remove()
        markPins = msg.marks
          .map(({ sid, label }) => ({ el: bySid(sid), sid, label }))
          .filter(({ el }) => el)
          .map(({ el, sid, label }) => {
            const pin = document.createElement('div')
            pin.setAttribute(MARK, '')
            pin.setAttribute(`${MARK}-pin`, '')
            pin.textContent = label
            pin.addEventListener('click', (e) => {
              e.preventDefault()
              e.stopPropagation()
              post({ type: 'gx:markClick', sid })
            })
            document.documentElement.appendChild(pin)
            return { pin, el }
          })
        refresh()
        break
      case 'gx:clearHighlight':
        for (const { box } of highlightBoxes) box.remove()
        highlightBoxes = []
        break
      case 'gx:endDrag':
        if (drag) endDrag(false)
        if (slide) endSlide(false)
        endBand(false)
        pressed = null
        break
      case 'gx:setMode':
        if (editing) finishEdit(true)
        if (drag) endDrag(false)
        if (slide) endSlide(false)
        stopPanAndSpace()
        composing = false
        compEnter = false
        mode = msg.mode
        setCursor(null)
        rehover()
        if (mode === 'browse') select(null, false)
        break
      case 'gx:beginTextEdit':
        afterSlides(() => {
          const open = () => {
            select(bySid(msg.sid), false)
            beginEdit(selected)
          }
          if (document.hasFocus()) {
            open()
            return
          }
          // the host blurs and refocuses the frame after a reload to give it keyboard focus:
          // wait for that focus so its focusout cannot close the fresh edit
          let timer = 0
          const onFocus = () => {
            window.clearTimeout(timer)
            window.setTimeout(open, 0)
          }
          timer = window.setTimeout(() => {
            window.removeEventListener('focus', onFocus)
            window.setTimeout(open, 0)
          }, 300)
          window.addEventListener('focus', onFocus, { once: true })
        })
        break
      case 'gx:scrollTo':
        window.scrollTo(0, msg.y)
        break
      case 'gx:setPaged':
        if (editing) finishEdit(true)
        applyPaper(paperLayout(msg.paper))
        break
      case 'gx:measurePages':
        whenSettled().then(() => {
          if (paper) post({ type: 'gx:pageReport', ...measurePaper() })
        })
        break
      case 'gx:goToSlide':
        if (!Number.isInteger(msg.index) || msg.index < 0) break
        if (editing) finishEdit(true)
        goToSlide(msg.index, true)
        break
      case 'gx:thumbnail': {
        if (!Number.isInteger(msg.slide) || msg.slide < 0) break
        const style = document.createElement('style')
        style.setAttribute(MARK, '')
        style.textContent = '::-webkit-scrollbar { display: none; }'
        document.documentElement.appendChild(style)
        goToSlide(msg.slide, true)
        break
      }
      case 'gx:theme':
        dark = !!msg.dark
        document.documentElement.style.setProperty('--gx-select', dark ? '#4a9eff' : '#0f7fff')
        document.documentElement.style.setProperty('--gx-hover', dark ? '#4a9eff' : '#0f7fff')
        break
      case 'gx:chromeScale': {
        if (typeof msg.scale !== 'number' || !Number.isFinite(msg.scale)) break
        const next = 1 / Math.min(8, Math.max(0.05, msg.scale))
        if (next === ui) break
        ui = next
        style.textContent = chromeCss()
        refresh()
        break
      }
    }
  })

  post({
    type: 'gx:ready',
    title: document.title,
    docHeight: document.documentElement.scrollHeight,
  })
})()
