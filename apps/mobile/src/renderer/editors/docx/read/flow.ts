import {
  computeListMarkerInfos,
  readSections,
  type Block,
  type Run,
  type TableModel,
} from '@genoffice/docx-engine'
import type { DocxParsed } from '../contract'

interface ImageSource {
  src: string
  width?: number
  height?: number
}

function image(parent: HTMLElement, item: ImageSource, images: Array<() => void>): void {
  if (!/^data:image\/(?:png|jpeg|gif|webp|bmp);base64,/i.test(item.src)) return
  const img = parent.ownerDocument.createElement('img')
  img.alt = ''
  img.decoding = 'async'
  img.loading = 'lazy'
  if (item.width && Number.isFinite(item.width)) img.width = Math.max(1, Math.round(item.width))
  if (item.height && Number.isFinite(item.height)) img.height = Math.max(1, Math.round(item.height))
  parent.append(img)
  images.push(() => {
    img.src = item.src
  })
}

function add<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, text?: string) {
  const child = parent.ownerDocument.createElement(tag)
  if (text !== undefined) child.textContent = text
  parent.append(child)
  return child
}

function noteLink(parent: HTMLElement, text: string, to: string): HTMLAnchorElement {
  const link = add(parent, 'a', text)
  link.href = `#${encodeURIComponent(to)}`
  link.addEventListener('click', (event) => {
    event.preventDefault()
    const target = parent.ownerDocument.getElementById(to)
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'nearest' })
  })
  return link
}

type Line = { list?: Block['list']; runs?: Run[] }

