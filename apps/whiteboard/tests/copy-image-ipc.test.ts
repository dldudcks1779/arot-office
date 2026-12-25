import { describe, expect, it, vi } from 'vitest'
import { WHITEBOARD_CHANNELS } from '../src/shared/ipc'
import { registerWhiteboardExportIpc } from '../src/main/export-main'

const mocks = vi.hoisted(() => ({
  handles: new Map<string, (event: unknown, bytes: unknown) => unknown>(),
  decode: vi.fn(),
  write: vi.fn(),
}))
vi.mock('electron', () => ({
  BrowserWindow: {},
  app: {},
  dialog: {},
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, bytes: unknown) => unknown) =>
      mocks.handles.set(channel, handler),
  },
  nativeImage: { createFromBuffer: mocks.decode },
  clipboard: { writeImage: mocks.write },
}))

describe('whiteboard PNG clipboard channel', () => {
  it('rejects wrong, oversized and undecodable pictures and writes a decoded PNG', () => {
    registerWhiteboardExportIpc(() => undefined)
    const copy = (bytes: unknown) => mocks.handles.get(WHITEBOARD_CHANNELS.copyImage)!({}, bytes)
    const png = Uint8Array.from(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==',
        'base64',
      ),
    )
    const huge = new Uint8Array(png)
    new DataView(huge.buffer).setUint32(20, 100_000_000)
    const image = { isEmpty: () => false }
    mocks.decode.mockReturnValueOnce({ isEmpty: () => true }).mockReturnValueOnce(image)
    expect(copy('<svg/>')).toBe(false)
    expect(copy(huge)).toBe(false)
    expect(copy(png)).toBe(false)
    expect(copy(png)).toBe(true)
    expect(mocks.decode).toHaveBeenCalledTimes(2)
    expect(mocks.write).toHaveBeenCalledExactlyOnceWith(image)
  })
})
