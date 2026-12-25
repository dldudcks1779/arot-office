// A rule's answer comes later than the write it judges: what is typed, opened, undone or saved meanwhile
// is never lost, and a refused value never stays in the sheet or the save.
import { IUndoRedoService } from '@univerjs/core'
import { DataValidatorRegistryService } from '@univerjs/data-validation'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ASKED_ON_WRITE } from '../src/renderer/editors/sheets/grid/validationStop'
import { translateMobile } from '../src/renderer/i18n'
import { closeEditors, startEditor } from './helpers/sheetsPhoneEditor'

const TIMEOUT = 120_000
afterEach(closeEditors)

/** The last question, to be failed. */
const failing: { reject: (error: Error) => void } = { reject: () => {} }
const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))

/** The editor, with the rule's answers given by hand (`answer(false)`: refused), oldest first. */
async function start() {
  const app = await startEditor()
  const asked: Array<(valid: boolean) => void> = []
  // the rule of A1:A5, from 1 to 10
  const { type } = app.sheet.getRange('A1').getDataValidation()!.rule
  const validator = app.injector.get(DataValidatorRegistryService).getValidatorItem(type)!
  const own = validator.validator.bind(validator)
  vi.spyOn(validator, 'validator').mockImplementation((info, rule) =>
    !(ASKED_ON_WRITE in info)
      ? own(info, rule)
      : new Promise((resolve, reject) => {
          asked.push(resolve)
          failing.reject = reject
        }),
  )
  return {
    ...app,
    asked,
    async answer(valid: boolean) {
      await vi.waitFor(() => expect(asked.length).toBeGreaterThan(0))
      asked.shift()!(valid)
      await tick()
    },
    sent: () => app.edits().map(({ row, value }) => [row, value]),
    undo: () => app.grid.runtime.univerAPI.undo(),
    undos: () =>
      (
        app.injector.get(IUndoRedoService) as unknown as { _undoStacks: Map<string, unknown[]> }
      )._undoStacks.get(app.workbook.getId())!.length,
  }
}

