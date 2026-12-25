/**
 * What the read-only AI reads of an open EPUB book on mobile: each chapter's reading text
 * (the same text the reader's search walks, from the sanitized drawing copy of the chapter),
 * no pictures. Units are the spine items in reading order, titled by the table of contents
 * entry that points at them, else "Chapter N". The chapter on screen is the per-turn context.
 * EPUB has no hidden (redacted) content.
 *
 * The chapter on screen is read before the AI run is created, and when it has no text the
 * other chapters are read until one has some: a book with pictures only reports no readable
 * text.
 */
import type { ReadOnlyDocReader } from '../../../ai/readOnlyDocSkill'

/** What the open book gives the AI reader. */
export interface EpubAiSource {
  /** spine items, in reading order */
  readonly chapterCount: number
  /** 0-based spine index of the chapter on screen */
  readonly current: number
  /** the table-of-contents title that points at this chapter; '' or null when none */
  tocTitle(spineIndex: number): string | null
  /** the chapter's reading text; null when it cannot be read (closed book, no such chapter) */
  chapterText(spineIndex: number): Promise<string | null>
}

export interface EpubAiBook {
  readonly source: EpubAiSource
  /** 0-based spine index of the chapter on screen */
  readonly current: number
  /** text of the chapter on screen */
  readonly currentText: string
  /** some chapter has text */
  readonly hasText: boolean
}

const clean = (text: string | null): string => (text ?? '').trim()

/**
 * Reads the chapter on screen and finds out whether the book has any text at all.
 * `knownHasText` is that answer from an earlier run on the same book: when given, the other
 * chapters are not walked again.
 */
export async function readEpubForAi(
  source: EpubAiSource,
  knownHasText?: boolean,
): Promise<EpubAiBook> {
  const current = Math.min(Math.max(0, source.current), Math.max(0, source.chapterCount - 1))
  const currentText = source.chapterCount > 0 ? clean(await source.chapterText(current)) : ''
  let hasText = currentText !== ''
  if (knownHasText !== undefined)
    return { source, current, currentText, hasText: hasText || knownHasText }
  for (let i = 0; !hasText && i < source.chapterCount; i++) {
    if (i === current) continue
    hasText = clean(await source.chapterText(i).catch(() => null)) !== ''
  }
  return { source, current, currentText, hasText }
}

/** The chapter's title for the AI: its table-of-contents title, else "Chapter N". */
export function epubChapterTitle(source: EpubAiSource, spineIndex: number): string {
  return clean(source.tocTitle(spineIndex)) || `Chapter ${spineIndex + 1}`
}

/** Units are numbered from 1 in spine order. */
export function createEpubAiReader(book: EpubAiBook): ReadOnlyDocReader {
  const { source } = book
  return {
    kindLabel: 'e-book',
    unitNoun: 'chapter',
    context: () => book.currentText,
    units: () =>
      Array.from({ length: source.chapterCount }, (_, i) => ({
        index: i + 1,
        title: epubChapterTitle(source, i),
      })),
    async readUnit(index) {
      const spineIndex = index - 1
      if (spineIndex < 0 || spineIndex >= source.chapterCount) {
        throw new Error(`there is no chapter ${index}`)
      }
      if (spineIndex === book.current) return book.currentText
      const text = await source.chapterText(spineIndex)
      if (text === null) throw new Error(`chapter ${index} could not be read`)
      return clean(text)
    },
    hasText: () => book.hasText,
  }
}
