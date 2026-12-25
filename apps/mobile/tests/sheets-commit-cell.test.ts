// The cell being typed in is committed before a save takes the workbook: by the way out of the cell
// editor when it is taken, and not at all when it is refused, which leaves the editor as it is.
import { IUniverInstanceService } from '@univerjs/core'
import { IRenderManagerService } from '@univerjs/engine-render'
import { SetRangeValuesCommand } from '@univerjs/sheets'
import { IEditorBridgeService } from '@univerjs/sheets-ui'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  commitOpenCell,
  univerCellEditing,
  writeTaken,
  type CellEditing,
} from '../src/renderer/editors/sheets/grid/commitCell'
import {
  COMPOSITION_END_WAIT_MS,
  createCompositionTracker,
} from '../src/renderer/editors/sheets/grid/composition'
import { boot } from './helpers/sheetsToolbarBoot'

const runtimes: Array<{ dispose(): void }> = []
afterEach(() => {
  for (const univer of runtimes.splice(0)) univer.dispose()
  document.body.innerHTML = ''
})

function fakeCell(
  options: {
    taken?: boolean
    error?: boolean
    during?: () => void | Promise<void>
  } = {},
) {
  const log: string[] = []
  let open = true
  let text = 'TYPED'
  let place = 'A1'
  const editing = () => (open ? `${place} ${text}` : '')
  const cell: CellEditing = {
    open: () => open,
    editing,
    async submit() {
      log.push(`submit ${text}`)
      if (options.error) throw new Error('no')
      const held = editing()
      await options.during?.()
      return (options.taken ?? true) ? held : null
    },
    async close() {
      log.push('close')
      open = false
    },
  }
  return {
    cell,
    log,
    isOpen: () => open,
    setText: (next: string) => {
      text = next
    },
    setPlace: (next: string) => {
      place = next
    },
    setOpen: (next: boolean) => {
      open = next
    },
  }
}
const noComposition = {
  composing: false,
  afterComposition: (run: (ended: boolean) => void) => run(true),
}

describe('the cell being typed in', () => {
  it('is taken and its editor closed', async () => {
    const { cell, log } = fakeCell()
    expect(await commitOpenCell(cell, noComposition)).toBe(true)
    expect(log).toEqual(['submit TYPED', 'close'])
  })

  it('is nothing when no cell is edited', async () => {
    const { cell, log, setOpen } = fakeCell()
    setOpen(false)
    expect(await commitOpenCell(cell, noComposition)).toBe(true)
    expect(log).toEqual([])
  })

  it.each([
    ['a rule or a protected sheet refuses it', { taken: false }],
    ['writing it fails', { error: true }],
  ])('stays in its editor when %s', async (_name, options) => {
    const { cell, log, isOpen } = fakeCell(options)
    expect(await commitOpenCell(cell, noComposition)).toBe(false)
    expect(log).toEqual(['submit TYPED'])
    expect(isOpen()).toBe(true)
  })

  it('is taken once more when another one was opened meanwhile, but not for ever', async () => {
    const one = fakeCell()
    let reopened = 0
    const close = one.cell.close
    const twice: CellEditing = {
      ...one.cell,
      async close() {
        await close()
        reopened += 1
        if (reopened === 1) one.setOpen(true)
      },
    }
    expect(await commitOpenCell(twice, noComposition)).toBe(true)
    expect(one.log).toEqual(['submit TYPED', 'close', 'submit TYPED', 'close'])
    const stuck: CellEditing = { ...fakeCell().cell, open: () => true }
    expect(await commitOpenCell(stuck, noComposition)).toBe(false)
  })

  it.each(['text', 'cell'])('is not closed with another %s than was written', async (what) => {
    let times = 0
    const one = fakeCell({
      during: () => {
        times += 1
        if (times > 1) return
        one.setText('MORE')
        if (what === 'cell') one.setPlace('B1')
      },
    })
    expect(await commitOpenCell(one.cell, noComposition)).toBe(true)
    expect(one.log).toEqual(['submit TYPED', 'submit MORE', 'close'])
  })

  it('stays in its editor when it is typed in all the while', async () => {
    let times = 0
    const one = fakeCell({
      during: () => {
        times += 1
        one.setText(`TYPED ${times}`)
      },
    })
    expect(await commitOpenCell(one.cell, noComposition)).toBe(false)
    expect(one.log).not.toContain('close')
    expect(one.isOpen()).toBe(true)
    expect(times).toBeLessThan(10)
  })

  it('is not closed over a syllable begun while it was written', async () => {
    const one = fakeCell({
      during: () => {
        composition.composing = true
      },
    })
    const composition = {
      composing: false,
      afterComposition: (run: (ended: boolean) => void) => run(!composition.composing),
    }
    expect(await commitOpenCell(one.cell, composition)).toBe(false)
    expect(one.log).toEqual(['submit TYPED'])
  })
})

