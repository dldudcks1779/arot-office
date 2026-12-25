import { ICommandService } from '@univerjs/core'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('connects a mobile header filter operation to the column criteria panel', async () => {
  vi.stubGlobal('Path2D', class {})
  vi.stubGlobal('requestIdleCallback', (callback: () => void) => setTimeout(callback, 0))
  vi.stubGlobal('cancelIdleCallback', clearTimeout)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  // Let Univer reach its rendered stage in jsdom, which has no canvas renderer.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return new Proxy(
      {
        canvas: this,
        measureText: () => ({
          width: 10,
          actualBoundingBoxAscent: 8,
          actualBoundingBoxDescent: 2,
          fontBoundingBoxAscent: 8,
          fontBoundingBoxDescent: 2,
        }),
        getImageData: () => ({ data: new Uint8ClampedArray(4) }),
      },
      { get: (target, key) => Reflect.get(target, key) ?? (() => undefined) },
    ) as unknown as CanvasRenderingContext2D
  })
  const { createMobileUniver } =
    await import('../src/renderer/editors/sheets/grid/createMobileUniver')
  const { OpenFilterPanelOperation } = await import('@univerjs/sheets-filter-ui')
  const { SheetCanvasPopManagerService } = await import('@univerjs/sheets-ui')
  // The emulator covers positioning. Here the real plugin requests a popup
  // anchored to the filtered column, even though jsdom provides no layout.
  const attach = vi.spyOn(SheetCanvasPopManagerService.prototype, 'attachPopupToCell')
  attach.mockReturnValue(null)
  const container = document.body.appendChild(document.createElement('div'))
  const runtime = createMobileUniver({ container, darkMode: false })
  try {
    const workbook = runtime.univerAPI.createWorkbook({})
    const sheet = workbook.getActiveSheet()
    const commands = runtime.univer.__getInjector().get(ICommandService)
    await vi.waitFor(() => expect(commands.hasCommand(OpenFilterPanelOperation.id)).toBe(true), {
      timeout: 10_000,
    })
    sheet.getRange('A1:B4').setValues([
      ['Region', 'Units'],
      ['North', 10],
      ['South', 20],
      ['North', 30],
    ])
    sheet.getRange('A1:B4').createFilter()
    expect(
      await commands.executeCommand(OpenFilterPanelOperation.id, {
        unitId: workbook.getId(),
        subUnitId: sheet.getSheetId(),
        col: 0,
      }),
    ).toBe(true)
    expect(attach).toHaveBeenCalledWith(
      0,
      0,
      expect.objectContaining({ componentKey: 'FILTER_PANEL_POPUP' }),
    )
  } finally {
    runtime.univer.dispose()
    container.remove()
  }
}, 120_000)
