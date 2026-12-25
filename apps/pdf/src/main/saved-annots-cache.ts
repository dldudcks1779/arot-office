/**
 * Answers `pdf:saved-annots` from one read per file version. The screen asks page by page
 * as it scrolls, and every read parses the whole file in the process all windows share.
 *
 * A view keeps what its document's pages hold (never the bytes or the parsed document)
 * until the file changes or is saved, or the view closes or reloads. Reads of all views
 * wait for each other, so two whole files are never parsed side by side.
 */
import type { SavedPageAnnots } from '../shared/saved-annots'

export interface SavedAnnotsSource {
  path: string
  /** The session's user password of a protected file */
  password?: string
  /** A restored recovery copy the view shows in place of the file */
  copy: Uint8Array | null
}

export interface SavedAnnotsCacheDeps {
  /** What tells one version of a file from the next (size and time) */
  version(path: string): Promise<string>
  readFile(path: string): Promise<Uint8Array>
  readAll(bytes: Uint8Array, password?: string): Promise<Map<number, SavedPageAnnots>>
}

type PageMap = ReadonlyMap<number, SavedPageAnnots>

interface Entry extends SavedAnnotsSource {
  /** '' for a recovery copy, which its bytes identify */
  version: string
  pages: Promise<PageMap>
  /** The view closed or reloaded: nobody waits for the answer */
  closed: boolean
}

export class SavedAnnotsCache {
  private readonly entries = new Map<number, Entry>()
  /** The last queued read */
  private tail: Promise<unknown> = Promise.resolve()

  constructor(private readonly deps: SavedAnnotsCacheDeps) {}

  /** The asked pages that exist, each once, in the asked order */
  async pages(
    viewId: number,
    source: SavedAnnotsSource,
    asked: readonly number[],
  ): Promise<SavedPageAnnots[]> {
    const version = source.copy ? '' : await this.deps.version(source.path)
    let entry = this.entries.get(viewId)
    if (
      !entry ||
      entry.path !== source.path ||
      entry.password !== source.password ||
      entry.copy !== source.copy ||
      entry.version !== version
    ) {
      entry = this.read(viewId, source, version)
    }
    const all = await entry.pages
    return [...new Set(asked)].flatMap((pageIndex) => all.get(pageIndex) ?? [])
  }

  /** The view closed or reloaded */
  dropView(viewId: number): void {
    const entry = this.entries.get(viewId)
    if (entry) entry.closed = true
    this.entries.delete(viewId)
  }

  /** This app wrote the file: a save can keep both its size and its time */
  dropPath(path: string): void {
    for (const [viewId, entry] of this.entries) {
      if (entry.path === path) this.entries.delete(viewId)
    }
  }

  private read(viewId: number, source: SavedAnnotsSource, version: string): Entry {
    const pages = this.tail.then(async (): Promise<PageMap> => {
      if (entry.closed) return new Map()
      const bytes = source.copy ?? (await this.deps.readFile(source.path))
      return this.deps.readAll(bytes, source.password)
    })
    const entry: Entry = { ...source, version, pages, closed: false }
    this.entries.set(viewId, entry)
    this.tail = pages.catch(() => {
      // a failed read is not an answer for the next question
      if (this.entries.get(viewId) === entry) this.entries.delete(viewId)
    })
    return entry
  }
}
