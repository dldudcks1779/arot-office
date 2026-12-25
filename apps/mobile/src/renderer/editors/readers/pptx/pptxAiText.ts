/**
 * What the read-only AI gets of a PowerPoint deck on mobile: per slide, the slide's
 * words and its speaker notes (the notes on screen when they are being edited), no
 * pictures. Everything is read from the raw slide and notes parts after
 * `redactPptxPartXml` rewrote each withheld run to its `{{label}}` marker, never from
 * the parsed deck (the engine's notes text carries no marks, and an unlabelled mark
 * reads back as ordinary words there).
 *
 * The whole deck is read at once, before anything is sent: a mark anywhere that
 * cannot be pinned down throws `RedactionMarkError`, and the AI run is not created.
 */
import type { ReadOnlyDocReader } from '../../../ai/readOnlyDocSkill'
import {
  RedactionMarkError,
  decodeXmlEntities,
  hasPptxRedactionTrace,
  redactPptxPartXml,
  scanPptxXml,
  type PptxXmlElement,
} from './pptxRedaction'

/** What the deck gives the AI reader, all raw. */
export interface PptxAiSource {
  readonly slideCount: number
  /** 0-based index of the slide on screen */
  readonly current: number
  isHidden(index: number): boolean
  /** Raw XML of the slide part and of its notes part (null when absent) */
  partXml(index: number): { readonly slide: string | null; readonly notes: string | null }
  /**
   * Notes typed for this slide that are not yet in the deck, with the earlier notes
   * parts the typing started from (when the draft was already written into the deck); null
   * when the slide's notes are not being edited.
   */
  notesDraft(
    index: number,
  ): { readonly text: string; readonly earlierParts: readonly string[] } | null
  /**
   * Marks as the deck was opened: whether the slide's notes carried any trace of one, and
   * whether a part that carried one has changed since (the engine's notes writer drops marks)
   */
  marksAtOpen(index: number): { readonly notesMarked: boolean; readonly markedPartChanged: boolean }
}

export interface PptxAiSlide {
  /** 1-based slide number */
  readonly number: number
  readonly hidden: boolean
  /** slide words, one paragraph per line, hidden runs as markers */
  readonly text: string
  /** speaker notes, lines separated by LF, hidden runs as markers */
  readonly notes: string
}

export interface PptxAiDeck {
  /** 0-based index of the slide on screen */
  readonly current: number
  readonly slides: readonly PptxAiSlide[]
}

const TITLE_CHARS = 80

/** The branch of an mc:AlternateContent that is read: its Fallback, else its first Choice. */
function chosenBranch(alt: PptxXmlElement): PptxXmlElement | undefined {
  return (
    alt.children.find((c) => c.name === 'mc:Fallback') ??
    alt.children.find((c) => c.name === 'mc:Choice')
  )
}

/** False for an element inside a branch of alternate content that is not read (it repeats the read one). */
function inReadBranch(el: PptxXmlElement): boolean {
  for (let node: PptxXmlElement | null = el; node?.parent; node = node.parent) {
    if (node.parent.name === 'mc:AlternateContent' && chosenBranch(node.parent) !== node) {
      return false
    }
  }
  return true
}

function hasAncestor(el: PptxXmlElement, name: string): boolean {
  for (let node = el.parent; node; node = node.parent) if (node.name === name) return true
  return false
}

/** Character data of an element that holds only text (CDATA kept, any markup dropped). */
function textContent(xml: string, el: PptxXmlElement): string {
  if (el.selfClosing) return ''
  const inner = xml.slice(el.openEnd, el.closeStart)
  let out = ''
  let i = 0
  while (i < inner.length) {
    if (inner.startsWith('<![CDATA[', i)) {
      const end = inner.indexOf(']]>', i + 9)
      if (end < 0) break
      out += inner.slice(i + 9, end)
      i = end + 3
    } else if (inner[i] === '<') {
      const end = inner.indexOf('>', i)
      if (end < 0) break
      i = end + 1
    } else {
      const next = inner.indexOf('<', i)
      const stop = next < 0 ? inner.length : next
      out += decodeXmlEntities(inner.slice(i, stop))
      i = stop
    }
  }
  return out
}

/** Text of one paragraph: its `<a:t>` in order, `<a:br>` as a line break. */
function paragraphText(xml: string, para: PptxXmlElement): string {
  let out = ''
  const walk = (el: PptxXmlElement) => {
    for (const child of el.children) {
      if (child.name === 'a:t') out += textContent(xml, child)
      else if (child.name === 'a:br') out += '\n'
      else walk(child)
    }
  }
  walk(para)
  return out
}

function paragraphsOf(xml: string, elements: readonly PptxXmlElement[]): string[] {
  return elements
    .filter((el) => el.name === 'a:p' && !hasAncestor(el, 'a:p') && inReadBranch(el))
    .map((para) => paragraphText(xml, para))
}