describe('a syllable being composed', () => {
  const setUp = () => {
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.focus()
    const tracker = createCompositionTracker()
    input.dispatchEvent(new Event('compositionstart', { bubbles: true }))
    return { input, tracker }
  }

  it('is finished first', async () => {
    const { input, tracker } = setUp()
    const one = fakeCell()
    one.setText('ㄱ')
    input.addEventListener('blur', () => {
      one.setText('가')
      input.dispatchEvent(new Event('compositionend', { bubbles: true }))
    })
    expect(await commitOpenCell(one.cell, tracker)).toBe(true)
    expect(one.log).toEqual(['submit 가', 'close'])
    tracker.dispose()
  })

  it('that does not end leaves the cell in its editor', async () => {
    const { input, tracker } = setUp()
    const one = fakeCell()
    const started = Date.now()
    expect(await commitOpenCell(one.cell, tracker)).toBe(false)
    expect(Date.now() - started).toBeGreaterThanOrEqual(COMPOSITION_END_WAIT_MS - 50)
    expect(one.log).toEqual([])
    expect(one.isOpen()).toBe(true)
    // and the next save does not close the cell over the same syllable
    expect(await commitOpenCell(one.cell, tracker)).toBe(false)
    expect(one.log).toEqual([])
    one.setText('가')
    input.dispatchEvent(new Event('compositionend', { bubbles: true }))
    expect(await commitOpenCell(one.cell, tracker)).toBe(true)
    expect(one.log).toEqual(['submit 가', 'close'])
    tracker.dispose()
  })

  it.each(['the input lost the focus', 'the input is gone'])(
    'whose end never came does not hold up saves once %s',
    async (how) => {
      const { input, tracker } = setUp()
      if (how === 'the input is gone') input.remove()
      else input.blur()
      await new Promise((resolve) => setTimeout(resolve, COMPOSITION_END_WAIT_MS + 50))
      const one = fakeCell()
      expect(await commitOpenCell(one.cell, tracker)).toBe(true)
      expect(one.log).toEqual(['submit TYPED', 'close'])
      tracker.dispose()
    },
  )

  it('begun after the input lost the focus is not taken for the one before', async () => {
    const { input, tracker } = setUp()
    input.blur()
    input.focus()
    input.dispatchEvent(new Event('compositionstart', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, COMPOSITION_END_WAIT_MS + 50))
    expect(tracker.composing).toBe(true)
    tracker.dispose()
  })
})

describe("Univer's cell editor", () => {
  function fakeEditor(during: (it: { type(text: string): void; goTo(row: number): void }) => void) {
    const log: string[] = []
    let open = true
    const cell = { unitId: 'u', sheetId: 's', row: 0, column: 0 }
    let body = { dataStream: 'typed\r\n' }
    let mutated = (_row: number) => {}
    const controller = {
      async submitCellData() {
        log.push(`${cell.row} ${body.dataStream.trim()}`)
        mutated(cell.row)
        // Univer puts the written cell back into the editor
        body = { dataStream: body.dataStream.toUpperCase() }
        await Promise.resolve()
        during({
          type: (text) => {
            body = { dataStream: `${text}\r\n` }
          },
          goTo: (row) => {
            cell.row = row
          },
        })
        return true
      },
    }
    const services = new Map<unknown, unknown>([
      [
        IEditorBridgeService,
        { getEditCellState: () => ({ ...cell, documentLayoutObject: { documentModel: null } }) },
      ],
      [IUniverInstanceService, { getUnit: () => ({ getSnapshot: () => ({ body }) }) }],
      [IRenderManagerService, { getRenderById: () => ({ with: () => controller }) }],
    ])
    const runtime = {
      univer: { __getInjector: () => ({ get: (id: unknown) => services.get(id) }) },
      univerAPI: {
        Event: { BeforeCommandExecute: 'before', CommandExecuted: 'after' },
        addEvent: (name: string, run: (event: unknown) => void) => {
          if (name === 'after') {
            mutated = (row) =>
              run({
                id: 'sheet.mutation.set-range-values',
                params: { unitId: 'u', subUnitId: 's', cellValue: { [row]: { 0: { v: 1 } } } },
              })
          }
          return { dispose: () => {} }
        },
        getActiveWorkbook: () => ({
          isCellEditing: () => open,
          getActiveSheet: () => ({ getSheetId: () => 's' }),
          endEditingAsync: async () => {
            log.push(`close ${body.dataStream.trim()}`)
            open = false
          },
        }),
      },
    }
    return { log, cell: univerCellEditing(runtime as never) }
  }

  it('is closed with the written cell in it, however that reads', async () => {
    const { cell, log } = fakeEditor(() => {})
    expect(await commitOpenCell(cell, noComposition)).toBe(true)
    expect(log).toEqual(['0 typed', 'close TYPED'])
  })

  it.each(['more text', 'another cell'])('writes %s before it is closed', async (what) => {
    let times = 0
    const { cell, log } = fakeEditor((it) => {
      times += 1
      if (times > 1) return
      it.type('more')
      if (what === 'another cell') it.goTo(4)
    })
    expect(await commitOpenCell(cell, noComposition)).toBe(true)
    expect(log).toEqual(['0 typed', what === 'another cell' ? '4 more' : '0 more', 'close MORE'])
  })
})