export function renderDocxFlow(root: HTMLElement, parsed: DocxParsed, onComplete?: () => void) {
  const article = root.ownerDocument.createElement('article')
  article.className = 'm-docx-flow'
  const imageJobs: Array<() => void> = []
  const refs = new Set<string>()
  const noteIds = new Set([
    ...parsed.footnotes.map((note) => `footnote:${note.id}`),
    ...parsed.endnotes.map((note) => `endnote:${note.id}`),
  ])
  const lines: Line[] = []
  const tableLines = (model: TableModel) => {
    for (const row of model.rows)
      for (const cell of row) {
        if (cell.vMerge === 'continue') continue
        lines.push(...(cell.richParas ?? []))
        cell.nestedTables?.forEach(tableLines)
      }
  }
  for (const block of parsed.blocks) {
    if (block.hidden) continue
    if (block.table) tableLines(block.table)
    else lines.push(block)
  }
  const markers = computeListMarkerInfos(
    lines.map((line) => ({
      numId: line.list?.numId ?? null,
      ilvl: line.list?.ilvl ?? 0,
    })),
    parsed.numbering,
  )
  const markerOf = new Map(lines.map((line, index) => [line, markers[index]]))
  const sections = readSections(parsed)

  function runs(parent: HTMLElement, all: readonly Run[] = []): void {
    for (const run of all) {
      const text = run.text.replace(/[\uE000-\uE002]/g, '')
      if (run.vanish || run.del) continue
      if (run.noteRef) {
        const key = `${run.noteRef.kind}:${run.noteRef.id}`
        const value = String(parsed.noteNumbers?.[key] ?? run.noteRef.id)
        const mark = add(parent, 'sup')
        if (!noteIds.has(key)) {
          mark.textContent = value
          continue
        }
        const link = noteLink(mark, value, `docx-note-${key}`)
        if (!refs.has(key)) {
          link.id = `docx-ref-${key}`
          refs.add(key)
        }
        continue
      }
      if (!text) continue
      const tag =
        run.vertAlign === 'superscript' ? 'sup' : run.vertAlign === 'subscript' ? 'sub' : 'span'
      const span = add(parent, tag, text)
      const format = run.effective ?? run
      if (format.bold) span.style.fontWeight = 'bold'
      if (format.italic) span.style.fontStyle = 'italic'
      if (run.underline || run.strike) {
        span.style.textDecorationLine = [
          run.underline ? 'underline' : '',
          run.strike ? 'line-through' : '',
        ]
          .filter(Boolean)
          .join(' ')
      }
      const color = run.color
      if (color && /^[a-f\d]{6}$/i.test(color))
        span.style.setProperty('--docx-run-ink', `#${color}`)
      if (run.highlight && /^[a-z]+$/i.test(run.highlight))
        span.style.setProperty('--docx-run-highlight', run.highlight)
      if (parent.tagName === 'P' && run.sizeHalfPoints && Number.isFinite(run.sizeHalfPoints)) {
        span.style.fontSize = `${Math.min(1.8, Math.max(0.75, run.sizeHalfPoints / 22))}em`
      }
      if (run.rtl) span.dir = 'rtl'
    }
  }

  function line(parent: HTMLElement, node: Line, level?: number): HTMLElement {
    const tag = level ? (`h${Math.max(1, Math.min(6, level))}` as 'h1') : 'p'
    const p = add(parent, tag)
    const marker = markerOf.get(node)
    if (marker) {
      p.style.paddingInlineStart = `${Math.min(8, node.list?.ilvl ?? 0)}em`
      add(p, 'span', `${marker.text} `).className = 'm-docx-flow-marker'
    }
    runs(p, node.runs)
    return p
  }

  function table(parent: HTMLElement, model: TableModel): void {
    const scroll = add(parent, 'div')
    scroll.className = 'm-docx-flow-table'
    const el = add(scroll, 'table')
    const rows = model.rows.map((row) => {
      let start = 0
      return new Map(
        row.map((cell) => {
          const at = start
          start += cell.colSpan ?? 1
          return [at, cell] as const
        }),
      )
    })
    for (const [rowIndex, row] of rows.entries()) {
      const tr = el.insertRow()
      for (const [start, cell] of row) {
        if (cell.vMerge === 'continue') continue
        const td = tr.insertCell()
        td.colSpan = cell.colSpan ?? 1
        if (cell.vMerge === 'restart') {
          let end = rowIndex + 1
          while (rows[end]?.get(start)?.vMerge === 'continue') end++
          td.rowSpan = end - rowIndex
        }
        if (cell.richParas?.length) for (const para of cell.richParas) line(td, para)
        else for (const text of cell.paras) add(td, 'p', text)
        cell.nestedTables?.forEach((nested) => table(td, nested))
      }
    }
  }

  function band(tag: 'header' | 'footer') {
    const ids = new Set(
      sections.flatMap((section) =>
        Object.values(tag === 'header' ? section.headerRefs : section.footerRefs),
      ),
    )
    const parts = [...ids].flatMap((id) => parsed.hfParts?.[id] ?? [])
    if (!parts.length) {
      parts.push({
        text: '',
        hasPageNumber: false,
        paras: (tag === 'header' ? parsed.headerParas : parsed.footerParas) ?? [],
        images: (tag === 'header' ? parsed.headerImages : parsed.footerImages) ?? [],
      })
    }
    for (const part of parts) {
      if (!part.paras.length && !part.images?.length) continue
      const region = add(article, tag)
      for (const para of part.paras) {
        runs(add(region, 'p'), para.runs)
        for (const cell of para.cells ?? [])
          for (const row of cell.paras) runs(add(region, 'p'), row)
      }
      for (const pic of part.images ?? [])
        if (pic.dataUrl) {
          image(region, { src: pic.dataUrl, width: pic.widthPx, height: pic.heightPx }, imageJobs)
        }
    }
  }

  function appendBlock(block: Block): void {
    if (block.hidden || block.invisibleMarker) return
    if (block.table) {
      table(article, block.table)
      return
    }
    if (block.imageDataUrl) {
      image(
        article,
        { src: block.imageDataUrl, width: block.imageWidthPx, height: block.imageHeightPx },
        imageJobs,
      )
      return
    }
    if (block.fieldDisplay?.kind === 'pageBreak') return
    const p = line(article, block, block.type === 'heading' ? (block.level ?? 2) : undefined)
    if (
      block.format?.align === 'center' ||
      block.format?.align === 'right' ||
      block.format?.align === 'justify'
    ) {
      p.style.textAlign = block.format.align
    }
    if (!block.runs?.length) {
      p.append(
        block.fieldDisplay?.left ??
          block.formulaDisplay?.tokens.join('') ??
          block.chartDisplay?.title ??
          block.previewText ??
          block.label ??
          '',
      )
    }
    const chart = block.chartDisplay
    if (chart?.series.length) {
      const scroll = add(article, 'div')
      scroll.className = 'm-docx-flow-table'
      const summary = add(scroll, 'table')
      if (chart.title) summary.setAttribute('aria-label', chart.title)
      const series = chart.series.slice(0, 8)
      const names = summary.insertRow()
      add(names, 'th')
      for (const item of series) add(names, 'th', item.name ?? '')
      const count = Math.min(12, Math.max(...series.map((item) => item.values.length)))
      for (let index = 0; index < count; index++) {
        const row = summary.insertRow()
        add(row, 'th', chart.categories[index] || String(index + 1))
        for (const item of series) add(row, 'td', String(item.values[index] ?? ''))
      }
    }
    for (const box of block.textboxes ?? []) {
      const aside = add(article, 'aside')
      for (const para of box.paras) runs(add(aside, 'p'), para.runs)
    }
  }

  function finish(): void {
    if (noteIds.size > 0) {
      const aside = add(article, 'aside')
      for (const [kind, notes] of [
        ['footnote', parsed.footnotes],
        ['endnote', parsed.endnotes],
      ] as const) {
        for (const note of notes) {
          const key = `${kind}:${note.id}`
          const p = add(aside, 'p', `${parsed.noteNumbers?.[key] ?? note.id}. ${note.text}`)
          p.id = `docx-note-${key}`
          p.tabIndex = -1
          if (refs.has(key)) noteLink(p, ' ↩', `docx-ref-${key}`)
        }
      }
    }
    band('footer')
    onComplete?.()
  }

  let cursor = 0
  let frame = 0
  function appendBatch() {
    const end = Math.min(parsed.blocks.length, cursor + 40)
    for (; cursor < end; cursor++) appendBlock(parsed.blocks[cursor]!)
    const done = cursor === parsed.blocks.length
    if (done) finish()
    frame = requestAnimationFrame(() => {
      for (const attach of imageJobs.splice(0)) attach()
      if (!done) appendBatch()
    })
  }
  band('header')
  root.replaceChildren(article)
  frame = requestAnimationFrame(appendBatch)
  return () => {
    cancelAnimationFrame(frame)
    imageJobs.length = 0
    article.remove()
  }
}