/** The slide's words from a redacted part: every paragraph in document order, empty ones dropped. */
function slideWords(xml: string): string {
  return paragraphsOf(xml, scanPptxXml(xml))
    .filter((line) => line.trim() !== '')
    .join('\n')
}

function isBodyPlaceholder(sp: PptxXmlElement): boolean {
  const walk = (el: PptxXmlElement): boolean =>
    el.children.some(
      (c) =>
        (c.name === 'p:ph' && c.attrs.get('type') === 'body') || (c.name !== 'p:txBody' && walk(c)),
    )
  return walk(sp)
}

/**
 * The speaker notes from a redacted notes part: the paragraphs of the body
 * placeholder (as the notes box shows them), trailing empty ones dropped.
 */
function notesWords(xml: string): string {
  const elements = scanPptxXml(xml)
  const body = elements.find(
    (el) => el.name === 'p:sp' && inReadBranch(el) && isBodyPlaceholder(el),
  )
  if (!body) return ''
  const inside = elements.filter((el) => el.start > body.start && el.start < body.closeStart)
  const lines = paragraphsOf(xml, inside)
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return lines.join('\n').replace(/\r\n?/g, '\n')
}

function slideNotes(
  source: PptxAiSource,
  index: number,
  notesXml: string | null,
  notesMarkedAtOpen: boolean,
): string {
  const draft = source.notesDraft(index)
  // the redaction check runs on the stored part either way: a mark that cannot be
  // read fails the deck even while the notes box is open
  const stored = notesXml === null ? '' : notesWords(redactPptxPartXml(notesXml))
  if (!draft) return stored
  // the notes box shows the stored notes as plain text, hidden words included: typing
  // that started from marked notes cannot be sent
  if (notesMarkedAtOpen || [notesXml ?? '', ...draft.earlierParts].some(hasPptxRedactionTrace)) {
    throw new RedactionMarkError('speaker notes with hidden text are being edited')
  }
  return draft.text.replace(/\r\n?/g, '\n')
}

/**
 * Reads every slide and its notes for the AI. Throws `RedactionMarkError` when any
 * part carries a mark that cannot be turned into a marker.
 */
export function readPptxForAi(source: PptxAiSource): PptxAiDeck {
  const slides: PptxAiSlide[] = []
  for (let index = 0; index < source.slideCount; index++) {
    const marks = source.marksAtOpen(index)
    // a marked part rewritten in this session (a committed notes edit) has lost its marks:
    // its words are no longer known to be safe, whatever the part shows now
    if (marks.markedPartChanged) {
      throw new RedactionMarkError('text with hidden words was edited in this session')
    }
    const parts = source.partXml(index)
    const text = parts.slide === null ? '' : slideWords(redactPptxPartXml(parts.slide))
    slides.push({
      number: index + 1,
      hidden: source.isHidden(index),
      text,
      notes: slideNotes(source, index, parts.notes, marks.notesMarked),
    })
  }
  return { current: source.current, slides }
}

function unitTitle(slide: PptxAiSlide): string {
  const head = `Slide ${slide.number}${slide.hidden ? ' (hidden)' : ''}`
  const first = slide.text.split('\n')[0]?.trim() ?? ''
  if (!first) return `${head}: (no slide text)`
  return `${head}: ${first.length > TITLE_CHARS ? `${first.slice(0, TITLE_CHARS)}…` : first}`
}

function unitText(slide: PptxAiSlide): string {
  const parts: string[] = []
  if (slide.hidden) parts.push('[hidden slide: not shown in slide shows]')
  if (slide.text) parts.push(slide.text)
  if (slide.notes) parts.push(`Speaker notes:\n${slide.notes}`)
  return parts.join('\n')
}

/** The read-only AI's view of an already read (and redacted) deck. */
export function createPptxAiReader(deck: PptxAiDeck): ReadOnlyDocReader {
  const { slides } = deck
  const byNumber = new Map(slides.map((slide) => [slide.number, slide]))
  return {
    kindLabel: 'presentation',
    unitNoun: 'slide',
    context() {
      const head =
        slides.length === 0
          ? 'The presentation has no slides.'
          : `Slide ${deck.current + 1} of ${slides.length} is on screen.`
      const body = slides.map((slide) => {
        const text = unitText(slide)
        return `## Slide ${slide.number}${slide.hidden ? ' (hidden)' : ''}${text ? `\n${text}` : ''}`
      })
      return [head, ...body].join('\n\n')
    },
    units: () => slides.map((slide) => ({ index: slide.number, title: unitTitle(slide) })),
    readUnit(index) {
      const slide = byNumber.get(index)
      if (!slide) throw new RangeError(`there is no slide ${index}`)
      return unitText(slide)
    },
    hasText: () => slides.some((slide) => slide.text.trim() !== '' || slide.notes.trim() !== ''),
  }
}