describe('while a rule has not answered', () => {
  it(
    'a save waits, and is not made over a value that is refused then',
    async () => {
      const app = await start()
      app.typing(0, '999')
      const entered = app.enter()
      const saving = app.save()
      await tick()
      expect(app.requests).toEqual([])
      await app.answer(false)
      expect(await entered).toBe(false)
      expect(await saving).toBe(false)
      expect(app.requests).toEqual([])
      expect(app.toasts).toEqual(['From 1 to 10. (sheetsSaveFailed)'])
      expect([app.value(0, 0) ?? null, app.sent()]).toEqual([null, []])
      app.typing(1, '3')
      const again = app.save()
      await tick()
      await app.answer(true)
      expect(await again).toBe(true)
      expect(app.requests[0]!.edits.map(({ row, value }) => [row, value])).toEqual([[1, 3]])
    },
    TIMEOUT,
  )

  it(
    'a save waits as long as the answer takes',
    async () => {
      const app = await start()
      app.typing(0, '999')
      const entered = app.enter()
      const saving = app.save()
      await tick(6_000)
      expect(app.requests).toEqual([])
      await app.answer(false)
      expect([await entered, await saving]).toEqual([false, false])
      expect([app.requests, app.value(0, 0) ?? null]).toEqual([[], null])
    },
    TIMEOUT,
  )

  it(
    'a rule that fails is no refusal, as on the desktop, and holds nothing up',
    async () => {
      const app = await start()
      app.typing(0, '999')
      const entered = app.enter()
      await vi.waitFor(() => expect(app.asked.length).toBe(1))
      app.asked.length = 0
      failing.reject(new Error('no answer'))
      await entered.catch(() => false)
      expect(app.value(0, 0)).toBe(999)
      app.sheet.insertRowBefore(3)
      expect(app.state.editJournal.structuralOps.size).toBe(1)
      expect(await app.save()).toBe(true)
    },
    TIMEOUT,
  )

  it(
    'another cell does not open until the answer, and then keeps what is typed in it',
    async () => {
      const app = await start()
      app.typing(0, '999')
      const refused = app.enter()
      await vi.waitFor(() => expect(app.asked).toHaveLength(1))
      expect(app.typing(6, 'kept')).toBe(false)
      expect(app.notices.at(-1)).toBe(translateMobile('en', 'sheetsValidationPendingEdit'))
      await app.answer(false)
      expect(await refused).toBe(false)
      expect(app.typing(6, 'kept')).toBe(true)
      await app.enter()
      expect([app.value(0, 0) ?? null, app.value(6, 0)]).toEqual([null, 'kept'])
      expect(app.sent()).toEqual([[6, 'kept']])
      await app.undo()
      await tick()
      expect([app.value(0, 0) ?? null, app.value(6, 0) ?? null, app.sent()]).toEqual([
        null,
        null,
        [],
      ])
    },
    TIMEOUT,
  )

  it(
    'it is undone: nothing is left to take back, and no redo brings it again',
    async () => {
      const app = await start()
      app.typing(6, 'kept')
      await app.enter()
      app.typing(0, '999')
      const refused = app.enter()
      await app.undo()
      await app.answer(false)
      expect(await refused).toBe(false)
      expect([app.value(0, 0) ?? null, app.value(6, 0)]).toEqual([null, 'kept'])
      await app.grid.runtime.univerAPI.redo()
      await tick()
      expect([app.value(0, 0) ?? null, app.sent()]).toEqual([null, [[6, 'kept']]])
    },
    TIMEOUT,
  )

  it(
    'rows do not move',
    async () => {
      const app = await start()
      app.typing(0, '999')
      const refused = app.enter()
      const insertRow = () => {
        try {
          app.sheet.insertRowBefore(0)
        } catch {
          // refused
        }
      }
      insertRow()
      expect(app.state.editJournal.structuralOps.size).toBe(0)
      expect(app.notices).toEqual([translateMobile('en', 'sheetsValidationPendingEdit')])
      await app.answer(false)
      expect(await refused).toBe(false)
      expect([app.value(0, 0) ?? null, app.sent()]).toEqual([null, []])
      insertRow()
      expect(app.state.editJournal.structuralOps.size).toBe(1)
    },
    TIMEOUT,
  )

  it(
    'it was a step of a batch (AI): the cell goes back, the batch stays, and undo does not bring it',
    async () => {
      const app = await start()
      const service = app.injector.get(IUndoRedoService)
      const batch = service.__tempBatchingUndoRedo(app.workbook.getId())
      app.sheet.getRange(6, 0).setValue('keep')
      app.typing(0, '999')
      const refused = app.enter()
      // written by now; the batch takes no more steps until the answer
      await vi.waitFor(() => expect(app.asked).toHaveLength(1))
      try {
        app.sheet.getRange(7, 0).setValue('later')
      } catch {
        // refused
      }
      expect(app.value(7, 0) ?? null).toBe(null)
      batch.dispose()
      await app.answer(false)
      expect(await refused).toBe(false)
      const cells = () => [0, 6, 7].map((row) => app.value(row, 0) ?? null)
      expect(cells()).toEqual([null, 'keep', null])
      expect(app.sent()).toEqual([[6, 'keep']])
      await app.undo()
      await tick()
      expect(cells()).toEqual([null, null, null])
      await app.grid.runtime.univerAPI.redo()
      await tick()
      expect(cells()).toEqual([null, 'keep', null])
    },
    TIMEOUT,
  )

  it(
    'view mode comes after the answer',
    async () => {
      const app = await start()
      app.typing(0, '999')
      const refused = app.enter()
      app.grid.setViewMode(true)
      await tick()
      await app.answer(false)
      expect(await refused).toBe(false)
      expect([app.value(0, 0) ?? null, app.sent()]).toEqual([null, []])
    },
    TIMEOUT,
  )
})

describe('the open editor, when the answer comes', () => {
  it(
    'keeps what was typed on since the save asked',
    async () => {
      const app = await start()
      app.typing(0, '999')
      const saving = app.save()
      await tick()
      app.setText('9')
      await app.answer(false)
      expect(await saving).toBe(false)
      expect([app.editing(), app.textOf(), app.value(0, 0) ?? null]).toEqual([true, '9', null])
      const again = app.save()
      await tick()
      await app.answer(true)
      expect(await again).toBe(true)
      expect(app.requests[0]!.edits.map(({ value }) => value)).toEqual([9])
    },
    TIMEOUT,
  )

  it(
    'has its composition ended first',
    async () => {
      const app = await start()
      app.typing(0, '999')
      const saving = app.save()
      await tick()
      const input = document.body.appendChild(document.createElement('input'))
      input.focus()
      input.dispatchEvent(new Event('compositionstart', { bubbles: true }))
      let textWhenEnded = ''
      input.addEventListener('blur', () => {
        textWhenEnded = app.textOf()
        app.setText('9998')
        input.dispatchEvent(new Event('compositionend', { bubbles: true }))
      })
      await app.answer(false)
      expect(await saving).toBe(false)
      expect(textWhenEnded).toBe('999')
      expect([app.textOf(), app.value(0, 0) ?? null]).toEqual(['9998', null])
    },
    TIMEOUT,
  )
})
