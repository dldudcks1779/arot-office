import { describe, expect, it } from 'vitest'
import { fitToPageScale } from '../src/renderer/print-scale'
describe('fit height includes a repeated header beside each whole row', () => {
  it.each([2, 3, 10])('fits a header and tall row within a %s-page budget', (fitToHeight) => {
    const scale = fitToPageScale({
      printableWidthPt: 500,
      printableHeightPt: 100,
      contentWidthPt: 200,
      fitToWidth: 0,
      fitToHeight,
      areas: [{ repeatedHeightPt: 90, rowHeightsPt: [30, 30] }],
    })
    expect(scale * 120).toBeLessThanOrEqual(100.000001)
    expect(scale).toBeGreaterThan(0.8)
  })
  it('leaves unconstrained height alone', () => {
    expect(
      fitToPageScale({
        printableWidthPt: 500,
        printableHeightPt: 100,
        contentWidthPt: 200,
        fitToWidth: 0,
        fitToHeight: 0,
        areas: [{ repeatedHeightPt: 90, rowHeightsPt: [30] }],
      }),
    ).toBe(1)
  })
})