describe('whether a cell was written', () => {
  const A1 = { unitId: '', sheetId: 'sheet-1', row: 0, column: 0 }
  const start = () => {
    const app = boot()
    runtimes.push(app.univer)
    const { runtime } = app
    A1.unitId = runtime.univerAPI.getActiveWorkbook()!.getId()
    const write = () => {
      runtime.univerAPI.syncExecuteCommand(SetRangeValuesCommand.id, {
        unitId: runtime.univerAPI.getActiveWorkbook()!.getId(),
        subUnitId: 'sheet-1',
        range: { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 },
        value: { v: 'TYPED' },
      })
      // as Univer's editor: it does not look at what the command gave back
      return Promise.resolve(true)
    }
    return { ...app, write }
  }
  /** Cancels a command, as the edit gates do. */
  const refuse = (app: ReturnType<typeof start>, id: string) => {
    const api = app.runtime.univerAPI
    api.addEvent(api.Event.BeforeCommandExecute, (event) => {
      if (event.id === id) event.cancel = true
    })
  }

  it('is told of one that was', async () => {
    const app = start()
    expect(await writeTaken(app.runtime, A1, app.write)).toBe(true)
    expect(app.sheet.getRange(0, 0).getValue()).toBe('TYPED')
  })

  it.each(['sheet.command.set-range-values', 'sheet.mutation.set-range-values'])(
    'is told of one that a gate refused (%s)',
    async (id) => {
      const app = start()
      refuse(app, id)
      expect(await writeTaken(app.runtime, A1, app.write)).toBe(false)
      expect(app.sheet.getRange(0, 0).getValue()).toBeFalsy()
    },
  )

  it.each([
    ['another cell', { range: { startRow: 3, endRow: 3, startColumn: 1, endColumn: 1 } }],
    ['the cell right of it', { range: { startRow: 0, endRow: 0, startColumn: 1, endColumn: 1 } }],
  ])('does not count %s written meanwhile', async (_name, where) => {
    const app = start()
    const api = app.runtime.univerAPI
    let refused = false
    api.addEvent(api.Event.BeforeCommandExecute, (event) => {
      if (event.id !== SetRangeValuesCommand.id || refused) return
      refused = true
      event.cancel = true
    })
    const both = async () => {
      await app.write()
      await Promise.resolve()
      api.syncExecuteCommand(SetRangeValuesCommand.id, {
        unitId: A1.unitId,
        subUnitId: 'sheet-1',
        value: { v: 'OTHER' },
        ...where,
      })
      return true
    }
    expect(await writeTaken(app.runtime, A1, both)).toBe(false)
  })

  it('is not told by another cell that was refused meanwhile', async () => {
    const app = start()
    const api = app.runtime.univerAPI
    api.addEvent(api.Event.BeforeCommandExecute, (event) => {
      if (event.id === SetRangeValuesCommand.id) event.cancel = true
    })
    const other = async () => {
      api.syncExecuteCommand(SetRangeValuesCommand.id, {
        unitId: A1.unitId,
        subUnitId: 'sheet-1',
        range: { startRow: 3, endRow: 3, startColumn: 1, endColumn: 1 },
        value: { v: 'OTHER' },
      })
      return true
    }
    // the cell itself was not changed: nothing to write
    expect(await writeTaken(app.runtime, A1, other)).toBe(true)
  })

  it('is told of one that validation took back', async () => {
    const app = start()
    const rejected = async () => {
      await app.write()
      return false
    }
    expect(await writeTaken(app.runtime, A1, rejected)).toBe(false)
  })

  it('counts a cell that was not changed as written', async () => {
    const app = start()
    expect(await writeTaken(app.runtime, A1, async () => true)).toBe(true)
  })

  it('leaves nothing listening when the write fails', async () => {
    const app = start()
    const add = vi.spyOn(app.runtime.univerAPI, 'addEvent')
    await expect(
      writeTaken(app.runtime, A1, async () => {
        throw new Error('no')
      }),
    ).rejects.toThrow('no')
    expect(add).toHaveBeenCalled()
    expect(await writeTaken(app.runtime, A1, app.write)).toBe(true)
  })
})
