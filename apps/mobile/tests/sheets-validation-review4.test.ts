// Rules that answer late or change: a save that waits says so and can be stopped, a refused value never
// comes back, and the AI is judged against the rules as they are when its edit lands, blank values and the
// headers a table writes included.
import { DataValidationErrorStyle } from '@univerjs/core'
import { DataValidatorRegistryService } from '@univerjs/data-validation'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ASKED_ON_WRITE } from '../src/renderer/editors/sheets/grid/validationStop'
import { ASKED_FOR_PLAN } from '../src/renderer/editors/sheets/ai/validationPlan'
import { translateMobile } from '../src/renderer/i18n'
import { closeEditors, startEditor } from './helpers/sheetsPhoneEditor'

const TIMEOUT = 120_000
afterEach(closeEditors)
const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))

/** The editor; the answers to typed values come by hand when `late`, never when not answered. */
async function start() {
  const app = await startEditor()
  const { type } = app.sheet.getRange('A1').getDataValidation()!.rule
  const validator = app.injector.get(DataValidatorRegistryService).getValidatorItem(type)!
  const own = validator.validator.bind(validator)
  const asked: Array<(valid: boolean) => void> = []
  let late = false
  /** The answer to the plan's question, when it is held. */
  const plan: { hold: boolean; asked: number; answer: (valid: boolean) => void } = {
    hold: false,
    asked: 0,
    answer: () => {},
  }
  vi.spyOn(validator, 'validator').mockImplementation((info, rule) => {
    if (late && ASKED_ON_WRITE in info) return new Promise((resolve) => asked.push(resolve))
    if (plan.hold && ASKED_FOR_PLAN in info) {
      plan.asked += 1
      return new Promise((resolve) => (plan.answer = resolve))
    }
    return own(info, rule)
  })
  return {
    ...app,
    asked,
    plan,
    late: () => {
      late = true
    },
    onTime: () => {
      late = false
    },
    sent: () => app.edits().map(({ row, value }) => [row, value]),
  }
}

const checking = translateMobile('en', 'sheetsValidationChecking')

describe('an answer that does not come', () => {
  it(
    'leaves a save waiting that says so, and that can be stopped; then the edits go on',
    async () => {
      const app = await start()
      app.late()
      app.typing(0, '7')
      void app.enter()
      const saving = app.save()
      await vi.waitFor(() => expect(app.waits).toHaveLength(1))
      expect(app.waits[0]!.message).toBe(checking)
      expect(app.requests).toEqual([])
      app.waits[0]!.stop()
      expect(await saving).toBe(false)
      expect(app.requests).toEqual([])
      // stopped: the edits go on
      app.onTime()
      app.typing(0, '5')
      expect(await app.enter()).toBe(true)
      app.sheet.insertRowBefore(3)
      expect(app.state.editJournal.structuralOps.size).toBe(1)
      expect(await app.save()).toBe(true)
    },
    TIMEOUT,
  )

  it(
    'stopped while its cell is open: the editor stays, with what was typed',
    async () => {
      const app = await start()
      app.late()
      app.typing(0, '999')
      const saving = app.save()
      await vi.waitFor(() => expect(app.waits).toHaveLength(1))
      app.waits[0]!.stop()
      expect(await saving).toBe(false)
      expect([app.editing(), app.textOf(), app.requests]).toEqual([true, '999', []])
      // the answer comes after all: it is told, and nothing is taken
      app.asked.shift()!(false)
      await tick()
      expect([app.value(0, 0), app.textOf(), app.notices.at(-1)]).toEqual([
        999,
        '999',
        'A1: From 1 to 10.',
      ])
    },
    TIMEOUT,
  )

  it(
    'shows nothing when the answer is quick',
    async () => {
      const app = await start()
      app.typing(0, '7')
      expect(await app.save()).toBe(true)
      expect(app.waits).toEqual([])
    },
    TIMEOUT,
  )
})

describe('a value typed after a refused one', () => {
  it(
    'with the rules answering at once: undo goes back to before both',
    async () => {
      const app = await start()
      app.typing(0, '999')
      expect(await app.enter()).toBe(false)
      app.typing(0, '7')
      expect(await app.enter()).toBe(true)
      await app.grid.runtime.univerAPI.undo()
      await tick()
      expect([app.value(0, 0) ?? null, app.sent()]).toEqual([null, []])
    },
    TIMEOUT,
  )
})

describe('an AI plan', () => {
  it(
    'is judged against the rules as they are when it lands',
    async () => {
      const app = await start()
      app.plan.hold = true
      const asking = app.ask({ op: 'set_cell', sheetId: 'sheet-1', address: 'A1', value: 7 })
      await vi.waitFor(() => expect(app.plan.asked).toBe(1), { timeout: 30_000 })
      // the rule changes meanwhile
      app.sheet
        .getRange('A1:A5')
        .setDataValidation(
          app.grid.runtime.univerAPI
            .newDataValidation()
            .requireNumberBetween(1, 2)
            .setOptions({ errorStyle: DataValidationErrorStyle.STOP, showErrorMessage: true })
            .build(),
        )
      app.plan.answer(true)
      const answered = await asking
      expect(answered.isError).toBe(true)
      expect(answered.output).toContain('UNCHANGED')
      expect(app.value(0, 0)).toBeUndefined()
    },
    TIMEOUT,
  )

  it(
    'has its blank values judged as typing has them',
    async () => {
      const app = await start()
      app.sheet.getRange('A1').setValue(5)
      const rule = app.grid.runtime.univerAPI
        .newDataValidation()
        .requireNumberBetween(1, 10)
        .setAllowBlank(false)
        .setOptions({
          errorStyle: DataValidationErrorStyle.STOP,
          showErrorMessage: true,
          error: 'Needed.',
        })
        .build()
      app.sheet.getRange('A1:A5').setDataValidation(rule)
      // as typing does
      app.typing(0, '')
      const typed = await app.enter()
      const answered = await app.ask({ op: 'clear_cell', sheetId: 'sheet-1', address: 'A1' })
      expect(answered.isError).toBe(!typed)
      expect(app.value(0, 0)).toBe(typed ? undefined : 5)
    },
    TIMEOUT,
  )

  it(
    'has the headers a new table writes judged, and is never called unchanged when it wrote them',
    async () => {
      const app = await start()
      app.sheet.getRange('A2:B3').setValues([
        [1, 2],
        [3, 4],
      ])
      const answered = await app.ask({ op: 'add_table', sheetId: 'sheet-1', range: 'A1:B3' })
      // A1 must be a number from 1 to 10: the header "Column1" is refused
      expect(answered.isError).toBe(true)
      expect(answered.output).toContain('A1')
      expect([app.value(0, 0) ?? null, app.value(0, 1) ?? null]).toEqual([null, null])
      expect(app.state.editJournal.tableAdds).toEqual([])
    },
    TIMEOUT,
  )
})
