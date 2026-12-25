// A copy (shared or exported) waits for the rules as a save does.
import { DataValidatorRegistryService } from '@univerjs/data-validation'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ASKED_ON_WRITE } from '../src/renderer/editors/sheets/grid/validationStop'
import { closeEditors, startEditor } from './helpers/sheetsPhoneEditor'

const TIMEOUT = 120_000
afterEach(closeEditors)
const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))

describe('an exported copy', () => {
  it(
    'waits for the answer to a value just typed, and is not made over a refused one',
    async () => {
      const app = await startEditor()
      const { type } = app.sheet.getRange('A1').getDataValidation()!.rule
      const validator = app.injector.get(DataValidatorRegistryService).getValidatorItem(type)!
      const own = validator.validator.bind(validator)
      const asked: Array<(valid: boolean) => void> = []
      vi.spyOn(validator, 'validator').mockImplementation((info, rule) =>
        ASKED_ON_WRITE in info ? new Promise((resolve) => asked.push(resolve)) : own(info, rule),
      )
      app.typing(0, '999')
      const entered = app.enter()
      await vi.waitFor(() => expect(asked).toHaveLength(1))
      const exported = app.exportPdf()
      await tick(200)
      expect(app.pdfSaw).toEqual([])
      asked.shift()!(false)
      expect(await entered).toBe(false)
      // as a save: not made over a refusal, which says why
      expect(await exported).toBe(null)
      expect(app.pdfSaw).toEqual([])
      expect(app.toasts.at(-1)).toContain('homePdfExportFailed')
      expect(await app.exportPdf()).not.toBe(null)
      expect(app.pdfSaw.map((value) => value ?? null)).toEqual([null])
    },
    TIMEOUT,
  )
})
