import { afterEach, describe, expect, it, vi } from 'vitest'

// Stands in for WKWebViews whose ReadableStream has no async iteration (PDF.js text reads).
describe('ReadableStream async iteration polyfill', () => {
  const proto = ReadableStream.prototype as unknown as Record<symbol, unknown>
  const original = Object.getOwnPropertyDescriptor(proto, Symbol.asyncIterator)

  afterEach(() => {
    if (original) Object.defineProperty(proto, Symbol.asyncIterator, original)
  })

  it('iterates a stream with for await when the WebView lacks it', async () => {
    delete proto[Symbol.asyncIterator]
    expect(Symbol.asyncIterator in proto).toBe(false)
    vi.resetModules()
    await import('../src/renderer/polyfills')
    expect(Symbol.asyncIterator in proto).toBe(true)

    const stream = new ReadableStream<number>({
      start(controller) {
        controller.enqueue(1)
        controller.enqueue(2)
        controller.close()
      },
    })
    const seen: number[] = []
    for await (const value of stream as unknown as AsyncIterable<number>) seen.push(value)
    expect(seen).toEqual([1, 2])
    // The reader lock is released, so the stream can be read again by others.
    expect(stream.locked).toBe(false)
  })

  it('leaves a native implementation alone', async () => {
    const before = proto[Symbol.asyncIterator]
    vi.resetModules()
    await import('../src/renderer/polyfills')
    expect(proto[Symbol.asyncIterator]).toBe(before)
  })
})
