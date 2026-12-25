// While a rule's answer is out, the workbook takes no edit (a style, another cell, a newer value, an AI
// edit); the only ways on are the answer and Stop. A late refusal then never leaves its value behind.
import { DataValidatorRegistryService } from '@univerjs/data-validation'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ASKED_ON_WRITE } from '../src/renderer/editors/sheets/grid/validationStop'
import { translateMobile } from '../src/renderer/i18n'
import { closeEditors, startEditor } from './helpers/sheetsPhoneEditor'

const TIMEOUT = 120_000
afterEach(closeEditors)
const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))
const busy = translateMobile('en', 'sheetsValidationPendingEdit')

async function start() {
  const app = await startEditor()
  const { type } = app.sheet.getRange('A1').getDataValidation()!.rule
  const validator = app.injector.get(DataValidatorRegistryService).getValidatorItem(type)!
  const own = validator.validator.bind(validator)
  const asked: Array<(valid: boolean) => void> = []
  vi.spyOn(validator, 'validator').mockImplementation((info, rule) =>
    ASKED_ON_WRITE in info ? new Promise((resolve) => asked.push(resolve)) : own(info, rule),
  )
  /** 999 confirmed in A1, its answer out. */
  const waiting = async () => {
    app.typing(0, '999')
    const entered = app.enter()
    await vi.waitFor(() => expect(asked).toHaveLength(1))
    // wrapped: an async function returning the promise would wait for it
    return { entered }
  }
  const bold = () => {
    try {
      app.sheet.getRange('A1').setFontWeight('bold')
    } catch {
      // refused
    }
    return app.sheet.getSheet().getComposedCellStyle(0, 0).bl === 1
  }
  return {
    ...app,
    asked,
    waiting,
    bold,
    sent: () => app.edits().map(({ row, value }) => [row, value]),
    refuse: async () => {
      asked.shift()!(false)
      await tick(100)
    },
  }
}

describe('while an answer is out', () => {
  it(
    'a style is not taken, during a save or not, and the refused value goes',
    async () => {
      for (const saving of [true, false]) {
        const app = await start()
        const { entered } = await app.waiting()
        const save = saving ? app.save() : null
        if (save) await vi.waitFor(() => expect(app.waits).toHaveLength(1))
        expect(app.bold()).toBe(false)
        expect(app.notices.at(-1)).toBe(busy)
        await app.refuse()
        expect(await entered).toBe(false)
        if (save) expect(await save).toBe(false)
        expect([app.value(0, 0) ?? null, app.sent(), app.requests]).toEqual([null, [], []])
        expect(app.marks).not.toContain(false)
        closeEditors()
      }
    },
    TIMEOUT,
  )

  it(
    'another cell does not open for typing, so nothing typed there is lost by the save',
    async () => {
      const app = await start()
      app.typing(0, '7')
      void app.enter()
      await vi.waitFor(() => expect(app.asked).toHaveLength(1))
      const saving = app.save()
      await vi.waitFor(() => expect(app.waits).toHaveLength(1))
      expect(app.typing(7, 'hello')).toBe(false)
      expect(app.notices.at(-1)).toBe(busy)
      app.asked.shift()!(true)
      expect(await saving).toBe(true)
      expect(app.requests[0]!.edits.map(({ row, value }) => [row, value])).toEqual([[0, 7]])
      // and it opens again after the answer
      expect(app.typing(7, 'hello')).toBe(true)
    },
    TIMEOUT,
  )

  it(
    'a newer value is not taken: the refused one goes, the save is not made',
    async () => {
      const app = await start()
      const { entered } = await app.waiting()
      const saving = app.save()
      await vi.waitFor(() => expect(app.waits).toHaveLength(1))
      expect(app.typing(0, '5')).toBe(false)
      await app.refuse()
      expect([await entered, await saving]).toEqual([false, false])
      expect([app.value(0, 0) ?? null, app.sent(), app.requests]).toEqual([null, [], []])
    },
    TIMEOUT,
  )

  it(
    'a style, then a save, then the refusal',
    async () => {
      const app = await start()
      await app.waiting()
      expect(app.bold()).toBe(false)
      const saving = app.save()
      await vi.waitFor(() => expect(app.waits).toHaveLength(1))
      await app.refuse()
      expect(await saving).toBe(false)
      expect([app.value(0, 0) ?? null, app.sent(), app.requests]).toEqual([null, [], []])
    },
    TIMEOUT,
  )

  it(
    'an AI edit waits for the answer',
    async () => {
      const app = await start()
      await app.waiting()
      let applied = false
      const asking = app.grid.edits
        .run(async () => {
          app.sheet.getRange('A8').setValue('ai')
          applied = true
        })
        .then(() => app.value(7, 0))
      await tick(200)
      expect(applied).toBe(false)
      await app.refuse()
      expect(await asking).toBe('ai')
      expect(app.value(0, 0) ?? null).toBe(null)
    },
    TIMEOUT,
  )

  it(
    'Stop lets editing go on; a refusal that comes later is told, and its value stays',
    async () => {
      const app = await start()
      await app.waiting()
      const saving = app.save()
      await vi.waitFor(() => expect(app.waits).toHaveLength(1))
      app.waits[0]!.stop()
      expect(await saving).toBe(false)
      expect(app.bold()).toBe(true)
      await app.refuse()
      expect(app.notices.at(-1)).toBe('A1: From 1 to 10.')
      expect(app.value(0, 0)).toBe(999)
    },
    TIMEOUT,
  )

  it(
    'changes nothing when the answer is there at once',
    async () => {
      const app = await startEditor()
      app.typing(0, '7')
      expect(await app.enter()).toBe(true)
      app.sheet.getRange('A1').setFontWeight('bold')
      expect(app.typing(7, 'hello')).toBe(true)
      expect(await app.save()).toBe(true)
      expect(app.waits).toEqual([])
      expect(app.notices).toEqual([])
    },
    TIMEOUT,
  )
})
