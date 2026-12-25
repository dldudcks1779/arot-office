/** What jsdom does not have of a browser: sound, files in memory, and marks over text. */
export class FakeAudio extends EventTarget {
  static last: FakeAudio
  src = ''
  preload = ''
  currentTime = 0
  playbackRate = 1
  defaultPlaybackRate = 1
  paused = true
  constructor() {
    super()
    FakeAudio.last = this
  }
  load() {
    if (this.src) queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata')))
  }
  play() {
    this.paused = false
    return Promise.resolve()
  }
  pause() {
    this.paused = true
  }
  removeAttribute() {
    this.src = ''
  }
}

class FakeHighlight {
  readonly ranges: Range[]
  constructor(...ranges: Range[]) {
    this.ranges = ranges
  }
}
const marks = new Map<string, FakeHighlight>()
export const marked = (name: string): string[] =>
  (marks.get(name)?.ranges ?? []).map((range) => range.toString())

/** Sounds in memory that nobody let go of yet. */
export const sounds = new Map<string, Blob>()

export function soundAndMarks(): void {
  marks.clear()
  sounds.clear()
  let made = 0
  Object.assign(globalThis, {
    Audio: FakeAudio,
    Highlight: FakeHighlight,
    CSS: { escape: (text: string) => text, highlights: marks, supports: () => false },
  })
  Object.assign(URL, {
    createObjectURL: (blob: Blob) => {
      const url = `blob:${++made}`
      sounds.set(url, blob)
      return url
    },
    revokeObjectURL: (url: string) => void sounds.delete(url),
  })
  Element.prototype.scrollIntoView = () => {}
}
