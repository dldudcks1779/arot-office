// Save while a text is typed that is refused: nothing is called saved, the text stays to be corrected, and
// the next save goes through.
import { afterEach, describe, expect, it } from 'vitest'
import { closeEditors, startEditor } from './helpers/sheetsPhoneEditor'

const TIMEOUT = 120_000
afterEach(closeEditors)

describe('saving over a typed text that is refused', () => {
  it(
    'saves nothing and keeps the text; corrected, it is saved',
    async () => {
      const app = await startEditor()
      app.typing(0, '999')
      for (let time = 1; time <= 2; time += 1) {
        // saved twice without correcting: still the same
        expect(await app.save()).toBe(false)
        expect(app.requests).toEqual([])
        expect(app.marks).not.toContain(false)
        expect(app.editing()).toBe(true)
        expect(app.texts()[0]).toBe('999')
        expect(app.toasts).toHaveLength(time)
        expect(app.toasts.at(-1)).toBe('From 1 to 10. (sheetsSaveFailed)')
        expect(app.grid.edits.held()).toBe(false)
      }
      app.setText('7')
      expect(await app.save()).toBe(true)
      expect(app.requests).toHaveLength(1)
      expect(app.requests[0]!.edits.map(({ row, value }) => [row, value])).toEqual([[0, 7]])
      expect(app.editing()).toBe(false)
      expect(app.marks.at(-1)).toBe(false)
    },
    TIMEOUT,
  )

  it(
    'waits for an open composition, and is not blocked by it for ever',
    async () => {
      const app = await startEditor()
      app.typing(0, '9')
      const input = document.body.appendChild(document.createElement('input'))
      input.focus()
      input.dispatchEvent(new Event('compositionstart', { bubbles: true }))
      expect(await app.save()).toBe(false)
      expect(app.requests).toEqual([])
      expect(app.marks).not.toContain(false)
      expect(app.toasts).toEqual(['sheetsSaveFailed'])
      expect([app.editing(), app.texts()[0]]).toEqual([true, '9'])
      expect(app.grid.edits.held()).toBe(false)
      // the syllable ends in a value the rule refuses
      app.setText('99')
      input.dispatchEvent(new Event('compositionend', { bubbles: true }))
      expect(await app.save()).toBe(false)
      expect(app.toasts.at(-1)).toBe('From 1 to 10. (sheetsSaveFailed)')
      expect([app.editing(), app.texts()[0]]).toEqual([true, '99'])
      app.setText('9')
      expect(await app.save()).toBe(true)
      expect(app.requests[0]!.edits.map(({ value }) => value)).toEqual([9])
    },
    TIMEOUT,
  )
})
