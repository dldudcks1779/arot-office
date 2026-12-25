import { afterEach, describe, expect, it, vi } from 'vitest'
import { IRenderManagerService } from '@univerjs/engine-render'
import { IContextService, IUndoRedoService, IUniverInstanceService } from '@univerjs/core'
import { SheetSkeletonManagerService } from '@univerjs/sheets-ui'

import { forceRepaintActiveSheet, loadSnapshotIntoUniver } from '../src/renderer/univer-sync'
import type { UniverRuntime } from '../src/renderer/univer-state'

function createRepaintMockRuntime(initialActiveSheetId = 'sheet-1') {
  let activeSheetId = initialActiveSheetId
  const skeletonsById = new Map<string, { makeDirty: ReturnType<typeof vi.fn> }>()
  const getSkeleton = vi.fn((sheetId: string) => {
    let skeleton = skeletonsById.get(sheetId)
    if (!skeleton) {
      skeleton = { makeDirty: vi.fn() }
      skeletonsById.set(sheetId, skeleton)
    }
    return skeleton
  })
  const skeletonManager = {
    getSkeleton,
    getCurrentSkeleton: vi.fn(() => getSkeleton(activeSheetId)),
    reCalculate: vi.fn(),
  }
  const mainComponent = { makeDirty: vi.fn() }
  const scene = { makeDirty: vi.fn(), render: vi.fn() }
  const renderUnit = {
    with: vi.fn((token: unknown) =>
      token === SheetSkeletonManagerService ? skeletonManager : null,
    ),
    mainComponent,
    scene,
  }
  const renderManager = {
    getRenderById: vi.fn(() => renderUnit),
  }
  const undoRedoService = { clearUndoRedo: vi.fn() }
  const instanceService = { focusUnit: vi.fn() }
  const contextService = { getContextValue: () => false }

  const workbook = {
    getId: () => 'wb-1',
    getActiveSheet: () => ({
      getSheetId: () => activeSheetId,
    }),
    getSheetBySheetId: () => null,
  }

  const runtime = {
    univer: {
      __getInjector: () => ({
        get: (token: unknown) => {
          if (token === IRenderManagerService) return renderManager
          if (token === IUndoRedoService) return undoRedoService
          if (token === IUniverInstanceService) return instanceService
          if (token === IContextService) return contextService
          return null
        },
      }),
    },
    univerAPI: {
      getActiveWorkbook: () => workbook,
      disposeUnit: vi.fn(),
      createWorkbook: vi.fn(),
    },
  } as unknown as UniverRuntime

  return {
    runtime,
    setActiveSheetId: (id: string) => {
      activeSheetId = id
    },
    getSkeleton,
    skeletonManager,
    mainComponent,
    scene,
    renderManager,
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('forceRepaintActiveSheet', () => {
  it('marks skeleton/mainComponent/scene dirty and renders on the next animation frame', () => {
    const scheduled: Array<{ id: number; cb: FrameRequestCallback }> = []
    let nextId = 1
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: FrameRequestCallback) => {
        const id = nextId
        nextId += 1
        scheduled.push({ id, cb })
        return id
      }),
    )
    vi.stubGlobal('cancelAnimationFrame', vi.fn())

    const mock = createRepaintMockRuntime('sheet-2')
    forceRepaintActiveSheet(mock.runtime)

    // Deferred to the next animation frame so Univer finishes switching sheets first
    expect(mock.scene.render).not.toHaveBeenCalled()
    expect(scheduled).toHaveLength(1)

    scheduled[0]!.cb(16)

    const skeleton = mock.getSkeleton.mock.results[0]?.value as {
      makeDirty: ReturnType<typeof vi.fn>
    }
    expect(mock.getSkeleton).toHaveBeenCalledWith('sheet-2')
    expect(skeleton.makeDirty).toHaveBeenCalledWith(true)
    expect(mock.skeletonManager.reCalculate).toHaveBeenCalledTimes(1)
    expect(mock.mainComponent.makeDirty).toHaveBeenCalledWith(true)
    expect(mock.scene.makeDirty).toHaveBeenCalledWith(true)
    expect(mock.scene.render).toHaveBeenCalledTimes(1)
  })

  it('coalesces rapid consecutive sheet switches into a single animation frame repaint', () => {
    const callbacks = new Map<number, FrameRequestCallback>()
    let nextId = 1
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: FrameRequestCallback) => {
        const id = nextId
        nextId += 1
        callbacks.set(id, cb)
        return id
      }),
    )
    const cancelSpy = vi.fn((id: number) => {
      callbacks.delete(id)
    })
    vi.stubGlobal('cancelAnimationFrame', cancelSpy)

    const mock = createRepaintMockRuntime('sheet-1')
    forceRepaintActiveSheet(mock.runtime)
    mock.setActiveSheetId('sheet-3')
    forceRepaintActiveSheet(mock.runtime)

    expect(cancelSpy).toHaveBeenCalledWith(1)
    expect(callbacks.size).toBe(1)

    for (const cb of callbacks.values()) cb(32)

    expect(mock.getSkeleton).toHaveBeenCalledTimes(1)
    expect(mock.getSkeleton).toHaveBeenCalledWith('sheet-3')
    expect(mock.scene.render).toHaveBeenCalledTimes(1)
  })

  it('does not throw when runtime, workbook, or render service is unavailable', () => {
    expect(() => forceRepaintActiveSheet(null)).not.toThrow()

    const scheduled: FrameRequestCallback[] = []
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: FrameRequestCallback) => {
        scheduled.push(cb)
        return 1
      }),
    )
    const brokenRuntime = {
      univer: {
        __getInjector: () => {
          throw new Error('disposed')
        },
      },
      univerAPI: {
        getActiveWorkbook: () => ({
          getId: () => 'wb-1',
          getActiveSheet: () => ({ getSheetId: () => 'sheet-1' }),
        }),
      },
    } as unknown as UniverRuntime

    expect(() => forceRepaintActiveSheet(brokenRuntime)).not.toThrow()
    expect(() => scheduled.forEach((cb) => cb(16))).not.toThrow()
  })

  it('loadSnapshotIntoUniver schedules forceRepaintActiveSheet after rebuilding', () => {
    const scheduled: FrameRequestCallback[] = []
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: FrameRequestCallback) => {
        scheduled.push(cb)
        return scheduled.length
      }),
    )
    vi.stubGlobal('cancelAnimationFrame', vi.fn())

    const mock = createRepaintMockRuntime('sheet-1')
    loadSnapshotIntoUniver(
      mock.runtime,
      {
        revision: 1,
        sheets: [{ id: 'sheet-1', name: 'Sheet1', cells: { A1: { value: 'Hi' } } }],
      },
      'new-workbook',
      'Untitled',
    )

    expect(scheduled).toHaveLength(1)
    scheduled[0]!(16)
    expect(mock.scene.makeDirty).toHaveBeenCalledWith(true)
    expect(mock.scene.render).toHaveBeenCalledTimes(1)
  })
})
