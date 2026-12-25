// Runs before anything else in the app (first import of main.tsx).
//
// Some iOS WKWebViews have ReadableStream without async iteration. PDF.js iterates
// text-content streams with `for await`, so on those WebViews every text read
// (selection, highlights, the text layer) came back empty. Fill it in from getReader().
type IterableStream = ReadableStream & { [Symbol.asyncIterator]?: () => AsyncIterator<unknown> }

if (
  typeof ReadableStream !== 'undefined' &&
  !(Symbol.asyncIterator in (ReadableStream.prototype as IterableStream))
) {
  Object.defineProperty(ReadableStream.prototype, Symbol.asyncIterator, {
    configurable: true,
    writable: true,
    value: async function* (this: ReadableStream) {
      const reader = this.getReader()
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) return
          yield value
        }
      } finally {
        reader.releaseLock()
      }
    },
  })
}

export {}
