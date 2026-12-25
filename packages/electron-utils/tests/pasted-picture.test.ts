import { expect, it } from 'vitest'
import { isPastedPicture } from '../src/pasted-picture'

const data = (types: string[], items: string[]) =>
  ({ types, items: items.map((type) => ({ type })) }) as unknown as DataTransfer

it('takes a screenshot or a picture copied from a page', () => {
  expect(isPastedPicture(data(['Files'], ['image/png']))).toBe(true)
  expect(isPastedPicture(data(['text/html', 'Files'], ['text/html', 'image/png']))).toBe(true)
})

it('leaves words alone, also when a picture of them comes along', () => {
  expect(isPastedPicture(data(['text/plain', 'Files'], ['text/plain', 'image/png']))).toBe(false)
  expect(isPastedPicture(data(['text/plain'], ['text/plain']))).toBe(false)
  expect(isPastedPicture(data([], []))).toBe(false)
  expect(isPastedPicture(null)).toBe(false)
})
